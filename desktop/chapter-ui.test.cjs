const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {releases,runtime}=require('./runtimes.cjs')
const url=pathToFileURL(path.resolve(__dirname,'index.html')).href
const skip=!process.env.KTB_BROWSER
async function open(t,blank=false){
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 page.setDefaultTimeout(4500)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 t.after(()=>assert.deepEqual(errors,[]))
 await page.addInitScript(({list,blank})=>{
  window.invoked=[]
  const installed=blank?[]:['14312695','17388565','31511038','61568780']
  let radar=false,linked=null
  window.ktb={platform:'linux',onRuntime:fn=>{window.progress=fn},bytes:async()=>12345,
   library:async()=>list.map(b=>({...b,installed:installed.includes(b.id),
    ...(b.runtime==='radarnite'?{runtimeReady:radar}:{}),
    ...(b.id===linked?{runtime:'linked',runtimeReady:true,launcherName:'My & Local Launcher'}:{})})),
   core:async(op,id)=>{
    if(op==='art')return new Promise(ok=>{window.giveArt=ok})
    if(op==='config')return {builds:[],profiles:{},servers:{}}
    if(op==='session'||op==='update-info')return null
    window.invoked.push([op,id])
    if(op==='install-chapter')return new Promise(ok=>{window.finish=()=>{radar=true;ok('Radarnite ready.')}})
    if(op==='link-launcher')linked=id
    if(op==='unlink-launcher')linked=null
    if(op==='launch')return 'Opened'
    return true
   }}
 },{blank,list:[...releases.values()].map(({s,id,v,localOnly,size,format,expanded,preBR})=>
  ({s,id,v,localOnly,size,format,expanded,preBR,runtime:runtime(id)}))})
 await page.goto(url)
 await page.waitForFunction(()=>!!window.giveArt)
 return page
}

test('Banners can arrive after the grid and failed loads retain the season fallback',{skip},async t=>{
 const page=await open(t)
 const urls=require('./art.json').map(({s,url})=>s>0&&s<=10?null:url)
 const fetched=[]
 await page.route('https://**/*',async r=>{
  const u=r.request().url()
  fetched.push(u)
  if(u===urls[12])return r.abort()
  return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"/>'})
 })
 assert.equal(await page.locator('[data-season] img[data-art-season]').count(),45)
 assert.equal(await page.locator('[data-season="11"] .support-tag').count(),0)
 assert.equal(await page.locator('[data-season="16"] .support-tag').textContent(),'Experimental')
 assert.equal(await page.locator('[data-season="20"] .support-tag').textContent(),'Install only')
 const time=await page.evaluate(()=>{
  const before=performance.now()
  document.querySelector('[data-act="toggle-section-chapter-2"]').click()
  return document.querySelector('[data-season="11"]').offsetHeight?performance.now()-before:Infinity
 })
 assert.ok(time<400,'Time to expand with art pending '+time+' ms')
 await page.evaluate(urls=>window.giveArt(urls),urls)
 await page.waitForFunction(()=>document.querySelector('[data-season="0"] img').naturalWidth===100)
 assert.equal(await page.locator('[data-season="0"] img').getAttribute('src'),urls[0])
 assert.equal(await page.locator('[data-season="1"] img').getAttribute('src'),'local/1.jpg')
 await page.locator('[data-season="11"]').scrollIntoViewIfNeeded()
 await page.waitForFunction(()=>document.querySelector('[data-season="11"] img').naturalWidth===100)
 await page.waitForFunction(()=>document.querySelector('[data-season="12"] img').hidden)
 assert.equal(await page.locator('[data-season="11"] img').isVisible(),true)
 assert.match(await page.locator('[data-season="12"]').evaluate(t=>getComputedStyle(t).backgroundImage),/gradient/)
 assert.equal(fetched.includes(urls[44]),false)
 await page.evaluate(()=>render())
 const last=page.locator('[data-season="44"] img')
 assert.equal(await last.getAttribute('src'),urls[44])
 await page.locator('[data-act="toggle-section-chapter-8"]').click()
 await last.scrollIntoViewIfNeeded()
 await page.waitForFunction(()=>document.querySelector('[data-season="44"] img').naturalWidth===100)
 assert.equal(await page.locator('.remix-card img').getAttribute('src'),'local/3.jpg')
})

