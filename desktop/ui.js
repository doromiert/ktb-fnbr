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
const nav=['Seasons','Downloads','Servers','Match controls','Logs','Admin','Settings']
let page=0, builds=[], selected, season=3, draft, timer
const prefs={mode:'Solo',bots:99,skill:10,fill:true,host:'Local server',region:'Europe',size:'4K',upscale:'FSR',quality:'Quality',sound:true,name:'',time:'Default',event:'None',loot:'Pump Shotgun',count:1,items:true,voice:false,aggression:'Storm phases',idle:true}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const act=(action,label,cls='',buildId='')=>'<button '+(buildId?'data-build="'+buildId+'" ':'')+'class="'+cls+'" data-act="'+action+'">'+label+'</button>'
let seasonArt=[],graphicsAvailable=false,graphicsDirty=false
const art=n=>seasonArt[n]||'local/'+n+'.jpg'
const chapterGroups=typeof ktbChapters==='undefined'?[{number:1,seasons:Array.from({length:11},(_,s)=>({s,label:'Season '+(s===10?'X':s),art:''}))}]:ktbChapters
const seasonDetails=new Map(chapterGroups.flatMap(chapter=>chapter.seasons.map(item=>[item.s,item])))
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
 const manifest=window.ktb?.core?core('art'):fetch('art.json').then(r=>r.json()).then(rows=>rows.map(row=>row.url))
 manifest.then(urls=>{
  if(!Array.isArray(urls))return
  seasonArt=urls
  document.querySelectorAll('.tile img[data-art-season]').forEach(img=>{
   const n=Number(img.dataset.artSeason)
   if(!urls[n]||img.getAttribute('src')===urls[n])return
   img.hidden=false
   img.src=urls[n]
  })
 }).catch(()=>{})
 if(!window.ktb?.core)return
 try{
  const profile=await core('graphics')
  if(profile){Object.assign(prefs,profile);graphicsAvailable=true;if(page===6)render()}
 }catch(e){notify(e.message)}
}
document.addEventListener('error',e=>{if(e.target.matches?.('.tile img'))e.target.hidden=true},true)

