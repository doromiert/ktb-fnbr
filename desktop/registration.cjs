const fs=require('node:fs/promises')
const p=require('node:path')
const {randomBytes,randomUUID}=require('node:crypto')
const {setTimeout:wait}=require('node:timers/promises')
const catalog=require('../catalog.json')
const {usesCore}=require('./runtimes.cjs')

const executable='FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe'
const client='-epicapp=Fortnite -epicenv=Prod -epicportal -SkipPatchCheck'
const fields=['Name','Path','Executable','ClientArguments','ServerArguments','UseHttpProxy','ExtraServers']

// Match the bundled Core SettingsStore v4. The host installs managed
// components on Start(). Never derive a player name from a Windows login.
function windowsDefaults(){
 return {Version:4,SetupComplete:false,Builds:[],SelectedBuild:'',PlayerName:'',
  Backend:{Source:'Managed',UseRemote:false,Port:5595},
  Servers:{Enabled:true,Instances:0,BattleRoyaleInstances:1,SwitchIdleServers:false},
  Dlls:{Source:'Release'}}
}

// All desktop writers take the same short-lived lock. Core itself uses file
// replacement, so check the source bytes again before committing our edit.
async function updateSettings(file,edit,{retries=0,create=false}={}){
 if(create)await fs.mkdir(p.dirname(file),{recursive:true})
 const lock=file+'.ktb-lock'
 let handle
 for(let n=0;!handle;n++){
  try{handle=await fs.open(lock,'wx',0o600)}
  catch(e){
   if(e.code!=='EEXIST')throw e
   if(n>=40)throw Error('Core settings are busy. Try again after the other save finishes.')
   await wait(50)
  }
 }
 try{
  for(let n=0;;n++){
   const info=await fs.lstat(file).catch(e=>{if(!create||e.code!=='ENOENT')throw e})
   if(info&&!info.isFile())throw Error('Core settings must be a regular file.')
   const original=info?await fs.readFile(file,'utf8'):null
   let s
   try{s=info?JSON.parse(original.replace(/^\uFEFF/,'')):windowsDefaults()}
   catch{throw Error('Core settings could not be read. Repair the file before retrying.')}
   if(create&&s&&!s.SetupComplete&&(s.SetupComplete===false||Array.isArray(s.Builds))){
    const defaults=windowsDefaults()
    for(const key of ['Builds','Servers','Backend','Dlls'])s[key]??=defaults[key]
   }
   if(!Array.isArray(s?.Builds))throw Error('Finish setting up Core first.')
   if(await edit(s)===false)return
   const tmp=file+'.ktb-'+randomUUID()
   try{
    await fs.writeFile(tmp,JSON.stringify(s,null,2),{flag:'wx',mode:0o600})
    if(!info){
     // Publish a complete file exclusively, even if Core's wizard raced us.
     try{await fs.link(tmp,file);return}
     catch(e){if(e.code==='EEXIST'&&n<retries)continue;throw e}
    }
    if(await fs.readFile(file,'utf8')!==original){
     if(n<retries)continue
     throw Error('Core settings changed during the save. Reopen this panel and try again.')
    }
    await fs.rename(tmp,file)
    return
   }finally{await fs.rm(tmp,{force:true})}
  }
 }finally{await handle.close();await fs.unlink(lock)}
}

function nativeFolder(root,dir){
 return process.platform==='linux'?dir.replace(/^C:/i,p.join(root,'compat/pfx/drive_c')).replace(/^Z:/i,'').replaceAll('\\','/'):dir
}

