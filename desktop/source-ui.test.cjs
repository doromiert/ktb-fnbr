const test=require('node:test')
const assert=require('node:assert/strict')
const p=require('node:path')
const {pathToFileURL}=require('node:url')
const {runtime}=require('./runtimes.cjs')
const {options}=require('./download-sources.cjs')
const catalog=require('../catalog.json')

async function setup(t){
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:760,height:490}})
 page.setDefaultTimeout(3000)
 const errors=[]
 page.on('pageerror',err=>errors.push(err.message))
 t.after(()=>assert.deepEqual(errors,[]))
 await page.route('https://**',r=>r.abort())
 await page.addInitScript(list=>{
  window.probes=[]
  window.requests=[]
  window.engine='ClamAV'
  window.ktb={
   platform:'linux',library:async()=>list,
   onTransfer:fn=>{window.progress=fn},
   transfer:async(...args)=>{window.requests.push(args);return {accepted:true}},
   testSources:async key=>{
    window.probes.push(key)
    if(!key){window.resolveTest?.([]);return []}
    return new Promise(resolve=>{window.resolveTest=resolve})
   },
   core:async op=>{
    if(op==='art')return []
    if(op==='scanner-info')return window.engine
    if(op==='transfer-info')return {source:'archive.org',install:'/builds',cache:'/cache'}
    return {builds:[],profiles:{},servers:{}}
   }
  }
 },catalog.map(({id,s,v,size,expanded,format,url})=>({id,s,v,size,expanded,format,runtime:runtime(id),sources:options({id,format,url})})))
 await page.goto(pathToFileURL(p.resolve(__dirname,'index.html')).href)
 await page.locator('.tile').first().waitFor()
 return page
}
const skip=!process.env.KTB_BROWSER
const click=(page,action)=>page.locator('[data-act="'+action+'"]').first().click()
const open=(page,id)=>page.evaluate(id=>{
 const start=performance.now()
 confirmTransfer('download',id)
 return performance.now()-start
},id)
const finish=page=>page.evaluate(()=>{
 window.resolveTest([...document.querySelectorAll('.source-list input')].slice(1).map(({value},i)=>({id:value,speed:[3500000,8250000,null][i]})))
})

