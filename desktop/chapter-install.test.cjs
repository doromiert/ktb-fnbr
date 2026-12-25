const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const {createHash}=require('node:crypto')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {installChapter}=require('./chapter-install.cjs')
const {bundle,chapterReady}=require('./runtimes.cjs')

const id='9562734',tool=process.env.KTB_TEST_7ZIP
const skip=!['win32','linux'].includes(process.platform)
const digest=data=>createHash('sha256').update(data).digest('hex')
const archive=data=>({url:'https://example.invalid/runtime.zip',bytes:data.length,sha256:digest(data)})
async function temp(t){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'KTB runtime '))
 t.after(()=>fs.rm(root,{force:true,recursive:true}))
 return root
}
test('Chapter setup refuses unknown builds and preserves an existing runtime',{skip},async t=>{
 const root=await temp(t),args=[()=>{},new AbortController().signal,{request:()=>assert.fail('downloaded')}]
 for(const key of ['4019403','../x','12170032'])await assert.rejects(installChapter(root,key,...args),/Unsupported/)
 await fs.mkdir(bundle(root),{recursive:true})
 await fs.writeFile(p.join(bundle(root),'keep'),'private')
 await assert.rejects(installChapter(root,id,...args),/older or incomplete/)
 assert.equal(await fs.readFile(p.join(bundle(root),'keep'),'utf8'),'private')
})
test('Cancelled, incomplete, oversized and corrupt downloads never reach extraction',{skip},async t=>{
 const root=await temp(t),data=Buffer.from('test')
 for(const [part,error] of [['tes',/failed verification/],['tesx',/failed verification/],['test!',/size/],['abort',/abort/i]]){
  const c=new AbortController()
  const request=async()=>{if(part==='abort')c.abort();return {ok:true,body:[Buffer.from(part)]}}
  await assert.rejects(installChapter(root,id,()=>{},c.signal,{archive:archive(data),request}),error)
  assert.deepEqual(await fs.readdir(p.dirname(bundle(root))),[])
 }
})
test('Verified chapter setup publishes a working bundle once',{skip:skip||!tool},async t=>{
 const root=await temp(t),src=p.join(root,'src'),out=bundle(src),sha256={}
 await fs.mkdir(p.join(out,'backend','src'),{recursive:true})
 await fs.mkdir(p.join(out,'backend','node_modules','express'),{recursive:true})
 for(const name of ['KtbHost.exe','Core.dll','CoreClient.dll','CoreRedirect.dll','backend/src/main.js','backend/node_modules/express/package.json']){
  await fs.writeFile(p.join(out,name),name)
  sha256[name]=digest(name)
 }
 await fs.writeFile(p.join(out,'runtime.json'),JSON.stringify({version:1,builds:[id],sha256}))
 const zip=p.join(root,'test.zip')
 await promisify(execFile)(tool,['a','-tzip',zip,'core-chapters'],{cwd:p.dirname(out),windowsHide:true})
 const data=await fs.readFile(zip),messages=[]
 let count=0
 const request=async()=>{count++;return {ok:true,body:[data.subarray(0,40),data.subarray(40)]}}
 for(let i=0;i<2;i++)await installChapter(root,id,m=>messages.push(m),new AbortController().signal,{request,tool,archive:archive(data)})
 assert.equal(count,1)
 assert.equal(await chapterReady(root,process.platform,id),true)
 assert.deepEqual(await fs.readdir(p.dirname(bundle(root))),['core-chapters'])
 assert.match(messages.join(' '),/Downloading.*Checking.*Extracting/)
})
