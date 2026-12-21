const test=require('node:test')
const assert=require('node:assert/strict')
const {match}=require('./match.cjs')
const initial={forcePlayerAIs:true,count:100,level:10,botFightChance:10,startingHealth:100,startingShield:0,fillPlayerTeams:true,eliminationsCountForQuests:true}
test('Only changed bot settings reach the local backend and the saved value is read back',async()=>{
 const bots={...initial,modes:{test:true}}
 const writes=[]
 const request=async(url,opt)=>{
  assert.equal(url,'http://127.0.0.1:5595/admin/api/settings')
  assert.equal(opt.redirect,'error')
  if(opt.method==='POST'){
   assert.equal(opt.headers.origin,'http://127.0.0.1:5595')
   writes.push(JSON.parse(opt.body))
   Object.assign(bots,writes.at(-1).bots)
  }
  return Response.json({bots,admin:'hidden'})
 }
 const original=await match(null,request)
 assert.deepEqual(original,initial)
 const updated={...original,botFightChance:5,unrelated:true}
 assert.equal((await match({original,updated},request)).botFightChance,5)
 assert.deepEqual(writes,[{bots:{botFightChance:5}}])
 await assert.rejects(match({original,updated:{...updated,botFightChance:20}},request),/changed in Admin/)
 await assert.rejects(match({original,updated:{...updated,count:301}},request),/Invalid/)
 assert.equal(writes.length,1)
})
test('Large match totals stay local, preserve the stock protocol, and reset to 100',async t=>{
 const fs=require('node:fs/promises')
 const dir=await fs.mkdtemp('/tmp/ktb-limit-')
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const file=dir+'/KtbMatchSize.txt'
 const bots={...initial}
 let refuse=false
 const request=async(url,opt)=>{
  if(opt.method==='POST'){
   if(refuse)return new Response(null,{status:503})
   const patch=JSON.parse(opt.body).bots
   assert.ok(patch.count===undefined||patch.count<=100)
   Object.assign(bots,patch)
  }
  return Response.json({bots})
 }
 const load=()=>match(null,request,dir)
 const set=(original,count)=>match({original,updated:{...original,count}},request,dir)
 await assert.rejects(set(initial,300),/Install/)
 await fs.writeFile(dir+'/Core.dll','fixture')
 for(const invalid of ['100','-3','301','3e2','3000','300\n','bad']){
  await fs.writeFile(file,invalid)
  assert.deepEqual(await load(),initial)
 }
 const large=await set(initial,300)
 assert.equal(large.count,300)
 assert.equal(bots.count,100)
 assert.equal(await fs.readFile(file,'utf8'),'300')
 await assert.rejects(set(initial,250),/changed in Admin/)
 refuse=true
 await assert.rejects(set(large,101),/refused/)
 assert.equal((await load()).count,300)
 refuse=false
 const small=await set(large,101)
 assert.equal(small.count,101)
 assert.deepEqual(await set(small,100),initial)
 assert.deepEqual(await fs.readdir(dir),['Core.dll'])
 assert.equal((await set(await set(initial,300),72)).count,72)
 assert.equal(bots.count,72)
 assert.deepEqual(await fs.readdir(dir),['Core.dll'])
})
test('Match controls align both buttons and show the pending save immediately', {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const p=await browser.newPage()
 p.setDefaultTimeout(2500)
 await p.addInitScript(({list,initial})=>{
  window.ktb={library:async()=>list,core:async(op,arg)=>{
   if(op==='match')return arg?new Promise(resolve=>{window.finish=()=>resolve(arg.updated)}):initial
  }}
 },{list:require('../catalog.json'),initial})
 await p.goto(require('node:url').pathToFileURL(__dirname+'/index.html').href)
 await p.locator('[data-act="match controls"]').click()
 await p.waitForSelector('#bot-count')
 await p.evaluate(()=>document.fonts.ready.then(()=>true))
 let initialSizes
 for(const [width,height] of [[760,490],[792,1322],[1529,1014],[1920,1080],[2560,1440],[3840,2160]]){
  await p.setViewportSize({width,height})
  const layout=await p.evaluate(()=>{
   const sizes=['header','nav button','h1','.setting label','#bot-count','.match-note','#bot-panel .play','footer'].map(selector=>{
    const el=document.querySelector(selector)
    return [getComputedStyle(el).fontSize,el.matches('header,button,input,footer')?el.offsetHeight:null]
   })
   const overflow=['nav','main','footer'].filter(selector=>{
    const el=document.querySelector(selector)
    return el.scrollWidth>el.clientWidth
   })
   return {sizes,overflow}
  })
  initialSizes??=layout.sizes
  assert.deepEqual(layout.sizes,initialSizes,'Scale changed at '+width+'×'+height)
  assert.deepEqual(layout.overflow,[])
  const [a,b]=await p.locator('#bot-panel .row button').evaluateAll(nodes=>nodes.map(el=>{
   const {y,width,height}=el.getBoundingClientRect()
   return {y,width,height,overflow:el.scrollWidth>el.clientWidth}
  }))
  assert.equal(a.y,b.y)
  assert.equal(a.height,b.height)
  assert.ok(Math.abs(a.width-b.width)<1&&!a.overflow&&!b.overflow,JSON.stringify({width,a,b}))
 }
 const count=p.locator('#bot-count')
 assert.equal(await count.inputValue(),'100')
 assert.equal(await count.getAttribute('max'),'300')
 await count.fill('300')
 const ms=await p.evaluate(async()=>{
  const then=performance.now()
  document.querySelector('[data-act="bots-save"]').click()
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  return performance.now()-then
 })
 assert.ok(ms<400,'Time to feedback '+ms+' ms')
 assert.match(await p.locator('#bot-panel [role=status]').innerText(),/Saving/)
 await p.evaluate(()=>window.finish())
 await p.getByText('Saved for the next match.').waitFor()
 assert.equal(await count.inputValue(),'300')
})
