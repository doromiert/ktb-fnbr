let startingBuild=null
let serverPrefs={stw:1,br:1,hosting:true,idle:true},profiles={},configs=[],logName='Launcher',lines='',logTimer,serverTimer,logVersion=0
async function core(op,arg){
 const result=await window.ktb?.core?.(op,arg)
 if(result===undefined||result?.error)throw Error(result?.error||'Open the desktop launcher to connect to Core')
 return result
}
async function loadCore(){
 try{
  const c=await core('config')
  serverPrefs=c.servers
  prefs.name=c.name
  prefs.host=c.connection?.remote?'Join a friend':'Local server'
  prefs.address=c.connection?.address||''
  configs=c.builds
  profiles=c.profiles
  let changed=false
  for(const b of builds){
   if(!coreBuild(b))continue
   b.onDisk??=b.installed
   const installed=b.onDisk||c.builds.some(x=>x.id===b.id&&x.available)
   if(b.installed!==installed){
    b.installed=installed;changed=true
    if(!installed)choices.delete(b.s)
    if(installed)measureInstall(b)
   }
  }
  if(changed&&page===0)render()
 }catch(e){notify(e.message)}
}
const controls=(key,label)=>'<div class="setting"><span>'+label+'</span><div class="stepper">'+act('less-'+key,'−')+'<b id="'+key+'">'+serverPrefs[key]+'</b>'+act('more-'+key,'+')+'</div></div>'
function servers(){
 return '<section class="page servers">'+heading('Servers','<div class="tabs">'+act('ports','Copy ports')+act('restart-0','Restart all')+'</div>')+
 '<div class="columns"><div class="form">'+cap('Hosting on next start')+
 ['hosting','idle'].map((key,i)=>'<label class="setting">'+(i?'Switch idle servers with season':'Enable hosting')+'<input type="checkbox" id="'+key+'" '+(serverPrefs[key]?'checked':'')+'></label>').join('')+
 controls('stw','Save the World')+controls('br','Battle Royale')+act('save-servers','Save hosting settings','blue')+
 cap('Connection')+field('Play on','host',['Local server','Join a friend'])+(prefs.host==='Join a friend'?field('Server address','address')+'<p class="match-note">Only join a trusted server. Core will use your player profile to sign in. The default port is 5595.</p>':'')+act('save-connection','Save connection','blue')+
 '</div><div>'+cap('Local servers')+'<div id="sessions">Checking Core…</div></div></div></section>'
}
let live=[]
async function refreshServers(){
 const el=$('#sessions')
 if(!el)return
 try{
  const data=await core('sessions')
  if(!el.isConnected)return
  live=data
  const html='<div class="setting">'+data.filter(s=>!s.started).length+' / '+data.length+' ready · '+data.reduce((a,b)=>a+b.players,0)+' player'+(data.reduce((a,b)=>a+b.players,0)===1?'':'s')+'</div>'+data.map(s=>'<article class="server"><div class="row"><h3>'+s.mode+'</h3><span class="ready">'+(s.started?'In match':'Ready')+'</span></div><p>Server '+s.slot+' · UDP '+s.port+', '+s.beacon+' · '+s.players+' player'+(s.players===1?'':'s')+'</p><div class="tabs">'+act('restart-'+s.slot,'Restart')+act('view-'+s.slot,'View log')+'</div></article>').join('')
  if(el.dataset.state!==html){el.innerHTML=html;el.dataset.state=html}
 }catch{live=[];el.dataset.state='';el.textContent='Local backend unavailable. Retrying…'}
 if(el.isConnected)serverTimer=setTimeout(refreshServers,3000)
}
function logsPage(){
 return '<section class="page logs">'+heading('Logs','<div class="tabs">'+act('deaths','Elimination map')+act('copy-log','Copy')+act('folder','Open logs folder')+'</div>')+
 '<div class="tabs" id="sources">Finding logs…</div><div class="row filters"><input type="search" placeholder="Filter lines…" aria-label="Filter lines" id="filter"><label><input id="wrap" type="checkbox"> Wrap lines</label>'+act('newest','Jump to newest')+'</div><pre id="lines">Reading log…</pre></section>'
}
let sources=[]
function paintLog(bottom=false){
 const el=$('#lines')
 if(!el)return
 const q=$('#filter').value.toLowerCase(),stick=bottom||el.scrollTop+el.clientHeight>=el.scrollHeight-12
 const text=(q?lines.split('\n').filter(l=>l.toLowerCase().includes(q)).join('\n'):lines)||(q?'No matching lines':'No entries yet')
 if(el.textContent!==text)el.textContent=text
 el.classList.toggle('wrap',$('#wrap').checked)
 if(stick)el.scrollTop=el.scrollHeight
}
async function refreshLog(reset=false){
 const el=$('#lines'),version=++logVersion
 clearTimeout(logTimer)
 if(!el)return
 if(reset)el.textContent='Reading '+logName+'…'
 try{
  const list=await core('sources')
  if(!el.isConnected||version!==logVersion)return
  sources=list
  if(!sources.includes(logName))logName='Launcher'
  const html=sources.map((name,i)=>act('log-'+i,esc(name),name===logName?'on':'')).join('')
  if($('#sources').dataset.state!==html){$('#sources').innerHTML=html;$('#sources').dataset.state=html}
  const result=await core('log',logName)
  if(!el.isConnected||version!==logVersion)return
  lines=result
  paintLog(reset)
 }catch(e){if(version===logVersion)el.textContent=e.message}
 if(el.isConnected&&version===logVersion)logTimer=setTimeout(refreshLog,1600)
}
function adminPage(){
 return '<section class="admin"><div class="row"><strong>Core Admin · Live changes</strong>'+act('admin','Reload')+'</div><div class="frame"><p>Connecting to the local admin dashboard…</p><iframe title="Core Admin" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads" src="http://127.0.0.1:'+(liveGame?.chapterBackend?5596:5595)+'/admin/"></iframe></div></section>'
}
function buildEditor(b,discard='manage-'+b.s){
 const c=configs.find(x=>x.id===b.id)||{},profile=profiles[b.id]||{}
 const input=(key,label,value,options,button)=>{
  prefs['b'+key]=profile[key]??c[key]??value
  return field(label,'b'+key,options,button)
 }
 return cap('Build')+input('Name','Name','Fortnite '+b.v)+
 input('Path','Build folder','C:\\users\\steamuser\\Desktop\\CL-'+b.id,null,act('browse','Browse','blue'))+
 input('Executable','Relative executable','FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe')+cap('Launch')+
 (protons?input('Proton','Proton version','Automatic',['Automatic',...protons])+input('Gamescope','Use Gamescope',true):'')+
 input('Display','Window mode','Fullscreen',['Fullscreen','Borderless','Windowed'])+
 input('Resolution','Resolution','Use global settings',['Use global settings','1080p','1440p','4K'])+
 input('ClientArguments','Client arguments','')+input('ServerArguments','Server arguments','')+
 input('UseHttpProxy','Use HTTP proxy',true)+input('ExtraServers','Extra servers',0,Array.from({length:17},(_,i)=>i))+
 '<div class="row">'+(c.id?act('forget-'+b.id,'Remove from Core','blue'):'')+act(discard,'Discard changes','blue')+act('save-build','Save','blue')+'</div>'
}
async function panelAction(a){
 try{
  if(a.startsWith('more-')||a.startsWith('less-')){
   const key=a.slice(5)
   serverPrefs[key]=Math.max(0,Math.min(16,serverPrefs[key]+(a.startsWith('more')?1:-1)))
   $('#'+key).textContent=serverPrefs[key];return
  }
  if(a.startsWith('log-')){logName=sources[+a.slice(4)];return refreshLog(true)}
  if(a.startsWith('view-')){logName='Server '+a.slice(5);return run('logs')}
  if(a==='newest')return paintLog(true)
  if(a==='browse'){
   const path=await core('browse')
   if(path)$('#field-bPath').value=prefs.bPath=path
   return
  }
  if(a==='launch'){
   if(!selected||startingBuild)return
   const build=selected,id=build.id
   dialog.close()
   const footer=$('footer .preview')
   const versionLabel=footer.textContent
   const flight=startingBuild={id,remix:!!build.remix,finish(){
    if(startingBuild!==flight)return
    startingBuild=null
    footer.textContent=versionLabel
   }}
   const started=Date.now()
   footer.textContent='Checking Core…'
   try{
    if(['radarnite','linked'].includes(providerOf(build))){
     footer.textContent=providerOf(build)==='linked'?'Checking linked launcher…':'Opening Radarnite…'
     return notify(await core('launch',build.id))
    }
    const duel=id===remixBuildId?core('poi-duel').catch(()=>null):null
    const previous=await core('log','Launcher').catch(()=>'')
    const result=await core(build.remix?'launch-remix':'launch',build.id)
    if(window.ktb?.platform==='win32')await loadCore()
    if(startingBuild!==flight)return
    const lobby=await duel
    const oldBackend=lobby?.canHost&&lobby.enabled&&lobby.backendState==='outdated'
    notify(oldBackend?'An older backend is still running. Restart it when idle to show POI Duel.':result)
    footer.textContent='Starting Fortnite…'
    let seenSession=false
    while(Date.now()-started<210000){
     await new Promise(resolve=>setTimeout(resolve,950))
     const log=await core('log','Launcher').catch(()=>'')
     if(startingBuild!==flight)return
     if(liveGame?.id===build.id&&!!liveGame.remix===!!build.remix)seenSession=true
     if(seenSession&&!liveGame){notify('Launch cancelled');return}
     if(log===previous)continue
     const pos=log.lastIndexOf('KTB: preparing CL-'+id)
     if(pos<0)continue
     const section=log.slice(pos)
     if(section.includes('KTB: Play failed'))throw Error('Game startup failed. Check Launcher in Logs.')
     if(section.includes('KTB: game started')){notify('Fortnite started');return}
     if(section.includes('KTB: Battle Royale registered'))footer.textContent='Server ready · Starting Fortnite…'
     else if(section.includes('Installing Core-Backend')&&!section.includes('Backend: listening on port'))footer.textContent='Installing Core backend…'
     else if(section.includes('Downloading Node.js')&&!section.includes('Installing Core-Backend'))footer.textContent='Installing Node.js…'
     else if(/Downloading .*\.dll/i.test(section)&&!section.includes('Backend: listening on port'))footer.textContent='Downloading Core components…'
     else if(section.includes('KTB: waiting for Battle Royale'))footer.textContent='Starting Battle Royale · '+Math.floor((Date.now()-started)/1000)+'s'
     else if(section.includes('KTB: preparing'))footer.textContent='Preparing game…'
    }
    notify('Startup is taking longer than expected. Check Launcher in Logs.')
   }finally{flight.finish()}
   return
  }
  if(a.startsWith('forget-')){
   draft=builds.find(b=>b.id===a.slice(7))
   return show('Remove v'+draft.v+' from Core?', '<p>The game files will stay on disk.</p>'+act('manage-'+draft.s,'Cancel','blue')+act('save-forget','Remove from Core','danger'))
  }
  if(a.startsWith('save-')){
   const kind=a.slice(5)
   let data
   if(kind==='forget')data={id:draft.id}
   if(kind==='profile')data={name:$('#field-name').value,password:$('#password').value}
   if(kind==='connection')data={remote:prefs.host==='Join a friend',address:$('#field-address')?.value}
   if(kind==='servers')data={...serverPrefs,hosting:$('#hosting').checked,idle:$('#idle').checked}
   if(kind==='build'){
    data={id:$('#build').value}
    for(const el of dialog.querySelectorAll('[id^="field-b"]'))data[el.id.slice(7)]=el.type==='checkbox'?el.checked:el.id==='field-bExtraServers'?Number(el.value):el.value
   }
   notify('Saving settings…')
   const msg=await core('save',{kind,data})
   await loadCore()
   dialog.close();render();notify(msg);return
  }
  if(a.startsWith('restart-')){notify('Checking local servers…');notify(await core('restart',+a.slice(8)));return}
  if(a==='ports'&&!live.length)return notify('No active server ports')
  if(a==='ports'||a==='copy-log')return notify(await core('copy',a==='ports'?'TCP '+(liveGame?.chapterBackend?5596:5595)+' · UDP '+live.flatMap(s=>[s.port,s.beacon]).join(', '):$('#lines').textContent))
  if(a==='folder')return notify(await core('folder'))
 }catch(e){notify(e.message)}
}
document.addEventListener('input',e=>{
 if(e.target.id==='filter'||e.target.id==='wrap')paintLog(true)
 if(['hosting','idle'].includes(e.target.id))serverPrefs[e.target.id]=e.target.checked
})