test('A fresh library offers downloads for all 45 seasons, including the latest chapter',{skip},async t=>{
 const page=await open(t,true)
 const seasons=await page.evaluate(()=>[...document.querySelectorAll('article[data-season]')].map(tile=>{
  const s=Number(tile.dataset.season),button=tile.querySelector('[data-act="season-'+s+'"]')
  if(!button||!button.textContent.includes('DOWNLOAD'))return [s,[]]
  button.click()
  const keys=[...document.querySelectorAll('dialog [data-act^="version-"]')].map(el=>el.dataset.act.slice(8))
  document.querySelector('dialog').close()
  return [s,keys]
 }))
 assert.equal(seasons.length,45)
 for(const [s,keys] of seasons){
  assert.ok(keys.length,'Missing download in season '+s)
  assert.deepEqual(keys,require('../catalog.json').filter(b=>b.s===s).map(b=>b.id))
 }
 await page.locator('[data-act="toggle-section-chapter-8"]').click()
 await page.locator('[data-season="44"] [data-act="season-44"]').click()
 await page.locator('[data-act="version-61568780"]').click()
 const dialog=await page.locator('dialog').textContent()
 assert.match(dialog,/Epic CDN · 162\.3 GB download/)
 assert.match(dialog,/169\.5 GB free for a full install/)
 assert.match(dialog,/no bundled match server/)
 const elapsed=await page.evaluate(()=>{
  window.ktb.transfer=(op,id)=>{window.invoked.push([op,id]);return new Promise(()=>{})}
  const before=performance.now()
  document.querySelector('[data-act="start-download-61568780"]').click()
  return document.querySelector('.transfer-button')?.textContent.includes('Starting')?performance.now()-before:Infinity
 })
 assert.ok(elapsed<400,'Time to transfer feedback '+elapsed+' ms')
 assert.ok(await page.evaluate(()=>window.invoked.some(([op,id])=>op==='download'&&id==='61568780')))
})

test('Preseason opens an actual 1.7.2 transfer with no local import step',{skip},async t=>{
 const page=await open(t)
 const tile=page.locator('[data-season="0"]')
 assert.match(await tile.textContent(),/Season 0Preseason3 builds · v1\.1–v1\.7\.2/)
 await tile.locator('[data-act="season-0"]').click()
 assert.equal(await page.locator('dialog').getByText('Save the World · Pre-Battle Royale',{exact:true}).count(),2)
 await page.locator('[data-act="version-3700114"]').click()
 assert.match(await page.locator('dialog').textContent(),/Season 0 · CL 3700114/)
 await page.evaluate(()=>{window.ktb.transfer=async(op,id)=>{window.invoked.push([op,id]);return {accepted:true}}})
 await page.locator('[data-act="start-download-3700114"]').click()
 assert.ok(await page.evaluate(()=>window.invoked.some(([op,id])=>op==='download'&&id==='3700114')))
})

test('Portable setup, explicit launcher links and the live game stay separate',{skip},async t=>{
 const page=await open(t)
 const click=a=>page.locator('[data-act="'+a+'"]').first().click()
 await click('toggle-section-chapter-2')
 await page.locator('[data-season="17"]').focus()
 await page.keyboard.press('Enter')
 assert.match(await page.locator('dialog').textContent(),/Radarnite 3\.0\.13/)
 const elapsed=await page.locator('[data-act="install-chapter-17388565"]').evaluate(el=>{
  const started=performance.now()
  el.click()
  return document.querySelector('#runtime-progress')?.innerText?performance.now()-started:Infinity
 })
 assert.ok(elapsed<400,'Time to progress '+elapsed+' ms')
 await page.evaluate(()=>window.progress('Extracting chapter runtime · 40%'))
 assert.match(await page.locator('#runtime-progress').textContent(),/40%/)
 await page.evaluate(()=>window.finish())
 await page.locator('[data-act="play-14312695"]').waitFor()
 await click('play-17388565')
 await click('launch')
 await click('toggle-section-chapter-5')
 await click('setup-31511038')
 await click('connect-31511038')
 assert.equal(await page.locator('[data-act="play-31511038"]').textContent(),'OPEN')
 assert.equal(await page.locator('[data-act="play-61568780"]').count(),0)
 await click('play-31511038')
 assert.match(await page.locator('dialog').textContent(),/My & Local Launcher/)
 await click('launch')
 await click('manage-28')
 assert.match(await page.locator('dialog').textContent(),/Chapter 5 · Season 1/i)
 await click('setup-31511038')
 await click('disconnect-31511038')
 await page.locator('[data-act="setup-31511038"]').waitFor()
 assert.equal(await page.locator('[data-act="play-31511038"]').count(),0)
 await page.locator('[data-act="toggle-section-chapter-8"]').focus()
 await page.keyboard.press('ArrowRight')
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.act),'live-options')
 await page.keyboard.press('Enter')
 assert.match(await page.locator('dialog').textContent(),/current online season/)
 await click('live-cloud')
 assert.deepEqual(await page.evaluate(()=>window.invoked.filter(x=>x[0]==='launch'||x[0].startsWith('live-'))),
  [['launch','17388565'],['launch','31511038'],['live-cloud',undefined]])
})
