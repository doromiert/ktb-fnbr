// SPDX-License-Identifier: GPL-3.0-only
// Backups are deliberately separate from resumable downloads. A cache clear,
// uninstall, failed verification or cancelled job must leave the backup alone.
const fs=require('node:fs/promises')
const {createReadStream}=require('node:fs')
const {spawn}=require('node:child_process')
const {createHash}=require('node:crypto')
const {createInterface}=require('node:readline')
const os=require('node:os')
const p=require('node:path')

const marker='.chapter1-managed'
const reserve=256*1024**2
async function stat(file){
 try{return await fs.lstat(file)}catch(e){if(e.code!=='ENOENT')throw e}
}
function paths(root,key){
 if(!/^\d+$/.test(key))throw Error('Unknown build.')
 const base=p.join(root,'archives'),name='CL-'+key,dir=p.join(base,name)
 return {base,dir,name,file:p.join(dir,name+'.7z'),sum:p.join(dir,name+'.sha256')}
}
async function archiveInfo(root,key){
 const {base,dir,file,sum}=paths(root,key)
 if(!(await stat(base))?.isDirectory()||!(await stat(dir))?.isDirectory())return null
 const s=await stat(file)
 if(!s?.isFile()||s.nlink!==1||!s.size)return null
 const meta=await stat(sum)
 return {bytes:s.size,created:s.mtimeMs,hasChecksum:!!meta?.isFile()&&meta.nlink===1&&meta.size>64&&meta.size<=256}
}
async function checkedFolder(folder){
 await fs.mkdir(folder,{recursive:true,mode:0o700})
 if(!(await fs.lstat(folder)).isDirectory())throw Error('The archive folder must be a regular directory.')
}
async function digest(file,signal,report){
 const hash=createHash('sha256'),total=(await fs.lstat(file)).size
 let bytes=0,last=0
 for await(const part of createReadStream(file,{signal,highWaterMark:2**20})){
  hash.update(part)
  bytes+=part.length
  if(Date.now()-last>=250||bytes===total){report({phase:'Checking backup checksum',bytes,total});last=Date.now()}
 }
 if(bytes!==total)throw Error('Backup changed while being checked.')
 return hash.digest('hex')
}
function stamp(s){return [s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join('/')}

// Inspect the whole source, including hidden files. Refuse linked entries and
// names the cross-platform extractor could not represent on a second machine.
async function inventory(dir,signal,safeEntry){
 const files=new Map()
 let bytes=0
 async function visit(folder){
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
   signal.throwIfAborted()
   const file=p.join(folder,entry.name),relative=p.relative(dir,file).split(p.sep).join('/')
   const s=await fs.lstat(file)
   if(!safeEntry(relative)||relative.includes('\\')||!(s.isDirectory()||s.isFile()&&s.nlink===1))
    throw Error('Cannot archive links or unsafe filenames. Check '+relative)
   if(s.isDirectory())await visit(file)
   else{
    files.set(relative,{bytes:s.size,stamp:stamp(s)})
    bytes+=s.size
   }
  }
 }
 await visit(dir)
 return {files,bytes}
}

