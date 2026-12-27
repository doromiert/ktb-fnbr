// Windows and macOS use Electron's Node runtime and an OS-native 7-Zip binary.
// Never accept URLs, checksums, commands or destination paths from the renderer.
const fs=require('node:fs/promises')
const {createReadStream}=require('node:fs')
const {host,pool,routes,archiveRange}=require('./download-sources.cjs')
const {spawn,execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {createHash}=require('node:crypto')
const {createInterface}=require('node:readline')
const {setTimeout:wait}=require('node:timers/promises')
const {parentPort,workerData}=require('node:worker_threads')
const p=require('node:path')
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
// The archive may be sparse. Keep an atomic list of missing [start,end)
// intervals until all writes finish, including when paused or retried.
async function savedDownload(file,b){
 const meta=file+'.ranges',saved=await stat(meta),size=(await stat(file))?.size||0
 if(saved&&(!saved.isFile()||saved.nlink!==1))throw Error('Unexpected range metadata.')
 if(size>b.size)throw Error('Invalid partial download. Clear it and retry.')
 const pending=saved?JSON.parse(await fs.readFile(meta,'utf8')):[[size,b.size]]
 const invalid=()=>Error('Invalid download ranges. Clear the transfer and retry.')
 if(!Array.isArray(pending))throw invalid()
 const ranges=[]
 let from=0,bytes=b.size
 for(const range of pending){
  if(!Array.isArray(range)||range.length!==2)throw invalid()
  const [start,end]=range
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<from||end<start||end>b.size)throw invalid()
  if(start===end)continue
  // Adjacent untouched parts are one gap, even if an old job used many connections.
  if(ranges.length&&start===from)ranges.at(-1)[1]=end
  else ranges.push(range)
  bytes-=end-start
  from=end
 }
 // Every interval recorded as complete must already exist in the file.
 const tail=ranges.at(-1)
 const writtenEnd=tail?.[1]===b.size?tail[0]:b.size
 if(writtenEnd>size)throw invalid()
 return {meta,size,ranges,bytes}
}
// On Windows a write past EOF can synchronously zero-fill the entire gap.
// Set the sparse flag before starting any parallel requests. Unsupported
// volumes and restricted accounts must still be able to download in order.
async function enableSparse(file,signal){
 if(process.platform!=='win32')return true
 try{
  await promisify(execFile)(p.join(process.env.SystemRoot,'System32','fsutil.exe'),
   ['sparse','setflag',file],{windowsHide:true,timeout:5000,signal})
  return true
 }catch{
  signal.throwIfAborted()
  return false
 }
}
async function download(file,b,signal,report,request=fetch,connections=8,checkSpace=false,prepareSparse=enableSparse,mirrors=pool(routes(b))){
 if(!Number.isSafeInteger(connections)||connections<1)throw Error('Invalid connection count.')
 signal.throwIfAborted()
 const {meta,size,ranges,bytes:initial}=await savedDownload(file,b)
 let bytes=initial
 if(bytes===b.size){await fs.rm(meta,{force:true});return}
 // Only schedule useful work. A very large preference must never allocate
 // an array or a thread per requested connection for a small download.
 const remaining=b.size-bytes
 if(checkSpace)await space(p.dirname(file),remaining+(b.expanded||0)+256*1024**2)
 let count=Math.min(connections,Math.ceil(remaining/2**20))
 const parts=[]
 const output=await fs.open(file,size?'r+':'w+',0o600)
 const stop=new AbortController(),cancel=AbortSignal.any([signal,stop.signal])
 let next=0,last=0,active=0,saving=false,lastSave=Date.now()
 async function checkpoint(){
  const pending=JSON.stringify(parts.filter(([a,z])=>a<z))
  await output.sync()
  await fs.rm(meta+'.tmp',{force:true})
  await fs.writeFile(meta+'.tmp',pending,{flag:'wx',mode:0o600})
  await fs.rename(meta+'.tmp',meta)
 }
 function progress(phase='Downloading'){
  last=Date.now()
  report({phase,source:host(mirrors.first),bytes,initialBytes:initial,connections:active})
 }
 async function fetchPart(part){
  const end=part[1],tried=new Set()
  for(let attempt=0;part[0]<end;attempt++){
   cancel.throwIfAborted()
   const url=mirrors.next(tried)
   const {offset:base,size:remoteSize}=archiveRange(b,url)
   const start=part[0],ranged=base>0||start>0||end<b.size
   tried.add(url)
   const timeout=new AbortController()
   let timer
   const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>timeout.abort(),45000)}
   touch()
   try{
    const headers={'Accept-Encoding':'identity'}
    if(ranged)headers.Range='bytes='+(start+base)+'-'+(end+base===remoteSize?'':end+base-1)
    const response=await request(url,{signal:AbortSignal.any([cancel,timeout.signal]),headers,
     redirect:url===b.url?'follow':'error'})
    if(response.url&&!response.url.startsWith('https:'))throw Error('Insecure archive redirect.')
    if(ranged&&response.status===200)throw Object.assign(Error('Server ignored byte ranges.'),{noRange:true})
    if(ranged?response.status!==206||response.headers.get('content-range')!=='bytes '+(start+base)+'-'+(end+base-1)+'/'+remoteSize:response.status!==200)
     throw Error('Unexpected archive response (HTTP '+response.status+').')
    const length=response.headers.get('content-length')
    if(length!==null&&Number(length)!==end-start)throw Error('Archive size differs from the catalog.')
    for await(const chunk of response.body){
     cancel.throwIfAborted()
     touch()
     if(part[0]+chunk.length>end)throw Error('Archive exceeds requested range.')
     let offset=0
     while(offset<chunk.length){
      cancel.throwIfAborted()
      const {bytesWritten}=await output.write(chunk,offset,chunk.length-offset,part[0])
      if(!bytesWritten)throw Error('Could not write download.')
      part[0]+=bytesWritten
      offset+=bytesWritten
      bytes+=bytesWritten
     }
     if(Date.now()-last>=250)progress()
     // Snapshot all connections together. Never overlap metadata renames.
     if(!saving&&Date.now()-lastSave>=10000){
      saving=true
      try{await checkpoint()}
      catch(error){stop.abort(error);throw error}
      finally{saving=false;lastSave=Date.now()}
     }
    }
    if(part[0]!==end)throw Error('Incomplete download.')
   }catch(e){
    timeout.abort()
    cancel.throwIfAborted()
    if(attempt>=Math.max(3,mirrors.count-1)||part[0]===end)throw e
    mirrors.failed(url)
    if(tried.size<mirrors.count){
     progress('Retrying download')
     continue
    }
    if(e.noRange)throw e
    tried.clear()
    progress('Retrying download')
    await wait(1000*(attempt+1),undefined,{signal:cancel})
   }finally{clearTimeout(timer)}
  }
 }
 async function worker(){
  active++
  try{
   while(next<parts.length)await fetchPart(parts[next++])
  }catch(e){if(!stop.signal.aborted)stop.abort(e)}
  finally{active--}
 }
 let fallback=false
 try{
  if(count>1&&!await prepareSparse(file,signal))count=1
  signal.throwIfAborted()
  const span=Math.ceil(remaining/count)
  for(const [start,end] of ranges){
   for(let i=start;i<end;i+=span)parts.push([i,Math.min(end,i+span)])
  }
  await checkpoint()
  const workers=[]
  for(let i=0;i<count&&next<parts.length&&!cancel.aborted;i++){
   workers.push(worker())
   if(i>=8)await wait(15)
  }
  if(!cancel.aborted)progress()
  await Promise.all(workers)
  if(cancel.aborted){
   await checkpoint()
   signal.throwIfAborted()
   if(!stop.signal.reason.noRange||initial||count===1)throw stop.signal.reason
   // A server without range support can only restart from byte zero.
   await output.truncate(0)
   fallback=true
  }
  if(!fallback)progress()
  await fs.rm(meta,{force:true})
 }finally{await output.close()}
 if(fallback)return download(file,b,signal,report,request,1,checkSpace,prepareSparse,mirrors)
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
// 7-Zip prints a separate 0–100% "Open" pass before it extracts a
// large archive. Only the file counter followed by a dash denotes extraction.
function extractionPercent(chunk){
 const match=[...chunk.matchAll(/(?:^|[\s\x08])(\d{1,3})%\s+\d+\s+-\s/g)].at(-1)
 return match?Math.min(100,Number(match[1])):null
}
async function unpack(tool,archive,work,signal,report,format='7z',{keepStore=false}={}){
 // Inspect the verified archive before writing anything. Reject links, streams,
 // device names, absolute paths and traversal on both host filesystems.
 for(const listing of [true,false]){
  signal.throwIfAborted()
  report({phase:listing?'Checking archive':'Extracting'})
  const args=listing?['l','-ba','-slt']:['x','-y','-mmt=4','-snl-','-snh-','-sns-','-bsp1','-bso0']
  // Epic's update cache can contain a second, unfinished copy of the game.
  // Still inspect all entry names and links before extracting the live tree.
  if(!listing&&!keepStore)args.push('-xr!.egstore')
  const child=spawn(tool,[...args,'-t'+format,'-sccUTF-8','--',archive],{cwd:work,windowsHide:true,stdio:['ignore','pipe','ignore']})
  const done=new Promise(resolve=>{
   child.once('error',()=>resolve(-1))
   child.once('close',resolve)
  })
  const kill=()=>child.kill()
  signal.addEventListener('abort',kill,{once:true})
  let bytes=0,files=0,last=0
  try{
   // 7-Zip overwrites the percentage with backspaces, without line breaks.
   let tail='',shown=-1
   for await(const line of listing?createInterface({input:child.stdout}):child.stdout){
    if(listing){
     if(line.startsWith('Path = ')){
      if(!safeEntry(line.slice(7)))throw Error('Unsafe path in archive.')
      files++
     }
     if(/^(?:Symbolic Link|Hard Link|Reparse Point|Alternate Stream) = |^Attributes = .*\bl[rwx-]{9}|^Encrypted = \+/.test(line))
      throw Error('Links and encrypted entries are unsupported.')
     if(/^Size = \d+$/.test(line))bytes+=Number(line.slice(7))
    }else{
     const chunk=tail+line.toString()
     const percent=extractionPercent(chunk)
     tail=chunk.slice(-48)
     if(percent!==null&&percent>shown&&Date.now()-last>250){
      report({phase:'Extracting',percent})
      shown=percent
      last=Date.now()
     }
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
 if(/^"(?:KtbHost|FortniteClient-Win64-Shipping)\.exe"/im.test(stdout))throw Error('Close the running game and its servers before changing this build.')
}
// Match install.py's guard for local-only builds and Free space, which use
// this worker on Linux too. Recheck after the potentially long checksum read.
async function checkLinuxIdle(key){
 for(const name of await fs.readdir('/proc')){
  if(!/^\d+$/.test(name))continue
  const proc=p.join('/proc',name)
  try{
   if((await fs.stat(proc)).uid!==process.getuid())continue
   const cmd=(await fs.readFile(p.join(proc,'cmdline'),'utf8')).toLowerCase().replaceAll('\\','/')
   if(cmd.includes('fortniteclient-win64-shipping.exe')&&cmd.includes('/cl-'+key+'/'))
    throw Error('Close the running game and its servers before changing this build.')
  }catch(e){if(!['ENOENT','ESRCH','EPERM','EACCES'].includes(e.code))throw e}
 }
}
async function install({root,b,op,tool,signal,report,request,connections=8,idle=checkWindowsIdle,platform=process.platform,choice,fastest,scan=require('./malware.cjs').scanTree,profile,source}){
 const key=b.id
 if(!/^\d+$/.test(key)||!['download','clear','delete','archive','restore','free'].includes(op))throw Error('Unknown transfer.')
 const builds=p.join(root,'builds'),cache=p.join(root,'cache','desktop')
 for(const dir of [builds,p.dirname(cache),cache])await folder(dir)
 const file=p.join(cache,key+'.7z'),dest=p.join(builds,'CL-'+key)
 const lock=p.join(cache,'native.lock')
 let handle
 try{handle=await fs.open(lock,'wx',0o600)}catch(e){
  if(e.code!=='EEXIST')throw e
  throw Error('Another KTB transfer is active. If KTB crashed, close all KTB windows, check Task Manager, then remove only native.lock from '+cache+'. Keep the .7z and .ranges files.')
 }
 try{
  const a=await stat(file),dir=await stat(dest)
  if(a&&(!a.isFile()||a.nlink!==1)||dir&&!dir.isDirectory())throw Error('Unexpected link in transfer paths.')
  if(op==='archive'||op==='restore'){
   const {archiveBuild,restoreBuild}=require('./build-archive.cjs')
   const ctx={root,key,dest,profile,tool,signal,report}
   if(op==='archive')return await archiveBuild({...ctx,source:source||dest,safeEntry,executable})
   return await restoreBuild({...ctx,unpack,findGame,scan})
  }
  async function clearDownload(){
   if(b.format==='buildpatch')return require('./buildpatch-install.cjs').clearBuildPatch(root,b)
   for(const suffix of ['.ranges.tmp','.ranges',''])await fs.rm(file+suffix,{force:true})
  }
  if(op==='clear'){await clearDownload();return}
  if(op==='delete'||op==='free'){
   const checked=op==='free'?await require('./build-archive.cjs').verifyArchive({root,key,profile,signal,report}):null
   if(checked&&!checked.trusted)throw Error('This KTB profile has no record of verifying the backup. The installation was kept.')
   if(platform==='win32')await idle()
   if(platform==='linux')await checkLinuxIdle(key)
   const marker=p.join(dest,'.chapter1-managed')
   const current=await stat(dest)
   if(!dir||!current?.isDirectory()||current.dev!==dir.dev||current.ino!==dir.ino||
      !(await stat(marker))?.isFile()||(await fs.readFile(marker,'utf8')).trim()!==key)
    throw Error('Only KTB-managed installations can be deleted.')
   if(checked)await checked.checkUnchanged()
   signal.throwIfAborted()
   report({phase:'Deleting'})
   await fs.rm(dest,{recursive:true,maxRetries:2})
   await clearDownload()
   return
  }
  if(dir)throw Error('Build folder already exists.')
  if(b.format==='buildpatch'){
   await require('./buildpatch-install.cjs').installBuildPatch({root,b,signal,report,request,connections,choice,fastest,scan})
   return
  }
  await fs.access(tool,fs.constants.X_OK).catch(()=>{throw Error('Native extractor missing. Install the complete KTB package.')})
  await download(file,b,signal,report,request,connections,true,enableSparse,pool(routes(b,choice,fastest)))
  await verify(file,b,signal,report)
  const work=await fs.mkdtemp(p.join(builds,'.ktb-'+key+'-'))
  try{
   await unpack(tool,file,work,signal,report,/\.zip$/i.test(b.url)?'zip':'7z')
   report({phase:'Checking game files'})
   const found=await findGame(work,signal)
   if(found.length!==1)throw Error('Expected one game folder containing Engine and FortniteGame.')
   await scan({root,dir:found[0],signal,report})
   signal.throwIfAborted()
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
 const {root,key,op,resources,connections,choice,fastest,profile,source}=workerData
 const report=msg=>parentPort.postMessage(msg)
 const tool=process.platform==='linux'?'7zz':p.join(resources,'ktb-tools',process.platform==='win32'?'7za.exe':'7zz')
 if(process.platform==='linux')process.env.PATH=[process.env.PATH,p.join(root,'zip-env','bin')].join(p.delimiter)
 const b=require('./runtimes.cjs').releases.get(key)
 install({root,connections,choice,fastest,b,op,tool,profile,source,signal:controller.signal,report})
  .then(result=>report({...result,complete:true}),e=>report(controller.signal.aborted?{complete:true,paused:true}:{error:e.message}))
  .finally(()=>parentPort.close())
}
module.exports={install,safeEntry,download,unpack,savedDownload,extractionPercent}
