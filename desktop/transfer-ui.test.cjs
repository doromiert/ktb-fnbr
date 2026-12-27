const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')

test('Install manager sends only confirmed requests and reflects pause, resume, install and delete', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const p=await browser.newPage({viewport:{width:1920,height:1080}})
 p.setDefaultTimeout(2500)
 const errors=[]
 p.on('pageerror',err=>errors.push(err.message))
 await p.addInitScript(list=>{
  window.ops=[]
  window.ktb={
   library:async()=>list,
   bytes:async()=>42e9,
   transfer:async(op,key)=>{window.ops.push([op,key]);return {accepted:true}},
   onTransfer:fn=>{window.progress=fn}
  }
 },require('../catalog.json').map(({s,id,v,size})=>({s,id,v,size,installed:false})))
 await p.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const click=key=>p.locator('[data-act="'+key+'"]').first().click()
 const id='3724489'
 const send=message=>p.evaluate(msg=>window.progress(msg),{key:id,op:'download',...message})
 await p.evaluate(()=>{
  window.folders=[]
  window.ktb.core=async op=>{
   if(op==='transfer-info')return {source:'archive.org',cache:'/games/cache/desktop',install:'/games/builds/CL-3724489'}
   if(op.startsWith('open-')){
    window.folders.push(op)
    if(window.folders.length===1)return new Promise(resolve=>{window.finishOpen=resolve})
    return true
   }
   return null
  }
 })
 await p.locator('.tile').first().focus()
 await p.keyboard.press('ArrowUp')
 assert.equal(await p.evaluate(()=>document.activeElement.dataset.act),'toggle-section-remix')
 await p.keyboard.press('ArrowRight')
 assert.equal(await p.evaluate(()=>document.activeElement.dataset.act),'open-installs')
 const start=await p.evaluate(()=>performance.now())
 await p.keyboard.press('Enter')
 assert.equal(await p.locator('#toast').textContent(),'Opening folder…')
 assert.ok(await p.evaluate(()=>performance.now())-start<400)
 await p.keyboard.press('ArrowDown')
 assert(await p.locator('.tile').first().evaluate(el=>el===document.activeElement))
 await p.evaluate(()=>window.finishOpen(true))
 await click('season-1')
 await click('version-'+id)
 assert.deepEqual(await p.evaluate(()=>window.ops),[])
 await click('start-download-'+id)
 const tile=p.locator('.tile[data-season="1"]')
 const stop=tile.locator('.transfer-button')
 const size=require('../catalog.json').find(b=>b.id===id).size
 assert.match(await stop.textContent(),/STOP DOWNLOAD.*Starting/)
 await send({phase:'Downloading',bytes:size/4})
 assert.match(await stop.textContent(),/STOP DOWNLOAD.*Downloading · 25\.0%/)
 assert.equal(await stop.evaluate(el=>el.style.getPropertyValue('--progress')),'25%')
 assert.equal(await p.locator('.transfer-button').count(),1)
 assert.match(await p.locator('#transfer').textContent(),/Downloading/)
 await send({phase:'Downloading',bytes:100})
 assert.match(await p.locator('#transfer').textContent(),/Downloading · <0.1% · 100 B/)
 await send({phase:'Downloading',bytes:2e9})
 assert.match(await p.locator('#transfer').textContent(),/29.0% · 2.0 GB \/ 6.9 GB/)
 await click('transfer')
 assert.match(await p.locator('.transfer-paths').textContent(),/archive\.org.*cache\/desktop.*builds\/CL-3724489/)
 await click('open-cache')
 await p.locator('dialog [data-act="open-installs"]').click()
 assert.deepEqual(await p.evaluate(()=>window.folders),['open-installs','open-cache','open-installs'])
 await p.locator('dialog [data-act="pause-'+id+'"]').click()
 await send({phase:'Downloading',bytes:2e9})
 assert.match(await p.locator('#job-detail').textContent(),/Pausing/)
 assert.ok(await p.locator('dialog [data-act="pause-'+id+'"]').isDisabled())
 await send({finished:true,partial:true,paused:true,savedBytes:2e9})
 assert.match(await p.locator('#bytes-'+id).textContent(),/2.0 GB saved · 29.0%/)
 assert.equal(await p.locator('[data-act="version-'+id+'"]').textContent(),'Resume')
 await click('version-'+id)
 await click('start-download-'+id)
 await send({phase:'Joining',bytes:size/2})
 assert.match(await stop.textContent(),/Joining · 50\.0%/)
 await send({phase:'Verifying',bytes:size/8})
 assert.match(await stop.textContent(),/Verifying · 12\.5%/)
 await send({phase:'Extracting',percent:72})
 await click('settings')
 await click('seasons')
 assert.match(await stop.textContent(),/Extracting · 72\.0%/)
 await stop.click()
 await send({phase:'Extracting',percent:73})
 assert.equal(await stop.isDisabled(),true)
 assert.match(await stop.textContent(),/STOPPING/)
 assert.deepEqual(await p.evaluate(()=>window.ops.at(-1)),['pause',id])
 await send({finished:true,partial:true,paused:true})
 assert.equal(await stop.count(),0)
 await click('season-1')
 assert.equal(await p.locator('[data-act="version-'+id+'"]').textContent(),'Resume')
 await click('version-'+id)
 await click('start-download-'+id)
 await send({phase:'Registering in Core'})
 assert.match(await stop.textContent(),/FINISHING/)
 assert.equal(await stop.isDisabled(),true)
 await send({finished:true,installed:true,managed:true})
 assert.equal(await stop.count(),0)
 await click('manage-1')
 await click('season-1')
 await click('delete-'+id)
 assert.deepEqual(await p.evaluate(()=>window.ops),[['download',id],['pause',id],['download',id],['pause',id],['download',id]])
 await click('start-delete-'+id)
 await send({op:'delete',finished:true,installed:false})
 assert.deepEqual(await p.evaluate(()=>window.ops.at(-1)),['delete',id])
 assert.equal(await p.locator('[data-act="play-'+id+'"]').count(),0)
 assert.deepEqual(errors,[])
})