async function run7z({tool,cwd,signal,report,output},args,phase,expected){
 signal.throwIfAborted()
 report({phase})
 const child=spawn(tool,args,{cwd,windowsHide:true,stdio:['ignore','pipe','ignore']})
 const done=new Promise(resolve=>{
  child.once('error',()=>resolve(-1))
  child.once('close',resolve)
 })
 const stop=()=>child.kill()
 signal.addEventListener('abort',stop,{once:true})
 // One percent can take minutes on large builds. Report actual output between
 // percentage changes and leave the OS headroom if the destination fills up.
 let timer,busy=false,lowSpace=false,percent
 if(output)timer=setInterval(async()=>{
  if(busy)return
  busy=true
  try{
   const [s,disk]=await Promise.all([stat(output),fs.statfs(p.dirname(output))])
   if(!timer)return
   if(disk.bavail*disk.bsize<reserve){lowSpace=true;stop();return}
   if(s)report({phase,percent,writtenBytes:s.size})
  }catch{/* 7-Zip reports write failures through its exit code. */}
  finally{busy=false}
 },1000)
 try{
  let tail='',last=0,name=''
  for await(const piece of expected?createInterface({input:child.stdout}):child.stdout){
   if(expected){
    if(piece.startsWith('Path = '))name=piece.slice(7).replaceAll('\\','/')
    if(piece==='Folder = +')name=''
    // 7z format may emit Size = 0 for directories without a Folder field.
    if(name&&piece.startsWith('Size = ')&&(expected.has(name)||piece!=='Size = 0')){
     if(expected.get(name)?.bytes!==Number(piece.slice(7)))throw Error('Backup file list differs from the installation.')
     expected.delete(name)
    }
   }else{
    const chunk=tail+piece.toString()
    tail=chunk.slice(-24)
    const value=Number([...chunk.matchAll(/(?:^|[\s\x08])(\d{1,3})%/g)].at(-1)?.[1])
    if(value>(percent??-1)&&value<=100&&Date.now()-last>250){
     percent=value;last=Date.now()
     report({phase,percent})
    }
   }
  }
  const code=await done
  signal.throwIfAborted()
  if(lowSpace)throw Error('Low disk space. The unfinished backup was discarded and your build was kept.')
  if(code===-1)throw Error('7-Zip is unavailable. Install 7zz or repair the KTB package.')
  if(code!==0)throw Error(phase+' failed. Check free space and access to the build files.')
  if(expected?.size)throw Error('The backup is incomplete. Your installation is unchanged.')
 }finally{
  clearInterval(timer)
  timer=null
  signal.removeEventListener('abort',stop)
  if(child.exitCode===null&&child.signalCode===null)stop()
  await done
 }
}

// Keep the trusted digest in the launcher profile, separate from a portable
// backup's checksum. A copied .sha256 alone must never exempt a new download
// from KTB's normal malware checks.
function receipt(profile,key,hash){
 return p.join(profile,'archive-receipts',key+'-'+hash)
}
async function archiveBuild({root,key,source,profile,tool,signal,report,safeEntry,executable}){
 const {base,dir,name}=paths(root,key)
 await checkedFolder(base)
 if(await stat(dir))throw Error('An archive folder already exists. Move it out of Archives before saving another copy.')
 const cwd=await fs.realpath(source)
 const rel=p.relative(cwd,await fs.realpath(base))
 if(!rel||(!p.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+p.sep)))throw Error('Choose a build outside the archive folder.')
 report({phase:'Checking installed files'})
 const {files,bytes}=await inventory(cwd,signal,safeEntry)
 if(!files.has(executable.join('/'))||!(await stat(p.join(cwd,'Engine')))?.isDirectory())
  throw Error('Cannot archive an incomplete installation.')
 if(files.has(marker)&&(files.get(marker).bytes>64||(await fs.readFile(p.join(cwd,marker),'utf8')).trim()!==key))
  throw Error('This installation belongs to another build.')
 const disk=await fs.statfs(base)
 if(disk.bavail*disk.bsize<reserve)throw Error('Free some disk space for the compressed backup first.')
 const work=await fs.mkdtemp(p.join(base,'.saving-'+name+'-'))
 const file=p.join(work,name+'.7z'),ctx={tool,cwd,signal,report}
 try{
  // One solid stream and a single LZMA2 coder favor ratio. Cap the dictionary
  // on smaller machines so the launcher and OS remain usable while packing.
  const available=Math.min(os.totalmem()/3,process.availableMemory?.()??os.freemem())
  const dictionary=available>=4*1024**3?'128m':available>=2*1024**3?'64m':'32m'
  const opts=['-t7z','-sccUTF-8','-bsp1','-bso0','-mmt=2']
  await run7z({...ctx,output:file},['a',...opts,'-sse','-mx=9','-m0=LZMA2','-md='+dictionary,'-mfb=273','-ms=on','-mqs=on','--',file,'.'],'Compressing backup')
  await fs.chmod(file,0o600)
  await run7z(ctx,['l','-ba','-slt','-sccUTF-8','-t7z','--',file],'Checking backup contents',new Map(files))
  await run7z(ctx,['t',...opts,'--',file],'Testing compressed data')
  const hash=await digest(file,signal,report)
  report({phase:'Checking for changes'})
  const after=await inventory(cwd,signal,safeEntry)
  if(after.files.size!==files.size||[...files].some(([path,s])=>after.files.get(path)?.stamp!==s.stamp))
   throw Error('Files changed during compression. Close the game and retry. The installation is unchanged.')
  const proof=receipt(profile,key,hash)
  await checkedFolder(p.dirname(proof))
  const checksum=hash+'  '+name+'.7z\n'
  await fs.writeFile(p.join(work,name+'.sha256'),checksum,{mode:0o600,flag:'wx',flush:true})
  const archive=await fs.open(file,'r+')
  try{await archive.sync()}finally{await archive.close()}
  await fs.writeFile(proof,checksum,{mode:0o600,flag:'wx',flush:true}).catch(e=>{if(e.code!=='EEXIST')throw e})
  if(await stat(dir))throw Error('Another backup already exists. No files replaced.')
  signal.throwIfAborted()
  await fs.rename(work,dir)
  return {originalBytes:bytes}
 }finally{await fs.rm(work,{recursive:true,force:true,maxRetries:2})}
}

