// A launcher selected in the native file chooser belongs to one exact build.
// Trust records live in the Electron profile, outside the imported game tree.
const fs=require('node:fs/promises')
const {createReadStream}=require('node:fs')
const {createHash,randomUUID}=require('node:crypto')
const p=require('node:path')

function record(profile,id){
 if(typeof id!=='string'||!/^\d+$/.test(id))throw Error('Invalid launcher build.')
 return p.join(profile,'launchers','CL-'+id+'.json')
}
async function digest(file){
 const hash=createHash('sha256')
 for await(const part of createReadStream(file))hash.update(part)
 return hash.digest('hex')
}
async function executable(file,platform){
 if(typeof file!=='string'||!p.isAbsolute(file)||/[\r\n\0]/.test(file))return false
 if(!['linux','win32'].includes(platform)||/^Fortnite(Client|Launcher)/i.test(p.basename(file)))return false
 const stat=await fs.stat(file).catch(()=>null)
 if(!stat?.isFile()||!stat.size)return false
 if(/\.exe$/i.test(file))return true
 return platform==='linux'&&await fs.access(file,fs.constants.X_OK).then(()=>true,()=>false)
}
async function linkLauncher(profile,id,selected,platform=process.platform){
 const file=record(profile,id)
 if(selected===null){await fs.rm(file,{force:true});return}
 const path=await fs.realpath(selected)
 if(!await executable(path,platform))throw Error('Choose a match launcher executable, not the game client.')
 const data={id,path,platform,sha256:await digest(path)}
 await fs.mkdir(p.dirname(file),{recursive:true,mode:0o700})
 const tmp=file+'.'+randomUUID()
 try{
  await fs.writeFile(tmp,JSON.stringify(data)+'\n',{mode:0o600,flag:'wx'})
  await fs.rename(tmp,file)
 }finally{await fs.rm(tmp,{force:true})}
}
async function linkedLauncher(profile,id,platform=process.platform,verify=false){
 if(!profile)return null
 const data=await fs.readFile(record(profile,id),'utf8').then(JSON.parse).catch(()=>null)
 if(!data||data.id!==id||data.platform!==platform||typeof data.path!=='string'||!/^[\da-f]{64}$/.test(data.sha256))return null
 const ready=await executable(data.path,platform)
 if(verify&&(!ready||await digest(data.path)!==data.sha256))
  throw Error('The linked launcher moved or changed. Select it again in Build details.')
 return {path:data.path,name:p.basename(data.path),ready,proton:platform==='linux'&&/\.exe$/i.test(data.path)}
}
module.exports={linkLauncher,linkedLauncher}
