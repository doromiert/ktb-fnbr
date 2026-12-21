// Windows and macOS use Electron's Node runtime and an OS-native 7-Zip binary.
// Never accept URLs, checksums, commands or destination paths from the renderer.
const fs=require('node:fs/promises')
const {createReadStream,createWriteStream}=require('node:fs')
const {pipeline}=require('node:stream/promises')
const {spawn,execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {createHash}=require('node:crypto')
const {createInterface}=require('node:readline')
const {setTimeout:wait}=require('node:timers/promises')
const {parentPort,workerData}=require('node:worker_threads')
const p=require('node:path')
const catalog=require('../catalog.json')
const executable=['FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe']

async function stat(file){
 try{return await fs.lstat(file)}catch(e){if(e.code!=='ENOENT')throw e}
}
async function folder(dir){
 await fs.mkdir(dir,{recursive:true})
 if(!(await fs.lstat(dir)).isDirectory())throw Error('Refusing to use a linked transfer folder.')
}
async function space(dir,needed){
 const s=await fs.statfs(dir)
 if(s.bavail*s.bsize<needed)throw Error('Free up space for download and extraction.')
}
async function download(file,b,signal,report,request=fetch){
 for(let attempt=0;;attempt++){
  signal.throwIfAborted()
  let n=(await stat(file))?.size||0
  if(n===b.size)return
  if(n>b.size)throw Error('Invalid partial download. Clear it and retry.')
  report({phase:'Downloading',bytes:n})
  const timeout=new AbortController()
  let timer
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>timeout.abort(),45000)}
  touch()
  try{
   const response=await request(b.url,{signal:AbortSignal.any([signal,timeout.signal]),
    headers:{'Accept-Encoding':'identity',...(n?{Range:'bytes='+n+'-'}:{})}})
   if(response.url && !response.url.startsWith('https:'))throw Error('Insecure archive redirect.')
   if(n ? response.status!==206 || response.headers.get('content-range')!=='bytes '+n+'-'+(b.size-1)+'/'+b.size : response.status!==200)
    throw Error(n?'Server did not resume the archive at the requested offset.':'Archive returned HTTP '+response.status+'.')
   const length=response.headers.get('content-length')
   if(length!==null&&Number(length)!==b.size-n)throw Error('Archive size differs from the catalog.')
   let last=0
   await pipeline(response.body,async function* (source){
    for await(const chunk of source){
     touch()
     n+=chunk.length
     if(n>b.size)throw Error('Archive exceeds catalog size.')
     if(Date.now()-last>=250){report({phase:'Downloading',bytes:n});last=Date.now()}
     yield chunk
    }
   },createWriteStream(file,{flags:'a',mode:0o600}),{signal})
   if(n===b.size)return
   throw Error('Incomplete download.')
  }catch(e){
   timeout.abort()
   signal.throwIfAborted()
   if(attempt===3)throw Error(e.message+' Resume to retry.')
   report({phase:'Retrying download',bytes:n})
   await wait(1000*(attempt+1),undefined,{signal})
  }finally{clearTimeout(timer)}
 }
}
async function verify(file,b,signal,report){
 const hash=createHash('sha1')
 let bytes=0,last=0
 for await(const chunk of createReadStream(file,{signal,highWaterMark:1024*1024})){
  hash.update(chunk)
  bytes+=chunk.length
  if(Date.now()-last>=250){report({phase:'Verifying',bytes});last=Date.now()}
 }
 if(bytes!==b.size||hash.digest('hex')!==b.sha1){
  await fs.unlink(file)
  throw Error('Checksum mismatch. Removed bad archive.')
 }
}

