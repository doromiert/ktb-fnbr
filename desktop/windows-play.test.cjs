const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const p=require('node:path')
const os=require('node:os')
const {pathToFileURL}=require('node:url')
const {direct}=require('./direct.cjs')
const {registerInstalled,updateSettings}=require('./registration.cjs')

const id='4629139'
async function fixture(t){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'KTB first run '))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=p.join(root,'Core-Launcher','settings.json'),host=p.join(root,'KtbHost.exe')
 const add=async key=>{
  const folder=p.join(root,'builds','CL-'+key)
  const bin=p.join(folder,'FortniteGame','Binaries','Win64')
  await fs.mkdir(bin,{recursive:true})
  await fs.writeFile(p.join(bin,'FortniteClient-Win64-Shipping.exe'),'fixture')
  await fs.writeFile(p.join(folder,'.chapter1-managed'),key)
  return folder
 }
 const folder=await add(id)
 await fs.writeFile(host,'fixture')
 const calls=[]
 const play=(key=id)=>direct({root,file,host,platform:'win32',id:key,
  exec:async()=>({stdout:''}),run:async(...args)=>calls.push(args)})
 const read=async()=>JSON.parse(await fs.readFile(file,'utf8'))
 return {root,file,folder,host,calls,play,read,add}
}

test('Windows Play sets up a verified older download on a clean PC',async t=>{
 const {play,file,folder,host,read,calls}=await fixture(t)
 await play()
 const s=await read()
 assert(s.SetupComplete)
 assert.match(s.PlayerName,/^KTB[a-f0-9]{8}$/)
 assert(s.Password.length>=16)
 assert.deepEqual(s.Backend,{Source:'Managed',UseRemote:false,Port:5595})
 assert.equal(s.Dlls.Source,'Release')
 assert.equal(s.Servers.BattleRoyaleInstances,1)
 assert.equal(s.Servers.Instances,0)
 assert.equal(s.Builds[0].Path,folder)
 assert.equal(s.SelectedBuild,s.Builds[0].Name)
 assert.equal(s.Builds[0].Changelist,+id)
 assert.deepEqual(calls,[[host,id]])
 await fs.access(p.join(p.dirname(file),'Backend','data','settings.json'))
 await play()
 assert.deepEqual(await read(),s)
})

test('Windows install registers builds once and Play selects exactly the requested version',async t=>{
 const {root,file,play,read,add}=await fixture(t)
 const other='4019403'
 await add(other)
 await Promise.all([id,id,other].map(key=>registerInstalled(root,file,key,'win32')))
 const before=await read()
 assert.equal(before.Builds.length,2)
 for(const key of [other,id]){
  await play(key)
  const s=await read()
  assert.equal(s.SelectedBuild,s.Builds.find(b=>b.Changelist===+key).Name)
  assert.deepEqual({...s,SelectedBuild:before.SelectedBuild},before)
 }
})

test('Windows finishes partial setup without replacing a saved profile or connection',async t=>{
 const {file,read,play}=await fixture(t)
 const remote={UseRemote:true,Remote:{Address:'friend.example'},SavedRemotes:[{Address:'friend.example'}]}
 await updateSettings(file,s=>{
  s.PlayerName='Tester'
  s.Password='test-only-password'
  s.Backend=remote
  s.Servers.Enabled=false
 },{create:true})
 await play()
 const s=await read()
 assert(s.SetupComplete)
 assert.equal(s.PlayerName,'Tester')
 assert.equal(s.Password,'test-only-password')
 assert.equal(s.Servers.Enabled,false)
 assert.deepEqual(s.Backend,remote)
 await assert.rejects(fs.stat(p.join(p.dirname(file),'Backend')),{code:'ENOENT'})
 s.Builds[0].ClientArguments='custom'
 s.SetupComplete=false
 await fs.writeFile(file,JSON.stringify(s))
 await play()
 assert.deepEqual(await read(),{...s,SetupComplete:true})
})

test('No automatic setup for an unverified download or invalid settings',async t=>{
 const {file,play,folder,calls}=await fixture(t)
 const marker=p.join(folder,'.chapter1-managed')
 await fs.writeFile(marker,'wrong')
 await assert.rejects(play(),/verify/)
 await assert.rejects(fs.stat(file),{code:'ENOENT'})
 await fs.writeFile(marker,id)
 await fs.mkdir(p.dirname(file),{recursive:true})
 await fs.writeFile(file,'bad data')
 await assert.rejects(play(),/could not be read/)
 assert.equal(await fs.readFile(file,'utf8'),'bad data')
 assert.deepEqual(calls,[])
})

