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
 assert.deepEqual(await inspect(root,b),{partial:false,managed:false,installed:false,archive:null})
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
test('Two actual game folders still fail the single-install check',{skip:!tool},async t=>{
 const root=await fixture(t)
 for(const name of ['a','b']){
  const folder=p.join(root,name),bin=p.join(folder,'FortniteGame','Binaries','Win64')
  await fs.mkdir(p.join(folder,'Engine'),{recursive:true})
  await fs.mkdir(bin,{recursive:true})
  await fs.writeFile(p.join(bin,'FortniteClient-Win64-Shipping.exe'),'fixture')
 }
 await promisify(execFile)(tool,['a','-t7z','pair.7z','a','b'],{cwd:root,windowsHide:true})
 const data=await fs.readFile(p.join(root,'pair.7z')),b=entry(data)
 await assert.rejects(install({root,b,tool,request:async()=>new Response(data),op:'download',
  signal:new AbortController().signal,report:()=>{}}),/Expected one game folder/)
 assert.equal((await inspect(root,b)).installed,false)
})
for(const fmt of ['7z','zip'])test('Real 7-Zip publishes a validated '+fmt+' archive in a folder with spaces', {skip:!tool},async t=>{
 const root=await fixture(t)
 const exe=p.join('FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe')
 await fs.mkdir(p.join(root,'wrapper','Engine'),{recursive:true})
 await fs.mkdir(p.join(root,'wrapper',p.dirname(exe)),{recursive:true})
 await fs.writeFile(p.join(root,'wrapper',exe),'fixture')
 const stale=p.join(root,'wrapper','.egstore','bps','Install')
 await fs.mkdir(p.join(stale,'Engine'),{recursive:true})
 await fs.mkdir(p.dirname(p.join(stale,exe)),{recursive:true})
 await fs.writeFile(p.join(stale,exe),'unfinished')
 await promisify(execFile)(tool,['a','-t'+fmt,'game.'+fmt,'wrapper'],{cwd:root,windowsHide:true})
 const data=await fs.readFile(p.join(root,'game.'+fmt)),b=entry(data)
 b.url='https://example.invalid/build.'+fmt
 const phases=[]
 const params={root,b,tool,request:async()=>new Response(data),signal:new AbortController().signal,report:m=>phases.push(m.phase),
  scan:async({dir})=>{assert.equal(await fs.readFile(p.join(dir,exe),'utf8'),'fixture');phases.push('Scanned')}}
 await assert.rejects(install({...params,op:'download',scan:async()=>{throw Error('Threat detected')}}),/Threat detected/)
 assert.equal((await inspect(root,b)).installed,false)
 await install({...params,op:'download'})
 assert(phases.includes('Verifying')&&phases.includes('Extracting')&&phases.at(-1)==='Scanned')
 assert.deepEqual(await inspect(root,b),{installed:true,managed:true,partial:false,archive:null})
 const dest=p.join(root,'builds','CL-'+id)
 assert.equal(await fs.readFile(p.join(dest,exe),'utf8'),'fixture')
 await assert.rejects(fs.stat(p.join(dest,'.egstore')),{code:'ENOENT'})
 await assert.rejects(install({...params,op:'delete',platform:'win32',idle:async()=>{throw Error('busy')}}),/busy/)
 await fs.writeFile(p.join(dest,'.chapter1-managed'),'different')
 await assert.rejects(install({...params,op:'delete'}),/managed/)
 await fs.writeFile(p.join(dest,'.chapter1-managed'),id)
 await install({...params,op:'delete',idle:async()=>{}})
 assert.equal((await inspect(root,b)).installed,false)
})

function rangedResponse(data,headers){
 const [,a,z]=/^bytes=(\d+)-(\d*)$/.exec(headers.Range)
 const start=Number(a),end=z?Number(z)+1:data.length
 return new Response(data.subarray(start,end),{status:206,headers:{'Content-Range':'bytes '+a+'-'+(end-1)+'/'+data.length}})
}

test('Native downloader writes concurrent ranges in order with default and custom connection counts',async t=>{
 const root=await fixture(t),data=Buffer.alloc(12*2**20)
 for(let i=0;i<data.length;i+=4096)data.writeUInt32LE(i,i)
 const b=entry(data)
 for(const count of [undefined,12,1]){
  let active=0,peak=0,requests=0
  const path=p.join(root,String(count)+'.7z')
  await download(path,b,new AbortController().signal,()=>{},async(url,{headers})=>{
   active++;requests++;peak=Math.max(peak,active)
   await new Promise(resolve=>setTimeout(resolve,115))
   active--
   return count===1?new Response(data):rangedResponse(data,headers)
  },count)
  assert.equal(peak,count??8)
  assert.equal(requests,peak)
  assert.deepEqual(await fs.readFile(path),data)
  await assert.rejects(fs.stat(path+'.ranges'),{code:'ENOENT'})
 }
})

