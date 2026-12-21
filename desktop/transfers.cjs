const fs=require('node:fs/promises')
const p=require('node:path')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const catalog=require('../catalog.json')

async function inspect(root,b){
 const dir=p.join(root,'builds','CL-'+b.id)
 const marker=p.join(dir,'.chapter1-managed')
 const cache=p.join(root,'cache','desktop')
 const parts=p.join(cache,b.id+'.parts')
 const regular=async file=>fs.lstat(file).then(s=>s.isFile(),()=>false)
 const installed=await regular(p.join(dir,'FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe'))
 const managed=installed&&await regular(marker)&&await fs.readFile(marker,'utf8').then(s=>s.trim()===b.id,()=>false)
 const partial=!installed&&(await regular(p.join(parts,'plan'))||await regular(p.join(cache,b.id+'.7z')))
 return {installed,managed,partial}
}

function transfers(root,send,create=spawn,register=id=>require('./core.cjs').registerInstalled(id)){
 let active=null
 function action(op,key){
  const b=catalog.find(x=>x.id===key)
  if(!b||!['download','delete','pause','clear'].includes(op))throw Error('Unknown transfer.')
  if(op==='pause'){
   if(!active||active.registering||active.key!==key||active.op!=='download')throw Error('No matching download.')
   active.child.kill('SIGTERM')
   return
  }
  if(active)throw Error('Finish the current transfer first.')
  if(process.platform!=='linux')throw Error('The current build installer requires Linux.')
  const env={...process.env}
  env.PATH=[env.PATH,p.join(root,'bubble-env','bin'),p.join(root,'zip-env','bin')].join(p.delimiter)
  const child=create('python3',['-I','-B',p.join(__dirname,'install.py'),root,key,op],{env,stdio:['ignore','pipe','pipe']})
  active={key,op,child}
  let result,stderr=''
  child.stderr.on('data',data=>{stderr=(stderr+data).slice(-200)})
  createInterface({input:child.stdout}).on('line',line=>{
   try{
    const message=JSON.parse(line)
    if(message.complete||message.error)result=message
    else send({...message,key,op})
   }catch{result={error:'Invalid worker response.'}}
  })
  child.once('error',()=>{result={error:'Could not start Python 3.'}})
  child.once('close',async code=>{
   const state=await inspect(root,b)
   const error=result?.error||(!result?.complete||code!==0?(stderr.trim()||'Transfer interrupted. Resume to retry.'):null)
   let registrationError=null
   if(op==='download'&&!error&&!result.paused&&state.installed&&state.managed){
    active.registering=true
    send({phase:'Registering in Core',key,op})
    try{await register(key)}
    catch(e){
     registrationError=e.code==='ENOENT'?'Finish local Core setup, then retry registration.':
      e.code?'Could not save Core settings. Check the settings folder and retry.':e.message
    }
   }
   active=null
   send({...result,...state,key,op,finished:true,error,registrationError})
  })
 }
 return {action,busy:()=>!!active,canPause:()=>active?.op==='download'&&!active.registering,pause:()=>active?.child.kill('SIGTERM')}
}

function attach(win,root){
 const {ipcMain,dialog}=require('electron')
 let closing=false
 const jobs=transfers(root,message=>{
  if(!win.isDestroyed())win.webContents.send('transfer-progress',message)
  if(closing&&message.finished&&!win.isDestroyed())win.close()
 })
 ipcMain.handle('transfer',async(event,op,key)=>{
  if(event.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized frame')
  try{jobs.action(op,key);return {accepted:true}}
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
