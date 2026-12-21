const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const {direct,linuxArgs}=require('./direct.cjs')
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
 assert(line.includes('--setenv=KTB_OUTPUT=2160'))
 assert(!JSON.stringify(calls).includes('fixture_secret'))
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
