const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const {direct}=require('./direct.cjs')
const {registerInstalled}=require('./registration.cjs')
const {inspect}=require('./transfers.cjs')
const {session}=require('./session.cjs')
const {runtime,usesCore,client,bundle,chapterReady,library,imports,addFolder,radarnite,radarBuild,releases}=require('./runtimes.cjs')

async function put(file,data='fixture'){
 await fs.mkdir(p.dirname(file),{recursive:true})
 await fs.writeFile(file,data)
}
async function fixture(t,id='14113327'){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'KTB chapters '))
 t.after(()=>fs.rm(root,{force:true,recursive:true}))
 const file=p.join(root,'settings.json'),dir=p.join(root,'builds','CL-'+id)
 const config={SetupComplete:true,SelectedBuild:'Remix',Backend:{Source:'External',Port:5595},Dlls:{Source:'Local',LocalFolder:'PrivateBots'},Builds:[{Name:'Remix',Changelist:4019403}]}
 await put(file,JSON.stringify(config))
 await fs.mkdir(p.join(dir,'Engine'),{recursive:true})
 await put(p.join(dir,...client))
 await put(p.join(dir,'.chapter1-managed'),id)
 const calls=[],started=[]
 const args={id,root,file,platform:'linux',
  protonPaths:async()=>new Map([['Proton 11.0',{proton:'/example/proton',root:'/example'}]]),
  ready:async port=>{assert.equal(port,5596);return started.length>0},
  exec:async(cmd,line)=>{
   calls.push([cmd,line])
   if(cmd==='systemd-run'&&line.includes('--unit=ktb-chapter-backend'))started.push(line)
   return {stdout:'inactive'}
  },run:async(...a)=>calls.push(a)}
 return {root,dir,file,config,calls,started,args}
}
async function stage(root){
 const sha256={}
 for(const name of ['KtbHost.exe','Core.dll','CoreClient.dll','CoreRedirect.dll','backend/src/main.js','backend/node_modules/express/package.json']){
  await put(p.join(bundle(root),name))
  sha256[name]=require('node:crypto').createHash('sha256').update('fixture').digest('hex')
 }
 await put(p.join(bundle(root),'runtime.json'),JSON.stringify({version:1,builds:['14113327'],sha256}))
}

test('Exact server support takes precedence over version-based providers',()=>{
 assert.equal(runtime('4019403'),'classic')
 assert.equal(runtime('13137020'),'core')
 assert.equal(runtime('13044369'),'radarnite')
 assert.equal(runtime('12170032'),'radarnite')
 assert.equal(runtime('13715544'),'radarnite')
 assert.equal(runtime('14113327'),'core')
 assert.equal(runtime('14211474'),'core')
 assert.equal(runtime('14312695'),'radarnite')
 assert.equal(runtime('17388565'),'radarnite')
 assert.equal(runtime('31511038'),'archive')
 assert.equal(runtime('61568780'),'archive')
 assert.equal(runtime('999999999'),null)
 assert.equal(runtime(4019403),null)
 for(const b of releases.values())if(b.s>10)assert.equal(usesCore(b.id),b.runtime==='core')
})

