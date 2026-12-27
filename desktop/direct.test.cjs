const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const {direct,linuxArgs,persistentHost}=require('./direct.cjs')
const {graphics,encode}=require('./graphics.cjs')
async function fixture(t){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'ktb launch test-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=p.join(root,'settings.json'),host=p.join(root,'KtbHost.exe')
 const config={SetupComplete:true,PlayerName:'example',Password:'fixture_secret',Backend:{Source:'External',Port:5595},SelectedBuild:'A',Builds:[{Name:'A',Changelist:123},{Name:'B',Changelist:4019403,Path:root,Executable:'game.exe'}]}
 await fs.writeFile(file,JSON.stringify(config))
 await fs.writeFile(host,'')
 await fs.writeFile(p.join(root,'game.exe'),'')
 const calls=[]
 const args={root,file,id:'4019403',host,platform:'linux',opts:{Resolution:'4K'},protonPaths:async()=>new Map([['Proton 11.0',{proton:'/example/proton',root:'/example'}]]),ready:async()=>true,
 exec:async(cmd,args)=>{calls.push([cmd,args]);return {stdout:'inactive'}},run:async(...a)=>calls.push(a)}
 return {root,file,host,config,calls,args}
}
test('Direct Linux launch selects the build and passes host and ID without credentials',async t=>{
 const {args,calls,file,host}=await fixture(t)
 assert.match(await direct(args),/Starting B/)
 assert.equal(JSON.parse(await fs.readFile(file)).SelectedBuild,'B')
 const [cmd,line]=calls.at(-1)
 assert.equal(cmd,'systemd-run')
 assert(line.includes('--setenv=KTB_HOST='+host))
 assert(line.includes('--setenv=KTB_BUILD=4019403'))
 assert(line.includes('--setenv=KTB_REMIX=0'))
 assert(line.includes('--setenv=KTB_OUTPUT=2160'))
 assert(!JSON.stringify(calls).includes('fixture_secret'))
})
test('Remix uses only the bundled client on both platforms and leaves the saved profile alone',async t=>{
 const {args,calls,file,host,root}=await fixture(t)
 const original=await fs.readFile(file,'utf8')
 const remix={...args,remix:true}
 await assert.rejects(direct(remix),/missing the Remix client/)
 await fs.writeFile(p.join(root,'KtbRemix.dll'),'test component')
 for(const id of ['123','04019403','4019404',4019403])await assert.rejects(direct({...remix,id}),/CL-4019403|Invalid build/)
 assert.ok(calls.every(([cmd])=>cmd==='systemctl'), 'Only read the active session state')
 assert.match(await direct(remix),/KTB Remix/)
 assert(calls.at(-1)[1].includes('--setenv=KTB_REMIX=1'))
 await direct({...remix,platform:'win32'})
 assert.deepEqual(calls.at(-1),[host,args.id,'--remix'])
 assert.equal(await fs.readFile(file,'utf8'),original)
 await direct({...args,platform:'win32'})
 assert.deepEqual(calls.at(-1),[host,args.id])
})
async function managedRemix(t){
 const context=await fixture(t)
 const {root,file,args,config}=context
 const folder=p.join(root,'builds','CL-'+args.id)
 const marker=p.join(folder,'.chapter1-managed')
 const exe=p.join(folder,'FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe')
 await fs.mkdir(p.dirname(exe),{recursive:true})
 await fs.writeFile(exe,'fixture')
 await fs.writeFile(marker,args.id)
 await fs.writeFile(p.join(root,'KtbRemix.dll'),'test component')
 const manual=config.Builds.pop()
 await fs.writeFile(file,JSON.stringify(config))
 return {...context,marker,manual,read:async()=>JSON.parse(await fs.readFile(file,'utf8'))}
}
test('Windows repairs managed stock v3.6 on Play even before Remix has run',async t=>{
 const {args,calls,host,read}=await managedRemix(t)
 await direct({...args,platform:'win32'})
 assert.deepEqual(calls.at(-1),[host,args.id])
 const saved=await read()
 assert.equal(saved.Builds.find(b=>b.Name===saved.SelectedBuild).Changelist,4019403)
})

