// One installer owns the staging directories at a time. Even a priority
// change waits for its checkpoint, cleanup and completion notification.
const fs=require('node:fs/promises')
const p=require('node:path')
const {routes}=require('./download-sources.cjs')
const {releases:catalog}=require('./runtimes.cjs')
const historyLimit=24
const backup=op=>op==='archive'||op==='restore'
const validBytes=n=>Number.isSafeInteger(n)&&n>=0
const downloading=phase=>phase==='Downloading'||phase==='Retrying download'

function itemFor(key,connections=8,choice='auto',fastest){
 const b=catalog.get(key)
 if(!b||b.localOnly||!b.url)throw Error('Unknown download.')
 if(!Number.isSafeInteger(connections)||connections<1)throw Error('Use a positive whole number of connections.')
 routes(b,choice)
 if(fastest!==undefined)routes(b,fastest)
 return {key,op:'download',connections,choice,fastest,source:null,total:b.size,bytes:0,percent:null,phaseBytes:null,phaseTotal:null,
  phase:'Queued',status:'queued',error:null,registrationError:null,canPause:false,startedAt:null,finishedAt:null}
}

// Count new payload, never the bytes already present on a resumed install.
// Disk is logical installer traffic. Some phases (external scanners, 7z)
// expose no byte counters, in which case there is no disk measurement.
function meter(){
 let previous,from,received,written
 const stats={network:0,peak:0,disk:null,samples:[]}
 function reset(){
  if(received||written)sample()
  previous=null
  from=performance.now()
  received=0
  written=null
  stats.network=0
  stats.disk=null
  const cutoff=Date.now()-90000
  while(stats.samples[0]?.at<cutoff)stats.samples.shift()
 }
 function record(m){
  const kind=downloading(m.phase)?'download':m.phase
  if(kind==='Compressing backup'){
   if(validBytes(m.writtenBytes)){
    const baseline=previous?.kind===kind?previous.writtenBytes:0
    written=(written??0)+Math.max(0,m.writtenBytes-baseline)
    previous={kind,writtenBytes:m.writtenBytes}
   }
   return
  }
  if(!['download','Joining','Verifying','Checking backup checksum'].includes(kind)){previous=null;return}
  if(!validBytes(m.bytes))return
  const same=previous?.kind===kind
  const baseline=same?previous.bytes:kind==='Verifying'?0:(m.initialBytes??m.bytes)
  const delta=Math.max(0,m.bytes-baseline)
  if(kind==='download')received+=delta
  const disk=validBytes(m.writtenBytes)?Math.max(0,m.writtenBytes-(same?previous.writtenBytes:0)):delta
  written=(written??0)+disk
  previous={kind,bytes:m.bytes,writtenBytes:m.writtenBytes??0}
 }
 function sample(){
  // The final bucket may end just after a tick. Worker counters arrive in
  // batches, so a nearly empty bucket must not inflate the recorded peak.
  const now=performance.now(),seconds=Math.max(1,(now-from)/1000)
  stats.network=Math.round(received/seconds)
  stats.peak=Math.max(stats.peak,stats.network)
  stats.disk=written===null&&!previous?null:Math.round((written??0)/seconds)
  stats.samples.push({at:Date.now(),network:stats.network,disk:stats.disk})
  if(stats.samples.length>90)stats.samples.shift()
  from=now
  received=0
  written=null
 }
 return {stats,reset,record,sample}
}

