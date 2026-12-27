const fs=require('node:fs/promises')
const p=require('node:path')
const {spawn}=require('node:child_process')
const {Worker}=require('node:worker_threads')
const {createInterface}=require('node:readline')
const {releases}=require('./runtimes.cjs')
const {archiveInfo}=require('./build-archive.cjs')
const {routes,testSources}=require('./download-sources.cjs')
const {downloadQueue}=require('./download-queue.cjs')

async function inspect(root,b,platform=process.platform){
 const dir=p.join(root,'builds','CL-'+b.id)
 const marker=p.join(dir,'.chapter1-managed')
 const cache=p.join(root,'cache','desktop')
 const parts=p.join(cache,b.id+'.parts')
 const regular=async file=>fs.lstat(file).then(s=>s.isFile(),()=>false)
 const installed=await regular(p.join(dir,'FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe'))
 const managed=installed&&await regular(marker)&&await fs.readFile(marker,'utf8').then(s=>s.trim()===b.id,()=>false)
 const archive=await archiveInfo(root,b.id).catch(()=>null)
 const state={installed,managed,archive}
 if(!installed&&b.format==='buildpatch'){
  const {inspectBuildPatch}=require('./buildpatch-install.cjs')
  const progress=await inspectBuildPatch(root,b).catch(()=>({partial:true,savedBytes:null}))
  return {...state,...progress}
 }
 const partial=!installed&&(await regular(p.join(parts,'plan'))||await regular(p.join(cache,b.id+'.7z')))
 state.partial=partial
 if(partial&&(platform==='win32'||platform==='darwin')){
  const {savedDownload}=require('./native-install.cjs')
  const archive=p.join(cache,b.id+'.7z')
  state.savedBytes=await savedDownload(archive,b).then(s=>s.bytes,()=>null)
 }
 return state
}

function transfers(root,send,create=spawn,register=id=>require('./core.cjs').registerInstalled(id),platform=process.platform){
 let active=null
 function action(op,key,connections=8,choice='auto',fastest,local){
  if(!Number.isSafeInteger(connections)||connections<1)throw Error('Use a positive whole number of connections.')
  const b=releases.get(key)
  if(!b||!['download','delete','pause','clear','archive','restore','free'].includes(op))throw Error('Unknown transfer.')
  if(op==='pause'){
   if(!active||active.registering||active.key!==key||active.op!=='download')throw Error('No matching download.')
   active.pause()
   return
  }
  if(active)throw Error('Finish the current transfer first.')
  if(op==='download'){
   routes(b,choice)
   if(fastest!==undefined)routes(b,fastest)
  }
  let result,stderr=''
  function receive(message){
   if(message.complete||message.error)result=message
   else send({...message,key,op})
  }
  // Keep the Linux running-game check for deletion. BuildPatch downloads
  // and clears use the same worker and checkpoints on every platform.
  if(platform==='linux'&&!local&&!['archive','restore','free'].includes(op)&&(b.format!=='buildpatch'||op==='delete')){
   const env={...process.env}
   env.PATH=[env.PATH,p.join(root,'bubble-env','bin'),p.join(root,'zip-env','bin')].join(p.delimiter)
   // AppImage users can run the scanner with the bundled Electron runtime.
   env.KTB_NODE=process.execPath
   if(process.versions.electron)env.ELECTRON_RUN_AS_NODE='1'
   const args=['-I','-B',p.join(__dirname,'install.py'),root,key,op,String(connections)]
   if(op==='download'&&(choice!=='auto'||fastest))args.push(choice,fastest||'')
   const child=create('python3',args,{env,stdio:['ignore','pipe','pipe']})
   // SIGTERM is safe only once install.py has installed its handler.
   // Defer a priority switch received while Python is still importing.
   let ready=false,pending=false
   active={key,op,pause:()=>{
    if(!ready)pending=true
    else if(!result)child.kill('SIGTERM')
   }}
   child.stderr.on('data',data=>{stderr=(stderr+data).slice(-200)})
   createInterface({input:child.stdout}).on('line',line=>{
    try{
     const message=JSON.parse(line)
     ready=true
     if(pending&&!message.complete&&!message.error){pending=false;active.pause()}
     receive(message)
    }catch{result={error:'Invalid worker response.'}}
   })
   child.once('error',()=>{result={error:'Could not start Python 3.'}})
   child.once('close',finish)
  }else if(platform==='win32'||platform==='darwin'||platform==='linux'){
   const worker=new Worker(p.join(__dirname,'native-install.cjs'),{workerData:{
    ktbTransfer:true,root,key,op,connections,choice,fastest,resources:process.resourcesPath||__dirname,
    profile:local?.profile,source:local?.source
   }})
   active={key,op,pause:()=>worker.postMessage('pause')}
   worker.on('message',message=>{
    receive(message)
    // install() has already closed the archive and released native.lock.
    // Do not wait for idle HTTP sockets or an in-flight DNS lookup to expire.
    if(result)worker.terminate()
   })
   worker.once('error',e=>{result={error:e.message}})
   worker.once('exit',code=>finish(result?.complete?0:code))
  }else throw Error('Unsupported operating system.')
  async function finish(code){
   // A drive can disappear between worker exit and the final library scan.
   // Always release the queue slot and report the failure to the renderer.
   let state={},error=result?.error||(!result?.complete||code!==0?(stderr.trim()||'Transfer interrupted. Resume to retry.'):null)
   try{state=await inspect(root,b,platform)}
   catch(e){error ||= e.message||'Could not inspect the completed transfer.'}
   let registrationError=null
   if(platform!=='darwin'&&(op==='download'||op==='restore')&&!error&&!result.paused&&state.installed&&state.managed&&require('./runtimes.cjs').usesCore(key)){
    active.registering=true
    send({phase:'Registering in Core',key,op})
    try{await register(key)}
    catch(e){
     registrationError=e.code==='ENOENT'&&platform==='linux'?'Finish local Core setup, then retry registration.':
      e.code?'Could not save Core settings. Check the settings folder and retry.':e.message
    }
   }
   active=null
   send({...result,...state,key,op,finished:true,error,registrationError})
  }
 }
 return {action,busy:()=>!!active,canPause:()=>active?.op==='download'&&!active.registering,
  canCancel:()=>['archive','restore'].includes(active?.op)&&!active.registering,pause:()=>active?.pause()}
}

