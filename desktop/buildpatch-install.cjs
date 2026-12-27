// Write each verified chunk directly to a private staging tree. One chunk
// can span several files. Checkpoint it only once all its ranges are written.
const fs=require('node:fs/promises')
const {createReadStream}=require('node:fs')
const {createHash}=require('node:crypto')
const {setTimeout:wait}=require('node:timers/promises')
const p=require('node:path')
const {parseManifest,chunkURL,unpackChunk,digest}=require('./buildpatch.cjs')
const {routes,pool,host}=require('./download-sources.cjs')

const stagingPath=(root,b)=>p.join(root,'builds','.ktb-CL-'+b.id+'.partial')
const marker='.chapter1-managed'
const unexpected=()=>Error('Unexpected file or link in the partial build. Check the download folder.')
async function stat(name){
 try{return await fs.lstat(name)}catch(e){if(e.code!=='ENOENT')throw e}
}
async function readFile(file,limit){
 const s=await stat(file)
 if(!s)return null
 if(!s.isFile()||s.nlink!==1||s.size>limit)throw unexpected()
 return fs.readFile(file)
}
async function owned(dir,b){
 const s=await stat(dir)
 if(!s)return false
 if(!s.isDirectory()||String(await readFile(p.join(dir,'owner'),64))!==b.id)throw unexpected()
 return true
}
async function state(dir,b){
 const raw=await readFile(p.join(dir,'state.json'),1024*1024)
 if(!raw)return null
 try{
  const saved=JSON.parse(raw)
  if(saved.sha256===b.sha256&&Number.isSafeInteger(saved.bytes)&&saved.bytes>=0&&saved.bytes<=b.size&&
     typeof saved.completed==='string')return saved
 }catch{}
 return null
}
async function inspectBuildPatch(root,b){
 const dir=stagingPath(root,b)
 if(!await owned(dir,b))return {partial:false}
 return {partial:true,savedBytes:(await state(dir,b))?.bytes??0}
}
async function clearBuildPatch(root,b){
 const dir=stagingPath(root,b)
 if(await owned(dir,b))await fs.rm(dir,{recursive:true,maxRetries:2})
}
async function replace(dest,contents){
 const tmp=dest+'.tmp'
 await fs.rm(tmp,{force:true})
 await fs.writeFile(tmp,contents,{flag:'wx',mode:0o600})
 await fs.rename(tmp,dest)
}

async function receive(url,limit,signal,request){
 const response=await request(url,{signal,redirect:'error',headers:{'Accept-Encoding':'identity'}})
 const length=Number(response.headers.get('content-length'))
 if(response.status!==200||length>limit){
  await response.body?.cancel()
  if([401,403,404,410].includes(response.status))
   throw Object.assign(Error('This build is unavailable at '+host(url)+'. Try another source.'),{unavailable:true})
  throw Error('Unexpected response from '+host(url)+' (HTTP '+response.status+').')
 }
 const bytes=Buffer.allocUnsafe(length||limit)
 let offset=0
 for await(const data of response.body){
  signal.throwIfAborted()
  if(data.length>bytes.length-offset)throw Error('Oversized download.')
  bytes.set(data,offset)
  offset+=data.length
 }
 if(length&&offset!==length)throw Error('Incomplete download.')
 return bytes.subarray(0,offset)
}
async function fetchVerified(mirrors,resolve,limit,signal,request,verify,retry){
 const tried=new Set()
 let firstError
 for(let attempt=0;;attempt++){
  signal.throwIfAborted()
  const source=mirrors.next(tried)
  const url=resolve(source)
  tried.add(source)
  try{
   const timeout=AbortSignal.timeout(limit>2**22?120000:45000)
   const raw=await receive(url,limit,AbortSignal.any([signal,timeout]),request)
   signal.throwIfAborted()
   return verify(raw)
  }catch(e){
   signal.throwIfAborted()
   firstError??=e
   mirrors.failed(source)
   if(tried.size===mirrors.count){
    if(e.unavailable||attempt>=2)throw firstError
    tried.clear()
    retry(host(resolve(mirrors.first)))
    await wait(400*2**attempt,null,{signal})
   }else retry(host(resolve(mirrors.next(tried))))
  }
 }
}
async function plan(dir,b,signal,request,report){
 if(!/^https:\/\/raw\.githubusercontent\.com\/polynite\/fn-releases\/[a-f0-9]{40}\/manifests\/[\w-]+\.manifest$/.test(b.url)||
    !Number.isSafeInteger(b.manifestSize)||b.manifestSize<41||b.manifestSize>64*1024**2)throw Error('Invalid manifest source.')
 const manifest=p.join(dir,'manifest')
 let raw=await readFile(manifest,64*1024**2)
 if(!raw||raw.length!==b.manifestSize||digest('sha256',raw)!==b.sha256){
  const backup=b.url.replace('https://raw.githubusercontent.com/polynite/fn-releases/','https://cdn.jsdelivr.net/gh/polynite/fn-releases@')
  report({phase:'Downloading file list',source:host(b.url)})
  raw=await fetchVerified(pool([b.url,backup]),url=>url,b.manifestSize,signal,request,data=>{
   if(data.length!==b.manifestSize||digest('sha256',data)!==b.sha256)throw Error('Manifest checksum mismatch.')
   return data
  },source=>report({phase:'Retrying file list',source}))
  await replace(manifest,raw)
 }
 report({phase:'Checking file list'})
 const result=parseManifest(raw,b)
 if(result.download!==b.size||result.expanded!==b.expanded)throw Error('Manifest sizes do not match the catalog.')
 return result
}