let botSettings=null
const botFields=[
 ['forcePlayerAIs','Enable opponents'],['count','Bot limit',0,300],['level','Skill level',1,10],
 ['botFightChance','Aggression',0,100],['startingHealth','Starting health',1,100],
 ['startingShield','Starting shield',0,100],['fillPlayerTeams','Fill player teams'],
 ['eliminationsCountForQuests','Count eliminations for quests']
]
function matchPage(){
 const bots='<div id="bot-panel" class="form">Reading local server settings…</div>'
 if(liveGame?.chapterBackend)return formPage('Match controls',bots)
 return '<section class="page matches">'+heading('Match controls')+
  '<div class="columns"><div class="form" id="duel-panel">'+cap('Season 3 · v3.6 &amp; Remix')+
  '<div class="duel-banner"><div><h2>POI Duel</h2><strong>1v1 &nbsp;·&nbsp; Bot or friend</strong></div>'+
  '<svg viewBox="0 0 170 100" aria-hidden="true"><circle cx="85" cy="50" r="44"/><path d="M15 81 155 19"/>'+
  '<path d="M139 17 158 18 146 33"/><circle cx="85" cy="50" r="5"/></svg></div>'+
  '<p><b>First to 10 wins.</b> Both players start each round with 200 HP and 200 shield. After each elimination, the bus takes you to a different location.</p>'+
  '<p>Choose <b>POI Duel</b> and leave the custom key blank.</p>'+
  '<p>Ready up alone to face <b>one bot</b>. In a party of two, you fight <b>each other</b> without bots. No strangers can join. Choose <b>Duos</b> to play as teammates.</p>'+
  '<div id="duel-options" class="form" role="status">Reading limited-time mode settings…</div></div>'+
  (prefs.host==='Join a friend'?'':bots)+'</div></section>'
}
async function duelPanel(choice){
 const panel=$('#duel-options')
 if(!panel||panel.dataset.busy)return
 const saving=typeof choice==='boolean'
 const status=panel.querySelector('[role=status]')
 const before=document.activeElement?.dataset.act
 panel.dataset.busy='1'
 panel.querySelectorAll('button').forEach(button=>button.disabled=true)
 if(status)status.textContent=saving?'Saving mode…':'Checking matchmaking…'
 try{
  const result=await core('poi-duel',saving?{original:panel.dataset.enabled==='true',enabled:choice}:undefined)
  if(!panel.isConnected)return
  if(result.remote){
   panel.innerHTML='<p>Ask your host to enable POI Duel in Match controls. To duel your friend, join the same Season 3 v3.6 party and both ready up.</p>'
   return
  }
  const {enabled,backendState,canHost}=result
  panel.dataset.enabled=String(enabled)
  const message=!canHost?'Enable hosting and a Battle Royale server in Servers.':
   backendState==='outdated'?'An older backend is still running. The lobby may show Playground. Restart the backend with the updated KTB when idle, then reopen the game.':
   backendState==='unavailable'?'Matchmaking did not respond. Check your local backend.':
   backendState==='offline'?'Start hosting Season 3 v3.6 or Remix to make POI Duel available.':
   enabled&&backendState==='waiting'?'Waiting for a free v3.6 server. If POI Duel is in the lobby, ready up to join the queue.':
   enabled&&backendState==='pvpOnly'?'You can duel a friend. Solo Duel needs a free v3.6 server with the updated KTB bots.':
   enabled?'POI Duel is ready in the Season 3 limited-time mode slot.':'Season 3 is using its normal limited-time mode rotation.'
  panel.removeAttribute('role')
  panel.innerHTML='<div class="tabs" role="group" aria-label="Season 3 limited-time mode slot">'+
    [[false,'Normal rotation'],[true,'POI Duel']].map(([value,label])=>
     '<button data-act="duel-'+(value?'enable':'disable')+'" class="'+(enabled===value?'on':'')+'" aria-pressed="'+(enabled===value)+'">'+label+'</button>').join('')+
    '</div><p>To duel a friend, have them connect via <b>Servers → Play on → Join a friend</b>. Form a party and both ready up. If the mode tile has not refreshed, return to the lobby or reopen the game.</p>'+
    '<div class="row"><span role="status">'+(saving?'Saved. ':'')+message+'</span>'+act('duel-reload','Refresh','blue')+'</div>'
  if(before?.startsWith('duel-'))panel.querySelector('[data-act="'+before+'"]')?.focus({preventScroll:true})
 }catch(e){
  if(status)status.textContent=e.message
  else panel.innerHTML='<p>'+esc(e.message)+'</p>'+act('duel-reload','Retry','blue')
 }finally{
  delete panel.dataset.busy
  panel.querySelectorAll('button').forEach(button=>button.disabled=false)
 }
}
async function botPanel(save=false){
 const panel=$('#bot-panel')
 const chapter=!!liveGame?.chapterBackend
 const fields=chapter?botFields.map(row=>row[0]==='count'?[row[0],row[1],0,100]:row):botFields
 if(!panel||panel.dataset.busy)return
 let data
 if(save){
  const updated={}
  for(const [key,label,min,max] of fields){
   const el=$('#bot-'+key)
   if(!el||!el.reportValidity())return
   updated[key]=min===undefined?el.checked:el.valueAsNumber
  }
  data={original:botSettings,updated}
 }
 panel.dataset.busy='1'
 panel.querySelectorAll('button,input').forEach(el=>el.disabled=true)
 const status=panel.querySelector('[role=status]')
 if(status)status.textContent=save?'Saving bot settings…':'Reloading settings…'
 try{
  const result=await core('match',data)
  if(!panel.isConnected)return
  botSettings=result
  panel.innerHTML=cap(chapter?'Chapter 2 · Battle Royale':'Battle Royale')+fields.map(([key,label,min,max])=>
   '<div class="setting"><label for="bot-'+key+'">'+label+(min===undefined?'':' · '+min+'–'+max)+'</label><input id="bot-'+key+'" '+
   (min===undefined?'type="checkbox" '+(result[key]?'checked':''):'type="number" required min="'+min+'" max="'+max+'" value="'+result[key]+'"')+'></div>').join('')+
   (chapter?'<p class="match-note">The local chapter server supports up to 100 players. Solo, Duos and Squads use KTB player bots. Other playlists use their native rules.</p>':'<p class="match-note">Default 100. Experimental limits above 100 include human players and extend warmup. Teams keep their usual size. Admin overrides can reduce the limit. Aggression rises each circle.</p>')+
   '<div class="row">'+act('bots-reload','Reload','blue')+act('bots-save','Save for next match','play')+'</div><div role="status">'+(save?'Saved for the next match.':'')+'</div>'
 }catch(e){
  if(status)status.textContent=e.message
  else panel.innerHTML='<p>Could not read the local Core backend. '+esc(e.message)+'</p>'+act('bots-reload','Retry','blue')
 }finally{
  delete panel.dataset.busy
  panel.querySelectorAll('button,input').forEach(el=>el.disabled=false)
 }
}