test('Isolated chapter launch uses the matching host and leaves Chapter 1 configuration intact',async t=>{
 for(const platform of ['linux','win32']){
  const {root,config,file,args,calls,started}=await fixture(t)
  args.platform=platform
  await assert.rejects(direct(args),/chapter runtime/)
  assert.deepEqual(JSON.parse(await fs.readFile(file)),config)
  await stage(root)
  assert.equal(await chapterReady(root,platform),true)
  const host=p.join(bundle(root),'KtbHost.exe')
  assert.match(await direct(args),/13\.40/)
  const saved=JSON.parse(await fs.readFile(file))
  const build=saved.Builds.pop()
  assert.equal(build.Changelist,14113327)
  assert.deepEqual(saved,config)
  if(platform==='linux'){
   assert.equal(started.length,1)
   const line=started[0]
   assert.ok(line.includes('--working-directory='+p.join(bundle(root),'backend')))
   assert.ok(line.includes(p.join(root,'chapter-data')))
   assert.ok(line.includes('5596')&&!line.includes('5595'))
   assert.ok(calls.at(-1)[1].includes('--setenv=KTB_HOST='+host))
   assert.ok(calls.at(-1)[1].includes('--setenv=KTB_CHAPTER_BACKEND=1'))
  }else assert.deepEqual(calls.at(-1),[host,args.id])
  const data=JSON.parse(await fs.readFile(p.join(root,'chapter-data/settings.json')))
  assert.equal(data.bots.count,100)
  assert.equal(data.bots.forcePlayerAIs,true)
  await assert.rejects(fs.stat(p.join(root,'data/settings.json')),{code:'ENOENT'})
  assert.equal(await chapterReady(root,platform,'9562734'),false)
  await put(p.join(bundle(root),'CoreClient.dll'),'other version')
  await assert.rejects(direct(args),/CoreClient.dll differs/)
  await put(p.join(bundle(root),'CoreClient.dll'),'')
  assert.equal(await chapterReady(root,platform),false)
 }
})
test('An active game blocks a switch before registration, services or process launch',async t=>{
 for(const platform of ['linux','win32']){
  const {args,file,config,calls,root}=await fixture(t)
  await stage(root)
  const exec=async cmd=>{
   assert.equal(cmd,platform==='linux'?'systemctl':'tasklist.exe')
   return {stdout:platform==='linux'?'active':'"FortniteClient-Win64-Shipping.exe","20"'}
  }
  await assert.rejects(direct({...args,platform,exec}),/running/)
  assert.deepEqual(JSON.parse(await fs.readFile(file)),config)
  assert.deepEqual(calls,[])
  await assert.rejects(fs.stat(p.join(root,'chapter-data')),{code:'ENOENT'})
 }
})
test('Remote chapter sessions never start, seed or probe the local server',async t=>{
 const {args,root,file,config,calls}=await fixture(t)
 await stage(root)
 config.Backend.UseRemote=true
 await put(file,JSON.stringify(config))
 await direct({...args,ready:()=>assert.fail('local probe')})
 assert.equal(calls.length,2)
 assert.ok(!calls.at(-1)[1].includes('--setenv=KTB_CHAPTER_BACKEND=1'))
 await assert.rejects(fs.stat(p.join(root,'chapter-data')),{code:'ENOENT'})
})
test('Local imports stay separate from Core and can be unlinked without deleting files',async t=>{
 const {root,file,args,config}=await fixture(t)
 const id='61568780',dir=p.join(root,'elsewhere','CL-'+id)
 await fs.mkdir(p.join(dir,'Engine'),{recursive:true})
 await put(p.join(dir,...client))
 await assert.rejects(addFolder(root,args.id,dir),/Unknown local/)
 await assert.rejects(addFolder(root,'31511038',dir),/different changelist/)
 await addFolder(root,id,dir)
 assert.equal((await imports(root))[id],await fs.realpath(dir))
 const get=async()=> (await library(root,inspect,'linux')).find(b=>b.id===id)
 const b=await get()
 assert.ok(b.installed&&b.imported&&!b.managed&&b.localOnly)
 await assert.rejects(direct({...args,id}),/No compatible match/)
 await assert.rejects(registerInstalled(root,file,'31511038'),/No compatible Core/)
 assert.deepEqual(JSON.parse(await fs.readFile(file)),config)
 await addFolder(root,id,null)
 assert.equal((await get()).installed,false)
 assert.equal(await fs.readFile(p.join(dir,...client),'utf8'),'fixture')
 await put(p.join(root,'local-builds.json'),'{bad')
 assert.ok((await get()).importError)
 await assert.rejects(addFolder(root,id,dir))
 assert.equal(await fs.readFile(p.join(root,'local-builds.json'),'utf8'),'{bad')
})
test('The external handoff requires the exact folder and guards the 17.50 AI incompatibility',async t=>{
 const {root,dir,file,args,calls,config}=await fixture(t,'17388565')
 const exe=p.join(root,'compat/pfx/drive_c/users/steamuser/AppData/Local/Programs/Radarnite Launcher/RadarniteLauncher.exe')
 const settings=p.join(p.dirname(exe),'config.json')
 const write=async(enabled,folder=p.dirname(dir))=>put(settings,JSON.stringify({buildsFolder:'Z:'+folder.replaceAll('/','\\'),botsAI:enabled}))
 await assert.rejects(direct(args),/Set Radarnite/)
 await put(exe)
 await put(settings,'incomplete')
 assert.equal(await radarnite(root,'linux'),null)
 await write(false,root)
 await assert.rejects(direct(args),/Set Radarnite/)
 await write(true)
 await assert.rejects(direct(args),/17\.50 server crash/)
 await write(false)
 const b=releases.get(args.id)
 assert.equal(await radarBuild(await radarnite(root,'linux'),dir,b),true)
 assert.match(await direct(args),/Radarnite/)
 const [cmd,line]=calls.at(-1)
 assert.equal(cmd,'systemd-run')
 assert.ok(line.includes('--setenv=KTB_RUNTIME=radarnite'))
 assert.ok(line.includes('--setenv=KTB_HOST='+exe))
 assert.ok(line.includes('--setenv=KTB_BUILD='+args.id))
 assert.deepEqual(JSON.parse(await fs.readFile(file)),config)
})
test('Only matched Core chapter heartbeats select the alternate admin endpoint',async t=>{
 const {root}=await fixture(t)
 for(const id of ['4019403','14113327','17388565']){
  await put(p.join(root,'ktb-session.json'),JSON.stringify({id,phase:'playing',token:'1'.repeat(32),chapterBackend:true}))
  assert.equal(!!(await session(root))?.chapterBackend,id==='14113327')
 }
})
