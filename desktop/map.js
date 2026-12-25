function renderMap(root,matches,art='local/athena.jpg'){
 const q=s=>root.querySelector(s)
 const stamp=t=>Math.floor(t/60)+':'+String(t%60).padStart(2,'0')
 const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
 if(!matches.length){root.textContent='No recorded aircraft departures with deaths found in recent server logs.';return}
 root.innerHTML=`<section class="replay">
 <div class="atlas"><div class="island"><img alt="Season 3 island"><div class="pins"></div><div class="tip" hidden></div></div></div>
 <div class="timeline"><div class="maphead"><h2>Elimination map</h2><select aria-label="Match"></select></div>
 <div class="stats"></div><div class="scrub"><button class="replayPlay">▶ Play</button><input type="range" min="0" aria-label="Seconds since bus departure"><b></b></div>
 <div class="maplegend"><span>● Bot</span><span>◆ Player</span><span>● No credit</span><span>● Selected</span></div>
 <div class="mapdetail"></div><input class="query" type="search" placeholder="Find a player or eliminator…" aria-label="Filter deaths">
 <div class="feed"></div><div class="mapnote"></div></div></section>`
 const select=q('select'),slider=q('input[type=range]'),feed=q('.feed'),pins=q('.pins'),query=q('.query'),play=q('.replayPlay')
 q('img').onerror=()=>{
  q('img').hidden=true
  q('.island').classList.add('no-art')
  q('.island').insertAdjacentHTML('afterbegin','<div class="gridlabels">'+Array.from({length:10},(_,i)=>'<span style="left:'+(7.16+i*9.52)+'%;top:1.25%">'+String.fromCharCode(65+i)+'</span><span style="left:1.25%;top:'+(7.16+i*9.52)+'%">'+(i+1)+'</span>').join('')+'</div>')
 }
 q('img').src=art
 select.innerHTML=matches.map((m,i)=>'<option value="'+i+'">'+m.clock+' · '+m.events.length+' deaths · '+(m.season!=null?'S'+m.season:'archive')+'</option>').join('')
 let m,events,chosen,timer
 function stop(){clearInterval(timer);timer=null;play.textContent='▶ Play'}
 function load(){
  stop();m=matches[+select.value];chosen=-1
  const humans=new Set(m.events.filter(e=>e.human).map(e=>e.who))
  events=m.events.map((e,i)=>{
   // Approximate Chapter 1 world transform fitted against named landing spots.
   const u=.5+(e.y+24000)/256000,v=.5-(e.x-32000)/256000
   const cell=String.fromCharCode(65+Math.max(0,Math.min(9,Math.floor((u-.024)*10/.952))))+(1+Math.max(0,Math.min(9,Math.floor((v-.024)*10/.952))))
   return {...e,i,u,v,cell,type:e.human?'human':!e.by?'none':humans.has(e.by)?'credit':'bot'}
  })
  q('.mapnote').textContent=m.name+' · '+(m.season===3?'Season 3':'Season 3 reference only')+' · Approximate positions on the 3.5 map. Clock starts at the bus. Select a row for raw coordinates.'
  slider.max=Math.max(m.duration,1);slider.value=slider.max
  query.value=''
  feed.innerHTML=events.map(e=>'<button data-pin="'+e.i+'" class="'+e.type+'"><time>'+stamp(e.t)+'</time><span>'+safe(e.who)+'<small>'+safe(e.by?'by '+e.by:e.human?'Killer not logged':'No kill credit')+'</small></span><b>'+e.cell+'</b><small>'+(e.rank?'#'+e.rank:'')+'</small></button>').join('')
  pins.innerHTML=events.map(e=>'<button data-pin="'+e.i+'" class="'+e.type+'" title="'+safe(stamp(e.t)+' · '+e.who+(e.by?' ← '+e.by:''))+'" style="left:'+e.u*100+'%;top:'+e.v*100+'%"></button>').join('')
  draw()
 }
 function draw(){
  const time=Number(slider.value),term=query.value.trim().toLowerCase()
  let count=0,bots=m.bots,last=-1,phase=m.phases.filter(p=>p.t<=time).at(-1)?.n
  for(const e of events){
   if(e.t<=time&&!e.human)bots=e.left??bots-1
   const hide=e.t>time||!(e.who+' '+e.by).toLowerCase().includes(term)
   for(const node of [pins.children[e.i],feed.children[e.i]]){
    node.hidden=hide;node.classList.toggle('picked',chosen===e.i)
   }
   if(!hide){count++;last=e.i}
  }
  q('.scrub b').textContent=stamp(time)+' / '+stamp(m.duration)
  q('.stats').textContent=count+' deaths shown   ·   '+bots+' bots left   ·   '+(phase?'Circle '+phase:'Before circle 1')
  const e=events[chosen>=0&&!feed.children[chosen].hidden?chosen:last]
  q('.mapdetail').textContent=e?e.clock+'   '+e.who+(e.by?'  ←  '+e.by:'')+'   ·   '+e.cell+'   ('+[e.x,e.y,e.z].join(', ')+')':'No matching deaths yet'
  if(timer&&last>=0)feed.scrollTop=feed.scrollHeight
 }
 root.onclick=ev=>{
  const btn=ev.target.closest('[data-pin]')
  if(!btn)return
  stop();chosen=+btn.dataset.pin;draw()
  feed.children[chosen].scrollIntoView({block:'nearest'})
 }
 query.oninput=draw;slider.oninput=()=>{stop();chosen=-1;draw()}
 select.onchange=load
 play.onclick=()=>{
  if(timer)return stop()
  if(+slider.value>=+slider.max)slider.value=0
  chosen=-1;draw();play.textContent='Ⅱ Pause'
  timer=setInterval(()=>{
   if(!root.isConnected||root.closest('dialog:not([open])'))return stop()
   slider.value=+slider.value+1;draw()
   if(+slider.value>=+slider.max)stop()
  },125)
 }
 load()
}
