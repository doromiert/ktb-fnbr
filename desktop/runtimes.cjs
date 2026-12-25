const fs=require('node:fs/promises')
const p=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {createReadStream}=require('node:fs')
const catalog=require('../catalog.json')
const {ktbLocalBuilds}=require('./chapters.js')

// Keep the runtime decision in the main process. Versions with the same
// marketing label can have different client protocols and support.
const releases=new Map([...catalog,...ktbLocalBuilds].map(b=>[b.id,b]))
const client=['FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe']
function runtime(id){
 const b=releases.get(id)
 if(!b)return null
 if(b.s<=10)return 'classic'
 if(b.runtime==='core')return 'core'
 // The external launcher's match server is version-based. A local hotfix
 // should be eligible just like its downloadable counterpart. Core stays
 // opt-in by exact changelist, including for dual releases of one version.
 if(b.s>=11&&b.s<=19)return 'radarnite'
 return 'archive'
}
const usesCore=id=>['classic','core'].includes(runtime(id))
const fileExists=async file=>fs.stat(file).then(s=>s.isFile()&&s.size>0,()=>false)
const bundle=root=>p.join(root,'runtimes','core-chapters')
const chapterFiles=['KtbHost.exe','Core.dll','CoreClient.dll','CoreRedirect.dll']
async function chapterManifest(root,platform){
 const folder=bundle(root)
 const files=[...chapterFiles,'backend/src/main.js','backend/node_modules/express/package.json']
 if(!['linux','win32'].includes(platform))return null
 const m=await fs.readFile(p.join(folder,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
 if(m?.version!==1||!Array.isArray(m.builds)||!chapterFiles.every(f=>/^[\da-f]{64}$/.test(m.sha256?.[f])))return null
 return (await Promise.all(files.map(f=>fileExists(p.join(folder,f))))).every(Boolean)?m:null
}
async function chapterReady(root,platform=process.platform,id){
 const m=await chapterManifest(root,platform)
 if(!m||id&&!m.builds.includes(id))return false
 if(!id)return true
 // Hash only on Play, outside the renderer. Do not mix the stock Chapter 1
 // client with a chapter server or accept a half-updated host.
 for(const name of chapterFiles){
  const hash=createHash('sha256')
  for await(const part of createReadStream(p.join(bundle(root),name)))hash.update(part)
  if(hash.digest('hex')!==m.sha256[name])throw Error(name+' differs from the KTB chapter runtime. Restore the matching bundle.')
 }
 return true
}

function radarnitePath(root,platform=process.platform){
 const local=platform==='linux'?p.join(root,'compat','pfx','drive_c','users','steamuser','AppData','Local'):process.env.LOCALAPPDATA
 return local?p.join(local,'Programs','Radarnite Launcher','RadarniteLauncher.exe'):null
}
async function radarnite(root,platform=process.platform,exe=radarnitePath(root,platform)){
 if(!exe||!await fileExists(exe))return null
 let config
 try{config=JSON.parse((await fs.readFile(p.join(p.dirname(exe),'config.json'),'utf8')).replace(/^\uFEFF/,''))}
 catch(e){if(e.code!=='ENOENT')return null}
 let folder=config?.buildsFolder||p.dirname(p.dirname(exe))
 if(typeof folder!=='string')return null
 if(platform==='linux')folder=folder.replace(/^C:/i,p.join(root,'compat/pfx/drive_c')).replace(/^Z:/i,'').replaceAll('\\','/')
 if(!p.isAbsolute(folder))return null
 const real=await fs.realpath(folder).catch(()=>null)
 return real?{exe,folder:real,botsAI:config?.botsAI===true}:null
}
async function radarBuild(provider,dir,b){
 if(!provider||runtime(b.id)!=='radarnite')return false
 const actual=await fs.realpath(dir).catch(()=>null)
 // --play chooses the name immediately below buildsFolder. Never let a
 // duplicate version or an unrelated directory win the launcher's lookup.
 return !!actual&&p.dirname(actual)===provider.folder&&p.basename(actual)==='CL-'+b.id&&
  await fileExists(p.join(actual,...client))
}

// Imports outside Core are references only. Never assign ownership, move a
// user's game folder or add unsupported changelists to Core's server list.
const importsPath=root=>p.join(root,'local-builds.json')
async function imports(root){
 const obj=await fs.readFile(importsPath(root),'utf8').then(JSON.parse,e=>{if(e.code==='ENOENT')return {};throw e})
 if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('Check local-builds.json in your KTB folder.')
 return Object.fromEntries(Object.entries(obj).filter(([id,path])=>releases.has(id)&&!usesCore(id)&&typeof path==='string'&&p.isAbsolute(path)))
}
async function addFolder(root,id,dir){
 if(!releases.has(id)||usesCore(id))throw Error('Unknown local build.')
 const all=await imports(root)
 if(dir!==null){
  const actual=await fs.realpath(dir)
  if(!(await fs.stat(p.join(actual,'Engine')).catch(()=>null))?.isDirectory()||!await fileExists(p.join(actual,...client)))
   throw Error('Choose the build folder containing Engine and FortniteGame with its Win64 client.')
  const cl=p.basename(actual).match(/\bCL[- ]?(\d+)\b/i)
  if(cl&&cl[1]!==id)throw Error('This folder belongs to a different changelist.')
  all[id]=actual
 }else delete all[id]
 const temp=importsPath(root)+'.'+randomUUID()
 try{
  await fs.writeFile(temp,JSON.stringify(all,null,2)+'\n',{mode:0o600,flag:'wx'})
  await fs.rename(temp,importsPath(root))
 }finally{await fs.rm(temp,{force:true})}
}
async function library(root,inspect,platform=process.platform){
 const mac=platform==='darwin'
 const [folders,core,radar]=mac?[{},false,null]:await Promise.all([
  imports(root).catch(()=>null),chapterManifest(root,platform),radarnite(root,platform)])
 const entries=mac?catalog:[...releases.values()]
 return Promise.all(entries.map(async ({s,id,v,size,expanded,localOnly})=>{
  const b={s,id,v,size,expanded,localOnly,runtime:runtime(id)}
  const dir=p.join(root,'builds','CL-'+id)
  if(!folders&&!mac)b.importError=true
  if(localOnly&&!folders?.[id])b.installed=await fileExists(p.join(dir,...client))
  else Object.assign(b,await inspect(root,b))
  if(!b.installed&&folders?.[id]&&await fileExists(p.join(folders[id],...client))){
   b.installed=true
   b.imported=true
  }
  if(b.runtime==='core')b.runtimeReady=!!core&&core.builds.includes(id)
  if(b.runtime==='radarnite'){
   b.runtimeReady=await radarBuild(radar,b.imported?folders[id]:dir,b)
   b.aiWarning=!!radar?.botsAI&&b.v==='17.50'
  }
  return b
 }))
}

module.exports={releases,runtime,usesCore,client,bundle,chapterReady,radarnite,radarBuild,imports,addFolder,library}
