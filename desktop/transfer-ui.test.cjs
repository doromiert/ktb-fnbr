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
 await send({phase:'Downloading',bytes:100})
 assert.match(await p.locator('#transfer').textContent(),/Downloading · <0.1% · 100 B/)
 await send({phase:'Downloading',bytes:2e9})
 assert.match(await p.locator('#transfer').textContent(),/29.0% · 2.0 GB \/ 6.9 GB/)
 await click('transfer')
 assert.match(await p.locator('.transfer-paths').textContent(),/archive\.org.*cache\/desktop.*builds\/CL-3724489/)
 await click('open-cache')
 await p.locator('dialog [data-act="open-installs"]').click()
 assert.deepEqual(await p.evaluate(()=>window.folders),['open-installs','open-cache','open-installs'])
 await click('pause-'+id)
 await send({phase:'Downloading',bytes:2e9})
 assert.match(await p.locator('#job-detail').textContent(),/Pausing/)
 assert.ok(await p.locator('[data-act="pause-'+id+'"]').isDisabled())
 await send({finished:true,partial:true,paused:true,savedBytes:2e9})
 assert.match(await p.locator('#bytes-'+id).textContent(),/2.0 GB saved · 29.0%/)
 assert.equal(await p.locator('[data-act="version-'+id+'"]').textContent(),'Resume')
 await click('version-'+id)
 await click('start-download-'+id)
 await send({finished:true,installed:true,managed:true})
 await click('manage-1')
 await click('season-1')
 await click('delete-'+id)
 assert.deepEqual(await p.evaluate(()=>window.ops),[['download',id],['pause',id],['download',id]])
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
 },require('../catalog.json').map(b=>({...b,installed:b.id==='4019403'})))
 await p.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 await p.locator('.tile').first().waitFor()
 await p.evaluate(()=>document.fonts.ready.then(()=>true))
 let scale
 const largeHeights=[]
 for(const [width,height] of [[3840,2160],[2560,1440],[1920,1080],[1366,768],[1100,680],[981,590],[980,590],[792,1322],[760,490]]){
  await p.setViewportSize({width,height})
  const result=await p.evaluate(()=>{
   const tiles=document.querySelector('.tiles')
   const sizes=['.tile h3','.actions .blue','.actions .play'].map(selector=>{
    const el=document.querySelector(selector)
    return [getComputedStyle(el).fontSize,el.offsetHeight]
   })
   const overflow=[...document.querySelectorAll('nav,main,.library-actions,.library>.row,.tile,.actions,.actions button')].filter(el=>el.scrollWidth>el.clientWidth+1)
   return {cols:getComputedStyle(tiles).gridTemplateColumns.split(' ').length,tileHeight:document.querySelector('.tile').offsetHeight,sizes,overflow:overflow.map(el=>el.className)}
  })
  scale??=result.sizes
  assert.deepEqual(result.sizes,scale)
  assert.deepEqual(result.overflow,[],'Overflow at '+width)
  assert.ok(result.cols<=5)
  if(width>=1920){assert.equal(result.cols,5);largeHeights.push(result.tileHeight)}
  if(width<=792)assert.ok(result.cols<5)
  await p.locator('.tile').first().focus()
  await p.keyboard.press('ArrowDown')
  assert.equal(await p.evaluate(()=>[...document.querySelectorAll('.tile')].indexOf(document.activeElement)),result.cols)
 }
 assert.ok(largeHeights[0]>largeHeights[1]&&largeHeights[1]>largeHeights[2],largeHeights)
 assert.match(await p.locator('.tile').nth(2).textContent(),/8 builds · v3\.0\.0–v3\.6/)
 assert.match(await p.locator('.tile').nth(2).textContent(),/v3\.6Installed/)
 assert.equal(await p.locator('.tile').nth(2).locator('.ready').count(),0)
 await p.evaluate(async()=>{
  window.ktb.core=async(op,arg)=>{
   if(op==='stop'){window.stopped=arg;return 'Stopping Fortnite…'}
   if(op==='session')return {id:'4019403',phase:'playing',token:'abc'}
  }
  await checkGame()
 })
 await p.locator('[data-act="stop-4019403"]').click()
 await p.locator('[data-act="confirm-stop"]').click()
 assert.equal(await p.evaluate(()=>window.stopped.id),'4019403')
 await p.evaluate(async()=>{window.ktb.core=async()=>null;await checkGame()})
 assert.equal(await p.locator('[data-act="play-4019403"]').count(),1)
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
 },require('../catalog.json').map(({s,id,v,size})=>({s,id,v,size,installed:id==='3724489',managed:true})))
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const click=key=>page.locator('[data-act="'+key+'"]').first().click()
 await click('reveal-3724489')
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