// Free space and Restore use the same integrity check under the transfer lock.
// Only a backup verified by this profile can be the sole remaining local copy.
async function verifyArchive({root,key,profile,signal,report}){
 const {file,name,sum}=paths(root,key)
 if(!await archiveInfo(root,key))throw Error('Backup missing. Check the Archives folder.')
 const before=stamp(await fs.lstat(file))
 const meta=await stat(sum)
 if(!meta?.isFile()||meta.nlink!==1||meta.size>256)throw Error('The backup needs its original .sha256 file.')
 const checksum=await fs.readFile(sum,'utf8')
 const hash=await digest(file,signal,report)
 if(checksum.trim()!==hash+'  '+name+'.7z')throw Error('Backup checksum mismatch. No game files were changed.')
 const proof=receipt(profile,key,hash),saved=await stat(proof)
 const trusted=saved?.isFile()&&saved.nlink===1&&saved.size<=256&&(await fs.readFile(proof,'utf8')).trim()===checksum.trim()
 async function checkUnchanged(){
  if(!await archiveInfo(root,key)||stamp(await fs.lstat(file))!==before||stamp(await fs.lstat(sum))!==stamp(meta))
   throw Error('The local backup changed. No installed files were removed.')
 }
 return {trusted,checkUnchanged}
}

async function restoreBuild({root,key,dest,profile,tool,signal,report,unpack,findGame,scan}){
 const {file,name}=paths(root,key)
 if(await stat(dest))throw Error('A build folder already exists. No files were replaced.')
 const {trusted,checkUnchanged}=await verifyArchive({root,key,profile,signal,report})
 await checkUnchanged()
 const work=await fs.mkdtemp(p.join(p.dirname(dest),'.restore-'+name+'-'))
 try{
  await unpack(tool,file,work,signal,report,'7z',{keepStore:true})
  await checkUnchanged()
  report({phase:'Checking restored files'})
  const found=await findGame(work,signal)
  // The root is fixed at creation. Keep .egstore intact even when it contains
  // another partial game tree, but never promote a nested copy to the root.
  if(!found.includes(work))throw Error('The backup is missing the game at its root.')
  const id=p.join(work,marker)
  if(await stat(id)){
   if((await fs.lstat(id)).size>64||(await fs.readFile(id,'utf8')).trim()!==key)
    throw Error('This backup belongs to a different build.')
  }else await fs.writeFile(id,key,{flag:'wx'})
  if(!trusted)await scan({root,dir:work,signal,report})
  if(await stat(dest))throw Error('A build folder already exists. No files were replaced.')
  signal.throwIfAborted()
  await fs.rename(work,dest)
 }finally{await fs.rm(work,{recursive:true,force:true,maxRetries:2})}
}
module.exports={paths,archiveInfo,archiveBuild,restoreBuild,verifyArchive}