test('Season tiles reflow while buttons, type and keyboard navigation stay usable', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const p=await browser.newPage()
 await p.addInitScript(list=>{
  window.ktb={library:async()=>list,core:async()=>({builds:[],profiles:{},servers:{}})}
 },require('../catalog.json').map(b=>({...b,installed:b.id==='4019403'})).concat(require('./chapters.js').ktbLocalBuilds))
 await p.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 await p.locator('.tile').first().waitFor()
 await p.evaluate(()=>document.fonts.ready.then(()=>true))
 let scale
 const largeHeights=[]
 for(const [width,height] of [[3840,2160],[2560,1440],[1920,1080],[1366,768],[1100,680],[981,590],[980,590],[792,1322],[760,490]]){
  await p.setViewportSize({width,height})
  const result=await p.evaluate(()=>{
   const tiles=document.querySelector('[data-section="chapter-1"] .tiles')
   const sizes=['.tile h3','.actions .blue','.actions .play'].map(selector=>{
    const el=tiles.querySelector(selector)
    return [getComputedStyle(el).fontSize,el.offsetHeight]
   })
   const overflow=[...document.querySelectorAll('nav,main,.library-actions,.section-bar,.tile,.actions,.actions button')].filter(el=>el.scrollWidth>el.clientWidth+1)
   const remix=document.querySelector('.remix-card').getBoundingClientRect(),chapterTile=tiles.querySelector('.tile').getBoundingClientRect()
   const chapterTop=document.querySelector('[data-section="chapter-1"] .section-bar').getBoundingClientRect().top
   const square=[...document.querySelectorAll('.tile')].filter(el=>el.offsetParent!==null).every(el=>Math.abs(el.offsetWidth-el.offsetHeight)<2)
   return {cols:getComputedStyle(tiles).gridTemplateColumns.split(' ').length,tileHeight:tiles.querySelector('.tile').offsetHeight,sizes,overflow:overflow.map(el=>el.className),remixGap:chapterTop-remix.bottom,remixWidth:remix.width,chapterWidth:chapterTile.width,square}
  })
  scale??=result.sizes
  assert.deepEqual(result.sizes,scale)
  assert.deepEqual(result.overflow,[],'Overflow at '+width)
  assert.ok(result.remixGap>10,'Remix overlaps Chapter 1 at '+width)
  assert.ok(result.square,'Cards are not square at '+width)
  assert.ok(Math.abs(result.remixWidth-result.chapterWidth)<2,'Remix does not match the season grid at '+width)
  assert.ok(result.cols<=5)
  if(width>=1920){assert.equal(result.cols,5);largeHeights.push(result.tileHeight)}
  if(width<=792)assert.ok(result.cols<5)
  await p.locator('.tile[data-season="0"]').focus()
  await p.keyboard.press('ArrowDown')
  assert.equal(await p.evaluate(()=>[...document.querySelectorAll('[data-section="chapter-1"] .tile')].indexOf(document.activeElement)),result.cols)
 }
 assert.ok(largeHeights[0]>largeHeights[1]&&largeHeights[1]>largeHeights[2],largeHeights)
 const floatingNav=await p.evaluate(async()=>{
  const nav=document.querySelector('nav'),main=document.querySelector('main'),button=nav.querySelector('button')
  main.scrollTop=0;await new Promise(requestAnimationFrame)
  const initial={position:getComputedStyle(nav).position,blur:getComputedStyle(button).backdropFilter,mainTop:main.getBoundingClientRect().top,navBottom:nav.getBoundingClientRect().bottom,sectionTop:document.querySelector('.section-bar').getBoundingClientRect().top}
  main.scrollTop=250;await new Promise(requestAnimationFrame)
  initial.contentBehind=[...document.querySelectorAll('.tile')].some(tile=>tile.getBoundingClientRect().top<nav.getBoundingClientRect().bottom)
  main.scrollTop=0
  return initial
 })
 assert.equal(floatingNav.position,'absolute')
 assert.match(floatingNav.blur,/blur\(10px\)/)
 assert.ok(floatingNav.mainTop<floatingNav.navBottom&&floatingNav.sectionTop>=floatingNav.navBottom)
 assert.equal(floatingNav.contentBehind,true)
 const season3=p.locator('.tile[data-season="3"]')
 assert.match(await season3.textContent(),/8 builds · v3\.0\.0–v3\.6/)
 assert.match(await season3.textContent(),/v3\.6Installed/)
 assert.equal(await season3.locator('.ready').count(),0)
 assert.deepEqual(await p.locator('.section-toggle').allTextContents(),['KTB REMIX⌄','Chapter 1⌄','Chapter 2⌄','Chapter 3⌄','Chapter 4⌄','Chapter 5⌄','Chapter 6⌄','Chapter 7⌄','Fortnite Infinite⌄'])
 assert.equal(await p.locator('[data-section="chapter-2"] .section-toggle').getAttribute('aria-expanded'),'false')
 const expandedIn=await p.locator('[data-section="chapter-2"] .section-toggle').evaluate(button=>{
  const start=performance.now();button.click();return performance.now()-start
 })
 assert.ok(expandedIn<400)
 assert.equal(await p.locator('[data-section="chapter-2"] .section-toggle').getAttribute('aria-expanded'),'true')
 assert.match(await p.locator('.tile[data-season="11"]').textContent(),/Season 1New World11 builds · v11\.00–v11\.50/)
 await p.locator('[data-act="season-11"]').click()
 await p.locator('[data-act="version-9562734"]').click()
 assert.match(await p.locator('dialog').textContent(),/free for download and extraction/)
 assert.match(await p.locator('dialog').textContent(),/advanced player bots/)
 await p.locator('dialog [data-act="season-11"]').click()
 await p.locator('[data-act="local-season-11"]').click()
 assert.equal(await p.locator('#import-id').inputValue(),'9562734')
 await p.locator('dialog .top [data-act="dismiss"]').click()
 await p.evaluate(()=>run('local-9562734'))
 assert.equal(await p.locator('#field-bName').inputValue(),'Fortnite 11.00')
 await p.locator('dialog .top [data-act="dismiss"]').click()
 await p.reload()
 assert.equal(await p.locator('[data-section="chapter-2"] .section-toggle').getAttribute('aria-expanded'),'true')
 async function checkStopPalette(selector){
  const [fill,frame,letters]=await p.locator(selector).evaluate(button=>[
   getComputedStyle(button).backgroundImage,
   getComputedStyle(button,'::before').backgroundImage,
   getComputedStyle(button.querySelector('span')).backgroundImage
  ])
  assert.match(fill,/rgb\(152, 191, 254\).*rgb\(172, 205, 254\)/)
  assert.match(frame,/rgb\(175, 208, 254\).*rgb\(228, 237, 254\)/)
  assert.match(letters,/rgb\(0, 0, 28\).*rgb\(57, 67, 108\)/)
 }
 await p.mouse.move(1,1)
 await p.evaluate(async()=>{
  window.ktb.core=async(op,arg)=>{
   if(op==='stop'){window.stopped=arg;return 'Stopping Fortnite…'}
   if(op==='session')return {id:'4019403',phase:'playing',token:'abc'}
  }
  await checkGame()
 })
 await checkStopPalette('[data-act="stop-4019403"]')
 await p.evaluate(async()=>{window.ktb.core=async op=>op==='session'?{id:'4019403',phase:'playing',remix:true}:null;await checkGame()})
 assert.equal(await season3.locator('[data-act="play-4019403"]').count(),1)
 assert.equal(await p.locator('[data-remix-play]').textContent(),'STOP')
 await checkStopPalette('[data-remix-play]')
 assert.equal(await season3.locator('.stop-game').count(),0)
 await p.evaluate(async()=>{window.ktb.core=async(op,arg)=>{if(op==='stop'){window.stopped=arg;return 'Stopping Fortnite…'};if(op==='session')return {id:'4019403',phase:'playing',token:'abc'}};await checkGame()})
 await p.locator('[data-act="stop-4019403"]').click()
 await p.mouse.move(1,1)
 await checkStopPalette('[data-act="confirm-stop"]')
 await p.locator('[data-act="confirm-stop"]').click()
 assert.equal(await p.evaluate(()=>window.stopped.id),'4019403')
 await p.evaluate(async()=>{window.ktb.core=async()=>null;await checkGame()})
 assert.equal(await p.locator('[data-act="play-4019403"]').count(),1)
 assert.equal(await p.locator('.tile .stop-game').count(),0)
 await p.locator('[data-act="manage-3"]').click()
 for(const [width,height] of [[760,490],[1920,1080],[2560,1440],[3840,2160]]){
  await p.setViewportSize({width,height})
  const [name,folder,browse,exe]=await p.evaluate(()=>
   ['#field-bName','#field-bPath','[data-act="browse"]','#field-bExecutable'].map(selector=>
    document.querySelector(selector).getBoundingClientRect().toJSON()))
  for(const field of [name,exe]){
   assert.equal(folder.left,field.left)
   assert.equal(browse.right,field.right)
   assert.equal(folder.height,field.height)
   assert.equal(browse.height,field.height)
  }
  assert.equal(folder.top,browse.top)
  assert.ok(folder.right<browse.left)
 }
 await p.evaluate(()=>{window.ktb.core=async op=>op==='browse'?'D:\\Games\\CL-4019403':null})
 await p.locator('[data-act="browse"]').click()
 assert.equal(await p.locator('#field-bPath').inputValue(),'D:\\Games\\CL-4019403')
})