const seasonLabel=n=>seasonDetails.get(n)?.label||'Season '+(n===10?'X':n)
function title(n){
 const chapter=n>10&&chapterGroups.find(c=>c.seasons.some(item=>item.s===n))
 return chapter?(chapter.label||'Chapter '+chapter.number)+' · '+seasonLabel(n):seasonLabel(n)
}
const cap=s=>'<div class="cap">'+s+'</div>'
const ready='<span class="installed">Installed</span>'
const heading=(name,aside='')=>'<div class="row"><h1>'+name+'</h1>'+aside+'</div>'
function field(name,key,options,button){
 const val=prefs[key], id='field-'+key
 let input=options?'<select id="'+id+'">'+options.map(x=>'<option '+(x==='DLSS'?'disabled':x===val?'selected':'')+'>'+esc(x)+(x==='DLSS'?' (unavailable)':'')+'</option>').join('')+'</select>':typeof val==='boolean'?'<input id="'+id+'" type="checkbox" '+(val?'checked':'')+'>':'<input id="'+id+'" maxlength="512" value="'+esc(val)+'">'
 if(button)input='<div class="browse">'+input+button+'</div>'
 return '<div class="setting"><label for="'+id+'">'+name+'</label>'+input+'</div>'
}
function notify(text){clearTimeout(timer);(dialog.open?dialog:document.body).append($('#toast'));$('#toast').textContent=text;timer=setTimeout(()=>$('#toast').textContent='',2900)}
function show(title,html){
 cancelSourceTest()
 if(dialog.contains($('#toast')))document.body.append($('#toast'))
 dialog.innerHTML='<div class="row top"><h3>'+title+'</h3>'+act('dismiss','×')+'</div><div class="content">'+html+'</div>'
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
dialog.addEventListener('close',()=>{
 if(!dialog.open)cancelSourceTest()
 document.body.append($('#toast'))
})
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
 if(page===6)render()
 await checkUpdates()
}
window.addEventListener('focus',()=>offerUpdate())
dialog.addEventListener('close',()=>offerUpdate())
const managementOnly=window.ktb?.platform==='darwin'
const choices=new Map()
let liveGame=null,checkingGame=false
const stopLabel='<span>STOP</span>'
function pendingExit(){
 if(liveGame?.phase==='closing')return ['CLOSING','Fortnite is closing. Play will return when the session ends.']
 if(liveGame?.phase==='guests')return ['HOSTING','The server is waiting for players to leave. Play will return when the session ends.']
 return null
}
const providerOf=b=>b.s<=10?'classic':b.runtime||'archive'
const coreBuild=b=>['classic','core'].includes(providerOf(b))
function runtimeLabel(b){
 if(managementOnly)return 'Windows build'
 if(providerOf(b)==='core')return b.runtimeReady===false?'KTB runtime required':'Core · KTB bots'
 if(providerOf(b)==='radarnite')return b.s>=16?'Radarnite · Experimental':'Radarnite'
 if(providerOf(b)==='linked')return b.runtimeReady?'Linked launcher':'Launcher missing'
 return coreBuild(b)?'Core':'Install only'
}
function runtimeNote(b){
 if(managementOnly||b.s<=10)return ''
 if(providerOf(b)==='archive')return 'Install only. KTB has no bundled match server for this build. You can link a launcher already configured for CL-'+b.id+'.'
 if(providerOf(b)==='linked')return (b.runtimeReady?'Linked to ':'Could not find ')+b.launcherName+
  ' for CL-'+b.id+'. This launcher handles the match and bots. KTB cannot verify its game compatibility.'
 if(providerOf(b)==='radarnite')return 'Requires Radarnite with its own local server and bots. KTB bot settings do not apply.'+
  (b.s>=16?' Match support is experimental.':'')+(b.v==='17.50'?' Keep Radarnite’s Bots AI off for 17.50 to avoid a known server crash.':'')
 return 'KTB’s local chapter server uses advanced player bots in standard Solo, Duos and Squads. Other modes keep their native rules.'+
  (b.runtimeReady===false?' Install the KTB chapter runtime before playing.':'')
}
let runtimeProgress=''
window.ktb?.onRuntime?.(message=>{
 runtimeProgress=message
 const label=$('#runtime-progress')
 if(label)label.textContent=message
})
function runtimeSetup(b){
 if(['archive','linked'].includes(providerOf(b))){
  return show('Launcher for v'+b.v,'<p>'+esc(runtimeNote(b))+'</p>'+
   '<p>Choose an application you trust. KTB opens it only for this build and passes the game folder, version and changelist. It won’t receive your Core account settings.</p>'+
   act('connect-'+b.id,b.launcherName?'Choose again':'Choose launcher','play')+
   (providerOf(b)==='linked'?act('disconnect-'+b.id,'Unlink launcher','blue'):'')+act('reveal-'+b.id,'Open game folder','blue'))
 }
 const radar=providerOf(b)==='radarnite'
 if(radar&&b.aiWarning&&b.runtimeReady)return show('Radarnite · v17.50',
  '<p>Bots AI is enabled in Radarnite. Turn it off in Radarnite’s settings, then check again. This version can crash with Bots AI on.</p>'+
  act('rescan-'+b.id,'Check again','play')+act('dismiss','Close','blue'))
 const detail=radar?'Download the portable Radarnite 3.0.13 launcher and local server from GitHub (94 MB). Allow 650 MB of free space. KTB links your selected build when you play.':
  'Download the matching host, server and backend from the KTB release (100 MB). Allow 2 GB of free space.'
 show('Set up '+(radar?'Radarnite':'KTB chapters'),'<p>'+esc(runtimeNote(b))+'</p><p>'+esc(detail)+'</p>'+
  (runtimeProgress?'<p role="status" id="runtime-progress">'+esc(runtimeProgress)+'</p>'+act('cancel-chapter','Cancel','blue'):
   act('install-chapter-'+b.id,'Install runtime','play')+(radar?act('open-radarnite','Radarnite releases','blue'):'')+
   act('rescan-'+b.id,'Check again','blue')))
}
async function setupChapter(b){
 if(!b||!['core','radarnite'].includes(providerOf(b))||runtimeProgress)return
 runtimeProgress='Preparing chapter runtime…'
 runtimeSetup(b)
 try{
  const status=await core('install-chapter',b.id)
  const library=await ktb.library()
  const updated=new Map(library.filter(x=>x.runtime===providerOf(b)).map(x=>[x.id,x]))
  for(const entry of builds){
   const fresh=updated.get(entry.id)
   if(fresh)Object.assign(entry,{runtimeReady:fresh.runtimeReady,aiWarning:fresh.aiWarning})
  }
  if($('#runtime-progress'))dialog.close()
  if(page===0)render()
  notify(status)
 }catch(e){
  runtimeProgress=''
  if($('#runtime-progress'))runtimeSetup(b)
  notify(e.message)
 }finally{runtimeProgress=''}
}
async function reloadBuild(b){
 const fresh=(await ktb.library()).find(x=>x.id===b.id)
 if(!fresh)throw Error('Build no longer listed.')
 Object.assign(b,{imported:false,managed:false,partial:false,archive:null,onDisk:fresh.installed,launcherName:null,runtimeReady:undefined,aiWarning:false},fresh)
 if(b.installed)choices.set(b.s,b)
 else if(choices.get(b.s)===b)choices.delete(b.s)
 if(page===0)render()
}
function buttonState(build){
 if(managementOnly)return ['reveal-'+build.id,'FINDER','play']
 const active=!liveGame?.remix&&builds.find(b=>b.id===liveGame?.id&&b.s===build.s)
 const waiting=pendingExit()
 if(waiting)return ['waiting-'+liveGame.phase,active?waiting[0]:'WAIT','unavailable']
 if(!active&&providerOf(build)==='archive')return ['setup-'+build.id,'LINK','blue']
 if(!active&&(build.runtimeReady===false||build.aiWarning))return ['setup-'+build.id,'SET UP','blue']
 if(!active&&providerOf(build)==='linked')return ['play-'+build.id,'OPEN','play']
 return active?['stop-'+active.id,stopLabel,'play stop-game']:['play-'+build.id,'PLAY','play']
}
function showGame(next){
 const changedBackend=!!liveGame?.chapterBackend!==!!next?.chapterBackend
 liveGame=next?.id?next:null
 // The launcher log can lag or be inaccessible while a Windows game is running.
 if(liveGame&&startingBuild?.id===liveGame.id&&startingBuild.remix===!!liveGame.remix&&
    ['playing','closing','guests'].includes(liveGame.phase))startingBuild.finish()
 if(changedBackend&&[2,3,5].includes(page))render()
 // Update in place to preserve keyboard focus and the scroll position.
 for(const button of document.querySelectorAll('.tile [data-build]')){
  const build=builds.find(b=>b.id===button.dataset.build)
  if(!build)continue
  const [action,label,cls]=buttonState(build)
  if(button.dataset.act!==action){button.dataset.act=action;button.className=cls;button.innerHTML=label}
 }
 if(typeof syncRemixButton==='function')syncRemixButton()
}
async function checkGame(){
 if(checkingGame||!window.ktb?.core)return
 checkingGame=true
 try{
  const next=await core('session')
  showGame(next)
 }catch{}finally{checkingGame=false;offerUpdate()}
}