async function applyBuild(root,s,data){
 if(!usesCore(data.id))throw Error('No compatible Core runtime for this build.')
 let b=s.Builds.find(x=>String(x.Changelist)===data.id)
 if(!b){
  b={Changelist:Number(data.id),ClientDlls:['Redirect','Client'],ServerDlls:['Redirect','Server'],CoreDefaultsAdded:false}
  s.Builds.push(b)
 }
 if(!b||!data.Name.trim()||!data.Path||!data.Executable)throw Error('Build name, folder and executable are required')
 if(!Number.isInteger(data.ExtraServers)||data.ExtraServers<0||data.ExtraServers>16)throw Error('Choose 0–16 extra servers')
 if(p.win32.isAbsolute(data.Executable)||data.Executable.split(/[\\/]/).includes('..'))throw Error('Use an executable relative to the build folder')
 const exe=p.join(nativeFolder(root,data.Path),...data.Executable.split(/[\\/]/))
 if(!await fs.stat(exe).then(f=>f.isFile(),()=>false))throw Error('Could not find that executable in the build folder')
 if(s.Builds.some(x=>x!==b&&x.Name.toLowerCase()===data.Name.toLowerCase()))throw Error('Build name already in use')
 if(b.Name&&s.SelectedBuild===b.Name)s.SelectedBuild=data.Name
 for(const k of fields)b[k]=data[k]
 b.ExecutablePath=p.win32.join(b.Path,b.Executable)
}

async function registerInstalled(root,file,id,platform=process.platform){
 const item=catalog.find(b=>b.id===id)
 if(!item)throw Error('Unknown catalog build.')
 if(!usesCore(id))throw Error('No compatible Core runtime for this build.')
 const basename='CL-'+id,folder=p.join(root,'builds',basename)
 const marker=p.join(folder,'.chapter1-managed')
 const actual=await fs.realpath(folder)
 if(actual!==p.join(await fs.realpath(root),'builds',basename)||
    !(await fs.lstat(marker)).isFile()||(await fs.readFile(marker,'utf8')).trim()!==id)
  throw Error('Could not verify the installed folder.')
 const exe=p.join(folder,...executable.split('\\'))
 if(await fs.realpath(exe)!==p.join(actual,...executable.split('\\')))throw Error('The installed executable is linked elsewhere.')
 let location=folder
 if(platform==='linux'){
  location='Z:'+folder.replaceAll('/','\\')
  for(const prefix of ['C:\\Chapter1','C:\\users\\steamuser\\Desktop']){
   const candidate=p.win32.join(prefix,basename)
   if(await fs.realpath(nativeFolder(root,candidate)).catch(()=>null)===actual){location=candidate;break}
  }
 }
 await updateSettings(file,async s=>{
  const setup=platform==='win32'&&!s.SetupComplete
  if(setup){
   if(!s.PlayerName?.trim()){
    s.PlayerName='KTB'+randomBytes(4).toString('hex')
    if(!s.Password&&!s.Backend.UseRemote)s.Password=randomBytes(18).toString('hex')
   }
   s.SetupComplete=true
  }
  const found=s.Builds.find(x=>String(x.Changelist)===id)
  if(found){
   const existing=found.Path&&await fs.realpath(nativeFolder(root,found.Path)).catch(()=>null)
   if(existing!==actual)throw Error('This version already has another folder in Core. Check its path in Manage.')
   if(!found.Executable||!await fs.stat(p.join(existing,...found.Executable.split(/[\\/]/))).then(f=>f.isFile(),()=>false))
    throw Error('The saved executable is missing. Check it in Manage.')
   if(setup&&!s.SelectedBuild)s.SelectedBuild=found.Name
   return setup
  }
  await applyBuild(root,s,{id,Name:'Fortnite '+item.v+' (CL-'+id+')',Path:location,Executable:executable,
   ClientArguments:client+' -NoSplash -NoLoadingScreen -enablehighdpi',
   ServerArguments:client+' -nullrhi -nosplash -nosound -McpRegion=NA',
   UseHttpProxy:true,ExtraServers:0})
  if(!s.SelectedBuild)s.SelectedBuild=s.Builds.at(-1).Name
 },{retries:2,create:platform==='win32'})
}
module.exports={windowsDefaults,fields,nativeFolder,applyBuild,registerInstalled,updateSettings}
