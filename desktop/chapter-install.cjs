// The renderer only selects a changelist. Release, checksum and paths are fixed here.
const fs=require('node:fs/promises')
const p=require('node:path')
const {createHash}=require('node:crypto')
const {bundle,chapterReady,runtime}=require('./runtimes.cjs')
const {unpack}=require('./native-install.cjs')

const release={
 url:'https://github.com/doromiert/ktb-fnbr/releases/download/beta-1.11/KTB-0.1.0-beta.1.11-core-chapters.zip',
 bytes:100023384,
 sha256:'1fbba5b1a7f3ffc314af13871df792764993c47e8782385c42cc130e264b33b2'
}
async function extractor(root){
 if(process.platform==='win32')return p.join(process.resourcesPath,'ktb-tools','7za.exe')
 const tool=p.join(root,'zip-env','bin','7zz')
 return fs.access(tool,fs.constants.X_OK).then(()=>tool,()=>'7zz')
}
async function exists(file){
 try{await fs.lstat(file);return true}catch(e){if(e.code!=='ENOENT')throw e;return false}
}
async function installChapter(root,id,report,signal,{request=fetch,archive=release,tool}={}){
 if(!['linux','win32'].includes(process.platform)||runtime(id)!=='core')throw Error('Unsupported chapter runtime.')
 const dest=bundle(root)
 if(await chapterReady(root,process.platform,id))return
 if(await exists(dest))throw Error('An older or incomplete runtime is installed. Move runtimes/core-chapters aside after closing its game, then retry.')
 await fs.mkdir(p.dirname(dest),{recursive:true})
 const work=await fs.mkdtemp(p.join(p.dirname(dest),'.ktb-chapter-'))
 try{
  const disk=await fs.statfs(work)
  if(disk.bavail*disk.bsize<archive.bytes+1750*1024**2)throw Error('Free up 2 GB for chapter setup.')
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
  if(!await chapterReady(work,process.platform,id))throw Error('Incomplete chapter runtime.')
  signal.throwIfAborted()
  if(await exists(dest))throw Error('The chapter runtime folder changed during setup. Check again.')
  await fs.rename(bundle(work),dest)
 }finally{await fs.rm(work,{recursive:true,force:true})}
}
module.exports={installChapter,release}
