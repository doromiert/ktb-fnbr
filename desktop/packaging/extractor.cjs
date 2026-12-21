// Packaging only. The installed launcher never downloads executable helpers.
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {execFile}=require('node:child_process')
const run=require('node:util').promisify(execFile)
const {createHash}=require('node:crypto')
const release='https://github.com/ip7z/7zip/releases/download/26.06/'
const sums={
 '7z2606-extra.7z':'396c180f12d2247c24b0b1fcd482c6fc2a2700f61211ffede1061dd971f5e104',
 '7z2606-mac-x64.tar.xz':'3af68b124052da7fc2a246c96b0bea6a68bfee389baa788f4cead1a133445586',
 '7z2606-mac.tar.xz':'b6f17920b4240940461dac8ef4009891881ac44d2a5ead625ede2ec8472185dd',
 '7z2606-src.tar.xz':'a4e374c8f864f51df48c2cfd0e1413ec3b2ea030deae852d6a655402ebb61ac4'
}
async function archive(name,dir){
 let data
 if(process.env.KTB_7ZIP_ARCHIVES)data=await fs.readFile(path.join(process.env.KTB_7ZIP_ARCHIVES,name))
 else{
  const result=await fetch(release+name,{signal:AbortSignal.timeout(90000)})
  if(!result.ok)throw Error('7-Zip download failed: '+result.status)
  data=Buffer.from(await result.arrayBuffer())
 }
 if(createHash('sha256').update(data).digest('hex')!==sums[name])throw Error('7-Zip checksum mismatch: '+name)
 const dest=path.join(dir,name)
 await fs.writeFile(dest,data)
 return dest
}
async function bundleExtractor(platform,resources,arch){
 if(platform!=='win32'&&platform!=='darwin')return
 const dest=path.join(resources,'ktb-tools')
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ktb-7zip-'))
 try{
  await fs.mkdir(dest,{recursive:true})
  const win=platform==='win32'
  if(arch!=='x64'&&(win||arch!=='arm64'))throw Error('Unsupported extractor architecture: '+arch)
  const source=await archive(win?'7z2606-extra.7z':arch==='x64'?'7z2606-mac-x64.tar.xz':'7z2606-mac.tar.xz',dir)
  if(win){
   const helper=await require('app-builder-lib/out/toolsets/7zip').getPath7za()
   await run(helper,['e','-y',source,'x64/7za.exe','License.txt'],{cwd:dir})
  }else await run('tar',['-xf',source,'7zz','License.txt'],{cwd:dir})
  const tool=win?'7za.exe':'7zz'
  if(!win){
   const image=await fs.readFile(path.join(dir,tool))
   if(image.readUInt32LE(0)!==0xfeedfacf||image.readUInt32LE(4)!==(arch==='x64'?0x1000007:0x100000c))
    throw Error('Wrong 7zz architecture for macOS '+arch)
  }
  await fs.copyFile(path.join(dir,tool),path.join(dest,tool))
  await fs.chmod(path.join(dest,tool),0o755)
  await fs.copyFile(path.join(dir,'License.txt'),path.join(dest,'License.txt'))
  await archive('7z2606-src.tar.xz',dest)
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
module.exports={bundleExtractor}
