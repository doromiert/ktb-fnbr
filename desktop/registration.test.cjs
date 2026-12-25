const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const p=require('node:path')
const {registerInstalled,updateSettings}=require('./registration.cjs')
const {transfers}=require('./transfers.cjs')
const {EventEmitter}=require('node:events')
const {PassThrough}=require('node:stream')

const id='3724489'
async function setup(t,key=id){
 const root=await fs.mkdtemp(p.join(os.tmpdir(),'ktb-reg-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=p.join(root,'settings.json')
 const base={Password:'private',SelectedBuild:'My existing build',Servers:{Instances:3},Builds:[{Name:'My existing build',Changelist:3807424,ExtraServers:2}]}
 const folder=p.join(root,'builds','CL-'+key)
 const exe=p.join(folder,'FortniteGame','Binaries','Win64','FortniteClient-Win64-Shipping.exe')
 await fs.mkdir(p.dirname(exe),{recursive:true})
 await fs.writeFile(exe,'fixture')
 await fs.writeFile(p.join(folder,'.chapter1-managed'),key)
 await fs.writeFile(file,JSON.stringify(base))
 return {root,file,base,folder,exe,read:async()=>JSON.parse(await fs.readFile(file,'utf8'))}
}
test('Season zero registers the pre-1.8 client in Core without changing the selected build',async t=>{
 const key='3700114'
 const {root,file,base,read}=await setup(t,key)
 await registerInstalled(root,file,key)
 const s=await read()
 assert.equal(s.SelectedBuild,base.SelectedBuild)
 assert.equal(s.Builds.at(-1).Changelist,Number(key))
 assert.equal(s.Builds.at(-1).Name,'Fortnite 1.7.2 (CL-3700114)')
})
test('Register exactly once and keep the player, selected build and custom settings',async t=>{
 const {root,file,base,read}=await setup(t)
 const c=p.join(root,'compat','pfx','drive_c')
 await fs.mkdir(c,{recursive:true})
 await fs.symlink(p.join(root,'builds'),p.join(c,'Chapter1'))
 await Promise.all([registerInstalled(root,file,id),registerInstalled(root,file,id)])
 const s=await read()
 assert.deepEqual({...s,Builds:s.Builds.slice(0,1)},base)
 assert.equal(s.Builds.length,2)
 const b=s.Builds[1]
 assert.equal(b.Changelist,Number(id))
 assert.equal(b.Path,'C:\\Chapter1\\CL-'+id)
 assert.deepEqual(b.ClientDlls,['Redirect','Client'])
 assert.deepEqual(b.ServerDlls,['Redirect','Server'])
 assert.match(b.ClientArguments,/-enablehighdpi/)
 assert.match(b.ServerArguments,/-nullrhi/)
 b.Name='Manual build name';b.ClientArguments='-custom';b.ExtraServers=7
 await fs.writeFile(file,JSON.stringify(s))
 await registerInstalled(root,file,id)
 assert.deepEqual(await read(),s)
})
test('Keep existing metadata and reject redirected or mismatched installations',async t=>{
 const {root,file,base,folder,exe,read}=await setup(t)
 base.Builds.push({Name:'other',Changelist:+id,Path:'Z:\\some-other-location'})
 await fs.writeFile(file,JSON.stringify(base))
 await assert.rejects(registerInstalled(root,file,id),/another folder/)
 await fs.writeFile(p.join(folder,'.chapter1-managed'),'different')
 await assert.rejects(registerInstalled(root,file,id),/verify/)
 await fs.writeFile(p.join(folder,'.chapter1-managed'),id)
 await fs.unlink(exe)
 await fs.symlink(file,exe)
 await assert.rejects(registerInstalled(root,file,id),/linked/)
 assert.deepEqual(await read(),base)
})
test('Abort stale writes and retry append-only edits against the latest Core settings',async t=>{
 const {file,base,read}=await setup(t)
 const concurrent={...base,PlayerName:'changed externally'}
 await assert.rejects(updateSettings(file,async s=>{
  s.SelectedBuild='stale'
  await fs.writeFile(file,JSON.stringify(concurrent))
 }),/changed during/)
 assert.deepEqual(await read(),concurrent)
 let attempts=0
 await updateSettings(file,async s=>{
  s.Builds.push({Name:'New'})
  if(++attempts===1)await fs.writeFile(file,JSON.stringify({...concurrent,PlayerName:'second edit'}))
 },{retries:2})
 assert.equal(attempts,2)
 const result=await read()
 assert.equal(result.PlayerName,'second edit')
 assert.equal(result.Builds.length,2)
})
test('Transfer only reports completion after registration and preserves the installation on failure',async t=>{
 const {root,file,read,exe}=await setup(t)
 async function simulate(){
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough()})
  const events=[]
  const result=await new Promise(resolve=>{
   const jobs=transfers(root,event=>{
    events.push(event)
    if(event.finished)resolve(event)
   },()=>child,key=>registerInstalled(root,file,key))
   jobs.action('download',id)
   child.stdout.end('{"complete":true,"installed":true}\n')
   child.emit('close',0)
  })
  assert.equal(events.at(-2).phase,'Registering in Core')
  assert(result.installed&&result.managed)
  assert.equal(result.error,null)
  return result
 }
 assert.equal((await simulate()).registrationError,null)
 assert.equal((await read()).Builds.length,2)
 await fs.writeFile(file,'invalid')
 assert.match((await simulate()).registrationError,/could not be read/)
 assert.equal(await fs.readFile(file,'utf8'),'invalid')
 assert.equal(await fs.readFile(exe,'utf8'),'fixture')
})
