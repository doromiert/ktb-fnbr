const fs=require('node:fs/promises')
const p=require('node:path')
const assert=require('node:assert/strict')
const sleep=require('node:timers/promises').setTimeout
const desktop=p.resolve('desktop/dist/release/win-unpacked/resources/app/desktop')
const {direct}=require(p.join(desktop,'direct.cjs'))
const {session,stop}=require(p.join(desktop,'session.cjs'))
async function smoke(){
 assert.equal(process.platform,'win32')
 assert.equal(process.env.GITHUB_ACTIONS,'true')
 const root=await fs.mkdtemp(p.join(process.env.RUNNER_TEMP,'KTB fresh '))
 const local=p.join(process.env.LOCALAPPDATA,'Core-Launcher')
 const file=p.join(local,'settings.json')
 await assert.rejects(fs.stat(local),{code:'ENOENT'})
 const id='4019403',folder=p.join(root,'builds','CL-'+id)
 const dir=p.join(folder,'FortniteGame','Binaries','Win64')
 await fs.mkdir(dir,{recursive:true})
 await fs.mkdir(p.join(folder,'Engine'))
 await fs.writeFile(p.join(folder,'.chapter1-managed'),id)
 await fs.writeFile(p.join(dir,'FortniteClient-Win64-Shipping.exe'),'Inert test fixture')
 // Simulate Windows denying a heartbeat write, then release the path.
 // This is a new profile on an isolated CI runner.
 const block=p.join(local,'ktb-session.json.tmp')
 await fs.mkdir(block,{recursive:true})
 try{
  console.log(await direct({root,file,id,remix:true,opts:{}}))
  for(let n=0;n<80;n++){
   const log=await fs.readFile(p.join(local,'Logs','Launcher.log'),'utf8').catch(()=>'')
   if(log.includes('session status write delayed'))break
   await sleep(250)
  }
 }finally{await fs.rmdir(block)}

 const settings=JSON.parse(await fs.readFile(file,'utf8'))
 assert.equal(settings.SelectedBuild,settings.Builds[0].Name)
 assert.equal(settings.Builds[0].Path,folder)
 assert(settings.SetupComplete)
 const start=Date.now()
 let seen=false
 try{
  for(let n=0;n<170;n++){
   await sleep(1000)
   const status=await session(local)
   if(status?.id===id&&!seen){seen=true;console.log('Packaged KtbHost accepted initial settings and began hosting the requested build')}
   if(!seen&&n>30)throw Error('Host did not acknowledge the build')
   if(!status&&seen)throw Error('Host exited before local backend started')
   const response=await fetch('http://127.0.0.1:5595/core/api/status',{signal:AbortSignal.timeout(1500)}).catch(()=>null)
   if(response?.ok&&seen){
    await fs.access(p.join(local,'Runtime','node.json'))
    await fs.access(p.join(local,'Backend','installed.json'))
    assert((await fs.readdir(p.join(local,'Dlls','Release'),{recursive:true})).some(f=>f.endsWith('release.json')))
    const log=await fs.readFile(p.join(local,'Logs','Launcher.log'),'utf8')
    assert.match(log,/session status write delayed/)
    console.log('Packaged host recovered from denied session status write.')
    assert(status.remix,'The host must identify this as Remix, separate from ordinary Season 3.')
    assert.match(log,/selected Season 3 Remix/)
    assert.match(log,/advanced bots and fast fill selected/)
    assert.match(log,/--config .*ktb-config.json/)
    const admin=await (await fetch('http://127.0.0.1:5595/admin/api/settings')).json()
    assert.equal(admin.bots.forcePlayerAIs,true)
    assert.equal(admin.bots.count,100)
    assert.equal(admin.matchmakingGatherSeconds,0)
    assert.equal(admin.warmupSeconds,10)
    const config=JSON.parse(await fs.readFile(p.join(local,'Backend','data','ktb-config.json')))
    assert.equal(config.giveAllCosmetics,true)
    console.log('KTB server selected, forced 100 bots, zero gather, 10s warmup and locker config confirmed.')
    console.log('Clean install verified. Managed runtime, Core components and local backend ready in '+Math.round((Date.now()-start)/1000)+' seconds.')
    return
   }
  }
  throw Error('Timed out waiting for Core backend')
 }catch(e){
  const log=await fs.readFile(p.join(local,'Logs','Launcher.log'),'utf8').catch(()=>'')
  for(const line of log.split('\n').filter(l=>/Couldn.t (install|check)|Downloading Node|Installing Core|Play failed|failed with exit code|Backend: listening/.test(l))){
   console.log(line.replace(/https?:\S+/g,'[url]').slice(0,200))
  }
  throw e
 }finally{
  const status=await session(local)
  if(status?.id===id)await stop(local,status)
 }
}
smoke().catch(e=>{console.error(e.message);process.exitCode=1})
