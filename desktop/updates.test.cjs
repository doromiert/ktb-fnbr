const assert=require('node:assert/strict')
const test=require('node:test')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const {standalone,latest,updates}=require('./updates.cjs')
const pkg={version:'0.1.0-beta.1',ktbDistribution:'standalone'}
const tags=(...names)=>names.map(tag_name=>({tag_name,prerelease:tag_name.includes('beta')}))

test('beta aliases, numeric ordering, stable channels and unrelated releases',()=>{
 assert.equal(latest(pkg.version,tags('beta-1','v0.1.0-beta.1','beta-0','bot-2')),null)
 assert.equal(latest(pkg.version,[...tags('beta-10','beta-2'),{draft:true,tag_name:'v3.0.0'}]),'beta-10')
 assert.equal(latest(pkg.version,tags('desktop-v0.1.0','beta-29')),'desktop-v0.1.0')
 assert.equal(latest('0.1.0',tags('v0.2.0-beta.2','desktop-v0.1.1','v0.0.9')),'desktop-v0.1.1')
 assert.equal(latest('0.1.0',tags('beta-9','v1.2.0/../../','https://invalid.test','v0.1.0')),null)
})
test('dotted beta tags compare numerically and never prompt for the installed build',()=>{
 const release='0.1.0-beta.1.1'
 assert.equal(latest(pkg.version,tags('beta-1.1','beta-1')),'beta-1.1')
 assert.equal(latest(release,tags('beta-1.1','v0.1.0-beta.1.1','beta-1')),null)
 assert.equal(latest(release,tags('beta-1.10','beta-1.2')),'beta-1.10')
 assert.equal(latest(release,tags('beta-2','beta-1.12')),'beta-2')
 assert.equal(latest(release,tags('v0.1.0','beta-2.0')),'v0.1.0')
 assert.equal(latest('0.1.0',tags('beta-1.1')),null)
})
test('managed builds and repackaged AppImages have no updater or external links',async()=>{
 const portable={APPIMAGE:'/home/test/KTB.AppImage'}
 assert.ok(standalone(pkg,'linux',portable,'/tmp/.mount_ktb/ktb'))
 assert.ok(standalone(pkg,'win32',{PORTABLE_EXECUTABLE_FILE:'C:\\Downloads\\KTB.exe'}))
 assert.ok(standalone(pkg,'darwin',{},'/Applications/KTB.app/Contents/MacOS/KTB'))
 for(const args of [
  [{},'linux',portable,'/tmp/test'],
  [pkg,'linux',{},'/opt/ktb/ktb'],
  [pkg,'linux',portable,'/nix/store/foo/bin/ktb'],
  [pkg,'linux',{APPIMAGE:'/opt/ktb/KTB.AppImage'},'/tmp/bin/ktb'],
  [pkg,'linux',{...portable,KTB_MANAGED:'1'},'/tmp/test'],
  [pkg,'linux',{...portable,FLATPAK_ID:'test'},'/tmp/test'],
  [pkg,'win32',{}],[pkg,'darwin',{KTB_MANAGED:'1'}]
 ]){
  assert.equal(standalone(...args),false)
  const update=updates(standalone(...args)?pkg:null,{openExternal:assert.fail},assert.fail)
  for(const op of ['update-info','check-updates','open-release'])assert.equal(await update(op),null)
 }
})
test('checks merge in flight and open only a verified tag under the project',async()=>{
 let requests=0,url
 const update=updates(pkg,{openExternal:async u=>{url=u}},async(endpoint,options)=>{
  requests++
  assert.match(endpoint,/^https:\/\/api\.github\.com\/repos\/doromiert\/ktb-fnbr\/releases\?/)
  assert.equal(options.redirect,'error')
  return {ok:true,json:async()=>[{tag_name:'beta-2',html_url:'https://invalid.test'}]}
 })
 await assert.rejects(update('open-release'))
 assert.deepEqual(await Promise.all([update('check-updates'),update('check-updates')]),['beta-2','beta-2'])
 assert.equal(requests,1)
 await update('open-release')
 assert.equal(url,'https://github.com/doromiert/ktb-fnbr/releases/tag/beta-2')
 const offline=updates(pkg,{},async()=>{throw Error('offline')})
 await assert.rejects(offline('check-updates'),/Try again/)
})
test('popup waits for existing dialog, manual retry stays responsive and managed UI omits the check',
 {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 for(const managed of [false,true]){
  const p=await browser.newPage({viewport:{width:850,height:540}})
  p.setDefaultTimeout(3000)
  await p.addInitScript(({managed,list})=>{
   window.calls=[]
   window.ktb={library:async()=>list,core:async op=>{
    window.calls.push(op)
    if(op==='config')return {servers:{},builds:[],profiles:{}}
    if(op==='update-info')return managed?null:'0.1.0-beta.1'
    if(op==='check-updates')return new Promise(resolve=>window.answer=resolve)
    return null
   }}
  },{managed,list:require('../catalog.json')})
  await p.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href)
  await p.waitForFunction(()=>window.calls.includes('update-info'))
  const check=p.locator('[data-act="check-updates"]')
  if(managed){
   await p.locator('nav [data-act="settings"]').click()
   assert.equal(await check.count(),0)
   assert.equal(await p.evaluate(()=>calls.includes('check-updates')),false)
   continue
  }
  await p.waitForFunction(()=>window.answer)
  await p.locator('[data-act="add-build"]').click()
  await p.evaluate(()=>answer('beta-2'))
  assert.match(await p.locator('dialog').textContent(),/Add local build/)
  await p.locator('dialog [data-act="dismiss"]').first().click()
  await p.locator('[data-act="open-release"]').waitFor()
  assert.match(await p.locator('dialog').textContent(),/beta-2/)
  assert.equal(await p.evaluate(()=>calls.includes('open-release')),false)
  await p.locator('dialog').getByText('Later').click()
  await p.locator('nav [data-act="settings"]').click()
  await check.click()
  assert.equal(await check.textContent(),'Checking GitHub…')
  await p.evaluate(()=>answer('beta-2'))
  await p.locator('[data-act="open-release"]').click()
  assert.equal(await p.evaluate(()=>calls.filter(x=>x==='open-release').length),1)
 }
})
