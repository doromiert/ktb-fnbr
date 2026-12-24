const fs=require('node:fs/promises')
const p=require('node:path')
const {promisify}=require('node:util')
const {execFile,spawn}=require('node:child_process')
const {nativeFolder,updateSettings,registerInstalled}=require('./registration.cjs')
const {seedBackend}=require('./backend-defaults.cjs')
const execute=promisify(execFile)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const unit='fortnite-ch1-launcher'
const hostFile=p.join(__dirname,'local','host','KtbHost.exe')
async function isRunning(exec,service){
 const result=await exec('systemctl',['--user','show',service,'-p','ActiveState','--value'],{timeout:3000})
 return !['inactive','failed'].includes(result.stdout.trim())
}
function linuxArgs(root,host,id,opts,paths){
 const automatic=!opts.Proton||opts.Proton==='Automatic'
 const tool=automatic?(paths.get('Proton 11.0')||paths.get('Proton - Experimental')||paths.values().next().value):paths.get(opts.Proton)
 if(!tool)throw Error('Choose an installed Proton version in Manage')
 const env={KTB_HOME:root,KTB_PROTON:tool.proton,STEAM_COMPAT_CLIENT_INSTALL_PATH:tool.root,KTB_SCOPE:opts.Gamescope===false?'0':'1',KTB_DISPLAY:opts.Display||'Fullscreen',KTB_HOST:host,KTB_BUILD:id}
 const height={'1080p':1080,'1440p':1440,'4K':2160}[opts.Resolution]
 if(opts.Gamescope!==false&&Number.isInteger(height))env.KTB_OUTPUT=height
 return ['--user','--unit='+unit,'--collect','--working-directory='+root,...Object.entries(env).map(([k,v])=>'--setenv='+k+'='+v),p.join(__dirname,'start-linux')]
}
async function backendReady(){
 try{
  return (await fetch('http://127.0.0.1:5595/core/api/status',{redirect:'error',signal:AbortSignal.timeout(900)})).ok
 }catch{return false}
}
async function ensureBackend(root,settings,exec,ready){
 if(settings.UseRemote||settings.Source!=='External'||Number(settings.Port)!==5595||await ready())return
 if(!await isRunning(exec,'fortnite-ch1-backend')){
  const base=p.join(root,'Core-Backend')
  await fs.access(p.join(base,'src/main.js')).catch(()=>{throw Error('Start your external Core backend or install it in KTB_HOME/Core-Backend.')})
  const node=p.join(root,'runtime/bin/node')
  const runtime=await fs.access(node,fs.constants.X_OK).then(()=>node,()=>'node')
  await seedBackend(p.join(root,'data'))
  await exec('systemd-run',['--user','--unit=fortnite-ch1-backend','--collect','--working-directory='+base,runtime,'src/main.js','--data',p.join(root,'data')])
 }
 for(let i=0;i<45;i++){if(await ready())return;await sleep(450)}
 throw Error('The local backend did not become ready. Check Backend in Logs.')
}
function windowless(host,id){
 return new Promise((resolve,reject)=>{
  const child=spawn(host,[id],{windowsHide:true,detached:true,stdio:'ignore'})
  child.once('error',reject)
  child.once('spawn',()=>{child.unref();resolve()})
 })
}
async function direct({root,file,id,opts,protonPaths,host=hostFile,platform=process.platform,exec=execute,run=windowless,ready=backendReady}){
 if(!['linux','win32'].includes(platform))throw Error('Playing requires Windows or Linux with Proton.')
 if(typeof id!=='string'||!/^\d+$/.test(id))throw Error('Invalid build')
 await fs.access(host).catch(()=>{throw Error('KtbHost.exe is missing. Build the session host or install the complete KTB package.')})
 if(platform==='win32'){
  const {stdout}=await exec('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true,timeout:5000})
  if(/^"(?:CoreLauncher|KtbHost|FortniteClient-Win64-Shipping)\.exe"/im.test(stdout))throw Error('Close the running game and Core before switching builds.')
  // Repair pre-1.9 downloads on Play, before reading Core's settings.
  const marker=p.join(root,'builds','CL-'+id,'.chapter1-managed')
  if(await fs.lstat(marker).catch(e=>{if(e.code!=='ENOENT')throw e}))
   await registerInstalled(root,file,id,platform)
 }
 const settings=JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''))
 const build=settings.Builds.find(b=>String(b.Changelist)===id)
 if(!settings.SetupComplete)throw Error('Complete the initial Core setup before playing.')
 if(!build)throw Error('Register this build in Manage first')
 if(!build.Executable||p.win32.isAbsolute(build.Executable)||build.Executable.split(/[\\/]/).includes('..'))throw Error('Check the relative executable in Manage')
 const exe=p.join(nativeFolder(root,build.Path),...build.Executable.split(/[\\/]/))
 if(!await fs.stat(exe).then(x=>x.isFile(),()=>false))throw Error('Game executable missing. Check the build folder in Manage.')
 let args
 if(platform==='linux'){
  if(await isRunning(exec,unit))throw Error('Core is already running. Close it before switching builds.')
  const session=process.env.APPIMAGE?await persistentHost(root):{host}
  args=linuxArgs(root,session.host,id,opts,await protonPaths())
  if(session.script)args[args.length-1]=session.script
  await ensureBackend(root,settings.Backend,exec,ready)
 }
 await updateSettings(file,latest=>{
  if(JSON.stringify(latest.Builds.find(x=>String(x.Changelist)===id))!==JSON.stringify(build)||JSON.stringify(latest.Backend)!==JSON.stringify(settings.Backend))throw Error('Settings changed. Review them before starting.')
  latest.SelectedBuild=build.Name
 })
 // Mirror LauncherHost.TargetFor for the local backends KtbHost starts.
 const backend=settings.Backend
 if(!backend.UseRemote && (backend.Source==='Managed'||backend.Source==='Folder'||backend.Source==null)){
  let data=p.join(p.dirname(file),'Backend','data')
  if(backend.DataFolder)data=nativeFolder(root,backend.DataFolder)
  else if(backend.Source==='Folder')data=p.join(nativeFolder(root,backend.Folder||''),'data')
  // Leave relative paths to the host, whose working directory can differ.
  const managed=platform==='win32'&&backend.Source!=='Folder'&&!backend.DataFolder&&
   (!backend.Repository||backend.Repository.toLowerCase()==='pongoodev/core-backend')
  if(p.isAbsolute(data))await seedBackend(data,managed)
 }
 if(platform==='linux')await exec('systemd-run',args)
 else await run(host,id)
 return 'Starting '+build.Name
}
module.exports={direct,linuxArgs,ensureBackend}