function safeEntry(name){
 return name.split(/[\\/]/).every(part=>part&&!/[. ]$|[:\x00-\x1f]/.test(part)&&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))
}
async function unpack(tool,archive,work,signal,report){
 // Inspect the verified 7z before writing anything. Reject links, streams,
 // device names, absolute paths and traversal on both host filesystems.
 for(const listing of [true,false]){
  signal.throwIfAborted()
  report({phase:listing?'Checking archive':'Extracting'})
  const args=listing?['l','-ba','-slt']:['x','-y','-mmt=4','-snl-','-snh-','-sns-','-bsp1','-bso0']
  const child=spawn(tool,[...args,'-t7z','-sccUTF-8','--',archive],{cwd:work,windowsHide:true,stdio:['ignore','pipe','ignore']})
  const done=new Promise(resolve=>{
   child.once('error',()=>resolve(-1))
   child.once('close',resolve)
  })
  const kill=()=>child.kill()
  signal.addEventListener('abort',kill,{once:true})
  let bytes=0,files=0,last=0
  try{
   for await(const line of createInterface({input:child.stdout})){
    if(listing){
     if(line.startsWith('Path = ')){
      if(!safeEntry(line.slice(7)))throw Error('Unsafe path in archive.')
      files++
     }
     if(/^(?:Symbolic Link|Hard Link|Reparse Point|Alternate Stream) = |^Attributes = .*\bl[rwx-]{9}|^Encrypted = \+/.test(line))
      throw Error('Links and encrypted entries are unsupported.')
     if(/^Size = \d+$/.test(line))bytes+=Number(line.slice(7))
    }else{
     const match=line.match(/(\d+)%/)
     if(match&&Date.now()-last>250){report({phase:'Extracting · '+match[1]+'%'});last=Date.now()}
    }
   }
   const code=await done
   signal.throwIfAborted()
   if(code!==0)throw Error(code===-1?'Cannot start the packaged 7-Zip extractor.':'7-Zip failed. Check free space and retry.')
   if(listing){
    if(!files||!Number.isSafeInteger(bytes))throw Error('Invalid archive listing.')
    await space(work,bytes+256*1024**2)
   }
  }finally{
   signal.removeEventListener('abort',kill)
   if(child.exitCode===null)kill()
   await done
  }
 }
}
async function findGame(dir,signal,found=[]){
 signal.throwIfAborted()
 for(const entry of await fs.readdir(dir,{withFileTypes:true})){
  const path=p.join(dir,entry.name)
  if(entry.isDirectory())await findGame(path,signal,found)
  else if(!entry.isFile()||(await fs.lstat(path)).nlink!==1)throw Error('Unexpected link in extracted game.')
 }
 if((await stat(p.join(dir,'Engine')))?.isDirectory()&&(await stat(p.join(dir,...executable)))?.isFile())found.push(dir)
 return found
}
async function checkWindowsIdle(){
 const {stdout}=await promisify(execFile)(p.join(process.env.SystemRoot,'System32','tasklist.exe'),['/FO','CSV','/NH'],{windowsHide:true,timeout:6000,maxBuffer:8*1024**2})
 if(/^"(?:KtbHost|FortniteClient-Win64-Shipping)\.exe"/im.test(stdout))throw Error('Close the running game and its servers before deleting a build.')
}
async function install({root,b,op,tool,signal,report,request,idle=checkWindowsIdle,platform=process.platform}){
 const key=b.id
 if(!/^\d+$/.test(key)||!['download','clear','delete'].includes(op))throw Error('Unknown transfer.')
 const builds=p.join(root,'builds'),cache=p.join(root,'cache','desktop')
 for(const dir of [builds,p.dirname(cache),cache])await folder(dir)
 const file=p.join(cache,key+'.7z'),dest=p.join(builds,'CL-'+key)
 const lock=p.join(cache,'native.lock')
 let handle
 try{handle=await fs.open(lock,'wx',0o600)}catch(e){
  if(e.code!=='EEXIST')throw e
  throw Error('Another KTB transfer is active. If KTB crashed, close it and remove cache/desktop/native.lock.')
 }
 try{
  const a=await stat(file),dir=await stat(dest)
  if(a&&(!a.isFile()||a.nlink!==1)||dir&&!dir.isDirectory())throw Error('Unexpected link in transfer paths.')
  if(op==='clear'){await fs.rm(file,{force:true});return}
  if(op==='delete'){
   const marker=p.join(dest,'.chapter1-managed')
   if(!(await stat(marker))?.isFile()||(await fs.readFile(marker,'utf8')).trim()!==key)
    throw Error('Only KTB-managed installations can be deleted.')
   if(platform==='win32')await idle()
   report({phase:'Deleting'})
   await fs.rm(dest,{recursive:true,maxRetries:2})
   await fs.rm(file,{force:true})
   return
  }
  if(dir)throw Error('Build folder already exists.')
  await fs.access(tool,fs.constants.X_OK).catch(()=>{throw Error('Native extractor missing. Install the complete KTB package.')})
  await space(cache,b.size-(a?.size||0)+256*1024**2)
  await download(file,b,signal,report,request)
  await verify(file,b,signal,report)
  const work=await fs.mkdtemp(p.join(builds,'.ktb-'+key+'-'))
  try{
   await unpack(tool,file,work,signal,report)
   report({phase:'Checking game files'})
   const found=await findGame(work,signal)
   if(found.length!==1)throw Error('Expected one game folder containing Engine and FortniteGame.')
   await fs.writeFile(p.join(found[0],'.chapter1-managed'),key,{flag:'wx'})
   signal.throwIfAborted()
   if(await stat(dest))throw Error('Build folder already exists.')
   await fs.rename(found[0],dest)
   await fs.rm(file,{force:true})
  }finally{await fs.rm(work,{recursive:true,force:true,maxRetries:2})}
 }finally{await handle.close();await fs.unlink(lock)}
}
if(parentPort&&workerData?.ktbTransfer){
 const controller=new AbortController()
 parentPort.on('message',()=>controller.abort())
 const {root,key,op,resources}=workerData
 const report=msg=>parentPort.postMessage(msg)
 const tool=p.join(resources,'ktb-tools',process.platform==='win32'?'7za.exe':'7zz')
 install({root,b:catalog.find(x=>x.id===key),op,tool,signal:controller.signal,report})
  .then(()=>report({complete:true}),e=>report(controller.signal.aborted?{complete:true,paused:true}:{error:e.message}))
  .finally(()=>parentPort.close())
}
module.exports={install,safeEntry,download,unpack}