test('Season 3 and Remix show one measured installation separately from its download', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const p=await browser.newPage({viewport:{width:1920,height:1080}})
 p.setDefaultTimeout(3000)
 await p.addInitScript(list=>{
  window.measuredIds=[]
  window.ktb={
   library:async()=>list.map(b=>({...b,installed:b.id==='4019403',managed:true})),
   bytes:id=>new Promise(resolve=>{window.measuredIds.push(id);window.finishSize=resolve}),
   core:async op=>op==='config'?{builds:[],profiles:{},servers:{}}:null
  }
 },require('../catalog.json'))
 await p.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const click=action=>p.locator('[data-act="'+action+'"]').first().click()
 await click('manage-3')
 await click('season-3')
 const size=p.locator('#bytes-4019403')
 assert.equal(await size.textContent(),'Measuring…')
 assert.equal(await p.locator('#bytes-3901517').textContent(),'7.4 GB archive')
 assert.equal(await p.getByText('Shared with Remix',{exact:true}).count(),1)
 await p.evaluate(()=>window.finishSize(17409614902))
 assert.equal(await size.textContent(),'17.4 GB on disk')
 assert.equal(await p.locator('.archive-size').textContent(),'6.0 GB archive')
 for(const [width,height] of [[760,490],[1920,1080],[3840,2160]]){
  await p.setViewportSize({width,height})
  assert.ok(await p.locator('.installs').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 }
 await p.locator('dialog .top [data-act="dismiss"]').click()
 await click('remix-manage')
 await click('remix-installs')
 assert.equal(await p.locator('.installs .version').count(),1)
 assert.equal(await size.textContent(),'17.4 GB on disk')
 assert.equal(await p.locator('.archive-size').textContent(),'6.0 GB archive')
 assert.deepEqual(await p.evaluate(()=>window.measuredIds),['4019403'])
 await click('delete-4019403')
 assert.match(await p.locator('dialog').textContent(),/folder shared by Season 3 v3\.6 and Remix/)
})