// A packaged AppImage unmounts on close. Copy its session files into a
// versioned runtime directory before the app hands the process to systemd.
async function persistentHost(root,desktop=__dirname){
 const {createHash,randomUUID}=require('node:crypto')
 const files=['local/host/KtbHost.exe','local/host/LICENSE','start-linux','../launch-in-steam']
 const hash=createHash('sha256')
 for(const rel of files){
  for await(const part of require('node:fs').createReadStream(p.join(desktop,rel)))hash.update(part)
 }
 const dir=p.join(root,'cache','ktb-session',hash.digest('hex'))
 const dest=p.join(dir,'desktop')
 const tmp=dir+'.'+randomUUID()
 await fs.mkdir(p.join(tmp,'desktop/local/host'),{recursive:true})
 try{
  for(const name of files)await fs.copyFile(p.join(desktop,name),p.join(tmp,'desktop',name))
  await fs.chmod(p.join(tmp,'desktop/start-linux'),0o755)
  try{await fs.rename(tmp,dir)}catch(err){if(!['EEXIST','ENOTEMPTY'].includes(err.code))throw err}
 }finally{await fs.rm(tmp,{recursive:true,force:true})}
 return {host:p.join(dest,'local/host/KtbHost.exe'),script:p.join(dest,'start-linux')}
}
module.exports.persistentHost=persistentHost