test('Pausing a sparse native download preserves completed ranges when the count changes',async t=>{
 const root=await fixture(t),path=p.join(root,'resume.7z')
 const data=Buffer.alloc(4*2**20,19),b=entry(data)
 const ctrl=new AbortController()
 const requests=[]
 await assert.rejects(download(path,b,ctrl.signal,()=>{},async(url,{headers,signal})=>{
  if(headers.Range==='bytes=0-2097151'){
   return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  }
  const res=rangedResponse(data,headers)
  const timer=setInterval(async()=>{
   if((await fs.stat(path)).size===data.length){clearInterval(timer);ctrl.abort()}
  },5)
  t.after(()=>clearInterval(timer))
  return res
 },2),{name:'AbortError'})
 await download(path,b,new AbortController().signal,()=>{},async(url,{headers})=>{
  requests.push(headers.Range)
  return rangedResponse(data,headers)
 },1)
 assert.deepEqual(requests,['bytes=0-2097151'])
 assert.deepEqual(await fs.readFile(path),data)
})

test('Native downloader falls back when a fresh server ignores Range, and never discards a partial archive',async t=>{
 const root=await fixture(t),file=p.join(root,'test.7z'),data=Buffer.alloc(2*2**20,9),b=entry(data)
 const request=async()=>new Response(data)
 const signal=new AbortController().signal
 await download(file,b,signal,()=>{},request,2)
 assert.deepEqual(await fs.readFile(file),data)
 await fs.writeFile(file,'partial')
 await assert.rejects(download(file,b,signal,()=>{},request,2),/ignored byte ranges/)
 assert.equal(await fs.readFile(file,'utf8'),'partial')
})

test('Windows counts saved ranges instead of the apparent file length',async t=>{
 const root=await fixture(t),cache=p.join(root,'cache','desktop')
 await fs.mkdir(cache,{recursive:true})
 const file=p.join(cache,id+'.7z'),b={id,size:8_000_000_000}
 // Represent the 2 GB logical length without allocating a large file on Windows.
 const original=fs.lstat
 await fs.writeFile(file,'x')
 t.mock.method(fs,'lstat',async path=>{
  const result=await original(path)
  if(path===file)result.size=2_000_000_000
  return result
 })
 await fs.writeFile(file+'.ranges',JSON.stringify([[0,1_999_934_464],[2_000_000_000,b.size]]))
 assert.equal((await inspect(root,b,'win32')).savedBytes,65536)
 await fs.writeFile(file+'.ranges','broken')
 assert.equal((await inspect(root,b,'win32')).savedBytes,null)
 await fs.unlink(file+'.ranges')
 assert.equal((await inspect(root,b,'win32')).savedBytes,2_000_000_000)
})

test('Native downloads checkpoint progress while the transfer is still running',async t=>{
 const root=await fixture(t),file=p.join(root,'live.7z')
 const data=Buffer.from('abcDEF'),b=entry(data)
 let now=Date.now()
 t.mock.method(Date,'now',()=>now)
 let pending
 const body=async function*(){
  now+=11000
  yield data.subarray(0,3)
  pending=JSON.parse(await fs.readFile(file+'.ranges','utf8'))
  yield data.subarray(3)
 }
 await download(file,b,new AbortController().signal,()=>{},async()=>({
  headers:new Headers(),status:200,body:body()
 }))
 assert.deepEqual(pending,[[3,6]])
 assert.deepEqual(await fs.readFile(file),data)
})

test('No sparse support uses a sequential stream and keeps old partial ranges',async t=>{
 const root=await fixture(t),data=Buffer.alloc(4*2**20,31),b=entry(data)
 const path=p.join(root,'normal.7z')
 const signal=new AbortController().signal
 let prepared=false
 const unsupported=async file=>{
  assert.equal(file,path)
  assert((await fs.stat(file)).isFile())
  prepared=true
  return false
 }
 const requests=[]
 await download(path,b,signal,()=>{},async(url,{headers})=>{
  assert(prepared)
  requests.push(headers.Range)
  return new Response(data)
 },7,false,unsupported)
 assert.deepEqual(requests,[undefined])
 assert.deepEqual(await fs.readFile(path),data)
 // Simulate an interrupted older download. Only the middle chunk was written.
 await fs.writeFile(path,Buffer.concat([Buffer.alloc(1024),data.subarray(1024,2048)]))
 await fs.writeFile(path+'.ranges',JSON.stringify([[0,1024],[2048,2**20],[2**20,b.size]]))
 const resume=[]
 await download(path,b,signal,()=>{},async(url,{headers})=>{
  resume.push(headers.Range)
  return rangedResponse(data,headers)
 },7,false,unsupported)
 assert.deepEqual(resume,['bytes=0-1023','bytes=2048-'])
 assert.deepEqual(await fs.readFile(path),data)
})

