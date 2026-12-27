// Remix uses the exact v3.6 build and the launch path supplied by the app host.
const remixBuildId='4019403'
function remixCard(){
 const b=builds.find(b=>b.id===remixBuildId)
 if(!b)return ''
 const spread='25% less bullet spread except shotguns, snipers, SMGs, the LMG and minigun.'
 const description='KTB Remix, Season 3 v'+b.v+'. Season 2 post-processing. Rarity glow and particles. '+spread+' Run by Default. Requeue after elimination.'
 const [style,label]=remixButton()
 const candidate=typeof downloadItem==='function'?downloadItem(b.id):null
 const transfer=candidate&&['active','queued','paused','failed','pausing'].includes(candidate.status)?candidate:null
 const transferActive=job?.key===b.id&&job.op==='download'||['active','pausing'].includes(transfer?.status)
 let action
 if(job?.key===b.id&&job.op==='download')action=act('remix-installs','Manage','blue')+act('pause-'+b.id,'<span></span><small></small>','play transfer-button')
 else if(transfer&&!b.installed)action=act('remix-installs','Manage','blue')+act('downloads',({paused:'Paused',failed:'Needs attention',active:'View download',pausing:'Pausing'})[transfer.status]||'Queued','play')
 else if(!b.installed&&b.archive)action=act('remix-installs','Manage','blue')+act(b.partial?'remix-installs':'restore-'+b.id,'RESTORE','play')
 else if(!b.installed)action=act('version-'+b.id,icon('download')+(b.partial?' RESUME':' DOWNLOAD'),'play')
 else action=act('remix-manage','Manage','blue')+(managementOnly?act('reveal-'+b.id,'FINDER','play'):
  '<button class="'+style+'" data-remix-play data-act="remix-play">'+label+'</button>')
 return '<article class="tile remix-card'+(transferActive?' transfer-active':'')+'" tabindex="0" aria-label="'+esc(description)+(transferActive?' Download active.':'')+'" title="'+esc(spread)+'" style="--season-hue:273">'+
  '<img data-art-season="3" alt="" referrerpolicy="no-referrer" src="'+esc(art(3))+'">'+
  '<div class="text"><div class="remix-title"><h3>Season 3</h3><span>v'+esc(b.v)+'</span></div>'+
  '<ul class="remix-features"><li>Season 2 post-processing</li><li>Rarity glow &amp; particles</li><li title="'+esc(spread)+'">25% less bullet spread</li><li>Run by Default</li><li>Requeue after elimination</li></ul></div>'+
  '<div class="actions">'+action+'</div></article>'
}
function remixRunning(){
 return !!liveGame?.remix&&liveGame.id===remixBuildId
}
function remixButton(){
 const waiting=pendingExit()
 if(waiting)return ['unavailable',remixRunning()?waiting[0]:'WAIT']
 return remixRunning()?['play stop-game',stopLabel]:['play','PLAY']
}
function syncRemixButton(){
 const button=$('[data-remix-play]')
 if(!button)return
 const [style,label]=remixButton()
 if(button.className!==style||button.innerHTML!==label){button.className=style;button.innerHTML=label}
}
function remixAction(action){
 const b=builds.find(x=>x.id===remixBuildId)
 if(!b)return
 if(action==='remix-manage'||action==='remix-installs')return manage(b.s,action==='remix-installs',b)
 if(action!=='remix-play'||!b.installed||managementOnly)return
 if(remixRunning())return run('stop-'+b.id)
 if(liveGame)return notify('Stop the current game before starting Remix.')
 selected={...b,remix:true}
 return panelAction('launch')
}