test('Remix downloads the exact build and launches it distinctly from stock Season 3', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:1920,height:1080}})
 page.setDefaultTimeout(2500)
 const catalog=require('../catalog.json')
 const exact='4019403',alternate=catalog.find(build=>build.s===3&&build.id!==exact).id
 await page.addInitScript(({catalog,exact,alternate})=>{
  window.transferOps=[];window.coreOps=[];window.session=null
  window.ktb={
   library:async()=>catalog.map(build=>({...build,installed:build.id===alternate})),
   bytes:async()=>42e9,
   transfer:async(op,id)=>{window.transferOps.push([op,id]);return {accepted:true}},
   onTransfer:listener=>{window.sendTransfer=listener},
   core:async(op,arg)=>{
    window.coreOps.push([op,arg])
    if(op==='session')return window.session
    if(op==='log')return ''
    if(op==='launch-remix'||op==='launch')return 'Starting Fortnite…'
    return null
   }
  }
 },{catalog,exact,alternate})
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const remix=page.locator('.remix-card')
 await remix.waitFor()
 const download=remix.locator('[data-act="version-'+exact+'"]')
 assert.equal(await download.count(),1)
 assert.equal(await remix.locator('.actions button').count(),1)
 assert.doesNotMatch(await remix.textContent(),/Setup|Details/i)
 assert.equal(await page.locator('.tile[data-season="3"] .installed').count(),1,'alternate Season 3 should remain installed')
 await download.click()
 assert.deepEqual(await page.evaluate(()=>window.transferOps),[])
 await page.locator('dialog[open] [data-act="start-download-'+exact+'"]').click()
 assert.equal(await page.locator('dialog[open]').count(),0)
 assert.deepEqual(await page.evaluate(()=>window.transferOps),[['download',exact]])
 await page.evaluate(id=>window.sendTransfer({key:id,op:'download',phase:'Downloading',bytes:401940300}),exact)
 assert.match(await remix.locator('.transfer-button').textContent(),/STOP DOWNLOAD.*Downloading/)
 await page.evaluate(id=>window.sendTransfer({key:id,op:'download',finished:true,installed:true,managed:true}),exact)
 assert.equal(await remix.locator('[data-act="remix-play"]').textContent(),'PLAY')
 assert.deepEqual(await remix.locator('.actions button').allTextContents(),['Manage','PLAY'])
 assert.deepEqual(await remix.locator('.remix-features li').allTextContents(),
  ['Season 2 post-processing','Rarity glow & particles','25% less bullet spread','Run by Default','Requeue after elimination'])
 assert.match(await remix.locator('.remix-features li[title]').getAttribute('title'),/shotguns, snipers, SMGs, the LMG and minigun/)
 assert.equal(await remix.locator('.remix-title span').textContent(),'v3.6')
 for(const width of [760,1024,1280,1920,3840]){
  await page.setViewportSize({width,height:900})
  const layout=await remix.evaluate(el=>{
   const box=sel=>el.querySelector(sel).getBoundingClientRect()
   const label=box('h3'),version=box('.remix-title span'),list=box('.remix-features'),actions=box('.actions')
   return version.left>label.right && version.top<label.bottom && list.top>=label.bottom &&
    version.right<=el.getBoundingClientRect().right && list.bottom<=actions.top &&
    [...el.querySelectorAll('.actions button, .remix-features li')].every(x=>x.scrollWidth<=x.clientWidth+1)
  })
  assert.ok(layout,'Remix title, version, features and actions at '+width)
 }
 await page.setViewportSize({width:1920,height:1080})
 await page.evaluate(id=>{choices.set(3,builds.find(b=>b.id===id));render()},alternate)
 await remix.focus()
 await page.evaluate(()=>navigate('Manage'))
 assert.equal(await page.locator('#build').inputValue(),exact)
 assert.equal(await page.locator('#build').isDisabled(),true)
 assert.equal(await page.locator('#field-bName').inputValue(),'Fortnite 3.6')
 await page.locator('dialog [data-act="remix-installs"]').click()
 assert.equal(await page.locator('.installs .version').count(),1)
 assert.match(await page.locator('.installs').textContent(),/4019403/)
 await page.locator('dialog [data-act="remix-manage"]').click()
 await page.locator('dialog .top [data-act="dismiss"]').click()
 assert.equal(await page.evaluate(()=>choices.get(3).id),alternate)
 await remix.focus()
 await page.keyboard.press('Enter')
 await page.waitForFunction(id=>window.coreOps.some(([op,arg])=>op==='launch-remix'&&arg===id),exact)
 assert.equal(await page.evaluate(()=>selected.remix),true)
 assert.equal(await page.locator('text=/Setup|profile|directory/i').count(),0)
 await page.evaluate(()=>{window.session={id:'4019403',phase:'playing',remix:true}})
 await page.evaluate(()=>checkGame())
 assert.equal(await remix.locator('[data-act="remix-play"]').textContent(),'STOP')
 assert.equal(await remix.locator('[data-act="remix-manage"]').count(),1)
 await page.evaluate(()=>{choices.delete(3);render()})
 assert.equal(await remix.locator('.stop-game').textContent(),'STOP')
 assert.equal(await page.locator('.tile[data-season="3"] [data-act="play-4019403"]').count(),1)
 for(const [phase,label] of [['closing','CLOSING'],['guests','HOSTING']]){
  await page.evaluate(async phase=>{window.session.phase=phase;await checkGame()},phase)
  assert.equal(await remix.locator('[data-remix-play]').textContent(),label)
  const normal=page.locator('.tile[data-season="3"] [data-build="4019403"]')
  assert.equal(await normal.textContent(),'WAIT')
  const count=await page.evaluate(()=>window.coreOps.filter(([op])=>op.startsWith('launch')).length)
  await remix.locator('[data-remix-play]').click()
  await normal.click()
  assert.equal(await page.evaluate(()=>window.coreOps.filter(([op])=>op.startsWith('launch')).length),count)
  assert.match(await page.locator('#toast').textContent(),/Play will return/)
  await page.evaluate(()=>render())
  assert.equal(await remix.locator('[data-remix-play]').textContent(),label)
 }
 await page.evaluate(()=>{window.session=null})
 await page.evaluate(()=>checkGame())
 await page.locator('.tile[data-season="3"] [data-act="play-4019403"]').click()
 assert.equal(await page.evaluate(()=>!!selected.remix),false)
 assert.match(await page.locator('dialog').textContent(),/Launch Season 3/)
})

