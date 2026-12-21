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
 const electron={app:{getPath:()=>root},ipcMain:{handle:(_,fn)=>handler=fn}}
 try{
  Module._load=(key,...args)=>key==='electron'?electron:load(key,...args)
  require('./core.cjs')({webContents:{mainFrame:'app'}})
 }finally{Module._load=load}
 const call=(op,arg)=>handler({senderFrame:'app'},op,arg)
 const save=(kind,data)=>call('save',{kind,data})
 assert(!JSON.stringify(await call('config')).includes('original'))
 assert(!(await call('log','Launcher')).includes('placeholder'))
 assert.deepEqual(await call('sources'),['Launcher','Backend','Server 1'])
 await assert.rejects(handler({senderFrame:'admin'},'config'))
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
 await assert.rejects(stop(root,{...status,token:'b'.repeat(32)}))
 await assert.rejects(stop(root,{...status,id:'3807424'}))
 await stop(root,status)
 assert.equal(await fs.readFile(path.join(root,'ktb-stop-'+status.token),'utf8'),'')
 await fs.writeFile(file,JSON.stringify({...status,phase:'guests'}))
 await assert.rejects(stop(root,status),/Other players/)
 await fs.utimes(file,1,1)
 assert.equal(await session(root),null)
})