async function checkTree(game,files,signal){
 const allowed=new Set(files.map(f=>f.name)),dirs=new Set()
 for(const name of allowed){
  for(let parent=p.posix.dirname(name);parent!=='.';parent=p.posix.dirname(parent))dirs.add(parent)
 }
 async function visit(prefix){
  signal.throwIfAborted()
  for(const entry of await fs.readdir(p.join(game,prefix),{withFileTypes:true})){
   const name=prefix+entry.name
   if(entry.isDirectory()&&dirs.has(name))await visit(name+'/')
   else if(!entry.isFile()||!allowed.has(name))throw unexpected()
  }
 }
 await visit('')
}
async function prepare(game,files,signal){
 await fs.mkdir(game,{recursive:true})
 if(!(await fs.lstat(game)).isDirectory())throw unexpected()
 // A crash between writing the ownership marker and the final rename.
 await fs.rm(p.join(game,marker),{force:true})
 await checkTree(game,files,signal)
 for(const file of files){
  signal.throwIfAborted()
  file.path=p.join(game,file.name)
  await fs.mkdir(p.dirname(file.path),{recursive:true})
  const s=await stat(file.path)
  if(s&&(!s.isFile()||s.nlink!==1||s.size>file.size))throw unexpected()
  if(!s)await fs.writeFile(file.path,'',{flag:'wx'})
  file.present=s?.size||0
 }
}
async function writeChunk(c,data,signal){
 for(const part of c.parts){
  signal.throwIfAborted()
  const handle=await fs.open(part.file.path,fs.constants.O_RDWR|(fs.constants.O_NOFOLLOW||0))
  try{
   const s=await handle.stat()
   if(!s.isFile()||s.nlink!==1)throw unexpected()
   let n=0
   while(n<part.length){
    const {bytesWritten}=await handle.write(data,part.offset+n,part.length-n,part.position+n)
    if(!bytesWritten)throw Error('Could not write game data.')
    n+=bytesWritten
   }
  }finally{await handle.close()}
 }
}
async function verifyFiles(files,signal,report,expanded){
 let bytes=0,last=0
 for(const file of files){
  signal.throwIfAborted()
  const s=await fs.lstat(file.path)
  if(!s.isFile()||s.nlink!==1)throw unexpected()
  const hash=createHash('sha1')
  for await(const data of createReadStream(file.path,{signal,highWaterMark:2**20})){
   hash.update(data)
   bytes+=data.length
   if(Date.now()-last>=200){
    report({phase:'Verifying',bytes,total:expanded})
    last=Date.now()
   }
  }
  if(s.size!==file.size||hash.digest('hex')!==file.sha)return file
 }
 report({phase:'Verifying',bytes,total:expanded})
}

