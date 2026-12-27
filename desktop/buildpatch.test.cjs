const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const p=require('node:path')
const os=require('node:os')
const {deflateSync}=require('node:zlib')
const {digest,parseManifest,unpackChunk,chunkURL}=require('./buildpatch.cjs')
const {stagingPath}=require('./buildpatch-install.cjs')
const {inspect,transfers}=require('./transfers.cjs')
const {install}=require('./native-install.cjs')

const join=(...args)=>Buffer.concat(args)
const byte=n=>Buffer.from([n])
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b}
const str=s=>s?join(u32(s.length+1),Buffer.from(s+'\0')):u32(0)
const section=(version,raw)=>join(u32(raw.length+5),byte(version),raw)
const hash=data=>Buffer.from(digest('sha1',data),'hex')
const client='FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe'
const engine='Engine/fixture.bin'

// Fully synthetic, including the client. Two files share the first chunk.
// The second chunk uses zlib and a newer header than the manifest recorded.
function fixture({name=engine,link='',offset=0,compressed=true}={}){
 const b={id:'12345678',s:26,v:'26.00',format:'buildpatch',
  url:'https://raw.githubusercontent.com/polynite/fn-releases/'+'f'.repeat(40)+'/manifests/test.manifest'}
 const chunks=['12345678','abcdefgh'].map((value,i)=>{
  const data=Buffer.from(value),body=i?deflateSync(data):data
  const guid=join(u32(i+1),u32(2),u32(3),u32(4)),rolling=u64(100+i)
  const raw=join(u32(0xb1fe3aa2),u32(3),u32(66),u32(body.length),guid,rolling,byte(i),hash(data),byte(3),u32(data.length),body)
  return {guid,data,rolling,raw,length:raw.length-4*i}
 })
 const [a,z]=chunks
 const meta=section(2,join(u32(21),byte(0),u32(9),str('FortniteReleaseBuilds'),str('++Fortnite+Release-26.00-CL-12345678-Windows')))
 const table=section(0,join(u32(2),a.guid,z.guid,a.rolling,z.rolling,hash(a.data),hash(z.data),byte(1),byte(20),
  u32(8),u32(8),u64(a.length),u64(z.length)))
 const part=(c,from,n)=>join(u32(28),c.guid,u32(from),u32(n))
 const files=section(2,join(u32(3),str(name),str(client),str('Engine/empty'),str(link),str(''),str(''),
  hash('123'),hash('45678abcdefgh'),hash(''),Buffer.alloc(3),u32(1),str('base'),u32(0),u32(0),
  u32(1),part(a,offset,3),u32(2),part(a,3,5),part(z,0,8),u32(0)))
 const data=join(meta,table,files),payload=compressed?deflateSync(data):data
 const raw=join(u32(0x44bec00c),u32(41),u32(data.length),u32(payload.length),hash(data),byte(+compressed),u32(21),payload)
 Object.assign(b,{sha256:digest('sha256',raw),manifestSize:raw.length,size:a.length+z.length,expanded:16})
 return {b,raw,a,z}
}

async function setup(t){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'ktb-bp-'))
 t.after(()=>fs.rm(root,{force:true,recursive:true}))
 const {b,raw,a,z}=fixture()
 const urls=parseManifest(raw,b).chunks.map(chunkURL)
 const data=new Map([[b.url,raw],[urls[0],a.raw],[urls[1],z.raw]]),calls=[],log=[]
 async function request(url,{signal,redirect}){
  calls.push(url)
  signal.throwIfAborted()
  assert.equal(redirect,'error')
  assert.ok(data.has(url),'Unexpected source '+url)
  const bytes=data.get(url)
  return new Response(bytes,{headers:{'content-length':String(bytes.length)}})
 }
 const run=(opts={})=>install({root,b,op:'download',signal:new AbortController().signal,request,connections:1,scan:async()=>{},report:msg=>log.push(msg),...opts})
 return {b,root,dir:stagingPath(root,b),dest:p.join(root,'builds','CL-'+b.id),a,z,calls,log,urls,request,run}
}

