const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const p=require('node:path')
const os=require('node:os')
const catalog=require('../catalog.json')
const {epic,samples,reboot,alternates}=require('../download-sources.json')
const {routes,sources,options,pool,testSources,archiveRange}=require('./download-sources.cjs')
const {download}=require('./native-install.cjs')
const {transfers}=require('./transfers.cjs')
const archive=catalog.find(b=>b.id==='3700114'),patch=catalog.find(b=>b.format==='buildpatch')

test('Every download has at least two fixed HTTPS routes to the exact same object',()=>{
 let copies=0,independent=0,wrapped=0
 for(const b of catalog){
  const list=sources(b)
  assert.ok(list.length>=2)
  assert.equal(new Set(list.map(s=>s.id)).size,list.length)
  assert.equal(new Set(list.map(s=>s.label)).size,list.length)
  for(const s of list){
   assert.deepEqual(routes(b,s.id),[s.url||s.id])
   assert.equal(routes(b,'auto',s.id)[0],s.url||s.id)
   assert.ok(!('url' in options(b)[0]))
   if(b.format==='buildpatch'){
    const [path,length]=samples[b.id]
    assert.match(path,/^\d\d\/[A-F0-9]{16}_[A-F0-9]{32}\.chunk$/)
    assert.ok(length>0&&length<2**21)
    assert.ok(epic.includes(s.id))
   }else if(s.id==='builds.rebootfn.org'){
    assert.match(b.sha1,/^[a-f0-9]{40}$/)
    if(reboot[b.id].offset){
     const {offset,size}=archiveRange(b,s.url)
     assert.ok(offset>0&&offset<2048&&size>b.size+offset)
     assert.match(s.url,/^https:\/\/builds\.rebootfn\.org\/windows-[\d.]+\.zip$/)
     assert.match(b.url,/\.7z$/)
     wrapped++
    }else{
     assert.equal(s.url,'https://builds.rebootfn.org/windows-'+b.v+'.zip')
     assert.match(b.url,/\.zip$/)
    }
    independent++
   }else if(alternates[b.id]?.some(copy=>copy.url===s.url)){
    const url=new URL(s.url)
    assert.equal(url.protocol,'https:')
    assert.equal(url.hostname,s.id)
    assert.equal(b.id,'3532353')
   }else{
    assert.match(s.url,/^https:\/\/[a-z0-9]+\.(us|ca)\.archive\.org\/\d+\/items\//)
    assert.equal(s.url.split('/items/')[1],b.url.split('/download/')[1])
    copies++
   }
  }
 }
 assert.equal(copies,736)
 assert.equal(independent-wrapped,19)
 assert.equal(wrapped,Object.values(reboot).filter(v=>v.offset).length)
 assert.equal(wrapped,56)
 assert.equal(Object.keys(samples).length,catalog.filter(b=>b.format==='buildpatch').length)
})
test('Unknown, cross-build and arbitrary URL selections never launch a transfer',()=>{
 const jobs=transfers('/unused',()=>{},()=>assert.fail('worker created'))
 for(const bad of ['https://localhost/a','127.0.0.1','constructor','__proto__',null,[],epic[0],sources(catalog.find(b=>b.s===1))[0].id]){
  assert.throws(()=>jobs.action('download',archive.id,8,bad),/Unknown download source/)
  assert.throws(()=>jobs.action('download',archive.id,8,'auto',bad),/Unknown download source/)
 }
 assert.equal(jobs.busy(),false)
})
test('A late parallel failure does not kick a healthy mirror out of first place',()=>{
 const s=pool(epic)
 s.failed(epic[0]);s.failed(epic[0])
 assert.equal(s.first,epic[1])
 assert.equal(s.next(new Set([epic[1]])),epic[2])
})
test('The speed test validates bounded, same-build byte ranges and handles short and offline mirrors',async()=>{
 const sample=512*1024
 let count=0,time=0
 const results=await testSources(archive,new AbortController().signal,async(url,{headers,redirect})=>{
  assert.equal(headers.Range,'bytes=0-524287')
  assert.equal(redirect,'error')
  assert.equal(headers['Accept-Encoding'],'identity')
  assert.equal(sources(archive)[count++].url,url)
  if(count===3)throw Error('offline')
  return new Response(new Uint8Array(count===1?sample:24),{status:206,headers:{'content-range':'bytes 0-524287/'+archive.size}})
 },()=>time+=10)
 assert.equal(count,3)
 assert.ok(results[0].speed>0)
 assert.deepEqual(results.slice(1).map(m=>m.speed),[null,null])
 const invalid=await testSources(archive,new AbortController().signal,async()=>new Response('no range'))
 assert.ok(invalid.every(r=>r.speed===null))
})
test('CDN measurements tolerate a newer container header and cancel any unread tail',async()=>{
 const [path,size]=samples[patch.id]
 let cancelled=0
 const result=await testSources(patch,new AbortController().signal,async url=>{
  assert.ok(url.endsWith('/ChunksV4/'+path))
  const body=new ReadableStream({
   start(controller){controller.enqueue(new Uint8Array(Math.min(size,512*1024)))},
   cancel(){cancelled++}
  })
  return new Response(body,{status:200,headers:{'content-length':size+4}})
 })
 assert.equal(result.length,3)
 assert.ok(result.every(r=>r.speed>0))
 assert.equal(cancelled,3)
})
test('Closing the speed test aborts all pending requests immediately',async()=>{
 const stop=new AbortController()
 let stopped=0
 const work=testSources(patch,stop.signal,(_url,{signal})=>new Promise((resolve,reject)=>{
  signal.addEventListener('abort',()=>{stopped++;reject(signal.reason)},{once:true})
 }))
 stop.abort()
 await assert.rejects(work,{name:'AbortError'})
 assert.equal(stopped,3)
})
test('Native archive retries the next mirror without discarding a received prefix',async t=>{
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'ktb-source-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=p.join(root,'data'),b={...archive,size:6},seen=[]
 await download(file,b,new AbortController().signal,()=>{},async(url,{headers})=>{
  seen.push([url,headers.Range])
  if(url===archive.url)return new Response('abc')
  return new Response('def',{status:206,headers:{'content-range':'bytes 3-5/6'}})
 },1)
 assert.deepEqual(seen,[[archive.url,undefined],[sources(b)[0].url,'bytes=3-']])
 assert.equal(await fs.readFile(file,'utf8'),'abcdef')
})

test('A direct 7z partial can finish from the stored member inside a Reboot ZIP',async t=>{
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'ktb-wrapped-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=p.join(root,'data'),b={...catalog.find(b=>b.id==='4019403'),size:6}
 await fs.writeFile(file,'abc')
 const {offset,size,url}=reboot[b.id]
 const request=async(target,{headers,redirect})=>{
  assert.equal(target,url)
  assert.equal(redirect,'error')
  assert.equal(headers.Range,'bytes='+(offset+3)+'-'+(offset+5))
  return new Response('def',{status:206,headers:{'content-range':'bytes '+(offset+3)+'-'+(offset+5)+'/'+size}})
 }
 await download(file,b,new AbortController().signal,()=>{},request,1,false,undefined,pool(routes(b,'builds.rebootfn.org')))
 assert.equal(await fs.readFile(file,'utf8'),'abcdef')
 const results=await testSources(b,new AbortController().signal,async(target,{headers})=>{
  if(target!==url)throw Error('offline')
  assert.equal(headers.Range,'bytes='+offset+'-'+(offset+5))
  return new Response('abcdef',{status:206,headers:{'content-range':'bytes '+offset+'-'+(offset+5)+'/'+size}})
 })
 assert.ok(results.find(r=>r.id==='builds.rebootfn.org').speed>0)
})
