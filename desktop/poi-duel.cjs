// SPDX-License-Identifier: GPL-3.0-only
// The backend can outlive the launcher. The LTM slot is shared by the lobby,
// so its preference follows the backend, including when a guest is leading.
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {nativeFolder}=require('./registration.cjs')

function dataDirectory(root,local,backend){
 // Mirror LauncherHost.TargetFor and direct.cjs's local Linux service.
 if(backend.Source==='External')
  return process.platform==='linux'&&Number(backend.Port)===5595?path.join(root,'data'):null
 if(backend.DataFolder)return nativeFolder(root,backend.DataFolder)
 if(backend.Source==='Folder')return backend.Folder?path.join(nativeFolder(root,backend.Folder),'data'):null
 if(backend.Source==null||backend.Source==='Managed')return path.join(local,'Backend','data')
 return null
}

async function support(port){
 if(!Number.isInteger(port)||port<1||port>65535)return 'unavailable'
 try{
  const res=await fetch('http://127.0.0.1:'+port+'/core/api/status',
   {redirect:'error',signal:AbortSignal.timeout(1500)})
  const status=res.ok?await res.json():null
  if(status?.ktbPoiDuelPlaylist!==45||!status.ktbPoiDuelQueue||!Number.isInteger(status.ktbPoiDuelBotServers))return 'outdated'
  if(!status.ktbPoiDuelServers)return 'waiting'
  return status.ktbPoiDuelBotServers>0?'ready':'pvpOnly'
 }catch(e){return e.cause?.code==='ECONNREFUSED'?'offline':'unavailable'}
}

async function configure(root,local,settings,change){
 const backend=settings.Backend||{}
 if(backend.UseRemote){
  if(change!=null)throw Error('Only the host can change POI Duel.')
  return {remote:true}
 }
 const dir=dataDirectory(root,local,backend)
 if(!dir||!path.isAbsolute(dir))throw Error('POI Duel requires a local KTB backend with a known data folder.')
 const file=path.join(dir,'ktb-poi-duel.json')
 const read=()=>fs.readFile(file,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return ''})
 const [original,backendState]=await Promise.all([read(),support(Number(backend.Port??5595))])
 const saved=original?JSON.parse(original):null
 // An explicit opt-out from the old Duos toggle still wins. A fresh backend
 // needs no setup or file write for Duel to appear when a host registers.
 const enabled=!original||(saved?.enabled===true&&String(saved.build)==='4019403')
 const canHost=!!settings.Servers?.Enabled&&Number(settings.Servers.BattleRoyaleInstances)>0
 const result={enabled,backendState,canHost}
 if(change==null)return result
 if(typeof change.enabled!=='boolean'||change.original!==enabled)
  throw Error('Mode settings changed. Reload before saving.')
 if(change.enabled===enabled)return result
 if(change.enabled){
  if(!canHost)throw Error('Enable hosting and at least one Battle Royale server in Servers first.')
  if(backendState==='outdated')throw Error('The active backend needs an update. Restart it with the latest KTB before enabling POI Duel.')
  if(backendState==='unavailable')throw Error('The local matchmaking service did not respond. Try again.')
 }
 await fs.mkdir(dir,{recursive:true})
 const tmp=file+'.'+randomUUID()
 try{
  await fs.writeFile(tmp,JSON.stringify({enabled:change.enabled,build:'4019403'})+'\n',{flag:'wx',mode:0o600})
  if(await read()!==original)throw Error('Mode settings changed. Reload before saving.')
  await fs.rename(tmp,file)
 }finally{await fs.rm(tmp,{force:true})}
 return {...result,enabled:change.enabled}
}
module.exports={configure}
