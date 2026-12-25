// The renderer only selects a changelist. Release, checksum and paths are fixed here.
const fs=require('node:fs/promises')
const p=require('node:path')
const {createHash}=require('node:crypto')
const {bundle,chapterReady,runtime,radarBundle,radarComplete,radarnite}=require('./runtimes.cjs')
const {unpack}=require('./native-install.cjs')

const release={
 url:'https://github.com/doromiert/ktb-fnbr/releases/download/beta-1.11/KTB-0.1.0-beta.1.11-core-chapters.zip',
 bytes:100023384,
 sha256:'1fbba5b1a7f3ffc314af13871df792764993c47e8782385c42cc130e264b33b2'
}
const radarRelease={
 url:'https://github.com/Radarnite/radarnite-launcher/releases/download/v3.0.13/RadarniteLauncher-3.0.13.zip',
 bytes:93716276,
 sha256:'c0150d7b14547441f4fe2aea0b3f2da5d024b5a0d33ac78ef8d0e5d74414fdf1'
}
async function extractor(root){
 if(process.platform==='win32')return p.join(process.resourcesPath,'ktb-tools','7za.exe')
 const tool=p.join(root,'zip-env','bin','7zz')
 return fs.access(tool,fs.constants.X_OK).then(()=>tool,()=>'7zz')
}
async function exists(file){
 try{await fs.lstat(file);return true}catch(e){if(e.code!=='ENOENT')throw e;return false}
}
async function installRuntime(root,dest,report,signal,{request=fetch,archive,tool,scan=require('./malware.cjs').scanTree},prepare){
 if(await exists(dest))throw Error('An older or incomplete runtime is installed. Move runtimes/'+p.basename(dest)+' aside after closing its game, then retry.')
 await fs.mkdir(p.dirname(dest),{recursive:true})
 const work=await fs.mkdtemp(p.join(p.dirname(dest),'.ktb-chapter-'))
 try{
  const disk=await fs.statfs(work)
  const radar=dest===radarBundle(root)
  if(disk.bavail*disk.bsize<archive.bytes+(radar?520:1750)*1024**2)
   throw Error('Free up '+(radar?'650 MB':'2 GB')+' for chapter setup.')
  signal.throwIfAborted()
  const path=p.join(work,'runtime.zip')
  report('Downloading chapter runtime…')
  const response=await request(archive.url,{signal})
  if(!response.ok||!response.body)throw Error('Chapter runtime download failed (HTTP '+response.status+').')
  const hash=createHash('sha256')
  const file=await fs.open(path,'wx',0o600)
  let count=0,last=0
  try{
   for await(const data of response.body){
    signal.throwIfAborted()
    count+=data.length
    if(count>archive.bytes)throw Error('Unexpected chapter runtime size.')
    hash.update(data)
    await file.writeFile(data)
    if(Date.now()-last>=150){
     report('Downloading chapter runtime · '+Math.floor(100*count/archive.bytes)+'%')
     last=Date.now()
    }
   }
  }finally{await file.close()}
  if(count!==archive.bytes||hash.digest('hex')!==archive.sha256)throw Error('The chapter runtime failed verification. Please retry.')
  await fs.mkdir(p.join(work,'runtimes'))
  await unpack(tool||await extractor(root),path,p.join(work,'runtimes'),signal,
   ({phase,percent})=>report(phase==='Checking archive'?'Checking chapter runtime…':
    'Extracting chapter runtime'+(percent==null?'…':' · '+percent+'%')),'zip')
  const source=await prepare(work)
  await scan({root,dir:source,signal,report:m=>report(m.phase+'…')})
  signal.throwIfAborted()
  if(await exists(dest))throw Error('The chapter runtime folder changed during setup. Check again.')
  await fs.rename(source,dest)
 }finally{await fs.rm(work,{recursive:true,force:true})}
}
async function installChapter(root,id,report,signal,options={}){
 if(!['linux','win32'].includes(process.platform)||runtime(id)!=='core')throw Error('Unsupported chapter runtime.')
 if(await chapterReady(root,process.platform,id))return
 return installRuntime(root,bundle(root),report,signal,{archive:release,...options},async work=>{
  if(!await chapterReady(work,process.platform,id))throw Error('Incomplete chapter runtime.')
  return bundle(work)
 })
}
async function installRadarnite(root,id,report,signal,options={}){
 if(!['linux','win32'].includes(process.platform)||runtime(id)!=='radarnite')throw Error('Unsupported Radarnite build.')
 if((await radarnite(root))?.managed)return
 const dest=radarBundle(root)
 return installRuntime(root,dest,report,signal,{archive:radarRelease,...options},async work=>{
  const dir=p.join(work,'runtimes')
  if(!await radarComplete(dir))throw Error('Incomplete Radarnite runtime.')
  await fs.mkdir(p.join(dir,'Library'))
  const index=p.resolve(dest,'Library')
  const buildsFolder=process.platform==='linux'?'Z:'+index.replaceAll('/','\\'):index
  await fs.writeFile(p.join(dir,'config.json'),JSON.stringify({buildsFolder,botsAI:false},null,2)+'\n',{flag:'wx',mode:0o600})
  return dir
 })
}
module.exports={installChapter,installRadarnite,release,radarRelease}