test('Windows Play launches in one click and ignores repeated clicks during setup',
 {skip:!process.env.KTB_BROWSER},async t=>{
 const {chromium}=require(process.env.KTB_PLAYWRIGHT||'playwright')
 const browser=await chromium.launch({executablePath:process.env.KTB_BROWSER,args:['--disable-gpu']})
 t.after(()=>browser.close())
 const page=await browser.newPage()
 page.setDefaultTimeout(4000)
 await page.addInitScript(list=>{
  window.calls=[]
  window.ktb={platform:'win32',library:async()=>list,core:async(op,arg)=>{
   if(op==='config')return {servers:{},builds:[],profiles:{}}
   if(op==='log')return window.calls.length?'KTB: preparing CL-4629139\nKTB: game started':''
   if(op==='launch'){window.calls.push(arg);return 'Starting'}
   return null
  }}
 },require('../catalog.json').map(b=>({...b,installed:b.id===id,managed:b.id===id})))
 await page.goto(pathToFileURL(p.join(__dirname,'index.html')).href)
 const button=page.locator('[data-act="play-'+id+'"]')
 await button.dblclick()
 await page.waitForFunction(()=>window.calls.length)
 assert.deepEqual(await page.evaluate(()=>window.calls),[id])
 assert.equal(await page.locator('dialog').isVisible(),false)
 await page.waitForFunction(()=>document.querySelector('#toast').textContent==='Fortnite started')
})

test('Windows Play sets fast matchmaking and bots once and passes cosmetics in separate startup config',async t=>{
 const {play,file}=await fixture(t)
 const data=p.join(p.dirname(file),'Backend','data')
 const settings=p.join(data,'settings.json'),config=p.join(data,'ktb-config.json')
 await play()
 assert.deepEqual(JSON.parse(await fs.readFile(settings)),{matchmakingGatherSeconds:0,warmupSeconds:10,bots:{forcePlayerAIs:true,count:100}})
 assert.deepEqual(JSON.parse(await fs.readFile(config)),{giveAllCosmetics:true})
 const custom={matchmakingGatherSeconds:0,warmupSeconds:120,bots:{forcePlayerAIs:false,count:0}}
 await fs.writeFile(settings,JSON.stringify(custom))
 await fs.writeFile(config,'{"giveAllCosmetics":false}')
 await play()
 assert.deepEqual(JSON.parse(await fs.readFile(settings)),custom)
 assert.equal(JSON.parse(await fs.readFile(config)).giveAllCosmetics,false)
})

test('Upgrade the 1.9 seed and untouched Core values once, keeping user settings',async t=>{
 for(const bots of [undefined,{count:0,forcePlayerAIs:false,level:8},{count:48,forcePlayerAIs:true,level:9}]){
  const {play,file}=await fixture(t)
  const data=p.join(p.dirname(file),'Backend','data')
  const settings=p.join(data,'settings.json')
  await fs.mkdir(data,{recursive:true})
  const previous={matchmakingGatherSeconds:0,...(bots?{warmupSeconds:120,bots}:{}),other:true}
  await fs.writeFile(settings,JSON.stringify(previous))
  await play()
  const current=JSON.parse(await fs.readFile(settings))
  assert.deepEqual(current,{...previous,warmupSeconds:10,bots:{...bots,forcePlayerAIs:true,count:bots?.count||100}})
 }
})

test('Windows leaves custom backend data and non-KTB matchmaking settings alone',async t=>{
 const {play,file,root}=await fixture(t)
 const dir=p.join(root,'custom')
 const settings=p.join(dir,'settings.json')
 await fs.mkdir(dir)
 const custom='{"matchmakingGatherSeconds":10,"warmupSeconds":35,"bots":{"count":0}}'
 await fs.writeFile(settings,custom)
 await updateSettings(file,s=>{s.Backend.DataFolder=dir},{create:true})
 await play()
 assert.deepEqual(await fs.readdir(dir),['settings.json'])
 assert.equal(await fs.readFile(settings,'utf8'),custom)
})
