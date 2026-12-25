const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const {createHash}=require('node:crypto')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {installChapter,installRadarnite,radarRelease}=require('./chapter-install.cjs')
const {bundle,chapterReady,radarBundle,radarnite,radarBuild,linkRadarBuild,addFolder,client}=require('./runtimes.cjs')

const id='9562734',tool=process.env.KTB_TEST_7ZIP
const skip=!['win32','linux'].includes(process.platform)
const digest=data=>createHash('sha256').update(data).digest('hex')
const archive=data=>({url:'https://example.invalid/runtime.zip',bytes:data.length,sha256:digest(data)})
async function temp(t){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'KTB runtime '))
 t.after(()=>fs.rm(root,{force:true,recursive:true}))
 return root
}
test('Radarnite setup is limited to its supported clients, never replacing an existing install',{skip},async t=>{
 const root=await temp(t),args=[()=>{},new AbortController().signal,{request:()=>assert.fail('downloaded')}]
 for(const key of ['4019403','../x','9562734','31511038','61568780'])
  await assert.rejects(installRadarnite(root,key,...args),/Unsupported/)
 await fs.mkdir(radarBundle(root),{recursive:true})
 await fs.writeFile(p.join(radarBundle(root),'config.json'),'keep')
 await assert.rejects(installRadarnite(root,'17388565',...args),/older or incomplete/)
 assert.equal(await fs.readFile(p.join(radarBundle(root),'config.json'),'utf8'),'keep')
 assert.equal(new URL(radarRelease.url).hostname,'github.com')
 assert.match(radarRelease.sha256,/^[a-f0-9]{64}$/)
})
test('Portable Radarnite verifies the entire bundle and indexes a local folder only on Play',{skip:skip||!tool},async t=>{
 const root=await temp(t),src=p.join(root,'unpacked'),id='17388565',b={id}
 const file=async name=>{
  await fs.mkdir(p.dirname(name),{recursive:true})
  await fs.writeFile(name,'fixture')
 }
 const setup=async zip=>{
  await promisify(execFile)(tool,['a','-tzip',zip,'.'],{cwd:src,windowsHide:true})
  const data=await fs.readFile(zip)
  return installRadarnite(root,id,()=>{},new AbortController().signal,
   {archive:archive(data),request:async()=>({ok:true,body:[data]}),tool,scan:async()=>{}})
 }
 await file(p.join(src,'RadarniteLauncher.exe'))
 await assert.rejects(setup(p.join(root,'incomplete.zip')),/Incomplete Radarnite/)
 assert.deepEqual(await fs.readdir(p.dirname(radarBundle(root))),[])
 for(const f of ['radarnite-play.exe','node/node.exe','backend/server.mjs','backend/progress.mjs','gameserver/radarnite-server.dll','redirect/fnredirect.dll'])
  await file(p.join(src,f))
 await setup(p.join(root,'portable.zip'))
 const host=await radarnite(root)
 assert.ok(host.managed&&!host.botsAI)
 assert.deepEqual(await fs.readdir(host.folder),[])
 const alias=p.join(host.folder,'CL-'+id)
 for(const name of ['My earlier game','My other disk']){
  const game=p.join(root,name)
  await file(p.join(game,...client))
  assert.equal(await radarBuild(host,game,b),false)
  await fs.mkdir(p.join(game,'Engine'))
  assert.equal(await radarBuild(host,game,b),true)
  await linkRadarBuild(host,game,b)
  await linkRadarBuild(host,game,b)
  assert.equal(await fs.realpath(alias),await fs.realpath(game))
 }
 assert.equal(await fs.readFile(p.join(root,'My earlier game',...client),'utf8'),'fixture')
 await addFolder(root,id,p.join(root,'My earlier game'))
 await addFolder(root,id,null)
 assert.equal(await fs.realpath(alias),await fs.realpath(p.join(root,'My other disk')))
 await addFolder(root,id,p.join(root,'My other disk'))
 await addFolder(root,id,null)
 await assert.rejects(fs.lstat(alias),{code:'ENOENT'})
 assert.equal(await fs.readFile(p.join(root,'My other disk',...client),'utf8'),'fixture')
 await file(alias)
 await assert.rejects(linkRadarBuild(host,p.join(root,'My earlier game'),b),/occupied/)
 assert.equal(await fs.readFile(alias,'utf8'),'fixture')
 await installRadarnite(root,id,()=>{},new AbortController().signal,{request:()=>assert.fail('downloaded twice')})
})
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
 const options={request,tool,archive:archive(data)}
 await assert.rejects(installChapter(root,id,()=>{},new AbortController().signal,
  {...options,scan:async()=>{throw Error('Threat detected')}}),/Threat detected/)
 assert.equal(await chapterReady(root,process.platform,id),false)
 for(let i=0;i<2;i++)await installChapter(root,id,m=>messages.push(m),new AbortController().signal,{...options,scan:async()=>{}})
 assert.equal(count,2)
 assert.equal(await chapterReady(root,process.platform,id),true)
 assert.deepEqual(await fs.readdir(p.dirname(bundle(root))),['core-chapters'])
 assert.match(messages.join(' '),/Downloading.*Checking.*Extracting/)
})
