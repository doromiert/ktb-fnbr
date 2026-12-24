const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')

test('Windows header supports dragging, window actions and external maximize changes',
 {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage({viewport:{width:760,height:490}})
 page.setDefaultTimeout(3000)
 await page.addInitScript(list=>{
  window.actions=[]
  window.ktb={
   platform:'win32',library:async()=>list,layout:async()=>':minimize,maximize,close',
   window:action=>window.actions.push(action),onMaximized:fn=>{window.setMaximized=fn}
  }
 },require('../catalog.json'))
 await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
 const buttons=page.locator('header .windows button')
 await buttons.nth(2).waitFor()
 assert.deepEqual(await buttons.evaluateAll(items=>items.map(b=>b.ariaLabel)),['Minimize','Maximize','Close'])
 assert.equal(await page.locator('.drag').evaluate(el=>getComputedStyle(el).webkitAppRegion),'drag')
 assert.ok(await buttons.evaluateAll(items=>items.every(b=>getComputedStyle(b).webkitAppRegion==='no-drag')))
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 await click('Minimize')
 await click('Maximize')
 await page.evaluate(()=>window.setMaximized(true))
 await click('Restore')
 await page.evaluate(()=>window.setMaximized(false))
 assert.equal(await buttons.nth(1).getAttribute('aria-label'),'Maximize')
 await page.locator('.drag').evaluate(el=>el.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})))
 await click('Close')
 assert.deepEqual(await page.evaluate(()=>window.actions),['min','maximize','maximize','maximize','close'])
})
