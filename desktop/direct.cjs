const fs=require('node:fs/promises')
const p=require('node:path')
const {promisify}=require('node:util')
const {execFile,spawn}=require('node:child_process')
const {nativeFolder,registerInstalled,updateSettings}=require('./registration.cjs')
const {seedBackend}=require('./backend-defaults.cjs')
const {runtime,releases,bundle,chapterReady,radarnite,radarBuild,linkRadarBuild,imports,client}=require('./runtimes.cjs')
const {linkedLauncher}=require('./linked-launcher.cjs')
const execute=promisify(execFile)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const unit='fortnite-ch1-launcher'
const hostFile=p.join(__dirname,'local','host','KtbHost.exe')
// Resolve once per Play so a preview update cannot mix files from two builds.
async function remixHost(folder){
 if(!p.isAbsolute(folder))throw Error('KTB_REMIX_RUNTIME must be an absolute directory.')
 const dir=await fs.realpath(folder).catch(()=>{throw Error('The selected KTB Remix runtime is unavailable.')})
 for(const name of ['KtbHost.exe','KtbRemix.dll','bots/Core.dll']){
  const file=await fs.lstat(p.join(dir,name)).catch(()=>null)
  if(!file?.isFile()||!file.size)throw Error('The selected KTB Remix runtime is missing '+name+'.')
 }
 return p.join(dir,'KtbHost.exe')
}
async function bundledRemix(host){
 try{
  const file=await fs.lstat(p.join(p.dirname(host),'KtbRemix.dll'))
  return file.isFile()&&file.size>0
 }catch(e){
  if(e.code==='ENOENT')return false
  throw e
 }
}
async function isRunning(exec,service){
 const result=await exec('systemctl',['--user','show',service,'-p','ActiveState','--value'],{timeout:3000})
 return !['inactive','failed'].includes(result.stdout.trim())
}
async function hostRunning(platform=process.platform,exec=execute){
 if(platform==='linux')return isRunning(exec,unit)
 if(platform!=='win32')return false
 const {stdout}=await exec('tasklist.exe',['/FO','CSV','/NH','/FI','IMAGENAME eq KtbHost.exe'],{windowsHide:true,timeout:3000})
 return /^"KtbHost\.exe"/im.test(stdout)
}
function linuxArgs(root,host,id,opts,paths,remix=false){
 const automatic=!opts.Proton||opts.Proton==='Automatic'
 const tool=automatic?(paths.get('Proton 11.0')||paths.get('Proton - Experimental')||paths.values().next().value):paths.get(opts.Proton)
 if(!tool)throw Error('Choose an installed Proton version in Manage')
 const env={KTB_HOME:root,KTB_PROTON:tool.proton,STEAM_COMPAT_CLIENT_INSTALL_PATH:tool.root,KTB_SCOPE:opts.Gamescope===false?'0':'1',KTB_DISPLAY:opts.Display||'Fullscreen',KTB_HOST:host,KTB_BUILD:id}
 const height={'1080p':1080,'1440p':1440,'4K':2160}[opts.Resolution]
 env.KTB_REMIX=remix?'1':'0'
 if(opts.Gamescope!==false&&Number.isInteger(height))env.KTB_OUTPUT=height
 return ['--user','--unit='+unit,'--collect','--working-directory='+root,...Object.entries(env).map(([k,v])=>'--setenv='+k+'='+v),p.join(__dirname,'start-linux')]
}
async function backendReady(port=5595){
 try{
  return (await fetch('http://127.0.0.1:'+port+'/core/api/status',{redirect:'error',signal:AbortSignal.timeout(900)})).ok
 }catch{return false}
}
// A newer backend cannot safely share writable accounts with a running
// Chapter 1 service. Give it its own endpoint, data and service lifetime.
async function ensureChapterBackend(root,exec,ready,desktop){
 const service='ktb-chapter-backend',port=5596
 const active=await isRunning(exec,service)
 if(await ready(port)){
  if(active)return
  throw Error('Port 5596 is occupied by a different service.')
 }
 if(!active){
  const base=p.join(bundle(root),'backend'),data=p.join(root,'chapter-data')
  const node=p.join(root,'runtime/bin/node')
  const binary=await fs.access(node,fs.constants.X_OK).then(()=>node,()=>'node')
  await seedBackend(data,false,true)
  await exec('systemd-run',['--user','--unit='+service,'--collect','--working-directory='+base,
   binary,'--require',p.join(desktop,'backend-requeue.cjs'),'src/main.js','--data',data,
   '--port',String(port),'--listen','127.0.0.1','--qos-ping-port','0','--vivox-sip-port','0'])
 }
 for(let i=0;i<45;i++){if(await ready(port))return;await sleep(450)}
 throw Error('Chapter backend did not become ready on port 5596. Check ktb-chapter-backend.')
}
async function ensureBackend(root,settings,exec,ready,desktop){
 if(settings.UseRemote||settings.Source!=='External'||Number(settings.Port)!==5595||await ready())return
 if(!await isRunning(exec,'fortnite-ch1-backend')){
  const base=p.join(root,'Core-Backend')
  await fs.access(p.join(base,'src/main.js')).catch(()=>{throw Error('Start your external Core backend or install it in KTB_HOME/Core-Backend.')})
  const node=p.join(root,'runtime/bin/node')
  const runtime=await fs.access(node,fs.constants.X_OK).then(()=>node,()=>'node')
  await seedBackend(p.join(root,'data'))
  // This service can outlive the launcher and host several successive builds.
  await exec('systemd-run',['--user','--unit=fortnite-ch1-backend','--collect','--working-directory='+base,
   runtime,'--require',p.join(desktop,'backend-requeue.cjs'),'src/main.js','--data',p.join(root,'data')])
 }
 for(let i=0;i<45;i++){if(await ready())return;await sleep(450)}
 throw Error('The local backend did not become ready. Check Backend in Logs.')
}
function windowless(host,...args){
 return startProcess(host,args,{windowsHide:true})
}
function startProcess(host,args,options){
 return new Promise((resolve,reject)=>{
  const child=spawn(host,args,{...options,detached:true,stdio:'ignore',shell:false})
  child.once('error',reject)
  child.once('spawn',()=>{child.unref();resolve()})
 })
}
async function externalGame(root,id){
 const managed=p.join(root,'builds','CL-'+id)
 const valid=async dir=>dir&&(await fs.stat(p.join(dir,'Engine')).catch(()=>null))?.isDirectory()&&
  await fs.stat(p.join(dir,...client)).then(s=>s.isFile()&&s.size>0,()=>false)
 if(await valid(managed))return fs.realpath(managed)
 const local=(await imports(root))[id]
 if(await valid(local))return fs.realpath(local)
 throw Error('Game folder unavailable. Check CL-'+id+' in Manage.')
}
async function direct({root,file,id,profile,opts={},protonPaths,remix=false,host=hostFile,platform=process.platform,exec=execute,run=windowless,ready=backendReady,start=startProcess}){
 if(!['linux','win32'].includes(platform))throw Error('Playing requires Windows or Linux with Proton.')
 if(typeof id!=='string'||!/^\d+$/.test(id))throw Error('Invalid build')
 if(remix&&id!=='4019403')throw Error('KTB Remix requires Season 3 v3.6 (CL-4019403).')
 const provider=runtime(id)
 const linked=provider==='archive'&&await linkedLauncher(profile,id,platform,true)
 if(!provider||(provider==='archive'&&!linked))throw Error('No compatible match runtime for this build.')
 const chapter=provider==='core'
 if(platform==='linux'){
  if(await isRunning(exec,unit))throw Error('Core is already running. Close it before switching builds.')
 }else{
  const {stdout}=await exec('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true,timeout:5000})
  if(/^"(?:CoreLauncher|KtbHost|RadarniteLauncher|FortniteClient-Win64-Shipping)\.exe"/im.test(stdout))throw Error('Close the running game and Core before switching builds.')
 }
 if(linked){
  const game=await externalGame(root,id)
  const env={KTB_BUILD:id,KTB_VERSION:releases.get(id).v,KTB_GAME_DIR:linked.proton?'Z:'+game.replaceAll('/','\\'):game}
  if(platform==='win32'){
   await start(linked.path,[],{cwd:p.dirname(linked.path),env:{...process.env,...env}})
  }else if(linked.proton){
   const args=linuxArgs(root,linked.path,id,opts,await protonPaths())
   if(process.env.APPIMAGE)args[args.length-1]=(await persistentHost(root)).script
   args.splice(-1,0,'--setenv=KTB_RUNTIME=linked','--setenv=KTB_VERSION='+env.KTB_VERSION,'--setenv=KTB_GAME_DIR='+env.KTB_GAME_DIR)
   await exec('systemd-run',args)
  }else{
   await exec('systemd-run',['--user','--unit='+unit,'--collect','--expand-environment=no',
    '--working-directory='+p.dirname(linked.path),...Object.entries(env).map(([k,v])=>'--setenv='+k+'='+v),'--',linked.path])
  }
  return 'Opening '+linked.name+' for v'+env.KTB_VERSION
 }
 if(provider==='radarnite'){
  const radar=await radarnite(root,platform),b=releases.get(id)
  let dir=p.join(root,'builds','CL-'+id)
  if(!await radarBuild(radar,dir,b))dir=(await imports(root))[id]
  if(!dir||!await radarBuild(radar,dir,b))
   throw Error('Set Radarnite’s builds folder to the parent of CL-'+id+' and install its Windows launcher first.')
  if(b.v==='17.50'&&radar.botsAI)throw Error('Radarnite reports a 17.50 server crash with Bots AI. Turn off that option in Radarnite before playing.')
  if(radar.managed)await linkRadarBuild(radar,dir,b)
  if(platform==='win32')await run(radar.exe,'--play','CL-'+id)
  else{
   const args=linuxArgs(root,radar.exe,id,opts,await protonPaths())
   if(process.env.APPIMAGE)args[args.length-1]=(await persistentHost(root)).script
   args.splice(-1,0,'--setenv=KTB_RUNTIME=radarnite')
   await exec('systemd-run',args)
  }
  return 'Opening v'+b.v+' in Radarnite'
 }
 if(chapter){
  if(!await chapterReady(root,platform,id))throw Error('Install the KTB chapter runtime in runtimes/core-chapters first.')
  host=p.join(bundle(root),'KtbHost.exe')
 }
 const preview=platform==='linux'&&remix&&process.env.KTB_REMIX_RUNTIME
 if(preview)host=await remixHost(preview)
 await fs.access(host).catch(()=>{throw Error('KtbHost.exe is missing. Build the session host or install the complete KTB package.')})
 if(remix&&!await bundledRemix(host))throw Error('This KTB package is missing the Remix client. Install a complete KTB release.')
 if(platform==='win32'){
  // Repair pre-1.9 downloads on Play, before reading Core's settings.
  const marker=p.join(root,'builds','CL-'+id,'.chapter1-managed')
  if(await fs.lstat(marker).catch(e=>{if(e.code!=='ENOENT')throw e}))
   await registerInstalled(root,file,id,platform)
 }
 const readSettings=async()=>JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''))
 const matches=b=>String(b.Changelist)===id
 const settings=await readSettings()
 if(!settings.SetupComplete)throw Error('Complete the initial Core setup before playing.')
 let build=settings.Builds.find(matches)
 // Extraction may have completed before registration was interrupted. Only
 // recover an absent entry. Existing custom folders remain authoritative.
 if((remix||chapter)&&!build){
  try{await registerInstalled(root,file,id,platform)}
  catch(e){
   if(['ENOENT','ENOTDIR'].includes(e.code))throw Error('Could not verify the installed '+(remix?'Season 3 v3.6':'chapter')+' folder. Check the build in Manage.')
   throw e
  }
  build=(await readSettings()).Builds.find(matches)
 }
 if(!build)throw Error('Register this build in Manage first')
 if(!build.Executable||p.win32.isAbsolute(build.Executable)||build.Executable.split(/[\\/]/).includes('..'))throw Error('Check the relative executable in Manage')
 const exe=p.join(nativeFolder(root,build.Path),...build.Executable.split(/[\\/]/))
 if(!await fs.stat(exe).then(x=>x.isFile(),()=>false))throw Error('Game executable missing. Check the build folder in Manage.')
 let args
 if(platform==='linux'){
  const session=process.env.APPIMAGE?await persistentHost(root):{host}
  args=linuxArgs(root,chapter||preview?host:session.host,id,opts,await protonPaths(),remix)
  if(session.script)args[args.length-1]=session.script
  const desktop=session.script?p.dirname(session.script):__dirname
  if(chapter&&!settings.Backend.UseRemote){
   args.splice(-1,0,'--setenv=KTB_CHAPTER_BACKEND=1')
   await ensureChapterBackend(root,exec,ready,desktop)
  }else await ensureBackend(root,settings.Backend,exec,ready,desktop)
 }
 await updateSettings(file,latest=>{
  if(JSON.stringify(latest.Builds.find(matches))!==JSON.stringify(build)||JSON.stringify(latest.Backend)!==JSON.stringify(settings.Backend))throw Error('Settings changed. Review them before starting.')
  if(remix||chapter)return false // Session-specific providers select their build in memory.
  latest.SelectedBuild=build.Name
 })
 // Mirror LauncherHost.TargetFor for the local backends KtbHost starts.
 const backend=settings.Backend
 if(chapter&&platform==='win32'&&!backend.UseRemote)await seedBackend(p.join(root,'chapter-data'),true,true)
 if(!chapter&&!backend.UseRemote && (backend.Source==='Managed'||backend.Source==='Folder'||backend.Source==null)){
  let data=p.join(p.dirname(file),'Backend','data')
  if(backend.DataFolder)data=nativeFolder(root,backend.DataFolder)
  else if(backend.Source==='Folder')data=p.join(nativeFolder(root,backend.Folder||''),'data')
  // Leave relative paths to the host, whose working directory can differ.
  const managed=platform==='win32'&&backend.Source!=='Folder'&&!backend.DataFolder&&
   (!backend.Repository||backend.Repository.toLowerCase()==='pongoodev/core-backend')
  if(p.isAbsolute(data))await seedBackend(data,managed)
 }
 if(platform==='linux')await exec('systemd-run',args)
 else if(remix)await run(host,id,'--remix')
 else await run(host,id)
 return 'Starting '+(remix?'KTB Remix · ':'')+build.Name
}
module.exports={direct,linuxArgs,ensureBackend,ensureChapterBackend,hostRunning}

