let job=null, samples=[]
const downloadStatus=document.getElementById('transfer')
function downloadConnections(){
 const value=Number(localStorage.getItem('downloadConnections'))
 return Number.isSafeInteger(value)&&value>0?value:8
}
function downloadSettings(){
 return cap('Downloads')+'<div class="setting"><label for="download-connections">Parallel connections</label>'+
  '<input id="download-connections" type="number" min="1" step="1" value="'+downloadConnections()+'" aria-describedby="connection-help"></div>'+
  '<p id="connection-help" class="match-note">Default 8. Changes apply when you start or resume a download. Use 1 for a single connection.</p>'
}
document.addEventListener('change',e=>{
 const field=e.target
 if(field.id!=='download-connections')return
 const value=field.valueAsNumber
 if(!Number.isSafeInteger(value)||value<1){
  field.value=downloadConnections()
  return notify('Use a positive whole number of connections.')
 }
 localStorage.setItem('downloadConnections',String(value))
 notify('Download connections saved.')
})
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
 const pending=job?.key===b.id
 const archive=!b.localOnly&&b.size>0?gb(b.size)+' archive':''
 let size=b.installed?installedSize(b):archive||'From disk'
 if(!b.installed&&!pending&&b.partial&&b.savedBytes!=null)size=downloadAmount(b.savedBytes)+' saved · '+esc(downloadPercent(b.savedBytes,b.size))
 let action
 if(pending)action=job.pausing?'<small>Pausing…</small>':job.op==='download'?act('pause-'+b.id,'Pause','get'):'<small>Working…</small>'
 else if(b.installed)action=b.managed?act('delete-'+b.id,'Delete','delete'):'<small>Local build</small>'
 else if(b.localOnly)action=act('local-'+b.id,'Add local','get')
 else action=(b.partial?act('clear-'+b.id,'Clear','delete'):'')+act('version-'+b.id,b.partial?'Resume':'Download','get')
 const detail=b.s>10?runtimeLabel(b):!remix&&b.id===remixBuildId?'Shared with Remix':''
 const support=detail?'<small class="runtime-label">'+esc(detail)+'</small>':''
 const sizes='<small class="install-size"><span id="bytes-'+b.id+'">'+size+'</span>'+
  (b.installed&&archive?'<span class="archive-size">'+archive+'</span>':'')+'</small>'
 return '<div class="version '+(current===b?'on':'')+'"><span>v'+b.v+' <small>CL '+b.id+'</small>'+support+'</span>'+sizes+action+'</div>'
}
function confirmTransfer(action,id){
 const b=builds.find(x=>x.id===id)
 if(!b||b.localOnly)return
 if(job)return notify('Finish the current transfer first.')
 const label={delete:'Delete',download:b.partial?'Resume':'Download',clear:'Clear partial download for'}[action]
 const folder=b.id===remixBuildId?'the folder shared by Season 3 v'+b.v+' and Remix':'the managed game folder'
 const explanation=action==='delete'?'This permanently deletes '+folder+' and all files in it. Core settings and player accounts are kept.':action==='clear'?'Delete the saved download segments for this version?':'Community archive · '+gb(b.size)+' download. KTB verifies the archive before extraction.'
 const detail=managementOnly?'This archive contains the Windows game. You can download and manage it on this Mac, but it cannot run as a Mac app.':runtimeNote(b)
 const platformNote=action==='download'?((b.expanded?'<p>Allow '+gb(b.expanded+b.size+256*1024**2)+' free for download and extraction.</p>':'')+(detail?'<p>'+esc(detail)+'</p>':'')):''
 const saved=b.partial&&b.savedBytes!=null?'<p>'+downloadAmount(b.savedBytes)+' of '+gb(b.size)+' saved ('+esc(downloadPercent(b.savedBytes,b.size))+')</p>':''
 show(label+' v'+b.v+'?', '<p>'+title(b.s)+' · CL '+b.id+'</p><p>'+explanation+'</p>'+saved+platformNote+'<div class="row transfer-actions">'+act('season-'+b.s,'Cancel','blue')+act('start-'+action+'-'+id,action==='clear'?'Clear':label,action==='download'?'blue':'delete')+'</div>')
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
 const bytes=message.bytes||0
 let percent=message.percent
 if(['Downloading','Retrying download','Joining','Verifying'].includes(message.phase)){
  percent=Math.min(100,100*bytes/b.size)
 }
 job.percent=percent??(job.pausing?job.percent:0)
 job.caption=message.phase+(percent==null?'':' · '+(message.bytes!=null?downloadPercent(bytes,b.size):percent.toFixed(1)+'%'))
 syncTransferButton()
 let detail=''
 if(['Downloading','Retrying download','Verifying'].includes(message.phase)){
  detail=' · '+downloadAmount(bytes)+' / '+gb(b.size)
  if(message.phase==='Downloading'){
   if(message.connections)detail+=' · '+message.connections+(message.connections===1?' connection':' connections')
   const now=performance.now()
   samples.push({now,bytes})
   if(samples.length>12)samples.shift()
   const first=samples[0]
   if(now>first.now)detail+=' · '+Math.max(0,(bytes-first.bytes)/(now-first.now)/1000).toFixed(1)+' MB/s'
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
 if(op!=='pause'){
  if(job)return notify('Finish the current transfer first.')
  samples=[]
  job={op,key:id,season:b.s,connections:downloadConnections()}
  dialog.close()
  paintTransfer({...job,phase:'Starting…'})
  if(op==='download')refreshTransferTiles()
 }else{
  if(!job||job.key!==id||job.pausing||job.registering)return
  job.pausing=true
  paintTransfer({key:id,phase:'Pausing… saving progress'})
  const detail=$('#job-detail')
  if(detail)detail.textContent=downloadStatus.textContent
  const pause=$('dialog [data-act="pause-'+id+'"]')
  if(pause){pause.disabled=true;pause.textContent='Pausing…'}
 }
 const current=job
 try{
  const result=await window.ktb.transfer(op,id,job.connections)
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
 Object.assign(b,{onDisk:message.installed,installed:message.installed,partial:message.partial,savedBytes:message.savedBytes,managed:message.managed})
 if(!b.installed&&choices.get(b.s)===b)choices.delete(b.s)
 if(message.installed&&!message.error){
  choices.set(b.s,b)
  measureInstall(b)
 }
 refreshTransferTiles()
 if(dialog.open&&($('#job-detail')||($('.installs')&&season===b.s)))manage(b.s,true)
 if(message.error){
  downloadStatus.hidden=false
  downloadStatus.textContent='Transfer failed · Details'
  delete downloadStatus.dataset.unregistered
  downloadStatus.dataset.error=message.error
  downloadStatus.dataset.season=b.s
 }
 if(message.registrationError){
  downloadStatus.hidden=false
  downloadStatus.textContent='Installed · Registration issue'
  downloadStatus.dataset.unregistered=b.id
  downloadStatus.dataset.error=message.registrationError
  return notify('Build installed. Open the footer to retry Core registration.')
 }
 if(!message.error&&message.op==='download'&&message.installed&&window.ktb?.core&&!managementOnly){
  if(coreBuild(b))loadCore()
  else reloadBuild(b).catch(e=>notify(e.message))
 }
 const complete=managementOnly?'Build installed. Choose Finder to open it.':coreBuild(b)?'Build installed and registered in Core.':'Build installed · '+runtimeLabel(b)
 notify(message.error||(message.paused?'Download paused':({clear:'Partial download cleared',delete:'Build deleted',download:complete})[message.op]))
})
async function retryRegistration(id){
 if(job)return notify('Finish the current transfer first.')
 notify('Registering in Core…')
 try{
  await core('register',id)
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
  return show('Transfer failed','<p>'+esc(downloadStatus.dataset.error)+'</p>'+act('season-'+downloadStatus.dataset.season,'Back to builds','blue'))
 }
 const downloading=job.op==='download'
 const locations=downloading?'<div class="transfer-paths">Checking folders…</div>':''
 show('Build transfer','<p id="job-detail">'+esc(downloadStatus.textContent)+'</p>'+locations+(downloading&&!job.registering&&!job.pausing?act('pause-'+job.key,'Pause download','blue'):'')+act('dismiss','Close','blue'))
 if(downloading){
  const panel=$('.transfer-paths')
  core('transfer-info',job.key).then(info=>{
   panel.innerHTML='<div>Source <strong>'+esc(info.source)+'</strong></div>'+
    '<div>Download folder<span>'+esc(info.cache)+'</span></div>'+
    '<div>Install location<span>'+esc(info.install)+'</span></div>'+
    '<div class="row">'+act('open-cache','Open download folder','add')+act('open-installs','Open installs folder','add')+'</div>'
  }).catch(e=>panel.textContent=e.message)
 }
}
