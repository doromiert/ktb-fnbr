let job=null, samples=[]
const downloadStatus=document.getElementById('transfer')
function installRow(b,current){
 const pending=job?.key===b.id
 const size=b.installed?b.bytes==null?(b.measured?'Unknown':'Measuring…'):gb(b.bytes):gb(b.size)
 let action
 if(pending)action=job.op==='download'?act('pause-'+b.id,'Pause','get'):'<small>Working…</small>'
 else if(b.installed)action=b.managed?act('delete-'+b.id,'Delete','delete'):'<small>Local build</small>'
 else action=(b.partial?act('clear-'+b.id,'Clear','delete'):'')+act('version-'+b.id,b.partial?'Resume':'Download','get')
 return '<div class="version '+(current===b?'on':'')+'"><span>v'+b.v+' <small>CL '+b.id+'</small></span><small id="bytes-'+b.id+'">'+size+'</small>'+action+'</div>'
}
function confirmTransfer(action,id){
 const b=builds.find(x=>x.id===id)
 if(!b)return
 if(job)return notify('Finish the current transfer first.')
 const label={delete:'Delete',download:b.partial?'Resume':'Download',clear:'Clear partial download for'}[action]
 const explanation=action==='delete'?'This permanently deletes the managed game folder and all files in it. Core settings and player accounts are kept.':action==='clear'?'Delete the saved download segments for this version?':'Community archive · '+gb(b.size)+' download. KTB verifies the archive before extraction.'
 const platformNote=action==='download'&&managementOnly?'<p>This archive contains the Windows game. You can download and manage it on this Mac, but it cannot run as a Mac app.</p>':''
 show(label+' v'+b.v+'?', '<p>'+title(b.s)+' · CL '+b.id+'</p><p>'+explanation+'</p>'+platformNote+'<div class="row transfer-actions">'+act('season-'+b.s,'Cancel','blue')+act('start-'+action+'-'+id,action==='clear'?'Clear':label,action==='download'?'blue':'delete')+'</div>')
}
function paintTransfer(message){
 const b=builds.find(x=>x.id===message.key)
 const bytes=message.bytes||0
 let detail=''
 if(['Downloading','Verifying'].includes(message.phase)){
  detail=' · '+Math.min(100,100*bytes/b.size).toFixed(1)+'%'
  if(message.phase==='Downloading'){
   const now=performance.now()
   samples.push({now,bytes})
   if(samples.length>12)samples.shift()
   const first=samples[0]
   if(now>first.now)detail+=' · '+Math.max(0,(bytes-first.bytes)/(now-first.now)/1000).toFixed(1)+' MB/s'
  }
 }
 downloadStatus.hidden=false
 downloadStatus.textContent=title(b.s)+' v'+b.v+' · '+message.phase+detail
}
async function startTransfer(op,id){
 const b=builds.find(x=>x.id===id)
 if(!b)return
 if(op!=='pause'){
  if(job)return notify('Finish the current transfer first.')
  samples=[]
  job={op,key:id}
  dialog.close()
  paintTransfer({...job,phase:'Starting…'})
 }else{
  paintTransfer({...job,phase:'Pausing…'})
 }
 try{
  const result=await window.ktb.transfer(op,id)
  if(result.error)throw Error(result.error)
 }catch(e){
  if(op!=='pause'){job=null;downloadStatus.hidden=true}
  notify(e.message)
 }
}
window.ktb?.onTransfer?.(message=>{
 if(message.key!==job?.key)return
 if(!message.finished){
  if(message.phase==='Registering in Core')job.registering=true
  paintTransfer(message)
  const detail=$('#job-detail')
  if(detail)detail.textContent=downloadStatus.textContent
  return
 }
 const b=builds.find(x=>x.id===message.key)
 job=null
 downloadStatus.hidden=true
 Object.assign(b,{onDisk:message.installed,installed:message.installed,partial:message.partial,managed:message.managed})
 if(!b.installed&&choices.get(b.s)===b)choices.delete(b.s)
 if(message.installed&&!message.error){
  choices.set(b.s,b)
  b.measured=false
  window.ktb.bytes(b.id).then(value=>{
   b.bytes=value;b.measured=true
   const label=$('#bytes-'+b.id)
   if(label)label.textContent=value==null?'Unknown':gb(value)
  })
 }
 if(page===0)render()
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
  downloadStatus.textContent='Installed · Finish Core setup'
  downloadStatus.dataset.unregistered=b.id
  downloadStatus.dataset.error=message.registrationError
  return notify('Build installed. Open the footer to retry Core registration.')
 }
 if(!message.error&&message.op==='download'&&message.installed&&window.ktb?.core&&!managementOnly)loadCore()
 notify(message.error||(message.paused?'Download paused':({clear:'Partial download cleared',delete:'Build deleted',download:managementOnly?'Build installed. Choose Finder to open it.':'Build installed and registered in Core.'})[message.op]))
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
  if(b)return show('Installed · Core setup','<p>'+title(b.s)+' · v'+b.v+'</p><p>'+esc(downloadStatus.dataset.error)+'</p>'+act('reveal-'+id,'Open folder','blue')+act('register-'+id,'Retry registration','blue')+act('manage-'+b.s,'Manage','blue'))
  return show('Transfer failed','<p>'+esc(downloadStatus.dataset.error)+'</p>'+act('season-'+downloadStatus.dataset.season,'Back to builds','blue'))
 }
 show('Build transfer','<p id="job-detail">'+esc(downloadStatus.textContent)+'</p>'+(job.op==='download'&&!job.registering?act('pause-'+job.key,'Pause download','blue'):'')+act('dismiss','Close','blue'))
}