function attach(win,root){
 const {ipcMain,dialog,app}=require('electron')
 const profile=require('node:crypto').createHash('sha256').update(p.resolve(root)).digest('hex').slice(0,20)
 const emit=(channel,value)=>{
  if(!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send(channel,value)
 }
 const jobs=downloadQueue({
  file:p.join(app.getPath('userData'),'downloads-'+profile+'.json'),
  createWorker:send=>transfers(root,send),
  checkScanner:()=>require('./malware.cjs').findScanner(),
  inspect:key=>inspect(root,releases.get(key)),
  prepareLocal:async(op,key)=>{
   const b=releases.get(key)
   if(!['archive','restore','free'].includes(op)&&!(b.localOnly&&op==='delete'))return
   if(op==='archive'||op==='delete'||op==='free'){
    const direct=require('./direct.cjs')
    if(await direct.hostRunning())throw Error('Close the running game and its servers before changing the backup.')
   }
   const state=await inspect(root,b)
   if(op==='free'&&(!state.managed||!state.archive?.hasChecksum))throw Error('No verified backup for this installation. The installed copy was kept.')
   if(op==='restore'&&state.partial)throw Error('Clear the partial download for this version before restoring.')
   // A registered alternate folder can coexist with a managed installation.
   // Back up exactly the folder KTB's Delete button would remove.
   const source=op==='archive'&&!state.installed?await require('./core.cjs').buildFolder(key):undefined
   return {profile:app.getPath('userData'),source}
  },
  send:message=>emit('transfer-progress',message),
  publish:state=>emit('download-queue-changed',state)
 })
 let probe
 function handle(name,fn){
  ipcMain.handle(name,async(event,...args)=>{
   if(event.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized frame')
   try{return await fn(...args)}
   catch(err){return {error:err.message}}
  })
 }
 handle('test-download-sources',async key=>{
  probe?.abort()
  const b=releases.get(key)
  if(!b||b.localOnly)return []
  const current=probe=new AbortController()
  try{return await testSources(b,current.signal)}
  catch{return []}
  finally{if(probe===current)probe=null}
 })
 win.once('closed',()=>probe?.abort())
 handle('transfer',(op,key,connections,choice,fastest)=>{
  if(op==='download')probe?.abort()
  return jobs.action(op,key,connections,choice,fastest)
 })
 handle('download-queue',jobs.snapshot)
 handle('download-queue-action',jobs.control)
 let closing=false,flushed=false
 win.on('close',async event=>{
  if(flushed)return
  event.preventDefault()
  if(closing)return
  closing=true
  if(jobs.canCancel()){
   const choice=await dialog.showMessageBox(win,{message:'Cancel the archive operation and exit?',detail:'KTB will discard the unfinished work. Your installation and any completed backup will stay on disk.',buttons:['Keep working','Cancel and exit'],defaultId:0,cancelId:0})
   if(choice.response!==1){closing=false;return}
  }else if(jobs.canPause()){
   const choice=await dialog.showMessageBox(win,{message:'Pause downloads and exit?',detail:'Saved progress and waiting downloads will be available to resume when KTB reopens.',buttons:['Keep downloading','Pause and exit'],defaultId:0,cancelId:0})
   if(choice.response!==1){closing=false;return}
  }
  await jobs.shutdown()
  flushed=true
  if(!win.isDestroyed())win.close()
 })
 return jobs
}
module.exports={inspect,transfers,attach}