function sectionClosed(id){
 try{
  const saved=JSON.parse(localStorage.getItem('ktb-collapsed-sections')||'null')
  return Array.isArray(saved)?saved.includes(id):id.startsWith('chapter-')&&id!=='chapter-1'
 }catch{return id.startsWith('chapter-')&&id!=='chapter-1'}
}
function toggleSection(id){
 const section=$('[data-section="'+id+'"]')
 if(!section)return
 const button=section.querySelector('.section-toggle'),content=section.querySelector('.section-content')
 const closed=button.getAttribute('aria-expanded')==='true'
 button.setAttribute('aria-expanded',String(!closed))
 content.hidden=closed
 const collapsed=[...document.querySelectorAll('.season-section .section-toggle[aria-expanded="false"]')].map(el=>el.closest('.season-section').dataset.section)
 try{localStorage.setItem('ktb-collapsed-sections',JSON.stringify(collapsed))}catch{}
}
function seasonTile(item){
 const n=item.s
  const list=builds.filter(b=>b.s===n)
  const b=choices.get(n)||list.filter(x=>x.installed&&coreBuild(x)).at(-1)||list.filter(x=>x.installed).at(-1)
  const downloads=list.filter(x=>!x.localOnly)
  const backups=list.filter(x=>x.archive)
  const range=downloads.length?'v'+downloads[0].v+(downloads.length>1?'–v'+downloads.at(-1).v:''):''
  const info=downloads.length?downloads.length+' build'+(downloads.length===1?'':'s')+' · '+range:'No builds available'
  const available='<div class="available">'+(!b&&backups.length?backups.length+' local backup'+(backups.length===1?'':'s'):b&&n>10&&!managementOnly?runtimeLabel(b):info)+'</div>'
  const seasonTransfer=typeof downloadItem==='function'&&downloadQueueState?[downloadQueueState.active,...downloadQueueState.queued,...downloadQueueState.paused].filter(row=>row?.op==='download').find(row=>downloadBuild(row.key)?.s===n):null
  const pending=job?.op==='download'&&job.season===n
  let actions=b?act('manage-'+n,'Manage','blue')+act(...buttonState(b),b.id):''
  if(!b&&(seasonTransfer||pending))actions=act('season-'+n,'Manage','blue')+(pending?act('pause-'+job.key,'<span></span><small></small>','play transfer-button'):act('downloads',({active:'View download',paused:'Paused',failed:'Needs attention',pausing:'Pausing'})[seasonTransfer.status]||'Queued','play'))
  else if(pending)actions+=act('pause-'+job.key,'<span></span><small></small>','play transfer-button')
  else if(!b&&backups.length)actions=act('season-'+n,'MANAGE','play')
  else if(!b&&downloads.length)actions=act('season-'+n,icon('download')+' DOWNLOAD','play')
  else if(!b)actions='<button class="unavailable" disabled>UNAVAILABLE</button>'
  const image='<img data-art-season="'+n+'" loading="lazy" decoding="async" alt="" referrerpolicy="no-referrer" src="'+esc(item.art||art(n))+'">'
  const caution=!b&&!managementOnly&&n>10&&list.length?
   list.every(x=>providerOf(x)==='archive')?'Install only':
   n>=16&&list.every(x=>providerOf(x)==='radarnite')?'Experimental':'':''
  const badge=caution?'<span class="tag support-tag">'+caution+'</span>':''
  const background=item.gradient?';background-image:'+item.gradient:''
  const subtitle=item.title?'<p class="season-subtitle">'+esc(item.title)+'</p>':''
  return '<article class="tile" data-season="'+n+'" tabindex="0" style="--season-hue:'+(n*31+160)+background+'">'+image+badge+'<div class="text"><h3>'+esc(seasonLabel(n))+'</h3>'+subtitle+available+(b?'<div class="row"><span>v'+esc(b.v)+'</span>'+ready+'</div>':'')+'</div><div class="actions">'+actions+'</div></article>'
}
function section(id,label,cards,aside=''){
 const closed=sectionClosed(id),target='section-'+id
 return '<section class="season-section" data-section="'+id+'"><div class="section-bar">'+
  '<button class="section-toggle" data-act="toggle-section-'+id+'" aria-expanded="'+String(!closed)+'" aria-controls="'+target+'"><span>'+esc(label)+'</span><i aria-hidden="true">⌄</i></button>'+aside+'</div>'+
  '<div class="section-content tiles" id="'+target+'" '+(closed?'hidden':'')+'>'+cards+'</div></section>'
}
function library(){
 const actions=act('open-installs','Open installs folder','add')+(managementOnly?'':act('add-build','+ Add local build','add'))
 const remix=typeof remixCard==='function'?remixCard():'<article class="tile remix-card" tabindex="0"><div class="text"><span class="tag">KTB</span><h3>SEASON 3 REMIX</h3><div class="available">Preparing remix support</div></div><div class="actions"><button class="unavailable" disabled>COMING SOON</button></div></article>'
 const categories=section('remix','KTB REMIX',remix,'<div class="row library-actions">'+actions+'</div>')+
  chapterGroups.map(chapter=>section('chapter-'+chapter.number,chapter.label||'Chapter '+chapter.number,
   chapter.seasons.map(seasonTile).join(''),chapter.live?'<div class="row library-actions">'+act('live-options','Play live','add')+'</div>':'')).join('')
 return '<section class="page library">'+categories+'</section>'
}
function formPage(name,content){return '<section class="page settings">'+heading(name)+'<div class="form">'+content+'</div></section>'}
function render(){
 $('nav').innerHTML=nav.map((n,i)=>act(n.toLowerCase(),i===1&&typeof downloadNavLabel==='function'?downloadNavLabel():n,page===i?'on':'')).join('')
 $('nav .on')?.setAttribute('aria-current','page')
 $('#back').textContent=page?'Back':'Exit'
 clearTimeout(logTimer);clearTimeout(serverTimer)
 if(!builds.length)return
 main.innerHTML=[library,
 downloadsPage,
 servers,
 matchPage,
 logsPage,adminPage,
 ()=>formPage('Settings',downloadSettings()+graphicsPanel()+cap('Launcher')+act('full',icon('full')+'Toggle Fullscreen','blue')+
   (installedVersion?act('check-updates',checkingUpdate?'Checking GitHub…':'Check for updates','blue') : ''))
 ][page]()
 main.scrollTop=0
 if($('#duel-panel'))duelPanel()
 if($('#bot-panel'))botPanel()
 if(page===0)syncTransferButton()
 if(page===1)finishDownloadsRender()
 if($('#sessions'))refreshServers()
 if($('#lines'))refreshLog(true)
}
prefs.address=''
let protons=[]
const gb=bytes=>(bytes/1e9).toFixed(1)+' GB'
function manage(n,install=false,remixBuild=null){
 if(managementOnly)install=true
 season=n
 const list=remixBuild?[remixBuild]:builds.filter(b=>b.s===n)
 const installed=list.filter(b=>b.installed)
 const current=remixBuild?installed[0]:choices.get(n)||installed.filter(coreBuild).at(-1)||installed.at(-1)
 const manageAction=remixBuild?'remix-manage':'manage-'+n
 const installsAction=remixBuild?'remix-installs':'season-'+n
 const caption=remixBuild?'KTB Remix · '+title(n)+' v'+remixBuild.v:title(n)
 const tabs='<div class="tabs">'+(current&&!managementOnly?act(manageAction,coreBuild(current)?'Launch settings':'Build details',install?'':'on'):'')+act(installsAction,'Install manager',install||!current?'on':'')+'</div>'
 const note=remixBuild?'<div class="remix-manage-note"><p>Remix only needs '+title(n)+' v'+esc(remixBuild.v)+'. It shares that install and its launch settings. Seasons 1 and 2 can stay uninstalled.</p><p>Remix adds Season 2 post-processing, rarity effects, Run by Default and requeue after elimination. Bullet spread is reduced by 25% except on shotguns, snipers, SMGs, the LMG and minigun.</p><p>Aiming a sniper or Hunting Rifle moves distant blur from 150 m to 500 m.</p></div>':''
 if(install||!current){
  const rows=()=>list.filter(b=>!b.localOnly||b.installed||b.archive).map(b=>installRow(b,current,!!remixBuild)).join('')
  const local=!managementOnly&&n>10?act('local-season-'+n,'Add local build','blue'):''
  show(caption,tabs+note+'<div class="form installs">'+rows()+'</div>'+local)
  // Backups can be moved to or from another disk while the launcher is open.
  // Render immediately, then refresh just this season if it is still visible.
  const panel=$('.installs')
  if(window.ktb?.core)core('archive-info',list.map(b=>b.id)).then(info=>{
   if(!panel?.isConnected||!dialog.open||!Array.isArray(info)||info.length!==list.length)return
   if(!list.some((b,i)=>JSON.stringify(b.archive??null)!==JSON.stringify(info[i])))return
   const focused=panel.contains(document.activeElement)?document.activeElement.dataset.act:null
   list.forEach((b,i)=>{b.archive=info[i]})
   panel.innerHTML=rows()
   if(focused)panel.querySelector('[data-act="'+focused+'"]')?.focus({preventScroll:true})
  }).catch(()=>{if(panel?.isConnected&&dialog.open)notify('Could not refresh local backups.')})
  return
 }
 const picker='<div class="setting"><label for="build">Game version</label><select id="build"'+(remixBuild?' disabled':'')+'>'+installed.map(b=>'<option value="'+b.id+'" '+(b===current?'selected':'')+'>v'+b.v+' · CL '+b.id+'</option>').join('')+'</select></div>'
 const external=['archive','linked'].includes(providerOf(current))
 const details=coreBuild(current)?buildEditor(current,manageAction):'<p>'+esc(runtimeNote(current))+'</p>'+
  (external?act('setup-'+current.id,current.launcherName?'Manage launcher':'Link launcher','blue'):
   current.runtimeReady===false||current.aiWarning?act('setup-'+current.id,'Set up runtime','blue'):'')+
  act('reveal-'+current.id,'Open folder','blue')+(current.imported?act('unlink-'+current.id,'Remove from library','blue'):'')
 show(caption,tabs+note+'<div class="form editor">'+picker+details+'</div>')
}
function run(a){
 if(a.startsWith('waiting-')||((a.startsWith('play-')||a==='launch'||a==='remix-play')&&pendingExit()))
  return notify(pendingExit()?.[1]||'The session has ended. You can play again.')
 if(a.startsWith('toggle-section-'))return toggleSection(a.slice(15))
 if(a==='live-options')return show('Play the live game',
  '<p>Play the current online season with an official service. These options open in your browser and follow the live game as it updates. Archived builds and KTB bots stay separate.</p>'+
  '<p>Xbox Cloud Gaming requires a Microsoft account, a supported browser and an available region.</p>'+
  act('live-cloud','Xbox Cloud Gaming','play')+act('live-store','Epic Games Store','blue'))
 if(a==='live-cloud'||a==='live-store'){
  notify('Opening your browser…')
  return core(a).then(()=>dialog.close()).catch(e=>notify(e.message))
 }
 if(a.startsWith('remix-')&&typeof remixAction==='function')return remixAction(a)
 if(a==='check-updates')return checkUpdates(true)
 if(a==='open-release')return core('open-release').then(()=>dialog.close()).catch(err=>notify(err.message))
 if(a==='bots-reload'||a==='bots-save')return botPanel(a==='bots-save')
 if(a==='duel-enable'||a==='duel-disable')return duelPanel(a==='duel-enable')
 if(a==='duel-reload')return duelPanel()
 if(a==='apply-graphics'){
  notify('Saving graphics…')
  const {size,upscale,quality,sharp}=prefs
  return core('graphics',{size,upscale,quality,sharp}).then(msg=>{graphicsDirty=false;notify(msg)}).catch(e=>notify(e.message))
 }
 if(a==='deaths'){show('Match review','<div id="mapRoot">Reading match logs…</div>');const root=$('#mapRoot');core('deaths').then(data=>{if(root.isConnected&&dialog.open)renderMap(root,data)}).catch(e=>root.textContent=e.message);return}
 if(a.startsWith('queue|'))return handleDownloadAction(a)
 const idx=nav.findIndex(n=>n.toLowerCase()===a)
 if(idx>=0){page=idx; dialog.close();render();return}
 if(['full','close','min','maximize'].includes(a)){if(window.ktb)ktb.window(a);else if(a==='full')document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();return}
 if(a==='back'){if(dialog.open)dialog.close();else if(page)run('seasons');else show('Exit launcher?','<p>Close the launcher?</p>'+act('close','Exit','blue')+act('dismiss','Cancel','blue'));return}
 if(a==='dismiss'){dialog.close();return}
 if(a==='open-installs'||a==='open-cache'){
  notify('Opening folder…')
  return core(a,a==='open-cache'?job?.key:undefined).then(()=>{if($('#toast').textContent==='Opening folder…')notify('')}).catch(e=>notify(e.message))
 }
 if(a==='add-build'||a.startsWith('local-season-')){
  const wanted=a.startsWith('local-season-')?+a.slice(13):null
  const options=builds.filter(b=>wanted===null||b.s===wanted).map(b=>'<option value="'+b.id+'">'+esc(title(b.s))+' · v'+esc(b.v)+' · CL '+esc(b.id)+'</option>').join('')
  return show('Add local build','<div class="setting"><label for="import-id">Version</label><select id="import-id">'+options+'</select></div>'+act('import-build','Configure build','blue'))
 }
 if(a.startsWith('local-')){
  run('add-build')
  const picker=$('#import-id')
  if(!picker||![...picker.options].some(option=>option.value===a.slice(6)))return notify('This version is not available for local import.')
  picker.value=a.slice(6)
  return run('import-build')
 }
 if(a==='import-build'){
  const b=builds.find(x=>x.id===$('#import-id').value)
  if(!b)return
  if(!coreBuild(b)){
   notify('Choose the local game folder…')
   return core('import-folder',b.id).then(async added=>{
    if(!added)return
    await reloadBuild(b)
    manage(b.s)
    notify('Local build added.')
   }).catch(e=>notify(e.message))
  }
  season=b.s
  return show(title(b.s)+' · v'+b.v,'<div class="form editor"><input type="hidden" id="build" value="'+b.id+'">'+buildEditor(b)+'</div>')
 }
 if(a.startsWith('install-chapter-'))return setupChapter(builds.find(b=>b.id===a.slice(16)))
 if(a==='cancel-chapter'){notify('Cancelling runtime setup…');return core(a).catch(e=>notify(e.message))}
 if(a==='open-radarnite')return core(a).catch(e=>notify(e.message))
 if(/^(connect|disconnect)-/.test(a)){
  const [op,id]=a.split('-'),b=builds.find(x=>x.id===id)
  if(!b?.installed||!['linked','archive'].includes(providerOf(b)))return
  const add=op==='connect'
  notify(add?'Choose a trusted launcher…':'Removing the launcher link…')
  return core(add?'link-launcher':'unlink-launcher',id).then(async changed=>{
   if(!changed)return notify('Launcher unchanged.')
   await reloadBuild(b)
   dialog.close()
   notify(add?'Launcher linked for CL-'+id+'.':'Launcher unlinked. Files kept.')
  }).catch(e=>notify(e.message))
 }
 if(/^(setup|rescan|unlink)-/.test(a)){
  const [op,id]=a.split('-'),b=builds.find(x=>x.id===id)
  if(!b)return
  if(op==='setup')return runtimeSetup(b)
  notify(op==='unlink'?'Removing the reference…':'Checking installed runtimes…')
  return (op==='unlink'?core('forget-folder',id):Promise.resolve()).then(()=>reloadBuild(b)).then(()=>{
   dialog.close()
   notify(op==='unlink'?'Removed from library. Game files kept.':b.runtimeReady&&!b.aiWarning?'Runtime ready.':'Runtime setup is incomplete.')
  }).catch(e=>notify(e.message))
 }
 if(a==='profile')return show('Player profile',field('Player name','name')+'<div class="setting"><label for="password">Password</label><input type="password" id="password" autocomplete="off" placeholder="Leave blank to keep"></div>'+act('save-profile','Save','blue'))
 if(/^(forget-|launch$|more-|less-|log-|view-|save-|restart-|ports$|newest$|folder$|copy-log$|browse$)/.test(a))return panelAction(a)
 if(a.startsWith('manage-'))return manage(+a.slice(7))
 if(a.startsWith('season-'))return manage(+a.slice(7),true)
 if(a.startsWith('changelog-')){
  const b=builds.find(row=>row.id===a.slice(10))
  if(!b?.notes)return
  notify('Opening '+b.notes.source+' in your browser…')
  return core('changelog',b.id).catch(e=>notify(e.message))
 }
 if(a.startsWith('show-archive-')){
  notify('Opening the backup folder…')
  return core('show-archive',a.slice(13)).catch(e=>notify(e.message))
 }
 if(/^(archive|backup|restore|free)-/.test(a))return backupDialog(...a.split('-'))
 if(a==='transfer')return window.ktb?.downloadQueue?run('downloads'):transferDetail()
 if(a.startsWith('reveal-'))return core('reveal',a.slice(7)).catch(e=>notify(e.message))
 if(a.startsWith('register-'))return retryRegistration(a.slice(9))
 if(a.startsWith('start-'))return startTransfer(...a.split('-').slice(1))
 if(a.startsWith('test-sources-'))return measureSources(a.slice('test-sources-'.length))
 if(a.startsWith('pause-'))return startTransfer('pause',a.slice(6))
 if(/^(delete|version|clear)-/.test(a)){
  const [op,id]=a.split('-')
  return confirmTransfer(op==='version'?'download':op,id)
 }
 if(a.startsWith('stop-')){
  if(liveGame?.id!==a.slice(5))return checkGame()
  const stopping=liveGame
  show('Stop Fortnite?', '<p>Leave the current game? Other players can finish their match.</p>'+act('confirm-stop',stopLabel,'play stop-game')+act('dismiss','Cancel','blue'))
  $('[data-act="confirm-stop"]').onclick=()=>{
   dialog.close()
   if(liveGame?.token===stopping.token)showGame({...stopping,phase:'closing'})
   notify('Stopping Fortnite…')
   core('stop',stopping).then(notify).catch(e=>notify(e.message)).finally(checkGame)
  }
  return
 }
 if(a==='confirm-stop')return
 if(a.startsWith('play-')&&startingBuild)return notify('A game is already starting.')
 if(a.startsWith('play-'))selected=builds.find(b=>b.installed&&b.id===a.slice(5))
 if(a.startsWith('play-')&&selected){
  if(providerOf(selected)==='archive')return manage(selected.s)
  if(selected.runtimeReady===false||selected.aiWarning)return runtimeSetup(selected)
  if(providerOf(selected)==='linked'){
   if(liveGame)return notify('Close the running game before opening another launcher.')
   return show('Open linked launcher?', '<p>'+esc(runtimeNote(selected))+'</p>'+act('launch','Open launcher','play')+act('dismiss','Cancel','blue'))
  }
  if(window.ktb?.platform==='win32')return panelAction('launch')
  const remote=prefs.host==='Join a friend'
  const destination=coreBuild(selected)?remote?prefs.address:prefs.host:'Radarnite · Local'
  const note=remote&&coreBuild(selected)?'The remote server controls bots and match settings.':runtimeNote(selected)||'Starts Fortnite with your configured server settings.'
  return show('Launch '+title(selected.s)+'?', '<p>v'+selected.v+' · '+esc(destination)+'</p><p>'+esc(note)+'</p>'+act('launch','START','play')+act('dismiss','Cancel','blue'))
 }
 dialog.close()
 notify('This action requires the desktop launcher.')
}
document.addEventListener('click',e=>{const btn=e.target.closest('button');if(btn)run(btn.dataset.act);else if(e.target.closest('.tile'))e.target.closest('.tile').focus();else if(e.target===dialog&&e.target.getBoundingClientRect().top>e.clientY)dialog.close()})
document.addEventListener('change',e=>{const el=e.target;if(el.id==='build'){choices.set(season,builds.find(b=>b.id===el.value));render();manage(season);return}if(!el.id.startsWith('field-')||dialog.open)return;const key=el.id.slice(6);if(key==='address'){prefs.address=el.value;return}if(page===6)graphicsDirty=true;prefs[key]=el.type==='checkbox'?el.checked:typeof prefs[key]==='number'?Number(el.value):el.value;render()})
$('header').ondblclick=e=>{if(!e.target.closest('button'))run('maximize')}
render()
;(async()=>{
 builds=window.ktb?await ktb.library():await fetch('../catalog.json').then(r=>r.json()).then(list=>
  list.concat(typeof ktbLocalBuilds==='undefined'?[]:ktbLocalBuilds).map(b=>({...b,
   runtime:b.runtime||(b.s>10&&b.s<=19?'radarnite':'archive'),installed:['3724489','3807424','4019403'].includes(b.id)})))
 
 builds.sort((a,b)=>a.v.localeCompare(b.v,'en',{numeric:true})||Number(a.id)-Number(b.id))
 render()
 initDownloadsSurface()
 if(builds.some(b=>b.importError))notify('Could not read local-builds.json. Check the file in your KTB folder to restore local imports.')
 loadExtras()
 if(window.ktb?.core){
  if(managementOnly)initUpdates()
  else{loadCore();checkGame().then(initUpdates);setInterval(checkGame,1200)}
 }
 for(const b of builds.filter(b=>b.installed))await measureInstall(b)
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
  if(tile&&(focus===tile||key==='Manage')){
   const primary=tile.querySelector('.play,[data-act^="setup-"],[data-act^="waiting-"],[data-remix-play]')
   return (key==='Enter'&&primary?primary:tile.querySelector('button:not(:disabled)'))?.click()
  }
  if(focus.matches('button,input,select'))return focus.click()
  return document.querySelector('.tile')?.focus()
 }
 if(!dialog.open&&!page){
  const tiles=[...document.querySelectorAll('.tile')].filter(el=>el.offsetParent!==null)
  const actions=[...focus.closest('.section-bar')?.querySelectorAll('.library-actions button')||[]]
  if(actions.includes(focus)){
   if(key==='Up')return focus.closest('.section-bar')?.querySelector('.section-toggle')?.focus()
   if(key==='Down'){
    const section=focus.closest('.season-section')
    return (section.querySelector('.section-content:not([hidden]) .tile')||section.nextElementSibling?.querySelector('.section-toggle'))?.focus()
   }
   if(key==='Left'&&actions[0]===focus)return focus.closest('.section-bar').querySelector('.section-toggle')?.focus()
   if(key==='Left'||key==='Right')actions[actions.indexOf(focus)+(key==='Left'?-1:1)]?.focus()
   return
  }
  if(focus.matches('.section-toggle')){
   const section=focus.closest('.season-section')
   if(key==='Right')return section.querySelector('.library-actions button')?.focus()
   if(key==='Down'){
    const first=section.querySelector('.section-content:not([hidden]) .tile')
    return (first||section.nextElementSibling?.querySelector('.section-toggle'))?.focus()
   }
   if(key==='Up'){
    const previous=section.previousElementSibling
    return (previous?.querySelector('.section-content:not([hidden]) .tile:last-child')||previous?.querySelector('.section-toggle'))?.focus()
   }
   return
  }
  if(!tile)return document.querySelector('.section-toggle')?.focus()
  const section=tile.closest('.season-section'),inSection=tiles.filter(item=>item.closest('.season-section')===section)
  const rect=tile.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2
  const candidates=inSection.filter(item=>item!==tile).map(item=>{
   const box=item.getBoundingClientRect(),x=box.left+box.width/2-cx,y=box.top+box.height/2-cy
   const valid={Left:x<0&&Math.abs(y)<rect.height/2,Right:x>0&&Math.abs(y)<rect.height/2,Up:y<-rect.height/2,Down:y>rect.height/2}[key]
   return {item,valid,score:['Left','Right'].includes(key)?Math.abs(x):Math.abs(y)*2+Math.abs(x)}
  }).filter(x=>x.valid).sort((a,b)=>a.score-b.score)
  if(candidates[0])return candidates[0].item.focus()
  if(key==='Up')return section.querySelector('.section-toggle')?.focus()
  if(key==='Down')return section.nextElementSibling?.querySelector('.section-toggle')?.focus()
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
