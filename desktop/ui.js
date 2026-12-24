const $=q=>document.querySelector(q)
const main=$('main'), dialog=$('dialog')
const paths={
 minimize:'M4 11h16v2H4Z',
 maximize:'M4 4h16v16H4Zm2 2v12h12V6Z',
 restore:'M7 3h14v14h-3v4H3V7h4Zm2 4h9v8h1V5H9ZM5 9v10h11V9Z',
 close:'M5 3.5 12 10.5 19 3.5 20.5 5 13.5 12 20.5 19 19 20.5 12 13.5 5 20.5 3.5 19 10.5 12 3.5 5Z',
 user:'M12 2a5 5 0 1 1 0 10 5 5 0 1 1 0-10M3 22v-3a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v3Z',
 gear:'M10 1h4l.7 2.7 2.1.9 2.4-1.4 2.8 3-1.4 2.2.8 2L24 11v3l-2.8.7-.8 2 1.3 2.2-2.8 2.8-2.3-1.3-2 .8L14 24h-4l-.7-2.8-2-.8-2.3 1.3-2.8-2.8 1.3-2.2-.8-2L0 14v-3l2.7-.7.8-2L2 6.1l2.8-3 2.4 1.4 2.1-.9ZM12 8a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9',
 full:'M2 2h8v3H5v5H2Zm12 0h8v8h-3V5h-5ZM2 14h3v5h5v3H2Zm17 0h3v8h-8v-3h5Z',
 next:'M7 4l3-2 10 10-10 10-3-2 8-8Z',
 download:'M10 2h4v10h5l-7 7-7-7h5ZM3 20h18v3H3Z',
 check:'M2 13l3-3 5 5L20 4l3 3-13 13Z',
 server:'M2 2h20v9H2Zm3 3v3h3V5ZM2 13h20v9H2Zm3 3v3h3v-3Z',
 sliders:'M2 5h4V2h4v3h12v3H10v3H6V8H2Zm0 11h12v-3h4v3h4v3h-4v3h-4v-3H2Z',
 screen:'M1 3h22v15h-9v2h4v2H6v-2h4v-2H1Zm3 3v9h16V6Z',
 grid:'M2 2h9v9H2Zm11 0h9v9h-9ZM2 13h9v9H2Zm11 0h9v9h-9Z'
}
const svg=name=>'<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
const icon=name=>'<i>'+svg(name)+'</i>'
document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=svg(i.dataset.icon))
const nav=['Seasons','Servers','Match controls','Logs','Admin','Settings']
let page=0, builds=[], selected, season=3, draft, timer
const prefs={mode:'Solo',bots:99,skill:10,fill:true,host:'Local server',region:'Europe',size:'4K',upscale:'FSR',quality:'Quality',sound:true,name:'',time:'Default',event:'None',loot:'Pump Shotgun',count:1,items:true,voice:false,aggression:'Storm phases',idle:true}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const act=(action,label,cls='',buildId='')=>'<button '+(buildId?'data-build="'+buildId+'" ':'')+'class="'+cls+'" data-act="'+action+'">'+label+'</button>'
let seasonArt=[],graphicsAvailable=false,graphicsDirty=false
const art=n=>seasonArt[n-1]||'local/'+n+'.jpg'
function graphicsPanel(){
 if(!graphicsAvailable)return ''
 const native=prefs.upscale==='Native'
 const height={'1080p':1080,'1440p':1440,'4K':2160}[prefs.size]
 const scale=native?1:({'Ultra Quality':.85,'High Quality':.75,Quality:2/3,Balanced:.59,Performance:.50})[prefs.quality]
 const scaled=v=>Math.round(v*scale/2)*2
 return cap('Gamescope graphics')+field('Output resolution','size',['1080p','1440p','4K'])+field('Upscaler','upscale',['Native','FSR','NIS','Linear','Nearest','SGSR'])+
 (native?'':field('Render quality','quality',['Ultra Quality','High Quality','Quality','Balanced','Performance']))+
 (['FSR','NIS'].includes(prefs.upscale)?field('Sharpness','sharp',Array.from({length:21},(_,i)=>i)):'')+
 '<div class="setting"><span>Render resolution</span><strong>'+scaled(height*16/9)+' × '+scaled(height)+'</strong></div>'+
 act('apply-graphics',graphicsDirty?'Save graphics':'Apply graphics','blue')
}
async function loadExtras(){
 if(!window.ktb?.core)return
 core('art').then(urls=>{
  if(!Array.isArray(urls))return
  seasonArt=urls
  document.querySelectorAll('.tile img').forEach((img,i)=>{if(urls[i]){img.hidden=false;img.src=urls[i]}})
 }).catch(()=>{})
 try{
  const profile=await core('graphics')
  if(profile){Object.assign(prefs,profile);graphicsAvailable=true;if(page===5)render()}
 }catch(e){notify(e.message)}
}
document.addEventListener('error',e=>{if(e.target.matches?.('.tile img'))e.target.hidden=true},true)