test('Pausing with stalled connections releases the lock and saves the completed chunk',
 {timeout:10000},async t=>{
 const root=await fixture(t),cache=p.join(root,'cache','desktop'),file=p.join(cache,id+'.7z')
 const data=Buffer.alloc(4*2**20,17),b=entry(data)
 const ctrl=new AbortController()
 const request=async(url,{headers,signal})=>{
  if(headers.Range==='bytes=0-2097151'){
   return {status:206,headers:new Headers({'Content-Range':'bytes 0-2097151/'+b.size}),
    body:(async function*(){
     yield data.subarray(0,65536)
     ctrl.abort()
     signal.throwIfAborted()
    })()}
  }
  return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
 }
 await assert.rejects(install({root,b,tool:process.execPath,op:'download',signal:ctrl.signal,report:()=>{},connections:2,request}),{name:'AbortError'})
 await assert.rejects(fs.stat(p.join(cache,'native.lock')),{code:'ENOENT'})
 assert.equal((await inspect(root,b,'win32')).savedBytes,65536)
 await download(file,b,new AbortController().signal,()=>{},async(url,{headers})=>{
  assert.equal(headers.Range,'bytes=65536-')
  return rangedResponse(data,headers)
 },1)
 assert.deepEqual(await fs.readFile(file),data)
})

test('On Windows the archive is sparse before a far-ahead write',
 {skip:process.platform!=='win32',timeout:15000},async t=>{
 const root=await fixture(t),file=p.join(root,'large.7z')
 const b={id,url:'https://example.invalid/large.7z',size:13776898044}
 const offset=Math.ceil(b.size/7),ctrl=new AbortController()
 let checked=false
 await assert.rejects(download(file,b,ctrl.signal,()=>{},async(url,{headers,signal})=>{
  if(!headers.Range){ctrl.abort();signal.throwIfAborted()}
  if(headers.Range!=='bytes='+offset+'-'+(2*offset-1)){
   return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  }
  return {status:206,headers:new Headers({'Content-Range':'bytes '+offset+'-'+(2*offset-1)+'/'+b.size}),
   body:(async function*(){
    const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',
     '[int](Get-Item -LiteralPath $env:KTB_TEST_ARCHIVE).Attributes'],{env:{...process.env,KTB_TEST_ARCHIVE:file}})
    checked=!!(Number(stdout.trim())&512)
    if(checked)yield Buffer.alloc(65536,1)
    ctrl.abort()
    signal.throwIfAborted()
   })()}
 },7),{name:'AbortError'})
 assert(checked,'SparseFile attribute missing')
 assert.equal((await fs.stat(file)).size,offset+65536)
 const measure=`Add-Type -Name Disk -Namespace KTB -MemberDefinition '
 [System.Runtime.InteropServices.DllImport("kernel32.dll", ExactSpelling=true, CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
 public static extern uint GetCompressedFileSizeW(string file, System.IntPtr high);'
 [KTB.Disk]::GetCompressedFileSizeW($env:KTB_TEST_ARCHIVE,[IntPtr]::Zero)`
 const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
  Buffer.from(measure,'utf16le').toString('base64')],{env:{...process.env,KTB_TEST_ARCHIVE:file}})
 const allocated=Number(stdout.trim())
 t.diagnostic('Logical bytes '+(offset+65536)+', allocated bytes '+allocated)
 assert(allocated>0&&allocated<=1024*1024)
 const {savedDownload}=require('./native-install.cjs')
 assert.equal((await savedDownload(file,b)).bytes,65536)
})

test('7-Zip archive-open counters do not report false extraction progress',()=>{
 const {extractionPercent}=require('./native-install.cjs')
 assert.equal(extractionPercent(' 90% 4096 Open\b\b\b  0%'),null)
 assert.equal(extractionPercent(' 90% 4096 Open\b\b\b  0%\b  9% 98 - folder/name.json'),9)
 assert.equal(extractionPercent('25% 322 - a\b\b27% 512 - b'),27)
 assert.equal(extractionPercent('100% in the middle of a file name'),null)
})