test('Mac shows the Windows archive warning and opens installed files in Finder', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage()
 page.setDefaultTimeout(2500)
 await page.addInitScript(list=>{
  window.ops=[]
  window.ktb={platform:'darwin',library:async()=>list,bytes:async()=>42,
   core:async(op,key)=>{window.ops.push([op,key]);return null}}
 },require('../catalog.json').map(({s,id,v,size})=>({s,id,v,size,installed:id==='3724489'||id==='4019403',managed:true})))
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const click=key=>page.locator('[data-act="'+key+'"]').first().click()
 await click('reveal-3724489')
 await page.locator('.remix-card [data-act="reveal-4019403"]').click()
 assert(await page.evaluate(()=>window.ops.some(([op,key])=>op==='reveal'&&key==='4019403')))
 assert(await page.evaluate(()=>window.ops.some(([op,key])=>op==='reveal'&&key==='3724489')))
 assert.equal(await page.locator('[data-act^="play-"]').count(),0)
 await click('manage-1')
 await click('version-3729133')
 assert.match(await page.locator('dialog').textContent(),/Windows game/)
})

test('Download connections persist without a fixed maximum and reach the next transfer', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:760,height:490}})
 page.setDefaultTimeout(2500)
 await page.addInitScript(list=>{
  window.ktb={platform:'win32',library:async()=>list,transfer:async(...args)=>{window.requested=args;return {accepted:true}}}
 },require('../catalog.json'))
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const click=key=>page.locator('[data-act="'+key+'"]').first().click()
 const field=page.locator('#download-connections')
 await click('settings')
 assert.equal(await field.inputValue(),'8')
 assert.equal(await field.getAttribute('max'),null)
 for(const value of ['0','-1','1.5','']){
  await field.fill(value)
  await field.blur()
  assert.equal(await field.inputValue(),'8')
 }
 await field.fill('128')
 await field.blur()
 await page.reload()
 await click('settings')
 assert.equal(await field.inputValue(),'128')
 await click('seasons')
 await click('season-1')
 await click('version-3724489')
 await click('start-download-3724489')
 assert.deepEqual(await page.evaluate(()=>window.requested),['download','3724489',128])
})