async function installBuildPatch({root,b,signal,report,request=fetch,connections=8,choice,fastest,scan=require('./malware.cjs').scanTree}){
 if(!Number.isSafeInteger(connections)||connections<1)throw Error('Invalid connection count.')
 const mirrors=pool(routes(b,choice,fastest))
 signal.throwIfAborted()
 const dir=stagingPath(root,b),game=p.join(dir,'game'),dest=p.join(root,'builds','CL-'+b.id)
 if(!await owned(dir,b)){
  await fs.mkdir(dir,{mode:0o700})
  await fs.writeFile(p.join(dir,'owner'),b.id,{flag:'wx'})
 }
 const {chunks,files,expanded}=await plan(dir,b,signal,request,report)
 signal.throwIfAborted()
 report({phase:'Preparing game files'})
 await prepare(game,files,signal)
 const saved=await state(dir,b),bits=Buffer.from(saved?.completed||'','base64')
 const done=bits.length===chunks.length?bits:Buffer.alloc(chunks.length)
 let bytes=0,writtenBytes=0,needed=0,next=0,last=0,saving=false,lastSave=Date.now(),failure
 const pending=[]
 for(const [i,c] of chunks.entries()){
  if(done[i]===1&&c.parts.every(part=>part.position+part.length<=part.file.present))bytes+=c.length
  else{
   done[i]=0
   pending.push(i)
   for(const part of c.parts)needed+=part.length
  }
 }
 const volume=await fs.statfs(dir)
 if(volume.bsize*volume.bavail<needed+256*1024**2)throw Error('Free up space for the remaining game files.')
 async function checkpoint(){
  const data={sha256:b.sha256,bytes,completed:done.toString('base64')}
  await replace(p.join(dir,'state.json'),JSON.stringify(data))
  lastSave=Date.now()
 }
 const stop=new AbortController(),cancel=AbortSignal.any([signal,stop.signal])
 const count=Math.min(connections,pending.length,64)
 async function worker(){
  try{
   while(next<pending.length){
    cancel.throwIfAborted()
    const i=pending[next++],c=chunks[i]
    const url=chunkURL(c)
    const data=await fetchVerified(mirrors,id=>url.replace('download.epicgames.com',id),
     c.window+65536,cancel,request,raw=>unpackChunk(raw,c),
     source=>report({phase:'Retrying download',source,bytes,writtenBytes}))
    await writeChunk(c,data,cancel)
    done[i]=1
    bytes+=c.length
    for(const part of c.parts)writtenBytes+=part.length
    if(Date.now()-last>=200){
     report({phase:'Downloading',source:mirrors.first,bytes,writtenBytes,connections:count})
     last=Date.now()
    }
    if(!saving&&Date.now()-lastSave>=3000){
     saving=true
     await checkpoint()
     saving=false
    }
   }
  }catch(e){
   failure??=e
   stop.abort()
  }
 }
 report({phase:'Downloading',source:mirrors.first,bytes,writtenBytes,connections:count})
 await Promise.all(Array.from({length:count},worker))
 await checkpoint()
 if(failure)throw failure
 signal.throwIfAborted()
 report({phase:'Downloading',source:mirrors.first,bytes,writtenBytes,connections:0})
 await checkTree(game,files,signal)
 const damaged=await verifyFiles(files,signal,report,expanded)
 if(damaged){
  for(const [i,c] of chunks.entries())if(c.parts.some(part=>part.file===damaged)){
   done[i]=0
   bytes-=c.length
  }
  await checkpoint()
  throw Error('File checksum mismatch. Resume to download the damaged data again.')
 }
 await scan({root,dir:game,signal,report})
 signal.throwIfAborted()
 if(await stat(dest))throw Error('Build folder already exists.')
 await fs.writeFile(p.join(game,marker),b.id,{flag:'wx'})
 await fs.rename(game,dest)
 await clearBuildPatch(root,b)
}
module.exports={installBuildPatch,inspectBuildPatch,clearBuildPatch,stagingPath}
