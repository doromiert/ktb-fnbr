// Only the packaged catalog supplies paths. The renderer can select a host
// for this changelist, never a URL, a filename or a different build.
const {epic,archives,alternates,samples,reboot}=require('../download-sources.json')
const cloud='/Builds/Fortnite/CloudDir/ChunksV4/'
const labels=['Epic Games','Fastly','Akamai']
const host=url=>new URL(url).hostname
function sources(b){
 if(b.format==='buildpatch')return epic.map((id,i)=>({id,label:labels[i]}))
 const name=b.url?.match(/^https:\/\/archive\.org\/download\/([^/]+)\//)?.[1]
 const all=archives[name]||[]
 const regions={}
 const result=all.map(item=>{
  const [id,shard]=item.split('/')
  const region=id.split('.')[1].toUpperCase()
  regions[region]=(regions[region]||0)+1
  const label='Archive '+region+(all.filter(v=>v.includes('.'+region.toLowerCase()+'.')).length>1?' '+regions[region]:'')
  return {id,label,url:'https://'+id+'/'+shard+'/items/'+b.url.slice('https://archive.org/download/'.length)}
 })
 // An identical archive may have a different filename on another provider.
 // All routes still share the catalog's size, checksum and saved ranges.
 for(const {label,url} of alternates[b.id]||[])result.push({id:host(url),label,url})
 const backup=reboot[b.id]
 if(backup&&name)result.push({id:host(backup.url),label:'Reboot',url:backup.url})
 return result
}
// Some mirrors wrap the exact catalog 7z in an uncompressed ZIP member.
// Only fetch that member. Saved ranges and the SHA-1 always describe the
// original 7z so a paused transfer can move between containers.
function archiveRange(b,url){
 const backup=reboot[b.id]
 if(!backup?.offset||backup.url!==url)return {offset:0,size:b.size}
 return {offset:backup.offset,size:backup.size}
}
function options(b){
 return sources(b).map(({id,label})=>({id,label}))
}
function routes(b,choice='auto',fastest){
 const patch=b.format==='buildpatch',list=sources(b)
 const selected=list.find(s=>s.id===choice)
 if(choice!=='auto'&&!selected)throw Error('Unknown download source for this build.')
 const value=s=>patch?s.id:s.url
 if(selected)return [value(selected)]
 const first=list.find(s=>s.id===fastest)
 const order=list.filter(s=>s!==first).map(value)
 // Keep the canonical Archive redirector in case storage moves to new hosts.
 if(!patch)first?order.push(b.url):order.unshift(b.url)
 if(first)order.unshift(value(first))
 return order
}

// Keep a working mirror first across parallel requests. Late failures on
// another connection must not advance past a new, healthy first choice.
function pool(urls){
 const order=[...urls]
 return {
  get first(){return order[0]},
  next(tried){return order.find(url=>!tried.has(url))},
  failed(url){if(order[0]===url)order.push(order.shift())},
  count:order.length
 }
}

// Estimate end-to-end speed including connection setup. The game installer
// always rechecks the actual download separately.
async function measure(b,source,signal,request,now){
 const patch=b.format==='buildpatch'
 const [path,length]=patch?samples[b.id]:['',b.size]
 const url=patch?'https://'+source.id+cloud+path:source.url
 const {offset,size}=patch?{offset:0,size:length}:archiveRange(b,url)
 const limit=Math.min(length,512*1024)
 const end=offset+limit-1
 const cancel=new AbortController()
 const stop=AbortSignal.any([signal,cancel.signal,AbortSignal.timeout(6000)])
 const start=now()
 try{
  stop.throwIfAborted()
  const res=await request(url,{signal:stop,redirect:'error',
   headers:{Range:'bytes='+offset+'-'+end,'Accept-Encoding':'identity'}})
  const full=n=>n===size||(patch&&n===size+4)
  // Some Epic endpoints send the complete, small chunk for a range request.
  const range=res.headers.get('content-range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i)
  const valid=res.status===206&&range&&+range[1]===offset&&+range[2]===end&&full(+range[3])||
   patch&&res.status===200&&full(Number(res.headers.get('content-length')))
  if(!valid){await res.body?.cancel();return null}
  let bytes=0
  for await(const part of res.body){
   stop.throwIfAborted()
   bytes+=part.byteLength
   if(bytes>=limit)return Math.round(limit*1000/Math.max(1,now()-start))
  }
  return null
 }catch{return null}
 finally{cancel.abort()}
}
async function testSources(b,signal,request=fetch,now=()=>performance.now()){
 const results=await Promise.all(sources(b).map(async s=>({
  id:s.id,speed:await measure(b,s,signal,request,now)
 })))
 signal.throwIfAborted()
 return results
}
module.exports={sources,options,routes,pool,host,testSources,archiveRange}

// The optional Linux web manager uses the same bounded test on Auto.
if(require.main===module){
 const b=require('../catalog.json').find(b=>b.id===process.argv[3])
 if(!b)throw Error('Unknown download.')
 const control=new AbortController()
 const stop=()=>control.abort()
 process.stdin.on('data',stop).on('end',stop)
 testSources(b,control.signal).then(result=>{
  const first=result.filter(r=>r.speed).sort((a,b)=>b.speed-a.speed)[0]
  process.stdout.write(JSON.stringify({complete:true,fastest:first?.id})+'\n')
 }).catch(()=>{process.exitCode=1}).finally(()=>process.stdin.destroy())
}
