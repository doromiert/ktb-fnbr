let downloadQueueState=null
const downloadActionPending=new Map()
let downloadStructure=''
let queueStructure=''

function downloadBuild(key){return builds.find(build=>String(build.id)===String(key))}
function downloadItem(key){
 const state=downloadQueueState
 return state&&[state.active,...state.queued,...state.paused,...state.history.filter(item=>item.op==='download')].filter(Boolean).find(item=>String(item.key)===String(key))
}
function activeDownloadCount(){
 if(!downloadQueueState)return 0
 return (downloadQueueState.active?1:0)+downloadQueueState.queued.length+downloadQueueState.paused.length
}
function downloadNavLabel(){
 const count=activeDownloadCount()
 return 'Downloads'+(count?'<span class="nav-count" aria-label="'+count+' transfers">'+count+'</span>':'')
}
function downloadRate(bytes){return bytes==null?'Unavailable':downloadAmount(Math.max(0,bytes))+'/s'}
function downloadOperation(item){return ({download:'Download',delete:'Delete',clear:'Clear saved data',archive:'Local backup',restore:'Local restore',free:'Free space'})[item.op]||'Transfer'}
function downloadTitle(item){
 const build=downloadBuild(item.key)
 return build?title(build.s)+' · v'+build.v:'CL '+item.key
}
function downloadSubtitleText(item){
 const build=downloadBuild(item.key)
 const parts=[downloadOperation(item)]
 if(build)parts.push('CL '+build.id)
 if(item.source)parts.push(item.source)
 if(item.parallel)parts.push(item.parallel+(item.parallel===1?' connection':' connections'))
 return parts.join(' · ')
}
function downloadSubtitle(item){return esc(downloadSubtitleText(item))}
function downloadProgress(item){
 if(item.percent!=null)return Math.max(0,Math.min(100,item.percent))
 return item.total>0?Math.max(0,Math.min(100,item.bytes/item.total*100)):null
}
function downloadProgressLabel(item){
 const percent=downloadProgress(item)
 if(item.phase==='Compressing backup'&&item.archiveBytes)return downloadAmount(item.archiveBytes)+' written'+(percent==null?'':' · '+percent.toFixed(0)+'%')
 if(item.phaseBytes!=null&&item.phaseTotal>0)return downloadAmount(item.phaseBytes)+' / '+downloadAmount(item.phaseTotal)+(percent==null?'':' · '+percent.toFixed(1)+'%')
 if(['Downloading','Retrying download'].includes(item.phase)&&item.bytes!=null&&item.total>0)return downloadAmount(item.bytes)+' / '+downloadAmount(item.total)+(percent==null?'':' · '+percent.toFixed(1)+'%')
 return percent==null?(item.phase||item.status):percent.toFixed(1)+'%'
}
function graphPath(values,peak,width=720,height=176){
 if(values.length<2)return ''
 peak=Math.max(1,peak)
 return values.map((value,index)=>{
  const x=index/(values.length-1)*width
  const y=height-Math.max(0,value)/peak*height
  return (index?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)
 }).join(' ')
}
function throughputGraph(state){
 const samples=state?.stats?.samples||[]
 const network=samples.map(sample=>sample.network||0)
 const disk=samples.map(sample=>sample.disk||0)
 const diskAvailable=samples.some(sample=>sample.disk!=null)
 const peak=Math.max(0,...network,...(diskAvailable?disk:[]))
 const networkPath=graphPath(network,peak),diskPath=diskAvailable?graphPath(disk,peak):''
 const label=samples.length<2?'Waiting for transfer data':downloadRate(peak)+' graph maximum'
 return '<div class="throughput-graph" id="throughput-graph" role="img" aria-label="Transfer throughput over the last '+Math.max(0,samples.length-1)+' seconds. '+esc(label)+'.">'+
  '<div class="graph-scale"><span>'+esc(downloadRate(peak))+'</span><span>0 B/s</span></div><svg viewBox="0 0 720 176" preserveAspectRatio="none" aria-hidden="true">'+
  '<g class="graph-grid"><path d="M0 44H720M0 88H720M0 132H720"/><path d="M180 0V176M360 0V176M540 0V176"/></g>'+
  (diskPath?'<path class="graph-disk" d="'+diskPath+'"/>':'')+(networkPath?'<path class="graph-network" d="'+networkPath+'"/>':'')+'</svg>'+
  (samples.length<2?'<div class="graph-empty">'+label+'</div>':'')+'</div>'
}
function queueButton(op,key,label,cls='',index,ariaLabel=''){
 const pending=downloadActionPending.has(String(key))
 const suffix=index==null?'':'|'+index
 return '<button class="'+cls+'" data-act="queue|'+op+'|'+esc(key)+suffix+'" '+(ariaLabel?'aria-label="'+esc(ariaLabel)+'" title="'+esc(ariaLabel)+'" ':'')+(pending?'disabled aria-busy="true"':'')+'>'+label+'</button>'
}
function disabledQueueButton(label,ariaLabel){return '<button class="icon-button" disabled aria-label="'+ariaLabel+'" title="'+ariaLabel+'">'+label+'</button>'}
function activeDownload(item,state){
 if(!item)return '<section class="download-card download-idle"><div><span class="eyebrow">No active transfer</span><h2>Queue is ready</h2><p>Add any game version from its Install manager. Downloads can continue one after another.</p></div>'+act('seasons','Browse versions','blue')+'</section>'
 const build=downloadBuild(item.key),progress=downloadProgress(item)
 const phase=item.phase||'Preparing'
 return '<section class="download-card active-download" aria-labelledby="active-download-title">'+
  '<div class="active-summary"><div><span class="eyebrow" id="active-download-phase">'+esc(phase)+'</span><h2 id="active-download-title">'+esc(downloadTitle(item))+'</h2><p id="active-download-detail">'+downloadSubtitle(item)+'</p></div>'+
  '<div class="download-actions">'+(item.op==='download'?act('open-cache','Open download folder','quiet'):'')+(item.canPause?queueButton('pause',item.key,'Pause','secondary'):'')+
  (item.canPause||item.canCancel?queueButton('cancel',item.key,'Cancel','quiet danger-text'):'<span class="locked-phase">Finishing this step…</span>')+'</div></div>'+
  '<div class="download-metrics"><div><span>Network</span><strong id="download-network">'+esc(downloadRate(state.stats.network))+'</strong></div><div><span>Peak</span><strong id="download-peak">'+esc(downloadRate(state.stats.peak))+'</strong></div><div><span>Disk activity</span><strong id="download-disk">'+esc(downloadRate(state.stats.disk))+'</strong></div></div>'+
  throughputGraph(state)+'<div class="graph-legend"><span class="network-key">Network</span><span class="disk-key">Disk activity</span><span>Last 90 seconds</span></div>'+
  '<div class="active-progress"><div class="row"><strong id="download-progress-phase">'+esc(phase)+'</strong><span id="download-progress-label">'+esc(downloadProgressLabel(item))+'</span></div><progress id="download-progress" max="100" value="'+(progress??0)+'" '+(progress==null?'class="indeterminate"':'')+' aria-label="'+esc(phase)+'"></progress></div>'+
  (item.error?'<div class="download-alert" role="alert">'+esc(item.error)+'</div>':'')+'</section>'
}
function queuedDownload(item,index,total){
 const progress=downloadProgress(item),pending=downloadActionPending.has(String(item.key))
 return '<li class="queue-item" '+(pending?'aria-busy="true"':'')+'><div class="queue-position" aria-hidden="true">'+(index+1)+'</div><div class="queue-copy"><strong>'+esc(downloadTitle(item))+'</strong><span>'+downloadSubtitle(item)+'</span>'+
  (progress==null?'':'<progress max="100" value="'+progress+'" aria-label="Saved '+progress.toFixed(1)+' percent"></progress>')+'</div><div class="queue-state"><strong>Queued</strong><span>'+esc(downloadProgressLabel(item))+'</span></div><div class="queue-actions" aria-label="Priority for '+esc(downloadTitle(item))+'">'+
  queueButton('now',item.key,'Download now','quiet')+queueButton('next',item.key,'Next','quiet')+
  (index===0?disabledQueueButton('↑','Already first in queue'):queueButton('move',item.key,'↑','icon-button',index-1,'Move earlier'))+
  (index===total-1?disabledQueueButton('↓','Already last in queue'):queueButton('move',item.key,'↓','icon-button',index+1,'Move later'))+
  queueButton('remove',item.key,'Remove','quiet danger-text')+'</div></li>'
}
function attentionDownload(item){
 const registration=!!item.registrationError,failed=item.status==='failed'||registration,message=item.error||item.registrationError
 if(['archive','restore'].includes(item.op)&&!registration){
  return '<li class="queue-item attention-item"><div class="status-mark failed" aria-hidden="true">!</div><div class="queue-copy"><strong>'+esc(downloadTitle(item))+'</strong><span>'+esc(message)+'</span></div><div class="queue-state"><strong>'+downloadOperation(item)+'</strong></div><div class="queue-actions">'+
   act('season-'+downloadBuild(item.key).s,'Manage','secondary')+queueButton('remove',item.key,'Dismiss','quiet')+'</div></li>'
 }
 return '<li class="queue-item attention-item"><div class="status-mark '+(failed?'failed':'paused')+'" aria-hidden="true">'+(failed?'!':'Ⅱ')+'</div><div class="queue-copy"><strong>'+esc(downloadTitle(item))+'</strong><span>'+(message?esc(message):failed?'Transfer failed':'Paused · progress kept')+'</span></div><div class="queue-state"><strong>'+(failed?'Needs attention':'Paused')+'</strong><span>'+esc(downloadProgressLabel(item))+'</span></div><div class="queue-actions">'+
  (registration?act('register-'+item.key,'Retry registration','secondary'):queueButton('resume',item.key,failed?'Retry':'Resume','secondary'))+(registration?'':queueButton('now',item.key,'Run now','quiet'))+queueButton('remove',item.key,'Remove','quiet danger-text')+'</div></li>'
}
function historyDownload(item){
 const complete=item.status==='complete'
 return '<li class="history-item"><span class="status-mark '+(complete?'complete':'failed')+'" aria-hidden="true">'+(complete?'✓':'!')+'</span><div><strong>'+esc(downloadTitle(item))+'</strong><span>'+esc(item.phase||(complete?'Complete':'Failed'))+'</span></div><time>'+(item.finishedAt?new Date(item.finishedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'')+'</time>'+queueButton('remove',item.key,'Remove','quiet')+'</li>'
}
function downloadsPage(){
 if(!downloadQueueState)return '<section class="page downloads-page"><div class="downloads-heading"><div><span class="eyebrow">Transfers</span><h1>Downloads</h1></div></div><div class="download-card loading-downloads" role="status">Reading transfer queue…</div></section>'
 const state=downloadQueueState,queued=state.queued||[],history=state.history||[]
 const attention=[...(state.paused||[]),...history.filter(item=>item.status==='failed'||item.registrationError)]
 const completed=history.filter(item=>item.status!=='failed'&&!item.registrationError)
 return '<section class="page downloads-page"><div class="downloads-heading"><div><span class="eyebrow">Game library</span><h1>Downloads</h1><p>Install several versions in one queue and choose what runs next.</p></div>'+act('open-installs','Open installs folder','add')+'</div>'+
  (state.saveError?'<div class="download-alert" role="alert"><strong>Queue could not be saved.</strong> '+esc(state.saveError)+'</div>':'')+activeDownload(state.active,state)+
  '<section class="queue-section" aria-labelledby="queue-title"><div class="section-title"><div><span class="eyebrow">Up next</span><h2 id="queue-title">Queue <span>'+queued.length+'</span></h2></div></div>'+
  (queued.length?'<ol class="download-list">'+queued.map((item,index)=>queuedDownload(item,index,queued.length)).join('')+'</ol>':'<div class="queue-empty">Nothing queued. Starting another download adds it here.</div>')+'</section>'+
  (attention.length?'<section class="queue-section" aria-labelledby="attention-title"><div class="section-title"><div><span class="eyebrow">Paused and failed</span><h2 id="attention-title">Needs attention <span>'+attention.length+'</span></h2></div></div><ul class="download-list">'+attention.map(attentionDownload).join('')+'</ul></section>':'')+
  (completed.length?'<section class="queue-section history-section" aria-labelledby="history-title"><div class="section-title"><div><span class="eyebrow">Recent</span><h2 id="history-title">Completed</h2></div>'+act('queue|clear-history','Clear history','quiet')+'</div><ul class="history-list">'+completed.slice(0,12).map(historyDownload).join('')+'</ul></section>':'')+'</section>'
}
function paintDownloadsPage(){
 if(page!==1)return
 const focused=document.activeElement?.dataset?.act,scroll=main.scrollTop
 main.innerHTML=downloadsPage()
 downloadStructure=downloadStructureSignature(downloadQueueState)
 main.scrollTop=scroll
 if(focused)[...main.querySelectorAll('[data-act]')].find(button=>button.dataset.act===focused)?.focus({preventScroll:true})
}
function refreshQueueSurfaces(changed){
 if(!changed)return
 if(page===0){
  const focused=document.activeElement,action=focused?.dataset?.act,seasonId=focused?.closest?.('.tile')?.dataset?.season,scroll=main.scrollTop
  render();main.scrollTop=scroll
  const next=action?[...main.querySelectorAll('[data-act]')].find(button=>button.dataset.act===action):seasonId&&main.querySelector('.tile[data-season="'+seasonId+'"]')
  next?.focus({preventScroll:true})
 }
 if(dialog.open&&$('.installs')){
  const action=document.activeElement?.dataset?.act,scroll=dialog.scrollTop
  const remix=$('.remix-manage-note')?builds.find(build=>build.id===remixBuildId):null
  manage(season,true,remix);dialog.scrollTop=scroll
  if(action)[...dialog.querySelectorAll('[data-act]')].find(button=>button.dataset.act===action)?.focus({preventScroll:true})
 }
}
function downloadStructureSignature(state){
 if(!state)return 'loading'
 const item=row=>row&&[row.key,row.op,row.status,!!row.canPause,!!row.canCancel,row.error||'',row.registrationError||''].join(':')
 return JSON.stringify([item(state.active),(state.queued||[]).map(item),(state.paused||[]).map(item),(state.history||[]).map(item),state.saveError||'', [...downloadActionPending.entries()].sort()])
}
function finishDownloadsRender(){downloadStructure=downloadStructureSignature(downloadQueueState);syncDownloadChrome()}
function paintDownloadTelemetry(){
 const item=downloadQueueState?.active
 if(page!==1||!item||!$('#active-download-title'))return
 const progress=downloadProgress(item),phase=item.phase||'Preparing',stats=downloadQueueState.stats
 const set=(selector,value)=>{const element=$(selector);if(element&&element.textContent!==value)element.textContent=value}
 set('#active-download-phase',phase)
 set('#active-download-detail',downloadSubtitleText(item))
 set('#download-network',downloadRate(stats.network))
 set('#download-peak',downloadRate(stats.peak))
 set('#download-disk',downloadRate(stats.disk))
 set('#download-progress-phase',phase)
 set('#download-progress-label',downloadProgressLabel(item))
 const bar=$('#download-progress')
 if(bar){bar.value=progress??0;bar.classList.toggle('indeterminate',progress==null);bar.setAttribute('aria-label',phase)}
 const graph=$('#throughput-graph')
 if(graph)graph.outerHTML=throughputGraph(downloadQueueState)
}
function syncDownloadChrome(){
 const navButton=$('nav [data-act="downloads"]')
 if(navButton)navButton.innerHTML=downloadNavLabel()
 const active=downloadQueueState?.active,count=activeDownloadCount(),waiting=downloadQueueState?.queued?.length||0,paused=downloadQueueState?.paused?.length||0
 const issue=downloadQueueState?.history?.find(item=>item.registrationError||item.status==='failed')
 if(!active&&issue){downloadStatus.hidden=false;downloadStatus.textContent=issue.registrationError?'Installed · Registration issue · Open Downloads':'Transfer failed · Open Downloads';return}
 if(!active&&!count){
  if(!job)downloadStatus.hidden=true
  return
 }
 downloadStatus.hidden=false
 if(active){
  const phase=active.phase||'Working',detail=downloadProgressLabel(active)
  downloadStatus.textContent=downloadTitle(active)+' · '+phase+(detail&&detail!==phase&&detail!==active.status?' · '+detail:'')+(waiting?' · '+waiting+' queued':'')
 }else downloadStatus.textContent=waiting?waiting+' downloads queued':paused+' paused'
}
function receiveDownloadQueue(state){
 if(!state)return
 if(downloadQueueState&&Number(state.revision)<Number(downloadQueueState.revision))return
 downloadQueueState={...state,queued:state.queued||[],paused:state.paused||[],history:state.history||[],stats:state.stats||{network:0,peak:0,disk:null,samples:[]}}
 if(state.active){
  const build=downloadBuild(state.active.key)
  if(!job||String(job.key)!==String(state.active.key))job={...state.active,key:String(state.active.key),season:build?.s,caption:state.active.phase,percent:downloadProgress(state.active)}
  else Object.assign(job,state.active,{caption:state.active.phase,percent:downloadProgress(state.active)})
 }else if(job&&!job.test)job=null
 for(const key of downloadActionPending.keys()){
  const item=downloadItem(key)
  if(!item||!['pausing'].includes(item.status))downloadActionPending.delete(key)
 }
 syncDownloadChrome()
 const structure=downloadStructureSignature(downloadQueueState)
 const queueChanged=structure!==queueStructure
 queueStructure=structure
 refreshQueueSurfaces(queueChanged)
 if(page===1&&(structure!==downloadStructure||!$('.downloads-page')))paintDownloadsPage()
 else paintDownloadTelemetry()
}
async function handleDownloadAction(action){
 const [,op,key,indexText]=action.split('|')
 if(!window.ktb?.queueAction)return notify('Download queue controls are unavailable.')
 if(op==='clear-history'){
  notify('Clearing download history…')
  try{
   const result=await window.ktb.queueAction('clear-history')
   if(result?.error)throw Error(result.error)
  }catch(error){notify(error.message)}
  return
 }
 if(!key)return
 downloadActionPending.set(String(key),op)
 paintDownloadsPage()
 const messages={pause:'Pausing safely…',resume:'Adding back to the queue…',next:'Moving to the front…',now:'Changing active download…',move:'Changing priority…',remove:'Removing from the queue…',cancel:'Cancelling transfer…'}
 notify(messages[op]||'Updating download queue…')
 try{
  const result=await window.ktb.queueAction(op,key,indexText==null?undefined:Number(indexText))
  if(result?.error)throw Error(result.error)
 }catch(error){downloadActionPending.delete(String(key));paintDownloadsPage();notify(error.message)}
}
function initDownloadsSurface(){
 if(!window.ktb?.downloadQueue)return
 window.ktb.onDownloadQueue?.(receiveDownloadQueue)
 window.ktb.downloadQueue().then(receiveDownloadQueue).catch(error=>{
  downloadQueueState={revision:0,active:null,queued:[],paused:[],history:[],stats:{network:0,peak:0,disk:null,samples:[]},saveError:error.message}
  syncDownloadChrome();paintDownloadsPage()
 })
}