test('Speed tests provide immediate feedback. Manual choices stick through retests and resume',{skip},async t=>{
 const page=await setup(t),id='61568780'
 assert.ok(await open(page,id)<400)
 assert.equal(await page.locator('.source-list input').count(),4)
 assert.match(await page.locator('.source-note').innerText(),/Measuring/)
 await page.locator('input[value="epicgames-download1.akamaized.net"]').check()
 await finish(page)
 assert.deepEqual(await page.locator('.source-speed').allTextContents(),['Fastly','3.5 MB/s','8.3 MB/s','No response'])
 assert.match(await page.locator('.scan-status').textContent(),/ClamAV/)
 assert.equal(await page.locator('dialog').evaluate(el=>el.scrollHeight-el.clientHeight),0)
 await click(page,'test-sources-'+id)
 await finish(page)
 await click(page,'start-download-'+id)
 assert.deepEqual(await page.evaluate(()=>window.requests[0].slice(0,4)),['download',id,8,'epicgames-download1.akamaized.net'])
 await page.evaluate(id=>window.progress({finished:true,partial:true,paused:true,op:'download',key:id,savedBytes:500}),id)
 await open(page,id)
 assert.equal(await page.locator('input[name=source]:checked').inputValue(),'epicgames-download1.akamaized.net')
 assert.match(await page.locator('.source-note').innerText(),/Only epicgames-download1\.akamaized\.net/)
 assert.deepEqual(await page.evaluate(()=>window.probes),[id,id])
 await page.locator('input[value="auto"]').check()
 assert.deepEqual(await page.evaluate(()=>window.probes),[id,id,id])
 await page.keyboard.press('Escape')
 await page.waitForFunction(()=>window.probes.at(-1)===null)
})
test('Starting with Auto waits for the fastest route, shows source changes and permits a retry after failure',{skip},async t=>{
 const page=await setup(t),id='3700114'
 await open(page,id)
 await click(page,'start-download-'+id)
 assert.deepEqual(await page.evaluate(()=>window.requests),[])
 assert.match(await page.locator('#transfer').textContent(),/Testing download sources/)
 await finish(page)
 await page.waitForFunction(()=>window.requests.length)
 const fastest=options(catalog.find(b=>b.id===id))[1].id
 assert.deepEqual(await page.evaluate(()=>window.requests[0]),['download',id,8,'auto',fastest])
 await page.evaluate(id=>window.progress({op:'download',key:id,phase:'Downloading',bytes:12,source:'one.test'}),id)
 await click(page,'transfer')
 assert.equal(await page.locator('#active-source').textContent(),'one.test')
 await page.evaluate(id=>window.progress({op:'download',key:id,phase:'Retrying download',bytes:12,source:'two.test'}),id)
 assert.equal(await page.locator('#active-source').textContent(),'two.test')
 await page.evaluate(id=>window.progress({op:'download',key:id,finished:true,error:'Unavailable.',partial:true}),id)
 await page.keyboard.press('Escape')
 await click(page,'transfer')
 await click(page,'version-'+id)
 assert.equal(await page.locator('input[name=source]:checked').inputValue(),'auto')
})
test('Automatic testing is optional and a scanner error is visible before a large download',{skip},async t=>{
 const page=await setup(t)
 await click(page,'settings')
 await page.locator('#auto-speed-test').uncheck()
 await click(page,'seasons')
 await page.evaluate(()=>{window.engine={error:'Scanner unavailable'}})
 await open(page,'61568780')
 assert.deepEqual(await page.evaluate(()=>window.probes),[])
 assert.equal(await page.locator('.scan-status').textContent(),'Scanner unavailable')
 assert.ok(await page.locator('[data-act=start-download-61568780]').isDisabled())
 await click(page,'test-sources-61568780')
 assert.deepEqual(await page.evaluate(()=>window.probes),['61568780'])
 await page.keyboard.press('Escape')
 await page.waitForFunction(()=>window.probes.at(-1)===null)
})
test('Pausing during a pending comparison cancels it without submitting a transfer',{skip},async t=>{
 const page=await setup(t),id='3700114'
 await open(page,id)
 await click(page,'start-download-'+id)
 await page.evaluate(id=>startTransfer('pause',id),id)
 assert.deepEqual(await page.evaluate(()=>window.probes),[id,null])
 assert.deepEqual(await page.evaluate(()=>window.requests),[])
 assert.equal(await page.evaluate(()=>job),null)
})
test('Archive and Reboot choices remain visible and keep the exact version when switching hosts',{skip},async t=>{
 const page=await setup(t)
 for(const [width,height,id] of [[1376,800,'40965447'],[760,490,'40965447'],[760,490,'4019403']]){
  await page.setViewportSize({width,height})
  if(id==='4019403')await page.locator('.remix-card [data-act="version-4019403"]').click()
  else assert.ok(await open(page,id)<400)
  if(await page.locator('input[value="auto"]').isChecked())await finish(page)
  await page.locator('input[value="builds.rebootfn.org"]').check()
  assert.equal(await page.locator('dialog').evaluate(el=>el.scrollHeight-el.clientHeight),0)
  assert.ok(await page.locator('.scan-status').evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('.transfer-actions').getBoundingClientRect().top))
  if(id!=='4019403'){
   await page.keyboard.press('Escape')
   await page.evaluate(id=>Object.assign(builds.find(b=>b.id===id),{partial:true,savedBytes:83245000}),id)
  }
 }
 await click(page,'start-download-4019403')
 assert.deepEqual(await page.evaluate(()=>window.requests[0].slice(0,4)),['download','4019403',8,'builds.rebootfn.org'])
})
