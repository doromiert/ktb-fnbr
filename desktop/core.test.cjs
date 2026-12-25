const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const Module=require('node:module')
test('Core preferences, log redaction and local-only operations in an isolated install',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ktb-fake-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 process.env.KTB_CORE=root
 process.env.KTB_HOME=root
 const file=path.join(root,'settings.json')
 const session={PlayerName:'tester',Password:'original',SelectedBuild:'Sample',Servers:{Instances:1,BattleRoyaleInstances:1,Enabled:true},Builds:[{Name:'Sample',Changelist:3807424,ClientDlls:['Client']}]}
 await fs.writeFile(file,JSON.stringify(session))
 await fs.mkdir(path.join(root,'Logs'))
 await fs.writeFile(path.join(root,'Logs','Launcher.log'),'Server 1: started (pid 42)\n-AUTH_PASSWORD=placeholder')
 let handler
 const load=Module._load
 const opened=[]
 const electron={app:{getPath:()=>root},ipcMain:{handle:(_,fn)=>handler=fn},shell:{openPath:async dir=>{opened.push(dir);return ''}}}
 try{
  Module._load=(key,...args)=>key==='electron'?electron:load(key,...args)
  require('./core.cjs')({webContents:{mainFrame:'app'}})
 }finally{Module._load=load}
 const call=(op,arg)=>handler({senderFrame:'app'},op,arg)
 const save=(kind,data)=>call('save',{kind,data})
 t.mock.method(require('./direct.cjs'),'direct',async({id,remix})=>({id,remix}))
 assert.deepEqual(await call('launch-remix','4019403'),{id:'4019403',remix:true})
 assert.deepEqual(await call('launch','4019403'),{id:'4019403',remix:false})
 assert.equal(await call('remix','4019403'),undefined)
 assert(!JSON.stringify(await call('config')).includes('original'))
 assert(!(await call('log','Launcher')).includes('placeholder'))
 assert.deepEqual(await call('sources'),['Launcher','Backend',...(process.platform==='win32'?['Last client exit']:[]),'Server 1'])
 await assert.rejects(handler({senderFrame:'admin'},'config'))
 assert.equal(await call('open-installs','../other'),true)
 assert((await fs.stat(path.join(root,'builds'))).isDirectory())
 const info=await call('transfer-info','4019403')
 assert.deepEqual(info,{source:'archive.org',cache:path.join(root,'cache','desktop'),install:path.join(root,'builds','CL-4019403')})
 await fs.mkdir(info.cache,{recursive:true})
 assert.equal(await call('open-cache'),true)
 assert((await call('reveal','../other')).error)
 assert((await call('transfer-info','../other')).error)
 assert.deepEqual(opened,[path.join(root,'builds'),info.cache])
 assert((await save('servers',{br:30,stw:1})).error)
 await save('servers',{br:2,stw:0,idle:true,hosting:true})
 await save('profile',{name:'tester2',password:''})
 const values={id:'3807424',Name:'Season 2',Path:'Z:'+root,Executable:'settings.json',ExtraServers:1,Gamescope:false,Proton:'Proton 11.0',ServerArguments:'server',ClientArguments:'client',UseHttpProxy:true}
 assert((await save('build',{...values,Executable:'../settings.json'})).error)
 assert.match(await save('build',values),/Saved/)
 const after=JSON.parse(await fs.readFile(file))
 assert.equal(after.SelectedBuild,'Season 2')
 assert.equal(after.Password,'original')
 assert.equal(after.PlayerName,'tester2')
 assert.deepEqual(after.Builds[0].ClientDlls,['Client'])
 assert.equal(after.Servers.BattleRoyaleInstances,2)
 assert.equal((await call('config')).profiles[values.id].Gamescope,false)
})
test('Stop is scoped to a live, matching KTB client and preserves guests',async t=>{
 const {session,stop}=require('./session.cjs')
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ktb-stop-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=path.join(root,'ktb-session.json')
 const status={id:'4019403',phase:'playing',token:'a'.repeat(32)}
 assert.equal(await session(root),null)
 await fs.writeFile(file,JSON.stringify(status))
 assert.deepEqual(await session(root),status)
 await fs.writeFile(file,JSON.stringify({...status,remix:true}))
 assert.deepEqual(await session(root),{...status,remix:true})
 await assert.rejects(stop(root,{...status,token:'b'.repeat(32)}))
 await assert.rejects(stop(root,{...status,id:'3807424'}))
 await stop(root,status)
 assert.equal(await fs.readFile(path.join(root,'ktb-stop-'+status.token),'utf8'),'')
 assert.equal((await session(root)).phase,'closing')
 await fs.writeFile(file,JSON.stringify({...status,phase:'guests'}))
 await assert.rejects(stop(root,status),/Other players/)
 await fs.utimes(file,1,1)
 assert.equal(await session(root),null)
})
test('Client exit uses the matching PID and keeps previous-session diagnostics free of account details',async()=>{
 const {clientExit}=require('./client-exit.cjs')
 const files={
  'Launcher.log':'KTB: preparing CL-4019403',
  'Launcher.previous.log':'KTB: preparing CL-4629139\nClient Secret: pid 24 exited with 0x00000000 after 00:01:00\nClient Secret: pid 42 exited with 0xC0000005 after 00:04:17',
  'Client_log_42.txt':'-AUTH_PASSWORD=secret\nException 0xC0000005 at FortniteClient-Win64-Shipping.exe+0x100 (thread 60)\n'
 }
 const summary=await clientExit('logs',async file=>files[path.basename(file)])
 assert.match(summary,/CL-4629139/)
 assert.match(summary,/42 exited with 0xC0000005 after 00:04:17/)
 assert.match(summary,/FortniteClient-Win64-Shipping.exe\+0x100/)
 assert.doesNotMatch(summary,/secret|password/i)
})
test('Closing stays visible until the previous game host releases the launcher',async t=>{
 const {monitor,stop}=require('./session.cjs')
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ktb-closing-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=path.join(root,'ktb-session.json')
 const prev={id:'4019403',phase:'playing',remix:true,token:'a'.repeat(32)}
 let active=true,checks=0
 const read=monitor(root,async()=>{checks++;return active})
 assert.equal(await read(),null)
 await fs.writeFile(file,JSON.stringify(prev))
 assert.deepEqual(await read(),prev)
 await stop(root,prev)
 assert.deepEqual(await read(),{...prev,phase:'closing'})
 await fs.writeFile(file,JSON.stringify({...prev,phase:'guests'}))
 assert.deepEqual(await read(),{...prev,phase:'guests'})
 assert.equal(checks,0)
 await fs.utimes(file,1,1)
 assert.deepEqual(await read(),{...prev,phase:'closing'})
 await fs.unlink(file)
 assert.equal((await read()).phase,'closing')
 active=false
 assert.equal(await read(),null)
 active=true
 assert.equal(await read(),null)
 const next={...prev,token:'b'.repeat(32)}
 await fs.writeFile(file,JSON.stringify(next))
 assert.deepEqual(await read(),next)
 await assert.rejects(stop(root,prev),/already ended/)
})