const title=n=>'Season '+(n===10?'X':n)
const cap=s=>'<div class="cap">'+s+'</div>'
const ready='<span class="installed">Installed</span>'
const heading=(name,aside='')=>'<div class="row"><h1>'+name+'</h1>'+aside+'</div>'
function field(name,key,options){
 const val=prefs[key], id='field-'+key
 let input=options?'<select id="'+id+'">'+options.map(x=>'<option '+(x==='DLSS'?'disabled':x===val?'selected':'')+'>'+esc(x)+(x==='DLSS'?' (unavailable)':'')+'</option>').join('')+'</select>':typeof val==='boolean'?'<input id="'+id+'" type="checkbox" '+(val?'checked':'')+'>':'<input id="'+id+'" maxlength="512" value="'+esc(val)+'">'
 return '<div class="setting"><label for="'+id+'">'+name+'</label>'+input+'</div>'
}
function notify(text){clearTimeout(timer);(dialog.open?dialog:document.body).append($('#toast'));$('#toast').textContent=text;timer=setTimeout(()=>$('#toast').textContent='',2900)}
function show(title,html){
 if(dialog.contains($('#toast')))document.body.append($('#toast'))
 dialog.innerHTML='<div class="row top"><h3>'+title+'</h3>'+act('dismiss','×')+'</div><div class="content">'+html+'</div>'
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
dialog.addEventListener('close',()=>document.body.append($('#toast')))
let installedVersion,updateTag,checkingUpdate=false
function offerUpdate(manual=false){
 if(!updateTag||dialog.open||startingBuild||(!manual&&(page!==0||liveGame||!document.hasFocus())))return
 const tag=updateTag
 updateTag=null
 show('KTB update available','<div class="update"><p>Installed · '+esc(installedVersion)+'</p>'+
  '<h3>'+esc(tag)+'</h3><p>View the changes and download the new version on GitHub.</p>'+
  act('open-release','VIEW RELEASE','play')+act('dismiss','Later','blue')+'</div>')
}
async function checkUpdates(manual=false){
 if(!installedVersion||checkingUpdate)return
 checkingUpdate=true
 const button=$('[data-act="check-updates"]')
 if(button){button.disabled=true;button.textContent='Checking GitHub…'}
 try{
  updateTag=await core('check-updates')
  if(updateTag)offerUpdate(manual)
  else if(manual)notify('KTB is up to date.')
 }catch(err){if(manual)notify(err.message)}
 finally{
  checkingUpdate=false
  const current=$('[data-act="check-updates"]')
  if(current){current.disabled=false;current.textContent='Check for updates'}
 }
}
async function initUpdates(){
 const version=await core('update-info').catch(()=>null)
 if(typeof version!=='string')return
 installedVersion=version
 if(page===5)render()
 await checkUpdates()
}
window.addEventListener('focus',()=>offerUpdate())
dialog.addEventListener('close',()=>offerUpdate())
const managementOnly=window.ktb?.platform==='darwin'
const choices=new Map()
let liveGame=null,checkingGame=false
function buttonState(build){
 if(managementOnly)return ['reveal-'+build.id,'FINDER']
 const active=builds.find(b=>b.id===liveGame?.id&&b.s===build.s)
 return active?['stop-'+active.id,'STOP']:['play-'+build.id,'PLAY']
}
async function checkGame(){
 if(checkingGame||!window.ktb?.core)return
 checkingGame=true
 try{
  const next=await core('session')
  liveGame=next?.id&&next.phase!=='guests'?next:null
  // Update in place to preserve keyboard focus and the scroll position.
  for(const button of document.querySelectorAll('.tile [data-build]')){
   const build=builds.find(b=>b.id===button.dataset.build)
   if(!build)continue
   const [action,label]=buttonState(build)
   if(button.dataset.act!==action){button.dataset.act=action;button.textContent=label}
  }
 }catch{}finally{checkingGame=false;offerUpdate()}
}

function library(){
 const tiles=Array.from({length:10},(_,i)=>i+1).map(n=>{
  const list=builds.filter(b=>b.s===n)
  const b=choices.get(n)||list.filter(x=>x.installed).at(-1)
  const range=list.length?'v'+list[0].v+'–v'+list.at(-1).v:''
  const available='<div class="available">'+list.length+' build'+(list.length===1?'':'s')+(range?' · '+range:'')+'</div>'
  const actions=b?act('manage-'+n,'Manage','blue')+act(...buttonState(b),'play',b.id):act('season-'+n,icon('download')+' DOWNLOAD','play')
  return '<article class="tile" tabindex="0" style="--season-hue:'+(n*31+160)+'"><img alt="" referrerpolicy="no-referrer" src="'+art(n)+'"><div class="text"><h3>'+title(n)+'</h3>'+available+(b?'<div class="row"><span>v'+b.v+'</span>'+ready+'</div>':'')+'</div><div class="actions">'+actions+'</div></article>'
 }).join('')
 const actions=act('open-installs','Open installs folder','add')+(managementOnly?'':act('add-build','+ Add local build','add'))
 return '<section class="page library">'+heading('Chapter 1','<div class="row library-actions">'+actions+'</div>')+'<div class="tiles">'+tiles+'</div></section>'
}
function formPage(name,content){return '<section class="page settings">'+heading(name)+'<div class="form">'+content+'</div></section>'}
function render(){
 $('nav').innerHTML=nav.map((n,i)=>act(n.toLowerCase(),n,page===i?'on':'')).join('')
 $('#back').textContent=page?'Back':'Exit'
 clearTimeout(logTimer);clearTimeout(serverTimer)
 if(!builds.length)return
 main.innerHTML=[library,
 servers,
 matchPage,
 logsPage,adminPage,
 ()=>formPage('Settings',downloadSettings()+graphicsPanel()+cap('Launcher')+act('full',icon('full')+'Toggle Fullscreen','blue')+
   (installedVersion?act('check-updates',checkingUpdate?'Checking GitHub…':'Check for updates','blue') : ''))
 ][page]()
 main.scrollTop=0
 if($('#bot-panel'))botPanel()
 if($('#sessions'))refreshServers()
 if($('#lines'))refreshLog(true)
}
prefs.address=''
let protons=[]
const gb=bytes=>(bytes/1e9).toFixed(1)+' GB'
function manage(n,install=false){
 if(managementOnly)install=true
 season=n
 const list=builds.filter(b=>b.s===n)
 const installed=list.filter(b=>b.installed)
 const current=choices.get(n)||installed.at(-1)
 const tabs='<div class="tabs">'+(current&&!managementOnly?act('manage-'+n,'Launch settings',install?'':'on'):'')+act('season-'+n,'Install manager',install||!current?'on':'')+'</div>'
 if(install||!current){
  const rows=list.map(b=>installRow(b,current)).join('')
  return show(title(n),tabs+'<div class="form installs">'+rows+'</div>')
 }
 const picker='<div class="setting"><label for="build">Game version</label><select id="build">'+installed.map(b=>'<option value="'+b.id+'" '+(b===current?'selected':'')+'>v'+b.v+' · CL '+b.id+'</option>').join('')+'</select></div>'
 show(title(n),tabs+'<div class="form editor">'+picker+buildEditor(current)+'</div>')
}
function run(a){
 if(a==='check-updates')return checkUpdates(true)
 if(a==='open-release')return core('open-release').then(()=>dialog.close()).catch(err=>notify(err.message))
 if(a==='bots-reload'||a==='bots-save')return botPanel(a==='bots-save')
 if(a==='apply-graphics'){
  notify('Saving graphics…')
  const {size,upscale,quality,sharp}=prefs
  return core('graphics',{size,upscale,quality,sharp}).then(msg=>{graphicsDirty=false;notify(msg)}).catch(e=>notify(e.message))
 }
 if(a==='deaths'){show('Match review','<div id="mapRoot">Reading match logs…</div>');const root=$('#mapRoot');core('deaths').then(data=>{if(root.isConnected&&dialog.open)renderMap(root,data)}).catch(e=>root.textContent=e.message);return}
 const idx=nav.findIndex(n=>n.toLowerCase()===a)
 if(idx>=0){page=idx; dialog.close();render();return}
 if(['full','close','min','maximize'].includes(a)){if(window.ktb)ktb.window(a);else if(a==='full')document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();return}
 if(a==='back'){if(dialog.open)dialog.close();else if(page)run('seasons');else show('Exit launcher?','<p>Close the launcher?</p>'+act('close','Exit','blue')+act('dismiss','Cancel','blue'));return}
 if(a==='dismiss'){dialog.close();return}
 if(a==='open-installs'||a==='open-cache'){
  notify('Opening folder…')
  return core(a).then(()=>{if($('#toast').textContent==='Opening folder…')notify('')}).catch(e=>notify(e.message))
 }
 if(a==='add-build'){
  return show('Add local build','<div class="setting"><label for="import-id">Version</label><select id="import-id">'+builds.map(b=>'<option value="'+b.id+'">'+title(b.s)+' · v'+b.v+' · CL '+b.id+'</option>').join('')+'</select></div>'+act('import-build','Configure build','blue'))
 }
 if(a==='import-build'){
  const b=builds.find(x=>x.id===$('#import-id').value)
  season=b.s
  return show(title(b.s)+' · v'+b.v,'<div class="form editor"><input type="hidden" id="build" value="'+b.id+'">'+buildEditor(b)+'</div>')
 }
 if(a==='profile')return show('Player profile',field('Player name','name')+'<div class="setting"><label for="password">Password</label><input type="password" id="password" autocomplete="off" placeholder="Leave blank to keep"></div>'+act('save-profile','Save','blue'))
 if(/^(forget-|launch$|more-|less-|log-|view-|save-|restart-|ports$|newest$|folder$|copy-log$|browse$)/.test(a))return panelAction(a)
 if(a.startsWith('manage-'))return manage(+a.slice(7))
 if(a.startsWith('season-'))return manage(+a.slice(7),true)
 if(a==='transfer')return transferDetail()
 if(a.startsWith('reveal-'))return core('reveal',a.slice(7)).catch(e=>notify(e.message))
 if(a.startsWith('register-'))return retryRegistration(a.slice(9))
 if(a.startsWith('start-'))return startTransfer(...a.split('-').slice(1))
 if(a.startsWith('pause-'))return startTransfer('pause',a.slice(6))
 if(/^(delete|version|clear)-/.test(a)){
  const [op,id]=a.split('-')
  return confirmTransfer(op==='version'?'download':op,id)
 }
 if(a.startsWith('stop-')){
  if(liveGame?.id!==a.slice(5))return checkGame()
  const stopping=liveGame
  show('Stop Fortnite?', '<p>Leave the current game? Other players can finish their match.</p>'+act('confirm-stop','STOP','play')+act('dismiss','Cancel','blue'))
  $('[data-act="confirm-stop"]').onclick=()=>{
   dialog.close()
   notify('Stopping Fortnite…')
   core('stop',stopping).then(notify).catch(e=>notify(e.message)).finally(checkGame)
  }
  return
 }
 if(a==='confirm-stop')return
 if(a.startsWith('play-')){
  if(startingBuild)return notify('A game is already starting.')
  selected=builds.find(b=>b.installed&&b.id===a.slice(5))
  if(selected&&window.ktb?.platform==='win32')return panelAction('launch')
 }
 if(a.startsWith('play-')&&selected)return show('Launch '+title(selected.s)+'?', '<p>v'+selected.v+' · '+esc(prefs.host==='Join a friend'?prefs.address:prefs.host)+'</p><p>Starts Fortnite with your configured server settings.</p>'+act('launch','START','play')+act('dismiss','Cancel','blue'))
 dialog.close()
 notify('This action requires the desktop launcher.')
}
document.addEventListener('click',e=>{const btn=e.target.closest('button');if(btn)run(btn.dataset.act);else if(e.target.closest('.tile'))e.target.closest('.tile').focus();else if(e.target===dialog&&e.target.getBoundingClientRect().top>e.clientY)dialog.close()})
document.addEventListener('change',e=>{const el=e.target;if(el.id==='build'){choices.set(season,builds.find(b=>b.id===el.value));render();manage(season);return}if(!el.id.startsWith('field-')||dialog.open)return;const key=el.id.slice(6);if(key==='address'){prefs.address=el.value;return}if(page===5)graphicsDirty=true;prefs[key]=el.type==='checkbox'?el.checked:typeof prefs[key]==='number'?Number(el.value):el.value;render()})
$('header').ondblclick=e=>{if(!e.target.closest('button'))run('maximize')}
render()
;(async()=>{
 builds=window.ktb?await ktb.library():await fetch('../catalog.json').then(r=>r.json()).then(list=>list.map(b=>({...b,installed:['3724489','3807424','4019403'].includes(b.id)})))
 
 builds.sort((a,b)=>a.v.localeCompare(b.v,'en',{numeric:true})||Number(a.id)-Number(b.id))
 render()
 if(window.ktb?.core){
  loadExtras()
  if(managementOnly)initUpdates()
  else{loadCore();checkGame().then(initUpdates);setInterval(checkGame,1200)}
 }
 for(const b of builds.filter(b=>b.installed)){
  b.bytes=await window.ktb?.bytes?.(b.id)
  b.measured=true
  const label=$('#bytes-'+b.id)
  if(label)label.textContent=b.bytes==null?'Unknown':gb(b.bytes)
 }
})()
window.ktb?.protons?.().then(list=>{protons=list;})
// Windows can also maximize or restore through dragging and keyboard shortcuts.
let maximized=false
function syncWindowButtons(){
 const button=$('.windows [data-act="maximize"]')
 if(!button)return
 button.title=maximized?'Restore':'Maximize'
 button.setAttribute('aria-label',button.title)
 button.innerHTML=icon(maximized?'restore':'maximize')
}
window.ktb?.onMaximized?.(value=>{maximized=value;syncWindowButtons()})
window.ktb?.layout?.().then(layout=>{
 const [left,right]=layout.split(':')
 const group=(value,side)=>{
  const buttons=value.split(',').map(key=>({
   close:'<button data-act="close" aria-label="Close">×</button>',
   minimize:'<button data-act="min" aria-label="Minimize">−</button>',
   maximize:'<button data-act="maximize" aria-label="Maximize">□</button>'
  })[key]||'').join('')
  if(buttons)$(side==='beforeend'?'.tools':'header').insertAdjacentHTML(side,'<div class="windows">'+buttons+'</div>')
 }
 $('.windows').remove()
 group(left,'afterbegin')
 group(right,'beforeend')
 if(ktb.platform==='win32'){
  for(const [action,label] of [['min','Minimize'],['close','Close']]){
   const button=$('.windows [data-act="'+action+'"]')
   button.title=label
   button.innerHTML=icon(label.toLowerCase())
  }
  syncWindowButtons()
 }
})
function navigate(key){
 const focus=document.activeElement
 const tile=focus.closest('.tile')
 if(key==='Escape')return run('back')
 if(key==='PageUp'||key==='PageDown'){
  if(!dialog.open)run(nav[(page+(key==='PageUp'?-1:1)+nav.length)%nav.length].toLowerCase())
  return
 }
 if(key==='Enter'||key==='Manage'){
  if(tile&&(focus===tile||key==='Manage'))return tile.querySelector(key==='Enter'?'.play':'button').click()
  if(focus.matches('button,input,select'))return focus.click()
  return document.querySelector('.tile')?.focus()
 }
 if(!dialog.open&&!page){
  const tiles=[...document.querySelectorAll('.tile')]
  const actions=[...document.querySelectorAll('.library-actions button')]
  if(actions.includes(focus)){
   if(key==='Down')return tiles[0]?.focus()
   if(key==='Left'||key==='Right')actions[actions.indexOf(focus)+(key==='Left'?-1:1)]?.focus()
   return
  }
  if(!tile)return tiles[0]?.focus()
  const cols=getComputedStyle($('.tiles')).gridTemplateColumns.split(' ').length
  const i=tiles.indexOf(tile),next=i+({Left:-1,Right:1,Up:-cols,Down:cols}[key])
  if(key==='Up'&&next<0)return actions[0]?.focus()
  tiles[next]?.focus()
  return
 }
 const list=[...(dialog.open?dialog:main).querySelectorAll('button,input,select')].filter(el=>!el.disabled)
 const i=list.indexOf(focus)
 if(focus.matches('select')&&['Left','Right'].includes(key)){
  focus.selectedIndex=Math.min(focus.length-1,Math.max(0,focus.selectedIndex+(key==='Left'?-1:1)))
  focus.dispatchEvent(new Event('change',{bubbles:true}))
  return
 }
 list[i<0?0:(i+(['Left','Up'].includes(key)?-1:1)+list.length)%list.length]?.focus()
}
document.addEventListener('keydown',e=>{
 if(e.key==='F11'||(e.key==='Enter'&&e.altKey)){e.preventDefault();run('full');return}
 if(e.key!=='Escape'&&e.target.matches('input,select,textarea'))return
 let key=e.key.replace(/^Arrow/,'')
 if(e.target.closest('.tile')&&key.toLowerCase()==='m')key='Manage'
 if(!['Left','Right','Up','Down','PageUp','PageDown','Escape','Manage'].includes(key)&&!(key==='Enter'&&e.target.matches('.tile')))return
 e.preventDefault();navigate(key)
})
let held='',repeatAt=0
function poll(t){
 const pad=document.hasFocus()&&Array.from(navigator.getGamepads?.()||[]).find(Boolean)
 const key=pad&&(['Enter','Escape','Manage',null,'PageUp','PageDown',null,null,null,null,null,null,'Up','Down','Left','Right'].find((k,i)=>k&&pad.buttons[i]?.pressed)||
 (pad.axes[0]>.6?'Right':pad.axes[0]<-.6?'Left':pad.axes[1]>.6?'Down':pad.axes[1]<-.6?'Up':''))
 if(key&&(held!==key||t>repeatAt&&['Left','Right','Up','Down'].includes(key))){
  navigate(key);repeatAt=t+(held===key?150:380)
 }
 held=key
 requestAnimationFrame(poll)
}
requestAnimationFrame(poll)