// A packaged AppImage unmounts on close. Copy its session files into a
// versioned runtime directory before the app hands the process to systemd.
async function persistentHost(root,desktop=__dirname){
 const {createHash,randomUUID}=require('node:crypto')
 const files=['local/host/KtbHost.exe','local/host/LICENSE','start-linux','../launch-in-steam','backend-requeue.cjs','backend-duel.cjs']
 if(await bundledRemix(p.join(desktop,files[0])))files.push('local/host/KtbRemix.dll')
 const bots='local/host/bots'
 const hasServer=await fs.stat(p.join(desktop,bots,'Core.dll')).then(s=>s.isFile(),e=>{if(e.code!=='ENOENT')throw e;return false})
 if(hasServer)for(const name of ['Core.dll','LICENSE','MinHook.txt','Memcury.txt'])files.push(bots+'/'+name)
 const hash=createHash('sha256')
 for(const rel of files){
  for await(const part of require('node:fs').createReadStream(p.join(desktop,rel)))hash.update(part)
 }
 const dir=p.join(root,'cache','ktb-session',hash.digest('hex'))
 const dest=p.join(dir,'desktop')
 const tmp=dir+'.'+randomUUID()
 await fs.mkdir(p.join(tmp,'desktop',hasServer?bots:'local/host'),{recursive:true})
 try{
  for(const name of files)await fs.copyFile(p.join(desktop,name),p.join(tmp,'desktop',name))
  await fs.chmod(p.join(tmp,'desktop/start-linux'),0o755)
  try{await fs.rename(tmp,dir)}catch(err){if(!['EEXIST','ENOTEMPTY'].includes(err.code))throw err}
 }finally{await fs.rm(tmp,{recursive:true,force:true})}
 return {host:p.join(dest,'local/host/KtbHost.exe'),script:p.join(dest,'start-linux')}
}
module.exports.persistentHost=persistentHost
