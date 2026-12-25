// Optional interoperability test. Only use --scan on this temporary library.
// The files are version markers, there is no executable game or match here.
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const {createReadStream}=require('node:fs')
const p=require('node:path')
const {installRadarnite,radarRelease}=require('../chapter-install.cjs')
const {radarnite,client,runtime,releases,linkRadarBuild}=require('../runtimes.cjs')

const builds=[...releases.values()].filter(b=>runtime(b.id)==='radarnite')
async function prepare(zip,folder){
 const root=p.resolve(folder)
 await fs.mkdir(root,{mode:0o700})
 const request=async url=>{
  assert.equal(url,radarRelease.url)
  return {ok:true,body:createReadStream(zip)}
 }
 await installRadarnite(root,builds[0].id,()=>{},new AbortController().signal,{request,tool:process.env.KTB_TEST_7ZIP})
 const radar=await radarnite(root)
 assert.ok(radar?.managed)
 for(const b of builds){
  const dir=p.join(root,'builds','Test folder '+b.id)
  await fs.mkdir(p.join(dir,'Engine'),{recursive:true})
  const file=p.join(dir,...client)
  await fs.mkdir(p.dirname(file),{recursive:true})
  await fs.writeFile(file,'++Fortnite+Release-'+b.v+'-CL-'+b.id+'\0',{flag:'wx'})
  await linkRadarBuild(radar,dir,b)
 }
 console.log('Prepared '+builds.length+' scanner fixtures in '+root)
}
async function verify(log){
 const pending=new Map(builds.map(b=>[b.id,b]))
 const rows=(await fs.readFile(log,'utf8')).split(/\r?\n/).filter(s=>s.startsWith('build '))
 let experimental=0
 for(const row of rows){
  const m=row.match(/^build CL-(\d+) \| ([\d.]+) \| CL (\d+) \| dir .+ \| lobby Yes \| match (Yes|Experimental)$/)
  assert.ok(m,'Unexpected scan result: '+row)
  const [,id,version,detected,status]=m,b=pending.get(id)
  assert.ok(b,'Unknown or duplicate build '+id)
  assert.equal(detected,id)
  assert.equal(version,b.v)
  assert.equal(status,b.s>=16?'Experimental':'Yes')
  if(status==='Experimental')experimental++
  pending.delete(id)
 }
 assert.deepEqual([...pending.keys()],[])
 console.log('Matched '+rows.length+' changelists. Scanner reported '+(rows.length-experimental)+' supported and '+experimental+' experimental.')
}
const [action,input,folder]=process.argv.slice(2)
if(action==='prepare'&&input&&folder)prepare(input,folder).catch(fail)
else if(action==='verify'&&input&&!folder)verify(input).catch(fail)
else fail('Usage: check-radarnite.cjs prepare ZIP NEW_DIRECTORY | verify SCAN_LOG')
function fail(error){console.error(error);process.exitCode=1}
