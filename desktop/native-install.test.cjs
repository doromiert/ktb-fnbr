const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const {promisify}=require('node:util')
const {execFile}=require('node:child_process')
const {createHash}=require('node:crypto')
const {install,safeEntry,download}=require('./native-install.cjs')
const {inspect,transfers}=require('./transfers.cjs')
const id='3724489'
const tool=process.env.KTB_TEST_7ZIP
async function fixture(t){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'KTB build test '))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 return root
}
const entry=data=>({id,url:'https://example.invalid/build.7z',size:data.length,sha1:createHash('sha1').update(data).digest('hex')})
test('Reject unsafe archive names on Windows and macOS',()=>{
 for(const bad of ['C:\\bad','../other','dir/..','/root','a/b.','CON.dll','aux','dir\\file:stream','a//file','x/.. /foo','x\ny'])assert(!safeEntry(bad),bad)
 assert(safeEntry('CL-3724489\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe'))
})
test('Native transfer can pause, resume by byte range and reject a corrupt archive',async t=>{
 const root=await fixture(t),data=Buffer.from('abcDEF'),b=entry(data)
 const path=p.join(root,'abc.7z')
 await fs.writeFile(path,'abc')
 const abort=new AbortController()
 const pending=download(path,b,abort.signal,()=>{},async(url,opts)=>{
  assert.equal(opts.headers.Range,'bytes=3-')
  abort.abort()
  throw Error('paused')
 })
 await assert.rejects(pending,{name:'AbortError'})
 assert.equal(await fs.readFile(path,'utf8'),'abc')
 await download(path,b,new AbortController().signal,()=>{},async(url,opts)=>{
  assert.equal(opts.headers.Range,'bytes=3-')
  return new Response('DEF',{status:206,headers:{'Content-Range':'bytes 3-5/6'}})
 })
 assert.deepEqual(await fs.readFile(path),data)
 await assert.rejects(install({root,b,tool:process.execPath,op:'download',signal:new AbortController().signal,report:()=>{},request:async()=>new Response('foobar')}),/Checksum mismatch/)
 assert.deepEqual(await inspect(root,b),{partial:false,managed:false,installed:false})
})
for(const platform of ['darwin','win32']){
 test(platform+' worker clears only its own partial archive without Python',async t=>{
  const root=await fixture(t),cache=p.join(root,'cache','desktop')
  await fs.mkdir(cache,{recursive:true})
  await fs.writeFile(p.join(cache,id+'.7z'),'partial')
  await fs.writeFile(p.join(cache,'other.7z'),'other')
  const result=await new Promise(resolve=>{
   const jobs=transfers(root,m=>{if(m.finished)resolve(m)},()=>assert.fail('requested Python'),undefined,platform)
   jobs.action('clear',id)
  })
  assert.equal(result.error,null)
  assert.equal(result.partial,false)
  assert.equal(await fs.readFile(p.join(cache,'other.7z'),'utf8'),'other')
 })
}
test('Real 7-Zip runs in a folder with spaces and publishes only a validated game', {skip:!tool},async t=>{
 const root=await fixture(t)
 const exe=p.join('FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe')
 await fs.mkdir(p.join(root,'wrapper','Engine'),{recursive:true})
 await fs.mkdir(p.join(root,'wrapper',p.dirname(exe)),{recursive:true})
 await fs.writeFile(p.join(root,'wrapper',exe),'fixture')
 await promisify(execFile)(tool,['a','-t7z','game.7z','wrapper'],{cwd:root,windowsHide:true})
 const data=await fs.readFile(p.join(root,'game.7z')),b=entry(data)
 const phases=[]
 const params={root,b,tool,request:async()=>new Response(data),signal:new AbortController().signal,report:m=>phases.push(m.phase)}
 await install({...params,op:'download'})
 assert(phases.includes('Verifying')&&phases.includes('Extracting'))
 assert.deepEqual(await inspect(root,b),{installed:true,managed:true,partial:false})
 const dest=p.join(root,'builds','CL-'+id)
 assert.equal(await fs.readFile(p.join(dest,exe),'utf8'),'fixture')
 await assert.rejects(install({...params,op:'delete',platform:'win32',idle:async()=>{throw Error('busy')}}),/busy/)
 await fs.writeFile(p.join(dest,'.chapter1-managed'),'different')
 await assert.rejects(install({...params,op:'delete'}),/managed/)
 await fs.writeFile(p.join(dest,'.chapter1-managed'),id)
 await install({...params,op:'delete',idle:async()=>{}})
 assert.equal((await inspect(root,b)).installed,false)
})
