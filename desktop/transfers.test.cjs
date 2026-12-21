const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {EventEmitter,once}=require('node:events')
const {PassThrough}=require('node:stream')
const {transfers,inspect}=require('./transfers.cjs')
const key='3724489'
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ktb-transfer-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 return root
}
test('IPC worker scopes cache clearing to a single desktop fixture',async t=>{
 const root=await fixture(t)
 const cache=path.join(root,'cache','desktop')
 await fs.mkdir(cache,{recursive:true})
 const partial=path.join(cache,key+'.7z')
 await fs.writeFile(partial,'resume')
 await fs.writeFile(path.join(root,'cache',key+'.7z'),'legacy')
 const events=new EventEmitter()
 const jobs=transfers(root,m=>events.emit('progress',m))
 assert((await inspect(root,{id:key})).partial)
 assert.throws(()=>jobs.action('delete','../../other'),/Unknown/)
 assert.throws(()=>jobs.action('other',key),/Unknown/)
 const done=once(events,'progress')
 jobs.action('clear',key)
 assert(jobs.busy())
 const [result]=await done
 assert.equal(result.error,null)
 assert(result.complete)
 assert.equal(result.partial,false)
 assert.equal(await fs.readFile(path.join(root,'cache',key+'.7z'),'utf8'),'legacy')
 assert(!jobs.busy())
})
test('Prevent simultaneous jobs, deliver progress and pause a fake worker',async t=>{
 const root=await fixture(t)
 const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stderr:new PassThrough()})
 let signal=null
 child.kill=s=>{signal=s}
 const events=new EventEmitter()
 const jobs=transfers(root,m=>events.emit('progress',m),(cmd,args)=>{
  assert.equal(args.at(-1),'64')
  return child
 })
 for(const value of [0,-1,'2',2.5,NaN,Infinity])assert.throws(()=>jobs.action('download',key,value),/whole number/)
 jobs.action('download',key,64)
 assert.throws(()=>jobs.action('download',key),/Finish/)
 assert.throws(()=>jobs.action('pause','3729133'),/No matching/)
 const ready=once(events,'progress')
 child.stdout.write('{"phase":"Downloading","bytes":24}\n')
 const [progress]=await ready
 assert.equal(progress.bytes,24)
 assert.equal(progress.key,key)
 jobs.action('pause',key)
 assert.equal(signal,'SIGTERM')
 const done=once(events,'progress')
 child.stdout.end('{"paused":true,"complete":true}\n')
 child.emit('close')
 assert((await done)[0].paused)
 assert(!jobs.busy())
})