test('Remix repairs a missing v3.6 registration once and preserves the previous selection',async t=>{
 for(const platform of ['linux','win32']){
  const {args,calls,host,config,read}=await managedRemix(t)
  if(platform==='linux')await assert.rejects(direct({...args,platform}),/Register this build/)
  assert.deepEqual(await read(),config)
  for(let n=0;n<2;n++){
   assert.match(await direct({...args,platform,remix:true}),/KTB Remix .*Fortnite 3\.6/)
   if(platform==='win32')assert.deepEqual(calls.at(-1),[host,args.id,'--remix'])
   else assert(calls.at(-1)[1].includes('--setenv=KTB_REMIX=1'))
   const saved=await read()
   assert.equal(saved.Builds.pop().Changelist,4019403)
   assert.deepEqual(saved,config)
  }
 }
})
test('Remix refuses to register an unmarked or mismatched installation',async t=>{
 const {args,marker,config,calls,read}=await managedRemix(t)
 await fs.unlink(marker)
 for(const id of [null,'3807424']){
  if(id)await fs.writeFile(marker,id)
  await assert.rejects(direct({...args,remix:true}),/Could not verify/)
  assert.deepEqual(await read(),config)
  assert.ok(calls.every(([cmd])=>cmd==='systemctl'), 'Only read the active session state')
 }
})
test('Remix honors a registered external copy even when a managed install also exists',async t=>{
 const {args,file,config,manual,read,root}=await managedRemix(t)
 config.Builds.push(manual)
 await fs.writeFile(file,JSON.stringify(config))
 assert.match(await direct({...args,remix:true}),/KTB Remix .*B$/)
 assert.deepEqual(await read(),config)
 await fs.unlink(p.join(root,manual.Executable))
 await assert.rejects(direct({...args,remix:true}),/Game executable missing/)
 assert.deepEqual(await read(),config)
})
test('AppImage preserves the optional client across unmounts and versions it with the host',async t=>{
 const {root}=await fixture(t),desktop=p.join(root,'desktop'),host=p.join(desktop,'local/host')
 await fs.mkdir(host,{recursive:true})
 for(const name of ['KtbHost.exe','LICENSE','Core.dll'])await fs.writeFile(p.join(host,name),name)
 await fs.writeFile(p.join(desktop,'start-linux'),'launcher')
 for(const name of ['backend-requeue.cjs','backend-duel.cjs'])await fs.copyFile(p.join(__dirname,name),p.join(desktop,name))
 await fs.writeFile(p.join(root,'launch-in-steam'),'steam script')
 const stock=await persistentHost(root,desktop)
 assert.deepEqual((await fs.readdir(p.dirname(stock.host))).sort(),['KtbHost.exe','LICENSE'])
 const client=p.join(host,'KtbRemix.dll')
 await fs.writeFile(client,'version one')
 const first=await persistentHost(root,desktop)
 assert.notEqual(first.host,stock.host)
 assert.deepEqual(await persistentHost(root,desktop),first)
 await fs.writeFile(client,'version two')
 const second=await persistentHost(root,desktop)
 assert.notEqual(second.host,first.host)
 await fs.unlink(client)
 for(const [session,version] of [[first,'version one'],[second,'version two']]){
  assert.equal(await fs.readFile(p.join(p.dirname(session.host),'KtbRemix.dll'),'utf8'),version)
  for(const name of ['backend-requeue.cjs','backend-duel.cjs'])assert.equal(await fs.readFile(p.join(p.dirname(session.script),name),'utf8'),await fs.readFile(p.join(__dirname,name),'utf8'))
 }
})
test('Windows uses the headless host and refuses to replace a live client',async t=>{
 const {args,calls,host}=await fixture(t)
 args.platform='win32'
 await direct(args)
 assert.deepEqual(calls.at(-1),[host,args.id])
 args.exec=async()=>({stdout:'"FortniteClient-Win64-Shipping.exe","800"'})
 await assert.rejects(direct(args),/Close the running game/)
})
test('Unavailable runtime, stale settings and occupied services leave selection alone',async t=>{
 const {args,file,config}=await fixture(t)
 await assert.rejects(direct({...args,platform:'darwin'}),/requires Windows/)
 await assert.rejects(direct({...args,exec:async()=>({stdout:'active'})}),/already running/)
 await assert.rejects(direct({...args,protonPaths:async()=>new Map()}),/installed Proton/)
 await assert.rejects(direct({...args,ready:async()=>{config.Builds[1].Name='other';await fs.writeFile(file,JSON.stringify(config));return true}}),/Settings changed/)
 assert.equal(JSON.parse(await fs.readFile(file)).SelectedBuild,'A')
})
test('Gamescope graphics roundtrip and bounds',async t=>{
 const {root}=await fixture(t)
 const data={size:'4K',upscale:'FSR',quality:'Quality',sharp:15}
 assert.deepEqual(encode(data),{output:2160,mode:'fsr',scale:67,sharp:15})
 await graphics(root,data)
 assert.deepEqual(await graphics(root),data)
 for(const bad of [{size:'5K'},{upscale:'DLSS'},{sharp:22},{quality:'bad'}])assert.throws(()=>encode({...data,...bad}))
 assert.equal(encode({...data,upscale:'Native'}).scale,100)
})
test('Proton entry point receives two distinct arguments without showing Core', {skip:process.platform!=='linux'},async t=>{
 const {args,root,host}=await fixture(t)
 await fs.mkdir(p.join(root,'compat/pfx/drive_c'),{recursive:true})
 await fs.mkdir(p.join(root,'builds'))
 await fs.writeFile(p.join(root,'compat/pfx/user.reg'),'"FortniteClient-Win64-Shipping.exe"="HIGHDPIAWARE"')
 const proton=p.join(root,'fake proton')
 await fs.writeFile(proton,'#!/usr/bin/env bash\nprintf "%s\\n" "$@"\n',{mode:0o755})
 const tool=new Map([['A',{root,proton}]])
 const env={PATH:process.env.PATH,HOME:root}
 const line=linuxArgs(root,host,args.id,{Gamescope:false},tool)
 for(const v of line.filter(x=>x.startsWith('--setenv='))){
  const [key,...other]=v.slice(9).split('=')
  env[key]=other.join('=')
 }
 const {stdout}=await exec('bash',[line.at(-1)],{cwd:root,env})
 assert.deepEqual(stdout.trim().split('\n'),['waitforexitandrun',host,'4019403'])
 env.KTB_REMIX='1'
 const remix=await exec('bash',[line.at(-1)],{cwd:root,env})
 assert.deepEqual(remix.stdout.trim().split('\n'),['waitforexitandrun',host,'4019403','--remix'])
 env.KTB_BUILD='123'
 await assert.rejects(exec('bash',[line.at(-1)],{cwd:root,env}),{code:2})
})
test('Friend connection preserves saved remotes and local backend settings',()=>{
 const {saveConnection}=require('./connection.cjs')
 const b={Port:5595,Source:'External',SavedRemotes:[{Name:'Teammate',Address:'example.com'}]}
 for(const address of ['http://example.com','friend@site','example.com:99999','-bad','999.0.0.1'])assert.throws(()=>saveConnection(b,{remote:true,address}))
 saveConnection(b,{remote:true,address:'EXAMPLE.COM'})
 assert.equal(b.Remote.Name,'Teammate')
 assert.equal(b.SavedRemotes.length,1)
 saveConnection(b,{remote:true,address:'[::1]:5595'})
 assert.equal(b.SavedRemotes.length,2)
 saveConnection(b,{remote:false})
 assert.equal(b.UseRemote,false)
 assert.equal(b.Source,'External')
})