test('Both manifest encodings, packed and unpacked chunks, offsets and Epic origins',()=>{
 for(const compressed of [true,false]){
  const {raw,b,a,z}=fixture({compressed})
  const {expanded,download,chunks,files}=parseManifest(raw,b)
  assert.equal(expanded,b.expanded)
  assert.equal(download,b.size)
  assert.deepEqual(files.map(f=>f.size),[3,13,0])
  assert.equal(chunks[0].parts.length,2)
  assert.equal(chunks[1].parts[0].position,5)
  assert.equal(chunkURL(chunks[0]),'https://download.epicgames.com/Builds/Fortnite/CloudDir/ChunksV4/01/0000000000000064_00000001000000020000000300000004.chunk')
  assert.deepEqual(unpackChunk(a.raw,chunks[0]),a.data)
  assert.deepEqual(unpackChunk(z.raw,chunks[1]),z.data)
 }
})
test('Wrong build, traversal, links, duplicate paths and malformed data fail closed',()=>{
 for(const opts of [{name:'../oops'},{name:'C:/outside'},{name:'Engine/AUX.txt'},{name:'Engine/EMPTY'},{name:'.chapter1-managed'},
   {link:'elsewhere'},{offset:6}]){
  const {raw,b}=fixture(opts)
  assert.throws(()=>parseManifest(raw,b),/Invalid BuildPatch/)
 }
 const {raw,b,a}=fixture()
 const c=parseManifest(raw,b).chunks[0]
 assert.throws(()=>parseManifest(raw,{...b,id:'9876543'}),/identity/)
 assert.throws(()=>parseManifest(raw.subarray(0,-1),b),/format/)
 raw[16]^=1
 assert.throws(()=>parseManifest(raw,b),/payload/)
 a.raw[66]^=1
 assert.throws(()=>unpackChunk(a.raw,c),/checksum/)
 a.raw[16]^=1
 assert.throws(()=>unpackChunk(a.raw,c),/identity/)
})
test('One transfer installs verified files, records ownership and removes staging',async t=>{
 const {root,b,dir,dest,log,run,calls,urls}=await setup(t)
 await run({connections:128})
 assert.deepEqual(calls,[b.url,...urls])
 assert.deepEqual(await inspect(root,b),{installed:true,managed:true,partial:false,archive:null})
 assert.equal(await fs.readFile(p.join(dest,engine),'utf8'),'123')
 assert.equal(await fs.readFile(p.join(dest,client),'utf8'),'45678abcdefgh')
 assert.equal((await fs.stat(p.join(dest,'Engine/empty'))).size,0)
 assert.deepEqual(log.at(-1),{phase:'Verifying',bytes:16,total:16})
 await assert.rejects(fs.stat(dir),{code:'ENOENT'})
 await assert.rejects(run(),/already exists/)
 await run({op:'delete',idle:async()=>{}})
 assert.equal((await inspect(root,b)).installed,false)
})
async function pause(f){
 const control=new AbortController()
 await assert.rejects(f.run({signal:control.signal,request:async(url,opts)=>{
  if(url===f.urls[1])control.abort()
  return f.request(url,opts)
 }}),{name:'AbortError'})
}
test('A paused build is hidden. Resume uses cached metadata and completed chunks across platforms',async t=>{
 const f=await setup(t)
 await pause(f)
 for(const platform of ['linux','win32','darwin'])
  assert.deepEqual(await inspect(f.root,f.b,platform),{installed:false,managed:false,partial:true,savedBytes:f.a.length,archive:null})
 f.calls.length=0
 await f.run()
 assert.deepEqual(f.calls,[f.urls[1]])
 assert.equal((await inspect(f.root,f.b)).managed,true)
})
test('Interrupted writes are recovered and file verification identifies changed ranges',async t=>{
 const f=await setup(t)
 await pause(f)
 await fs.writeFile(p.join(f.dir,'game',engine),'bad')
 await assert.rejects(f.run(),/checksum mismatch/)
 assert.equal((await inspect(f.root,f.b)).savedBytes,f.z.length)
 f.calls.length=0
 await f.run()
 assert.deepEqual(f.calls,[f.urls[0]])
 assert.equal(await fs.readFile(p.join(f.dest,engine),'utf8'),'123')
})
test('Clearing a transfer is scoped to an owned staging folder, with no links followed',async t=>{
 const f=await setup(t)
 await pause(f)
 const unrelated=p.join(f.root,'unrelated')
 await fs.writeFile(unrelated,'keep')
 await fs.link(unrelated,p.join(f.dir,'game','extra'))
 await assert.rejects(f.run(),/Unexpected file/)
 await fs.unlink(p.join(f.dir,'game','extra'))
 await fs.unlink(p.join(f.dir,'game',engine))
 await fs.link(unrelated,p.join(f.dir,'game',engine))
 await assert.rejects(f.run(),/Unexpected file/)
 await fs.writeFile(p.join(f.dir,'owner'),'other')
 await assert.rejects(f.run({op:'clear'}),/Unexpected file/)
 await fs.writeFile(p.join(f.dir,'owner'),f.b.id)
 await f.run({op:'clear'})
 assert.equal((await inspect(f.root,f.b)).partial,false)
 assert.equal(await fs.readFile(unrelated,'utf8'),'keep')
})
test('A manually pinned CDN stays pinned on failures. A transient failure resumes safely',async t=>{
 const f=await setup(t)
 const choice='download.epicgames.com'
 let attempts=0
 await assert.rejects(f.run({choice,request:(url,opts)=>{
  if(url===f.urls[1]){attempts++;return new Response(null,{status:403})}
  return f.request(url,opts)
 }}),/unavailable at download\.epicgames\.com/)
 assert.equal(attempts,1)
 assert.equal((await inspect(f.root,f.b)).savedBytes,f.a.length)
 await f.run({choice,request:(url,opts)=>++attempts===2?new Response(null,{status:503}):f.request(url,opts)})
 assert.equal(attempts,3)
 assert.ok(f.log.some(m=>m.phase==='Retrying download'))
})
test('Checks the pinned manifest before requesting any chunks',async t=>{
 const f=await setup(t)
 await assert.rejects(f.run({b:{...f.b,sha256:'f'.repeat(64)}}),/Manifest checksum/)
 assert.deepEqual([...new Set(f.calls)],[f.b.url,'https://cdn.jsdelivr.net/gh/polynite/fn-releases@'+'f'.repeat(40)+'/manifests/test.manifest'])
 assert.equal((await inspect(f.root,f.b)).installed,false)
 await assert.rejects(f.run({b:{...f.b,url:'https://example.com/manifest'}}),/Invalid manifest source/)
})
test('Auto falls back from corrupt metadata and a missing chunk and sticks with the working host',async t=>{
 const f=await setup(t),seen=[]
 await f.run({request:(url,opts)=>{
  const {hostname,pathname}=new URL(url)
  seen.push(hostname)
  if(url===f.b.url)return new Response('bad pin')
  if(hostname==='cdn.jsdelivr.net')return f.request(f.b.url,opts)
  if(hostname==='download.epicgames.com')return new Response(null,{status:404})
  return f.request('https://download.epicgames.com'+pathname,opts)
 }})
 assert.deepEqual(seen,['raw.githubusercontent.com','cdn.jsdelivr.net','download.epicgames.com','fastly-download.epicgames.com','fastly-download.epicgames.com'])
 assert.ok(f.log.some(m=>m.phase==='Retrying download'&&m.source==='fastly-download.epicgames.com'))
 assert.equal(await fs.readFile(p.join(f.dest,client),'utf8'),'45678abcdefgh')
})
test('Manual mirror can finish a partial build from a different host without repeating good chunks',async t=>{
 const f=await setup(t),choice='epicgames-download1.akamaized.net'
 await pause(f)
 const urls=[]
 await f.run({choice,request:(url,opts)=>{
  urls.push(url)
  return f.request(url.replace(choice,'download.epicgames.com'),opts)
 }})
 assert.deepEqual(urls,[f.urls[1].replace('download.epicgames.com',choice)])
})
test('A failed scan leaves a verified build private and resumable, including on an offline retry',async t=>{
 const f=await setup(t)
 await assert.rejects(f.run({scan:async({dir})=>{
  assert.equal(await fs.readFile(p.join(dir,engine),'utf8'),'123')
  await assert.rejects(fs.stat(p.join(dir,'.chapter1-managed')),{code:'ENOENT'})
  throw Error('Scanner blocked install')
 }}),/Scanner blocked install/)
 assert.deepEqual(await inspect(f.root,f.b),{installed:false,managed:false,partial:true,savedBytes:f.b.size,archive:null})
 await f.run({request:()=>assert.fail('downloaded again')})
 assert.equal((await inspect(f.root,f.b)).managed,true)
})
test('Every desktop platform uses the BuildPatch worker to clear its own partial data',async t=>{
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'ktb-bp-worker-'))
 t.after(()=>fs.rm(root,{force:true,recursive:true}))
 const b=require('../catalog.json').find(x=>x.format==='buildpatch')
 for(const platform of ['linux','darwin','win32']){
  const dir=stagingPath(root,b)
  await fs.mkdir(dir,{recursive:true})
  await fs.writeFile(p.join(dir,'owner'),b.id)
  const result=await new Promise(resolve=>{
   const job=transfers(root,m=>{if(m.finished)resolve(m)},()=>assert.fail('wrong worker'),undefined,platform)
   job.action('clear',b.id)
  })
  assert.equal(result.error,null)
  assert.equal(result.partial,false)
  await assert.rejects(fs.stat(dir),{code:'ENOENT'})
 }
})