function downloadQueue({file,createWorker,checkScanner,prepareLocal,inspect,send,publish}){
 const queued=[],paused=[],history=[]
 const traffic=meter()
 let revision=0,active=null,stopping=null,exiting=false,onIdle,timer
 let saving=Promise.resolve(),saveError=null,lastSave=0
 const worker=createWorker(receive)
 const ready=restore()
 const snapshot=()=>({revision,active,queued,paused,history,stats:traffic.stats,saveError})
 function changed(){
  revision++
  publish(snapshot())
 }
 function persist(){
  lastSave=Date.now()
  // Only install jobs may be restored. Never persist a delete or clear.
  const pending=[...(active?.op==='download'?[active]:[]),...queued,...paused]
  const data=JSON.stringify({pending,history:history.filter(item=>item.op==='download')})
  saving=saving.then(async()=>{
   const tmp=file+'.'+process.pid+'.tmp'
   await fs.mkdir(p.dirname(file),{recursive:true})
   await fs.writeFile(tmp,data,{mode:0o600})
   await fs.rename(tmp,file)
   if(saveError){saveError=null;changed()}
  }).catch(()=>{
   saveError='Could not save the download queue. Check the launcher settings folder.'
   changed()
  })
 }
 async function restore(){
  // Always start idle, including following a crash. A saved file can never
  // initiate network traffic, run a command or choose its own install URL.
  let saved
  try{
   if((await fs.stat(file)).size>2**20)throw Error('Queue too large.')
   saved=JSON.parse(await fs.readFile(file,'utf8'))
  }catch(e){
   if(e.code!=='ENOENT')saveError='Could not read the previous download queue.'
   return
  }
  const seen=new Set()
  for(const [entries,isHistory] of [[saved?.pending,false],[saved?.history,true]]){
   if(!Array.isArray(entries))continue
   for(const row of entries){
    if(!row||seen.has(row.key)||!catalog.has(row.key))continue
    let item
    try{item=itemFor(row.key,row.connections,row.choice)}
    catch{continue}
    // Speed-test hints may expire when mirrors change between releases.
    // Preserve the user's explicit source selection independently.
    if(row.fastest){
     try{routes(catalog.get(row.key),row.fastest);item.fastest=row.fastest}
     catch{}
    }
    seen.add(item.key)
    if(validBytes(row.bytes))item.bytes=Math.min(item.total,row.bytes)
    if(validBytes(row.startedAt))item.startedAt=row.startedAt
    if(isHistory){
     const failed=row.status==='failed'
     item.status=failed?'failed':'complete'
     item.phase=failed?'Failed':'Installed'
     if(validBytes(row.finishedAt))item.finishedAt=row.finishedAt
     for(const name of ['error','registrationError'])if(typeof row[name]==='string')item[name]=row[name].slice(0,512)
     history.push(item)
     if(history.length>=historyLimit)break
    }else{
     item.status='paused'
     item.phase='Paused'
     paused.push(item)
    }
   }
  }
 }
 function take(list,key){
  const i=list.findIndex(row=>row.key===key)
  if(i>=0)return list.splice(i,1)[0]
 }
 function start(item){
  active=item
  item.status='active'
  item.startedAt=Date.now()
  item.phase=({download:'Checking malware scanner',delete:'Deleting',clear:'Clearing partial download',
   archive:'Preparing backup',restore:'Preparing restore',free:'Checking backup before removal'})[item.op]
  item.canPause=item.op==='download'
  item.canCancel=backup(item.op)
  traffic.reset()
  if(item.op==='download'||backup(item.op)||item.op==='free'){
   timer=setInterval(()=>{
    traffic.sample()
    if(Date.now()-lastSave>=5000)persist()
    changed()
   },1000)
   timer.unref()
  }
  // Reserve the slot synchronously, before any asynchronous scanner or I/O
  // check. Concurrent requests can append but cannot launch a second worker.
  run(item)
 }
 async function run(item){
  try{
   if(item.op==='download')await checkScanner()
   const local=item.op==='download'?undefined:await prepareLocal?.(item.op,item.key)
   if(active!==item||stopping)return
   worker.action(item.op,item.key,item.connections,item.choice,item.fastest,local)
  }catch(e){await finishBeforeLaunch(item,e.message)}
 }
 async function finishBeforeLaunch(item,error){
  const state=await inspect(item.key).catch(()=>({}))
  if(active!==item)return
  receive({key:item.key,op:item.op,finished:true,...state,paused:!!stopping,error:stopping?null:error})
 }
 function advance(){
  if(!active&&!exiting&&queued.length)start(queued.shift())
  persist()
  changed()
  if(!active)onIdle?.()
 }
 function update(item,m){
  traffic.record(m)
  if(!stopping)item.phase=m.phase
  if(m.source)item.source=m.source
  if(item.op==='archive'&&validBytes(m.writtenBytes))item.archiveBytes=m.writtenBytes
  if(Number.isSafeInteger(m.connections))item.parallel=m.connections
  if(downloading(m.phase)&&validBytes(m.bytes))item.bytes=Math.min(item.total,m.bytes)
  if(['Joining','Verifying','Extracting','Registering in Core'].includes(m.phase))item.bytes=item.total
  const measured=downloading(m.phase)||m.phase==='Verifying'||m.phase==='Joining'||m.phase==='Checking backup checksum'
  item.phaseBytes=measured&&validBytes(m.bytes)?m.bytes:null
  item.phaseTotal=measured?(m.total||item.total):null
  item.percent=Number.isFinite(m.percent)?m.percent:
   item.phaseBytes!==null&&item.phaseTotal?Math.min(100,100*item.phaseBytes/item.phaseTotal):null
  item.canPause=!stopping&&worker.canPause()
  item.canCancel=!stopping&&!!worker.canCancel?.()
 }
 function receive(m){
  const item=active
  if(!item||item.key!==m.key)return
  if(!m.finished){
   update(item,m)
   send(m)
   changed()
   return
  }
  clearInterval(timer)
  traffic.reset()
  item.canPause=false
  item.canCancel=false
  item.percent=null
  item.phaseBytes=null
  item.phaseTotal=null
  if(validBytes(m.savedBytes))item.bytes=Math.min(item.total,m.savedBytes)
  if(backup(item.op)){
   if(m.paused)m.cancelled=true
   else{
    take(history,item.key)
    if(!m.error&&item.op==='restore')take(paused,item.key)
    item.error=m.error||null
    item.registrationError=m.registrationError||null
    item.finishedAt=Date.now()
    item.status=m.error?'failed':'complete'
    item.phase=m.error?'Failed':item.op==='archive'?'Backup verified':'Restored'
    history.unshift(item)
    if(history.length>historyLimit)history.pop()
   }
  }else if(item.op!=='download'){
   if(!m.error){take(paused,item.key);take(history,item.key)}
  }else if(m.paused&&!m.error){
   if(stopping==='cancel')m.cancelled=true
   else if(stopping==='switch'&&!exiting){
    m.preempted=true
    // A cancelled preflight can still resolve later. Give every attempt a
    // new identity so an old scanner callback cannot launch another worker.
    queued.splice(1,0,{...item,status:'queued',phase:'Queued',parallel:0})
   }else{
    item.status='paused'
    item.phase='Paused'
    paused.unshift(item)
   }
  }else{
   item.error=m.error||null
   item.registrationError=m.registrationError||null
   item.finishedAt=Date.now()
   item.status=m.error?'failed':'complete'
   item.phase=m.error?'Failed':'Installed'
   if(!m.error)item.bytes=item.total
   else if(m.partial===false)item.bytes=0
   history.unshift(item)
   if(history.length>historyLimit)history.pop()
  }
  active=null
  stopping=null
  send(m)
  advance()
 }
 function stop(reason){
  if(stopping||(!active?.canPause&&!(reason==='cancel'&&active?.canCancel)))throw Error('This transfer can no longer be stopped.')
  stopping=reason
  active.status='pausing'
  active.phase=reason==='cancel'?'Cancelling':'Saving progress'
  active.canPause=false
  active.canCancel=false
  if(worker.busy())worker.pause()
  else finishBeforeLaunch(active)
 }
 function request(op,key,connections=8,choice,fastest){
  if(exiting)throw Error('Launcher is closing.')
  if(op==='pause')return control('pause',key)
  if(!catalog.has(key)||!['download','delete','clear','archive','restore','free'].includes(op))throw Error('Unknown transfer.')
  if(catalog.get(key).localOnly&&!['archive','restore','delete','free'].includes(op))throw Error('This build has no download.')
  if(op!=='download'){
   if(active)throw Error('Finish the current transfer first.')
   if(!Number.isSafeInteger(connections)||connections<1)throw Error('Use a positive whole number of connections.')
   start({op,key,connections,bytes:0,total:0,percent:null})
  }else{
   if(active?.key===key||queued.some(row=>row.key===key))throw Error('This build is already in the download queue.')
   const item=itemFor(key,connections,choice,fastest)
   const old=take(paused,key)||take(history,key)
   if(old&&old.status!=='complete')item.bytes=old.bytes
   queued.push(item)
  }
  advance()
  return {accepted:true,queued:active?.key!==key}
 }
 function control(op,key,index){
  if(exiting)throw Error('Launcher is closing.')
  if(op==='clear-history'){
   for(let i=history.length-1;i>=0;i--)if(history[i].status==='complete')history.splice(i,1)
  }
  else if(op==='pause'||op==='cancel'){
   if(active?.key!==key)throw Error('No matching download.')
   stop(op)
  }else if(op==='remove'){
   if(!take(queued,key)&&!take(paused,key)&&!take(history,key))throw Error('No matching download.')
  }else if(op==='move'||op==='next'){
   if(op==='next')index=0
   if(!Number.isSafeInteger(index)||index<0||index>=queued.length)throw Error('Invalid queue position.')
   const item=take(queued,key)
   if(!item)throw Error('This build is not waiting.')
   queued.splice(index,0,item)
  }else if(op==='resume'||op==='now'){
   if(active?.key===key)throw Error('This build is already in use.')
   const old=(op==='now'&&take(queued,key))||take(paused,key)||
    (history.some(row=>row.key===key&&row.op==='download'&&row.status==='failed')&&take(history,key))
   if(!old)throw Error('This download is no longer waiting.')
   const item=itemFor(key,old.connections,old.choice,old.fastest)
   item.bytes=old.bytes
   if(op==='now'){
    queued.unshift(item)
    if(active?.canPause)stop('switch')
   }else queued.push(item)
  }else throw Error('Unknown download action.')
  advance()
  return {accepted:true}
 }
 async function shutdown(){
  exiting=true
  await ready
  if(active){
   if(active.canPause)stop('pause')
   else if(active.canCancel)stop('cancel')
   await new Promise(resolve=>{onIdle=resolve})
  }
  await saving
 }
 return {busy:()=>!!active,canPause:()=>!!active?.canPause,canCancel:()=>!!active?.canCancel,shutdown,
  snapshot:async()=>{await ready;return snapshot()},
  action:async(...args)=>{await ready;return request(...args)},
  control:async(...args)=>{await ready;return control(...args)}}
}
module.exports={downloadQueue}