test('New managed backends skip gathering on Windows and Linux and keep later admin changes',async t=>{
 for(const platform of ['win32','linux']){
  const {args,root,file,config}=await fixture(t)
  args.platform=platform
  config.Backend.Source='Managed'
  await fs.writeFile(file,JSON.stringify(config))
  const settings=p.join(root,'Backend','data','settings.json')
  await direct(args)
  assert.equal(JSON.parse(await fs.readFile(settings)).matchmakingGatherSeconds,0)
  const custom='{"matchmakingGatherSeconds":10,"warmupSeconds":35}\n'
  await fs.writeFile(settings,custom)
  await direct(args)
  assert.equal(await fs.readFile(settings,'utf8'),custom)
 }
})
test('Folder hosting respects the data directory and skips remote connections',async t=>{
 const {args,root,file,config}=await fixture(t)
 const folder=p.join(root,'backend')
 const data=p.join(root,'custom')
 config.Backend={Source:'Folder',Folder:folder,UseRemote:true}
 await fs.writeFile(file,JSON.stringify(config))
 await direct(args)
 await assert.rejects(fs.stat(folder),{code:'ENOENT'})
 config.Backend.UseRemote=false
 await fs.writeFile(file,JSON.stringify(config))
 await direct(args)
 assert.equal(JSON.parse(await fs.readFile(p.join(folder,'data','settings.json'))).matchmakingGatherSeconds,0)
 config.Backend.DataFolder=data
 await fs.writeFile(file,JSON.stringify(config))
 await direct(args)
 assert.equal(JSON.parse(await fs.readFile(p.join(data,'settings.json'))).matchmakingGatherSeconds,0)
})
test('Linux seeds only a backend that KTB starts, before starting it',async t=>{
 const {args,root}=await fixture(t)
 const data=p.join(root,'data')
 await direct(args)
 await assert.rejects(fs.stat(data),{code:'ENOENT'})
 await fs.mkdir(p.join(root,'Core-Backend','src'),{recursive:true})
 await fs.writeFile(p.join(root,'Core-Backend','src','main.js'),'')
 let started=false
 args.ready=async()=>started
 args.exec=async(cmd,line)=>{
  if(line.includes('--unit=fortnite-ch1-backend')){
   assert.deepEqual(line.slice(-5),['--require',p.join(__dirname,'backend-requeue.cjs'),'src/main.js','--data',data])
   assert.deepEqual(JSON.parse(await fs.readFile(p.join(data,'settings.json'))),{matchmakingGatherSeconds:0})
   started=true
  }
  return {stdout:'inactive'}
 }
 await direct(args)
 assert.ok(started)
})
