let job=null, samples=[],sourceTest=null,sourceRequestTest=null
const downloadStatus=document.getElementById('transfer')
function downloadConnections(){
 const value=Number(localStorage.getItem('downloadConnections'))
 return Number.isSafeInteger(value)&&value>0?value:8
}
function downloadSettings(){
 return cap('Downloads')+'<div class="setting"><label for="download-connections">Parallel connections</label>'+
  '<input id="download-connections" type="number" min="1" step="1" value="'+downloadConnections()+'" aria-describedby="connection-help"></div>'+
  '<p id="connection-help" class="match-note">Default 8. Changes apply when you start or resume a download. Use 1 for a single connection.</p>'+
  '<div class="setting"><label for="auto-speed-test">Test mirror speeds on open</label><input id="auto-speed-test" type="checkbox" '+(autoSpeedTest()?'checked':'')+'></div>'+
  '<p class="match-note">Auto compares a small sample from each mirror when you open Download or Resume. Turn this off to test manually.</p>'
}
document.addEventListener('change',e=>{
 const field=e.target
 if(field.id==='auto-speed-test'){
  localStorage.setItem('autoSpeedTest',String(field.checked))
  return notify('Speed test preference saved.')
 }
 if(field.name==='source'){
  localStorage.setItem('downloadSource-'+field.dataset.build,field.value)
  if(field.value==='auto'&&autoSpeedTest()&&!sourceTest)measureSources(field.dataset.build)
  else if(!sourceTest?.pending)updateSourceNote()
  return
 }
 if(field.id!=='download-connections')return
 const value=field.valueAsNumber
 if(!Number.isSafeInteger(value)||value<1){
  field.value=downloadConnections()
  return notify('Use a positive whole number of connections.')
 }
 localStorage.setItem('downloadConnections',String(value))
 notify('Download connections saved.')
})
function autoSpeedTest(){return localStorage.getItem('autoSpeedTest')!=='false'}
function cancelSourceTest(){
 if(sourceTest?.pending)window.ktb.testSources(null).catch(()=>{})
 sourceTest=null
}
function sourcePicker(b){
 if(!b.sources?.length)return ''
 const selected=localStorage.getItem('downloadSource-'+b.id)
 const active=b.sources.some(s=>s.id===selected)?selected:'auto'
 function option(id,label,caption){
  return '<label title="'+esc(id==='auto'?'Switch mirrors if a request fails':id)+'">'+
   '<input type="radio" name="source" data-build="'+b.id+'" value="'+esc(id)+'" '+(active===id?'checked':'')+'>'+
   '<span>'+esc(label)+'</span><span class="source-speed">'+caption+'</span></label>'
 }
 return '<div class="source-picker"><div class="row"><strong id="source-title">Download source</strong>'+
  act('test-sources-'+b.id,'Test speeds')+'</div><div class="source-list" role="radiogroup" aria-labelledby="source-title">'+
  option('auto','Auto','Switch if needed')+b.sources.map(s=>option(s.id,s.label,'–')).join('')+
  '</div><div class="source-note" role="status"></div></div>'
}
function updateSourceNote(){
 const panel=$('.source-picker')
 if(!panel)return
 const choice=panel.querySelector('input:checked').value
 const test=sourceTest?.id===panel.querySelector('input:checked').dataset.build?sourceTest:null
 panel.querySelector('.source-note').textContent=choice!=='auto'?'Only '+choice+' will be used for game data.':
  test?.fastest?'Auto starts with the fastest mirror and switches if needed.':
  test?'No speed results. Auto will try each mirror in order.':'Choose a mirror to use it exclusively.'
}
function measureSources(id){
 const panel=$('.source-picker'),b=builds.find(row=>row.id===id)
 if(!panel||!b||!window.ktb?.testSources)return
 const button=panel.querySelector('button'),note=panel.querySelector('.source-note')
 const [auto,...values]=panel.querySelectorAll('.source-speed')
 button.disabled=true
 button.textContent='Testing…'
 note.textContent='Measuring download speeds with a small sample from each mirror…'
 auto.textContent='Finding fastest…'
 for(const el of values)el.textContent='…'
 const test=sourceTest={id}
 test.pending=window.ktb.testSources(id).catch(()=>[]).then(results=>{
  test.pending=null
  if(test!==sourceTest&&test!==job?.test&&test!==sourceRequestTest)return
  button.disabled=false
  button.textContent='Retest'
  let best=0
  for(const [i,s] of b.sources.entries()){
   const speed=results.find(r=>r.id===s.id)?.speed
   values[i].textContent=speed?downloadAmount(speed)+'/s':'No response'
   if(speed>best){best=speed;test.fastest=s.id;auto.textContent=s.label}
  }
  if(!best)auto.textContent='Try in order'
  updateSourceNote()
 })
}
function downloadAmount(bytes){
 if(bytes<1000)return bytes+' B'
 if(bytes<1e6)return (bytes/1000).toFixed(1)+' KB'
 if(bytes<1e9)return (bytes/1e6).toFixed(1)+' MB'
 return gb(bytes)
}
function downloadPercent(bytes,total){
 if(bytes>=total)return '100%'
 const percent=100*bytes/total
 return bytes>0&&percent<0.1?'<0.1%':Math.min(99.9,percent).toFixed(1)+'%'
}
function installedSize(b){
 if(b.bytes==null)return b.measured?'Size unavailable':'Measuring…'
 return gb(b.bytes)+' on disk'
}
async function measureInstall(b){
 b.measured=false
 b.bytes=null
 let bytes
 try{bytes=await window.ktb?.bytes?.(b.id)}catch{bytes=null}
 if(!b.installed)return
 b.bytes=bytes
 b.measured=true
 const label=$('#bytes-'+b.id)
 if(label)label.textContent=installedSize(b)
}
function installRow(b,current,remix=false){
 const queued=typeof downloadItem==='function'?downloadItem(b.id):null
 const pending=job?.key===b.id||['active','pausing'].includes(queued?.status)
 const resumable=b.partial||queued?.bytes>0
 const remote=!b.localOnly&&b.size>0?gb(b.size)+' download':''
 let size=b.installed?installedSize(b):remote||'From disk'
 if(!b.installed&&!pending&&resumable){const saved=b.savedBytes??queued?.bytes??0;size=downloadAmount(saved)+' saved · '+esc(downloadPercent(saved,b.size))}
 let action
 if(pending)action=queued?.status==='pausing'||job?.pausing?'<small>Stopping…</small>':queued?.canPause?act('queue|pause|'+b.id,'Pause','get'):job?.op==='download'?act('pause-'+b.id,'Pause','get'):act('downloads','Progress','get')
 else if(queued?.status==='queued')action=act('downloads','Queued','get')
 else if(b.installed)action=(b.archive?'':act('archive-'+b.id,'Archive','get'))+(b.managed?act('delete-'+b.id,'Delete','delete'):'<small>Local build</small>')
 else if(b.archive&&!b.partial)action=(!b.localOnly?act('version-'+b.id,'Download','get'):'')+act(b.archive.hasChecksum?'restore-'+b.id:'backup-'+b.id,b.archive.hasChecksum?'Restore':'Check files','restore')
 else if(queued?.status==='paused'||queued?.status==='failed')action=(resumable?act('clear-'+b.id,'Clear','delete'):'')+act('version-'+b.id,queued.status==='failed'?'Retry':'Resume','get')
 else if(b.localOnly)action=act('local-'+b.id,'Add local','get')
 else action=(b.partial?act('clear-'+b.id,'Clear','delete'):'')+act('version-'+b.id,b.partial?'Resume':'Download','get')
 const detail=b.preBR?'Save the World · Pre-Battle Royale':b.s>10?runtimeLabel(b):!remix&&b.id===remixBuildId?'Shared with Remix':''
 const support=detail?'<small class="runtime-label">'+esc(detail)+'</small>':''
 const notes=b.notes?'<button class="changelog" data-act="changelog-'+b.id+'" title="'+esc(b.notes.title+' · '+b.notes.source)+'" aria-label="Changelog for v'+esc(b.v)+' on '+esc(b.notes.source)+'">Changelog <span aria-hidden="true">↗</span></button>':''
 const backup=b.archive?act('backup-'+b.id,downloadAmount(b.archive.bytes)+' backup','backup-link'):''
 const sizes='<small class="install-size"><span id="bytes-'+b.id+'">'+size+'</span>'+
  (backup||(b.installed&&remote?'<span class="archive-size">'+remote+'</span>':''))+'</small>'
 return '<div class="version '+(current===b?'on':'')+'"><span>v'+esc(b.v)+' <small>CL '+b.id+'</small>'+support+'</span>'+sizes+'<div class="version-actions">'+notes+action+'</div></div>'
}
function backupDialog(op,id){
 const b=builds.find(row=>row.id===id)
 if(!b)return
 const back=act($('.remix-manage-note')?'remix-installs':'season-'+b.s,'Back','blue')
 const name=title(b.s)+' · v'+esc(b.v)+' · CL '+id
 const shared=id===remixBuildId?'<p>Season 3 v3.6 and Remix share this one installation.</p>':''
 const reveal=act('show-archive-'+id,'Show files','blue')
 if(op==='backup'&&b.archive){
  const date=new Date(b.archive.created).toLocaleDateString()
  const install=!b.archive.hasChecksum?'':b.installed?b.managed?act('free-'+id,'Free space…','delete'):'':b.partial?act('clear-'+id,'Clear partial download…','delete'):act('restore-'+id,'Restore…','blue')
  return show('Local backup','<p>'+name+'</p><p>'+downloadAmount(b.archive.bytes)+' · '+esc(date)+'</p>'+shared+
   (b.archive.hasChecksum?'':'<p role="alert">The checksum is missing. Put the original .sha256 file beside the archive before restoring.</p>')+
   '<p>Keep the .7z and .sha256 files together. To save a new copy, move the whole CL-'+id+' folder out of archives first.</p>'+
   '<div class="row backup-actions">'+back+reveal+install+'</div>')
 }
 if(op==='free'&&b.managed&&b.archive?.hasChecksum){
  return show('Free space for v'+esc(b.v)+'?', '<p>'+name+'</p>'+shared+
   '<p>KTB will recheck the '+downloadAmount(b.archive.bytes)+' backup against this profile’s original checksum before removing the installed copy. You can restore it later from the install manager.</p>'+
   '<p>Files changed since the backup will be lost. Core settings and player accounts stay on disk.</p>'+
   '<div class="row backup-actions">'+act('backup-'+id,'Cancel','blue')+act('start-free-'+id,'Verify and remove','delete')+'</div>')
 }
 if(op==='archive'&&b.installed&&!b.archive){
  const detail=b.managed?'You can remove the installed copy after verification.':'Your original folder will stay untouched.'
  return show('Archive v'+esc(b.v)+'?', '<p>'+name+'</p>'+shared+
   '<p>Save a lossless 7z backup in <b>archives/CL-'+id+'</b> under your KTB folder. It includes local files and logs in the game folder. Keep it private.</p>'+
   '<p>Maximum compression takes time and needs room for both copies. KTB will test the archive and save a checksum. '+detail+'</p>'+
   '<div class="row backup-actions">'+back+act('start-archive-'+id,'Archive','blue primary')+'</div>')
 }
 if(op==='restore'&&!b.installed&&b.archive){
  if(!b.archive.hasChecksum)return backupDialog('backup',id)
  if(b.partial)return notify('Clear this version’s partial download before restoring.')
  return show('Restore v'+esc(b.v)+'?', '<p>'+name+'</p>'+shared+
   '<p>Verify the '+downloadAmount(b.archive.bytes)+' local backup and restore the game to <b>builds/CL-'+id+'</b>. The archive stays on disk.</p>'+
   '<p>KTB can restore its own verified backup offline. Backups from another launcher profile also require a malware scan.</p>'+
   '<div class="row backup-actions">'+back+reveal+act('start-restore-'+id,'Restore','blue primary')+'</div>')
 }
}
function confirmTransfer(action,id){
 const b=builds.find(x=>x.id===id)
 if(!b||b.localOnly&&!(action==='delete'&&b.managed))return
 const queued=typeof downloadItem==='function'?downloadItem(b.id):null
 const savedBytes=b.savedBytes??(queued?.bytes>0?queued.bytes:null)
 const resumable=b.partial||savedBytes!=null||['paused','failed'].includes(queued?.status)
 const label={delete:'Delete',download:resumable?'Resume':'Download',clear:'Clear partial download for'}[action]
 const folder=b.id===remixBuildId?'the folder shared by Season 3 v'+b.v+' and Remix':'the managed game folder'
 const direct=b.format==='buildpatch'
 const archive=b.sources?.some(s=>s.id==='builds.rebootfn.org')?'Internet Archive or Reboot':'Internet Archive'
 const source=direct?'Epic CDN · '+gb(b.size)+' download. All three routes rely on Epic. KTB verifies each chunk and file.':archive+' · '+gb(b.size)+' download. KTB verifies the archive before extraction.'
 const retention=b.archive?(b.archive.hasChecksum?' The '+downloadAmount(b.archive.bytes)+' backup stays in archives. Changes made since the backup will be lost.':' The local backup has no usable checksum. KTB cannot restore it.'):''
 const explanation=action==='delete'?'This permanently deletes '+folder+' and all files in it. Core settings and player accounts are kept.'+retention:action==='clear'?'Delete the saved download segments for this version?':source
 const detail=managementOnly?'This download contains the Windows game. You can download and manage it on this Mac, but it cannot run as a Mac app.':runtimeNote(b)
 const space=direct?gb(b.expanded+256*1024**2)+' free for a full install.':gb(b.expanded+b.size+256*1024**2)+' free for download and extraction.'
 const platformNote=action==='download'?((b.expanded?'<p>Allow '+space+'</p>':'')+(detail?'<p>'+esc(detail)+'</p>':'')):''
 const saved=savedBytes!=null?'<p>'+downloadAmount(savedBytes)+' of '+gb(b.size)+' saved ('+esc(downloadPercent(savedBytes,b.size))+')</p>':''
 const picker=action==='download'?sourcePicker(b):''
 const scanner=picker?'<div class="scan-status" role="status">Checking malware scanner…</div>':''
 const era=b.preBR?'<p class="build-era">Save the World · Pre-Battle Royale build</p>':''
 show(label+' v'+b.v+'?', '<p>'+title(b.s)+' · CL '+b.id+'</p>'+era+'<p>'+explanation+'</p>'+saved+picker+platformNote+scanner+'<div class="row transfer-actions">'+act('season-'+b.s,'Cancel','blue')+act('start-'+action+'-'+id,action==='clear'?'Clear':label,action==='download'?'blue':'delete')+'</div>')
 if(scanner){
  const el=$('.scan-status'),button=$('[data-act="start-download-'+id+'"]')
  core('scanner-info').then(name=>{
   el.textContent=name==='ClamAV'?'ClamAV scans before install. Large Unreal packs get a hash check only. First scan needs about 110 MB of signatures.':'Malware scan before install · '+name
  }).catch(e=>{
   el.classList.add('unavailable')
   el.textContent=e.message
   button.disabled=true
  })
 }
 if(picker){
  if(autoSpeedTest()&&$('.source-picker input:checked').value==='auto')measureSources(id)
  else updateSourceNote()
 }
}
function syncTransferButton(){
 if(!job)return
 for(const button of document.querySelectorAll('.transfer-button')){
  button.disabled=!!(job.pausing||job.registering)
  button.firstElementChild.textContent=job.registering?'FINISHING…':job.pausing?'STOPPING…':'STOP DOWNLOAD'
  button.lastElementChild.textContent=job.caption
  button.style.setProperty('--progress',job.percent+'%')
 }
}
function paintTransfer(message){
 const b=builds.find(x=>x.id===message.key)
 if(message.source){
  job.source=message.source
  const el=$('#active-source')
  if(el)el.textContent=message.source
 }
 const bytes=message.bytes||0,total=message.total||b.size
 let percent=message.percent
 if(['Downloading','Retrying download','Joining','Verifying'].includes(message.phase)){
  percent=Math.min(100,100*bytes/total)
 }
 job.percent=percent??(job.pausing?job.percent:0)
 job.caption=message.phase+(percent==null?'':' · '+(message.bytes!=null?downloadPercent(bytes,total):percent.toFixed(1)+'%'))
 syncTransferButton()
 let detail=''
 if(['Downloading','Retrying download','Verifying'].includes(message.phase)){
  detail=' · '+downloadAmount(bytes)+' / '+gb(total)
  if(message.phase==='Downloading'){
   if(message.connections)detail+=' · '+message.connections+(message.connections===1?' connection':' connections')
   const now=performance.now()
   samples.push({now,bytes})
   if(samples.length>12)samples.shift()
   const first=samples[0]
   if(now>first.now)detail+=' · '+Math.max(0,(bytes-first.bytes)/(now-first.now)/1000).toFixed(1)+' MB/s'
   if(job.source)detail+=' · '+job.source
  }
 }
 downloadStatus.hidden=false
 downloadStatus.textContent=title(b.s)+' v'+b.v+' · '+job.caption+detail
}
function refreshTransferTiles(){
 if(page!==0)return
 const scroll=main.scrollTop
 render()
 main.scrollTop=scroll
}
async function startTransfer(op,id){
 const b=builds.find(x=>x.id===id)
 if(!b)return
 if(!['download','pause'].includes(op)&&(downloadQueueState?.active||job))return notify('Finish the current transfer first.')
 if(op!=='pause'&&(downloadQueueState?.active||job)){
  let choice,sourceTestForRequest
  if(op==='download'&&b.sources?.length){
   choice=$('.source-picker input:checked')?.value||'auto'
   if(choice==='auto'&&sourceTest?.id===id){sourceTestForRequest=sourceRequestTest=sourceTest;sourceTest=null}
   else cancelSourceTest()
  }
  dialog.close()
  notify('Adding '+title(b.s)+' v'+b.v+' to the queue…')
  try{
   if(sourceTestForRequest?.pending)await sourceTestForRequest.pending
   if(sourceRequestTest===sourceTestForRequest)sourceRequestTest=null
   const source=op==='download'&&choice?[choice,sourceTestForRequest?.fastest]:[]
   const result=await window.ktb.transfer(op,id,downloadConnections(),...source)
   if(result.error)throw Error(result.error)
   notify(result.queued?'Added to Downloads.':'Transfer started.')
  }catch(error){if(sourceRequestTest===sourceTestForRequest)sourceRequestTest=null;notify(error.message)}
  return
 }
 if(op!=='pause'){
  if(job)return notify('Finish the current transfer first.')
  samples=[]
  job={op,key:id,season:b.s,connections:downloadConnections()}
  if(op==='download'&&b.sources?.length){
   job.choice=$('.source-picker input:checked')?.value||'auto'
   if(job.choice==='auto'&&sourceTest?.id===id){
    job.test=sourceTest
    sourceTest=null
   }else cancelSourceTest()
  }
  dialog.close()
  paintTransfer({...job,phase:job.test?.pending?'Testing download sources':'Starting…'})
  if(op==='download')refreshTransferTiles()
 }else{
  if(!job||job.key!==id||job.pausing||job.registering)return
  if(job.test?.pending){
   window.ktb.testSources(null).catch(()=>{})
   job=null
   downloadStatus.hidden=true
   refreshTransferTiles()
   return notify('Download cancelled.')
  }
  job.pausing=true
  paintTransfer({key:id,phase:'Pausing… saving progress'})
  const detail=$('#job-detail')
  if(detail)detail.textContent=downloadStatus.textContent
  const pause=$('dialog [data-act="pause-'+id+'"]')
  if(pause){pause.disabled=true;pause.textContent='Pausing…'}
 }
 const current=job
 try{
  if(op==='download'&&current.test?.pending)await current.test.pending
  if(job!==current)return
  const source=op==='download'&&job.choice?[job.choice,job.test?.fastest]:[]
  const result=await window.ktb.transfer(op,id,job.connections,...source)
  if(result.error)throw Error(result.error)
 }catch(e){
  if(job!==current)return
  if(op!=='pause'){
   job=null;downloadStatus.hidden=true
   refreshTransferTiles()
  }else{
   job.pausing=false
   const pause=$('dialog [data-act="pause-'+id+'"]')
   if(pause){pause.disabled=false;pause.textContent='Pause'}
   paintTransfer({key:id,phase:'Pause failed · Try again'})
   const detail=$('#job-detail')
   if(detail)detail.textContent=downloadStatus.textContent
  }
  notify(e.message)
 }
}
window.ktb?.onTransfer?.(message=>{
 if(message.key!==job?.key)return
 if(!message.finished){
  if(message.phase==='Registering in Core')job.registering=true
  if(job.pausing&&!job.registering)return
  paintTransfer(message)
  const detail=$('#job-detail')
  if(detail)detail.textContent=downloadStatus.textContent
  return
 }
 const b=builds.find(x=>x.id===message.key)
 job=null
 downloadStatus.hidden=true
 if(message.op!=='archive'&&typeof message.installed==='boolean')
  Object.assign(b,{onDisk:message.installed,installed:message.installed,partial:message.partial,savedBytes:message.savedBytes,managed:message.managed})
 if('archive' in message)b.archive=message.archive
 if(!b.installed&&choices.get(b.s)===b)choices.delete(b.s)
 if(message.installed&&!message.error&&message.op!=='archive'){
  choices.set(b.s,b)
  measureInstall(b)
 }
 refreshTransferTiles()
 if(dialog.open&&($('#job-detail')||($('.installs')&&season===b.s))){
  const remix=$('.remix-manage-note')?builds.find(build=>build.id===remixBuildId):null
  manage(b.s,true,remix)
 }
 if(message.error){
  downloadStatus.hidden=false
  downloadStatus.textContent='Transfer failed · Details'
  delete downloadStatus.dataset.unregistered
  downloadStatus.dataset.error=message.error
  downloadStatus.dataset.season=b.s
  downloadStatus.dataset.failed=message.op==='download'?b.id:''
 }
 if(message.registrationError){
  downloadStatus.hidden=false
  downloadStatus.textContent='Installed · Registration issue'
  downloadStatus.dataset.unregistered=b.id
  downloadStatus.dataset.error=message.registrationError
  return notify('Build installed. Open the footer to retry Core registration.')
 }
 if(!message.error&&['download','restore'].includes(message.op)&&message.installed&&window.ktb?.core&&!managementOnly){
  if(coreBuild(b))loadCore()
  else reloadBuild(b).catch(e=>notify(e.message))
 }
 if(message.op==='archive'||message.op==='restore'){
  if(message.error)return notify(message.error)
  if(message.cancelled||message.paused)return notify(message.op==='archive'?'Backup cancelled. Installation kept.':'Restore cancelled. Backup kept.')
  if(message.op==='restore')return notify('Build restored. The local backup was kept.')
  if(!b.archive)return notify('Backup finished. Reopen the library to check its location.')
  const summary=downloadAmount(message.originalBytes)+' on disk → '+downloadAmount(b.archive.bytes)+' backup'
  if(dialog.open&&!$('.installs'))return notify('Backup verified · '+summary)
  return show('Backup verified','<p>'+title(b.s)+' · v'+esc(b.v)+' · CL '+b.id+'</p><p>'+summary+'</p>'+
   '<p>The installed copy is still in place. '+(b.managed?'Remove it to save space, then use Restore in the install manager whenever you want to play.':'Your original folder is unchanged.')+'</p>'+
   '<div class="row backup-actions">'+act('dismiss','Keep both','blue')+act('show-archive-'+b.id,'Show files','blue')+
   (b.managed?act('free-'+b.id,'Free space…','delete'):'')+'</div>')
 }
 const complete=managementOnly?'Build installed. Choose Finder to open it.':coreBuild(b)?'Build installed and registered in Core.':'Build installed · '+runtimeLabel(b)
 notify(message.error||(message.paused?'Download paused':({clear:'Partial download cleared',delete:'Build deleted',free:'Installed copy removed. Verified backup kept.',download:complete})[message.op]))
})
async function retryRegistration(id){
 if(job)return notify('Finish the current transfer first.')
 notify('Registering in Core…')
 try{
  await core('register',id)
  await window.ktb?.queueAction?.('remove',id)
  await loadCore()
  delete downloadStatus.dataset.unregistered
  downloadStatus.hidden=true
  dialog.close()
  notify('Build registered in Core.')
 }catch(error){
  downloadStatus.dataset.error=error.message
  transferDetail()
 }
}
function transferDetail(){
 if(!job){
  const id=downloadStatus.dataset.unregistered
  const b=builds.find(x=>x.id===id)
  if(b)return show('Installed · Registration issue','<p>'+title(b.s)+' · v'+b.v+'</p><p>'+esc(downloadStatus.dataset.error)+'</p>'+act('reveal-'+id,'Open folder','blue')+act('register-'+id,'Retry registration','blue')+act('manage-'+b.s,'Manage','blue'))
  const retry=downloadStatus.dataset.failed
  return show('Transfer failed','<p>'+esc(downloadStatus.dataset.error)+'</p>'+
   (retry?act('version-'+retry,'Choose source','blue'):'')+act('season-'+downloadStatus.dataset.season,'Back to builds','blue'))
 }
 const downloading=job.op==='download'
 const locations=downloading?'<div class="transfer-paths">Checking folders…</div>':''
 show('Build transfer','<p id="job-detail">'+esc(downloadStatus.textContent)+'</p>'+locations+(downloading&&!job.registering&&!job.pausing?act('pause-'+job.key,'Pause download','blue'):'')+act('dismiss','Close','blue'))
 if(downloading){
  const panel=$('.transfer-paths')
  core('transfer-info',job.key).then(info=>{
   panel.innerHTML='<div>Source <strong id="active-source">'+esc(job?.source||info.source)+'</strong></div>'+
    '<div>Download folder<span>'+esc(info.cache)+'</span></div>'+
    '<div>Install location<span>'+esc(info.install)+'</span></div>'+
    '<div class="row">'+act('open-cache','Open download folder','add')+act('open-installs','Open installs folder','add')+'</div>'
  }).catch(e=>panel.textContent=e.message)
 }
}
