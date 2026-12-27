const fs=require('node:fs/promises')
const p=require('node:path')
const {promisify}=require('node:util')
const exec=promisify(require('node:child_process').execFile)
const {app,shell,dialog,clipboard,ipcMain}=require('electron')
const root=process.env.KTB_HOME||p.join(app.getPath('home'),'Games','Fortnite-S1')
const local=process.env.KTB_CORE||p.join(process.env.LOCALAPPDATA||p.join(root,'compat/pfx/drive_c/users/steamuser/AppData/Local'),'Core-Launcher')
const logs=p.join(local,'Logs')
const file=p.join(local,'settings.json')
const currentGame=require('./session.cjs').monitor(local,()=>require('./direct.cjs').hostRunning())
const prefsFile=p.join(app.getPath('userData'),'profiles.json')
const read=async f=>JSON.parse((await fs.readFile(f,'utf8')).replace(/^\uFEFF/,''))
const current=()=>read(file)
const profiles=()=>read(prefsFile).catch(e=>{if(e.code==='ENOENT')return {};throw e})
const write=async(f,obj)=>{
 const tmp=f+'.ktb-'+process.pid
 await fs.writeFile(tmp,JSON.stringify(obj,null,2),{mode:0o600})
 await fs.rename(tmp,f)
}
const {windowsDefaults,fields,nativeFolder,applyBuild,updateSettings,registerInstalled}=require('./registration.cjs')
const {releases,usesCore,imports,addFolder,runtime}=require('./runtimes.cjs')
const currentPort=async()=>(await currentGame())?.chapterBackend?5596:5595
const redact=s=>s.replace(/((?:auth_password|password|authorization|access_token|refresh_token|client_secret|token)["']?\s*[:=]\s*)(?:"[^"]*"|[^\s,]+)/ig,'$1[hidden]').replace(/Bearer\s+\S+/gi,'Bearer [hidden]')
async function config(){
 const s=await current().catch(e=>{
  if(process.platform!=='win32'||e.code!=='ENOENT')throw e
  return windowsDefaults()
 })
 if(process.platform==='win32'&&s.SetupComplete===false){
  s.Servers??=windowsDefaults().Servers
  s.Builds??=[]
 }
 return {name:s.PlayerName,connection:{remote:!!s.Backend?.UseRemote,address:s.Backend?.Remote?.Address||''},servers:{stw:s.Servers.Instances,br:s.Servers.BattleRoyaleInstances,hosting:s.Servers.Enabled,idle:s.Servers.SwitchIdleServers},profiles:await profiles(),builds:await Promise.all(s.Builds.map(async b=>({id:String(b.Changelist),available:!!(b.Path&&b.Executable)&&await fs.stat(p.join(nativeFolder(root,b.Path),...b.Executable.split(/[\\/]/))).then(f=>f.isFile(),()=>false),...Object.fromEntries(fields.map(k=>[k,b[k]]))})))}
}
async function tail(path){
 const f=await fs.open(path,'r')
 try{
  const {size}=await f.stat(),buf=Buffer.alloc(Math.min(size,262144))
  const {bytesRead}=await f.read(buf,0,buf.length,size-buf.length)
  return buf.toString('utf8',0,bytesRead).replace(/\r/g,'')
 }finally{await f.close()}
}
async function sources(){
 const map={Launcher:p.join(logs,'Launcher.log'),Backend:p.join(logs,'Backend.log')}
 if(process.platform==='win32')map['Last client exit']=null
 const launcher=await tail(map.Launcher).catch(()=>'')
 for(const [,name,pid] of launcher.matchAll(/(Server \d+|Client [^:\n]+): (?:started \(pid |pid )(\d+)/g)){
  map[name]=(name.startsWith('Server')?'Server':'Client')+'_log_'+pid+'.txt'
 }
 return map
}
async function log(name){
 const files=await sources()
 if(!Object.hasOwn(files,name))throw Error('Log unavailable')
 if(name==='Last client exit')return require('./client-exit.cjs').clientExit(logs,tail)
 if(name==='Backend'&&process.platform==='linux'){
  const service=(await currentPort())===5596?'ktb-chapter-backend':'fortnite-ch1-backend'
  const output=await exec('journalctl',['--user','-u',service,'-n','350','--no-pager','-o','cat'],{timeout:2500}).catch(()=>null)
  if(output?.stdout.trim()&&!output.stdout.includes('-- No entries --'))return redact(output.stdout.slice(-262144))
 }
 if(['Launcher','Backend'].includes(name))return redact(await tail(files[name]))
 const rows=(await current()).Builds
 for(const dir of [...rows.map(b=>p.join(root,'builds','CL-'+Number(b.Changelist),'FortniteGame/Binaries/Win64')),p.join(logs,'Core')]){
  const data=await tail(p.join(dir,files[name])).catch(()=>null)
  if(data!==null)return redact(data)
 }
 return ''
}
async function sessions(){
 const res=await fetch('http://127.0.0.1:'+await currentPort()+'/core/api/sessions',{signal:AbortSignal.timeout(2400),redirect:'error'})
 if(!res.ok)throw Error('Core unavailable')
 return (await res.json()).filter(x=>!x.remoteHost).map(x=>({slot:Number(x.serverPort)-7776,port:Number(x.serverPort),beacon:Number(x.beaconPort),players:Number(x.currentPlayers),mode:x.gameMode==='FORTATHENA'?'Battle Royale':'Save the World',started:!!x.started})).sort((a,b)=>a.port-b.port)
}
async function restart(win,slot){
 if(process.platform!=='linux'||!Number.isInteger(slot)||slot<0||slot>32)throw Error('Restart requires the local Linux service')
 const confirm=await dialog.showMessageBox(win,{type:'warning',message:slot?'Restart server '+slot+'?':'Restart all idle servers?',detail:'Core will replace the selected server processes. Active matches are protected.',buttons:['Cancel','Restart'],cancelId:0,defaultId:0})
 if(!confirm.response)return 'Canceled'
 const list=(await sessions()).filter(x=>!slot||x.slot===slot)
 if(!list.length||list.some(x=>x.players||x.started))throw Error('No idle servers available for this request')
 const {stdout}=await exec('systemctl',['--user','show','fortnite-ch1-launcher','-p','ControlGroup','--value'])
 const group=stdout.trim()
 if(!group.endsWith('/fortnite-ch1-launcher.service'))throw Error('Core service unavailable')
 const ids=(await fs.readFile('/sys/fs/cgroup'+group+'/cgroup.procs','utf8')).trim().split(/\s+/)
 const targets=[]
 for(const id of ids){
  const args=(await fs.readFile('/proc/'+id+'/cmdline','utf8').catch(()=>'' )).split('\0')
  if(!args[0].endsWith('FortniteClient-Win64-Shipping.exe')||!args.includes('-nullrhi')||!args.includes('-unattended'))continue
  const match=list.find(x=>args.includes('-AUTH_LOGIN=CoreServer'+x.slot))
  if(match)targets.push([Number(id),match.slot])
 }
 if(targets.length!==list.length||new Set(targets.map(x=>x[1])).size!==list.length)throw Error('Could not verify the local server processes')
 for(const [pid] of targets)process.kill(pid,'SIGTERM')
 return 'Restart requested. Waiting for Core.'
}
async function save(kind,data){
 await updateSettings(file,async s=>{
  if(kind==='profile'){
   if(!data.name.trim()||data.name.length>64)throw Error('Enter a player name')
   s.PlayerName=data.name.trim()
   if(data.password)s.Password=data.password
  }else if(kind==='connection'){
   require('./connection.cjs').saveConnection(s.Backend,data)
  }else if(kind==='servers'){
   if(![data.stw,data.br].every(x=>Number.isInteger(x)&&x>=0&&x<=16))throw Error('Choose 0–16 instances')
   Object.assign(s.Servers,{Instances:data.stw,BattleRoyaleInstances:data.br,Enabled:!!data.hosting,SwitchIdleServers:!!data.idle})
  }else if(kind==='forget'){
   const removed=s.Builds.find(b=>String(b.Changelist)===data.id)
   if(!removed||s.Builds.length<2)throw Error('Keep at least one configured build')
   s.Builds=s.Builds.filter(b=>b!==removed)
   if(s.SelectedBuild===removed.Name)s.SelectedBuild=s.Builds[0].Name
  }else if(kind==='build'){
   await applyBuild(root,s,data)
   const all=await profiles()
   all[data.id]={Proton:data.Proton,Gamescope:data.Gamescope,Display:data.Display,Resolution:data.Resolution}
   await write(prefsFile,all)
  }else throw Error('Unknown settings')
 },{create:process.platform==='win32'})
 return 'Saved for the next Core start'
}
let launching=false
async function launch(id,protonPaths,remix){
 if(launching)throw Error('A game is already starting.')
 launching=true
 try{
  return await require('./direct.cjs').direct({root,file,id,protonPaths,remix,profile:app.getPath('userData'),opts:(await profiles())[id]||{}})
 }finally{launching=false}
}
module.exports=(win,protonPaths,transfers)=>{
 const {standalone,updates}=require('./updates.cjs')
 const pkg=app.isPackaged?require(p.join(app.getAppPath(),'package.json')):{}
 const update=updates(standalone(pkg)?pkg:null,shell)
 let installing=null
 ipcMain.handle('core',async(e,op,arg)=>{
  if(e.senderFrame!==win.webContents.mainFrame)throw Error('Unauthorized frame')
  try{
   switch(op){
    case 'update-info':case 'check-updates':case 'open-release':return await update(op)
    case 'config':return await config()
    case 'session':return await currentGame()
    case 'stop':return await require('./session.cjs').stop(local,arg)
    case 'poi-duel':return await require('./poi-duel.cjs').configure(root,local,await current(),arg)
    case 'match':{
     const port=await currentPort()
     return await require('./match.cjs').match(arg,fetch,port===5596?null:p.join(local,'PrivateBots'),port)
    }
    case 'art':return await Promise.all(require('./art.json').map(async ({s,url})=>{
     const local=await fs.access(p.join(__dirname,'local',s+'.jpg')).then(()=>true,()=>false)
     return local?null:url
    }))
    case 'graphics':return process.platform==='linux'?await require('./graphics.cjs').graphics(root,arg):null
    case 'scanner-info':return (await require('./malware.cjs').findScanner()).name
    case 'transfer-info':{
     const build=require('../catalog.json').find(b=>b.id===arg)
     if(!build)throw Error('Unknown build.')
     if(build.format==='buildpatch')return {source:'download.epicgames.com',
      cache:require('./buildpatch-install.cjs').stagingPath(root,build),install:p.join(root,'builds','CL-'+build.id)}
     return {source:new URL(build.url).hostname,cache:p.join(root,'cache','desktop'),install:p.join(root,'builds','CL-'+build.id)}
    }
    case 'import-folder':case 'forget-folder':{
     if(!releases.has(arg)||usesCore(arg))throw Error('Unknown local build.')
     let dir=null
     if(op==='import-folder'){
      const result=await dialog.showOpenDialog(win,{properties:['openDirectory'],title:'Select CL-'+arg+' · Engine and FortniteGame'})
      if(result.canceled)return false
      dir=result.filePaths[0]
     }
     await addFolder(root,arg,dir)
     return true
    }
    case 'install-chapter':{
     if(installing)throw Error('The chapter runtime is already downloading.')
     installing=new AbortController()
     const report=message=>{if(!win.isDestroyed())win.webContents.send('chapter-progress',message)}
     try{
      const radar=runtime(arg)==='radarnite'
      const {installChapter,installRadarnite}=require('./chapter-install.cjs')
      await (radar?installRadarnite:installChapter)(root,arg,report,installing.signal)
      return radar?'Radarnite ready.':'Chapter runtime ready.'
     }catch(e){if(installing.signal.aborted)throw Error('Runtime setup cancelled.');throw e}
     finally{installing=null}
    }
    case 'cancel-chapter':installing?.abort();return
    case 'link-launcher':case 'unlink-launcher':{
     if(runtime(arg)!=='archive'||process.platform==='darwin')throw Error('Unknown external build.')
     let exe=null
     if(op==='link-launcher'){
      const result=await dialog.showOpenDialog(win,{properties:['openFile'],
       title:'Select a trusted match launcher for CL-'+arg,
       filters:process.platform==='win32'?[{name:'Windows applications',extensions:['exe']}]:[]})
      if(result.canceled)return false
      exe=result.filePaths[0]
     }
     await require('./linked-launcher.cjs').linkLauncher(app.getPath('userData'),arg,exe)
     return true
    }
    case 'open-radarnite':
     await shell.openExternal('https://github.com/Radarnite/radarnite-launcher/releases')
     return true
    case 'changelog':{
     const build=releases.get(arg)
     const notes=build&&require('./changelogs.cjs').notesFor(build)
     if(!notes||new URL(notes.url).protocol!=='https:')throw Error('No changelog is available for this release.')
     await shell.openExternal(notes.url)
     return true
    }
    case 'archive-info':{
     if(!Array.isArray(arg)||arg.length>releases.size||!arg.every(id=>releases.has(id)))throw Error('Unknown build.')
     const {archiveInfo}=require('./build-archive.cjs')
     return await Promise.all(arg.map(id=>archiveInfo(root,id)))
    }
    case 'show-archive':{
     const {paths,archiveInfo}=require('./build-archive.cjs')
     if(!releases.has(arg)||!await archiveInfo(root,arg))throw Error('Backup missing. Check the Archives folder.')
     shell.showItemInFolder(paths(root,arg).file)
     return true
    }
    case 'live-cloud':case 'live-store':
     await shell.openExternal(op==='live-cloud'?'https://www.xbox.com/play/games/fortnite/BT5P2X999VH2':'https://store.epicgames.com/p/fortnite')
     return true
    case 'open-installs':case 'open-cache':case 'reveal':{
     let dir=p.join(root,'builds')
     if(op==='reveal'){
      if(!releases.has(arg))throw Error('Unknown build.')
      dir=await module.exports.buildFolder(arg)
     }else if(op==='open-cache'){
      const b=releases.get(arg)
      dir=b?.format==='buildpatch'?require('./buildpatch-install.cjs').stagingPath(root,b):p.join(root,'cache','desktop')
     }
     else await fs.mkdir(dir,{recursive:true})
     const folder=await fs.lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e})
     if(!folder?.isDirectory())throw Error(op==='open-cache'?'Download folder unavailable.':'Build folder missing.')
     const error=await shell.openPath(dir)
     if(error)throw Error(error)
     return true
    }
    case 'register':await registerInstalled(root,file,arg);return 'Build registered'
    case 'save':return await save(arg.kind,arg.data)
    case 'launch':case 'launch-remix':
     if(transfers?.busy()&&!transfers.canPause())throw Error('Wait for build maintenance to finish.')
     return await launch(arg,protonPaths,op==='launch-remix')
    case 'deaths':return await require('./deaths.cjs').replay(root,logs)
    case 'sessions':return await sessions()
    case 'sources':return Object.keys(await sources())
    case 'log':return await log(arg)
    case 'folder':return (await shell.openPath(logs))||'Opened logs folder'
    case 'copy':clipboard.writeText(String(arg));return 'Copied'
    case 'restart':return await restart(win,arg)
    case 'browse':{
     const result=await dialog.showOpenDialog(win,{properties:['openDirectory']})
     if(result.canceled)return ''
     const dir=result.filePaths[0]
     const path=process.platform==='linux'?'Z:'+dir.replaceAll('/','\\'):dir
     return path
    }
   }
  }catch(err){return {error:err.code==='ENOENT'?'Core files unavailable':err.message.slice(0,170)}}
 })
}

module.exports.registerInstalled=id=>registerInstalled(root,file,id)
module.exports.buildFolder=async id=>{
 if(!releases.has(id))return null
 if(!usesCore(id)){
  const dir=p.join(root,'builds','CL-'+id)
  return await fs.stat(dir).then(s=>s.isDirectory(),()=>false)?dir:(await imports(root))[id]||dir
 }
 const b=await current().then(s=>s.Builds.find(x=>String(x.Changelist)===id),()=>null)
 if(b?.Path&&b.Executable&&!p.win32.isAbsolute(b.Executable)&&!b.Executable.split(/[\\/]/).includes('..')){
  const dir=nativeFolder(root,b.Path)
  if(p.isAbsolute(dir)&&p.parse(dir).root!==dir&&await fs.stat(p.join(dir,...b.Executable.split(/[\\/]/))).then(s=>s.isFile(),()=>false))return dir
 }
 return p.join(root,'builds','CL-'+id)
}
