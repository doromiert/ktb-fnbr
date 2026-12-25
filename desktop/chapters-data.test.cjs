const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {ktbChapters,ktbLocalBuilds}=require('./chapters.js')
const catalog=require('../catalog.json')

test('The archive name for CL-3847564 does not determine the patch label',()=>{
 // https://github.com/polynite/fn-releases#season-2
 assert.equal(catalog.find(b=>b.id==='3841827').v,'2.2.0')
 const patch=catalog.find(b=>b.id==='3847564')
 assert.equal(patch.v,'2.3.0')
 assert.equal(new URL(patch.url).pathname.split('/').pop(),'2.2.0-Cert-CL-3847564.7z')
})

test('Chapter and season IDs stay distinct across mini seasons and the Infinite era',()=>{
 const seasons=ktbChapters.flatMap(c=>c.seasons)
 assert.deepEqual(ktbChapters.map(c=>c.number),[1,2,3,4,5,6,7,8])
 assert.deepEqual(ktbChapters.map(c=>c.seasons.length),[10,8,4,5,5,6,5,1])
 assert.deepEqual(seasons.map(b=>b.s),Array.from({length:44},(_,i)=>i+1))
 assert.equal(seasons[9].label,'Season X')
 assert.equal(seasons[10].label,'Season 1')
 assert.equal(seasons[26].label,'Season OG')
 assert.equal(seasons[31].title,'Chapter 2 Remix')
 assert.equal(seasons[34].title,'Galactic Battle')
 assert.equal(seasons[35].label,'Season 3')
 assert.equal(seasons[37].title,'The Simpsons')
 assert.equal(seasons[42].title,'Treasure Hunters')
 assert.equal(ktbChapters.at(-1).label,'Fortnite Infinite')
 for(const chapter of ktbChapters){
  assert.equal(new Set(chapter.seasons.map(s=>s.label)).size,chapter.seasons.length)
 }
 for(const season of seasons.slice(10)){
  assert.ok(season.title)
  assert.match(season.gradient,/linear-gradient\(/)
  assert.doesNotMatch(season.gradient,/url\(|[;'"<>]/i)
 }
})

test('Verified downloads and local imports have distinct changelists and explicit runtime limits',()=>{
 const downloads=catalog.filter(b=>b.s>10)
 const all=[...catalog,...ktbLocalBuilds]
 assert.equal(downloads.length,166)
 assert.equal(ktbLocalBuilds.length,170)
 assert.equal(new Set(all.map(b=>b.id)).size,all.length)
 const seasons=new Set(ktbChapters.flatMap(c=>c.seasons.map(b=>b.s)))
 assert.deepEqual(new Set(all.map(b=>b.s)),seasons)
 for(const b of [...downloads,...ktbLocalBuilds]){
  assert.match(b.id,/^\d+$/)
  assert.match(b.v,/^\d+\.\d{2}$/)
  assert.equal(Number(b.v.split('.')[0]),b.s)
  if(b.localOnly){
   assert.ok(!('url' in b)&&!('size' in b)&&!('sha1' in b))
  }else{
   assert.match(b.url,/^https:\/\/archive\.org\/download\/.+\.(7z|zip)$/i)
   assert.match(b.sha1,/^[a-f0-9]{40}$/)
   assert.ok(Number.isSafeInteger(b.size)&&b.size>0)
   assert.ok(Number.isSafeInteger(b.expanded)&&b.expanded>0)
  }
 }
 const ids=v=>downloads.filter(b=>b.v===v&&b.runtime==='core').map(b=>b.id)
 assert.deepEqual(ids('11.00'),['9562734','9603448'])
 assert.deepEqual(ids('12.20'),[])
 assert.deepEqual(ids('12.30'),['12493283','12624643'])
 assert.deepEqual(ids('12.41'),['12905909'])
 assert.deepEqual(ids('12.50'),['13137020'])
 assert.deepEqual(ids('13.40'),['14113327'])
 assert.deepEqual(ids('14.00'),['14211474'])
 assert.deepEqual(ids('14.10'),[])
 assert.equal(downloads.filter(b=>b.runtime==='core').length,26)
 assert.equal(downloads.filter(b=>b.runtime==='radarnite').length,42)
})

test('Classic renderer script and CommonJS host see the same chapter and import data',()=>{
 const scope=vm.createContext({})
 vm.runInContext(fs.readFileSync(require.resolve('./chapters.js'),'utf8'),scope)
 const value=vm.runInContext('JSON.stringify({ktbChapters,ktbLocalBuilds})',scope)
 assert.deepEqual(JSON.parse(value),{ktbChapters,ktbLocalBuilds})
})
