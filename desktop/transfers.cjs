const fs=require('node:fs/promises')
const p=require('node:path')
const {spawn}=require('node:child_process')
const {Worker}=require('node:worker_threads')
const {createInterface}=require('node:readline')
const catalog=require('../catalog.json')

async function inspect(root,b,platform=process.platform){
 const dir=p.join(root,'builds','CL-'+b.id)
 const marker=p.join(dir,'.chapter1-managed')
 const cache=p.join(root,'cache','desktop')
 const parts=p.join(cache,b.id+'.parts')
 const regular=async file=>fs.lstat(file).then(s=>s.isFile(),()=>false)
 const installed=await regular(p.join(dir,'FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe'))
 const managed=installed&&await regular(marker)&&await fs.readFile(marker,'utf8').then(s=>s.trim()===b.id,()=>false)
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
 function action(op,key,connections=8){
  if(!Number.isSafeInteger(connections)||connections<1)throw Error('Use a positive whole number of connections.')
  const b=catalog.find(x=>x.id===key)
  if(!b||!['download','delete','pause','clear'].includes(op))throw Error('Unknown transfer.')
  if(op==='pause'){
   if(!active||active.registering||active.key!==key||active.op!=='download')throw Error('No matching download.')
   active.pause()
   return
  }
  if(active)throw Error('Finish the current transfer first.')
  let result,stderr=''
  function receive(message){
   if(message.complete||message.error)result=message
   else send({...message,key,op})
  }
  if(platform==='linux'){
   const env={...process.env}
   env.PATH=[env.PATH,p.join(root,'bubble-env','bin'),p.join(root,'zip-env','bin')].join(p.delimiter)
   const child=create('python3',['-I','-B',p.join(__dirname,'install.py'),root,key,op,String(connections)],{env,stdio:['ignore','pipe','pipe']})
   active={key,op,pause:()=>child.kill('SIGTERM')}
   child.stderr.on('data',data=>{stderr=(stderr+data).slice(-200)})
   createInterface({input:child.stdout}).on('line',line=>{
    try{receive(JSON.parse(line))}catch{result={error:'Invalid worker response.'}}
   })
   child.once('error',()=>{result={error:'Could not start Python 3.'}})
   child.once('close',finish)
  }else if(platform==='win32'||platform==='darwin'){
   const worker=new Worker(p.join(__dirname,'native-install.cjs'),{workerData:{
    ktbTransfer:true,root,key,op,connections,resources:process.resourcesPath||__dirname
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
 ipcMain.handle('transfer',async(event,op,key,connections)=>{
  if(event.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized frame')
  try{jobs.action(op,key,connections);return {accepted:true}}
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
