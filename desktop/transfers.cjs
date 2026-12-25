const fs=require('node:fs/promises')
const p=require('node:path')
const {spawn}=require('node:child_process')
const {Worker}=require('node:worker_threads')
const {createInterface}=require('node:readline')
const catalog=require('../catalog.json')
const {routes,testSources}=require('./download-sources.cjs')

async function inspect(root,b,platform=process.platform){
 const dir=p.join(root,'builds','CL-'+b.id)
 const marker=p.join(dir,'.chapter1-managed')
 const cache=p.join(root,'cache','desktop')
 const parts=p.join(cache,b.id+'.parts')
 const regular=async file=>fs.lstat(file).then(s=>s.isFile(),()=>false)
 const installed=await regular(p.join(dir,'FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe'))
 const managed=installed&&await regular(marker)&&await fs.readFile(marker,'utf8').then(s=>s.trim()===b.id,()=>false)
 if(!installed&&b.format==='buildpatch'){
  const {inspectBuildPatch}=require('./buildpatch-install.cjs')
  const progress=await inspectBuildPatch(root,b).catch(()=>({partial:true,savedBytes:null}))
  return {installed,managed,...progress}
 }
 const partial=!installed&&(await regular(p.join(parts,'plan'))||await regular(p.join(cache,b.id+'.7z')))
 const state={installed,managed,partial}
 if(partial&&(platform==='win32'||platform==='darwin')){
  const {savedDownload}=require('./native-install.cjs')
  const archive=p.join(cache,b.id+'.7z')
  state.savedBytes=await savedDownload(archive,b).then(s=>s.bytes,()=>null)
 }
 return state
}

function transfers(root,send,create=spawn,register=id=>require('./core.cjs').registerInstalled(id),platform=process.platform){
 let active=null
 function action(op,key,connections=8,choice='auto',fastest){
  if(!Number.isSafeInteger(connections)||connections<1)throw Error('Use a positive whole number of connections.')
  const b=catalog.find(x=>x.id===key)
  if(!b||!['download','delete','pause','clear'].includes(op))throw Error('Unknown transfer.')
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
  if(platform==='linux'&&(b.format!=='buildpatch'||op==='delete')){
   const env={...process.env}
   env.PATH=[env.PATH,p.join(root,'bubble-env','bin'),p.join(root,'zip-env','bin')].join(p.delimiter)
   // AppImage users can run the scanner with the bundled Electron runtime.
   env.KTB_NODE=process.execPath
   if(process.versions.electron)env.ELECTRON_RUN_AS_NODE='1'
   const args=['-I','-B',p.join(__dirname,'install.py'),root,key,op,String(connections)]
   if(op==='download'&&(choice!=='auto'||fastest))args.push(choice,fastest||'')
   const child=create('python3',args,{env,stdio:['ignore','pipe','pipe']})
   active={key,op,pause:()=>child.kill('SIGTERM')}
   child.stderr.on('data',data=>{stderr=(stderr+data).slice(-200)})
   createInterface({input:child.stdout}).on('line',line=>{
    try{receive(JSON.parse(line))}catch{result={error:'Invalid worker response.'}}
   })
   child.once('error',()=>{result={error:'Could not start Python 3.'}})
   child.once('close',finish)
  }else if(platform==='win32'||platform==='darwin'||platform==='linux'){
   const worker=new Worker(p.join(__dirname,'native-install.cjs'),{workerData:{
    ktbTransfer:true,root,key,op,connections,choice,fastest,resources:process.resourcesPath||__dirname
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
   const state=await inspect(root,b,platform)
   const error=result?.error||(!result?.complete||code!==0?(stderr.trim()||'Transfer interrupted. Resume to retry.'):null)
   let registrationError=null
   if(platform!=='darwin'&&op==='download'&&!error&&!result.paused&&state.installed&&state.managed&&require('./runtimes.cjs').usesCore(key)){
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
 return {action,busy:()=>!!active,canPause:()=>active?.op==='download'&&!active.registering,pause:()=>active?.pause()}
}

function attach(win,root){
 const {ipcMain,dialog}=require('electron')
 let closing=false
 const jobs=transfers(root,message=>{
  if(!win.isDestroyed())win.webContents.send('transfer-progress',message)
  if(closing&&message.finished&&!win.isDestroyed())win.close()
 })
 let probe
 ipcMain.handle('test-download-sources',async(event,key)=>{
  if(event.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized frame')
  probe?.abort()
  const b=catalog.find(row=>row.id===key)
  if(!b||jobs.busy())return []
  const current=probe=new AbortController()
  try{return await testSources(b,current.signal)}
  catch{return []}
  finally{if(probe===current)probe=null}
 })
 win.once('closed',()=>probe?.abort())
 ipcMain.handle('transfer',async(event,op,key,connections,choice,fastest)=>{
  if(event.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized frame')
  probe?.abort()
  try{
   if(op==='download')await require('./malware.cjs').findScanner()
   jobs.action(op,key,connections,choice,fastest)
   return {accepted:true}
  }
  catch(err){return {error:err.message}}
 })
 win.on('close',async event=>{
  if(!jobs.busy())return
  event.preventDefault()
  if(closing)return
  if(!jobs.canPause()){closing=true;return}
  const choice=await dialog.showMessageBox(win,{message:'Pause download and exit?',detail:'The partial download will be available when KTB reopens.',buttons:['Keep downloading','Pause and exit'],defaultId:0,cancelId:0})
  if(choice.response===1){
   closing=true
   if(jobs.busy())jobs.pause()
   else win.close()
  }
 })
 return jobs
}
module.exports={inspect,transfers,attach}