test('Chapter setup reports progress immediately and refreshes other installed seasons', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 await page.addInitScript(list=>{
  let ready=false
  window.ktb={platform:'win32',library:async()=>list.map(b=>({...b,runtimeReady:ready})),bytes:async()=>42e9,
   onRuntime:fn=>{window.report=fn},
   core:async(op,key)=>{
    if(op==='install-chapter')return new Promise(resolve=>{
     window.requested=key
     window.finishSetup=()=>{ready=true;resolve('Chapter runtime ready.')}
    })
    return null
   }}
 },require('../catalog.json').map(({s,id,v,size,runtime})=>({s,id,v,size,runtime,installed:['9562734','14113327'].includes(id)})))
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const click=key=>page.locator('[data-act="'+key+'"]').first().click()
 await click('toggle-section-chapter-2')
 await click('setup-9562734')
 const elapsed=await page.locator('[data-act="install-chapter-9562734"]').evaluate(el=>{
  const start=performance.now()
  el.click()
  return document.querySelector('#runtime-progress')?.innerText?performance.now()-start:Infinity
 })
 assert.ok(elapsed<400,'Time to setup feedback '+elapsed+' ms')
 assert.equal(await page.evaluate(()=>window.requested),'9562734')
 await page.evaluate(()=>window.report('Downloading chapter runtime · 60%'))
 assert.match(await page.locator('#runtime-progress').textContent(),/60%/)
 await page.evaluate(()=>window.finishSetup())
 for(const id of ['9562734','14113327'])await page.locator('[data-act="play-'+id+'"]').first().waitFor({state:'attached'})
 assert.deepEqual(errors,[])
})
