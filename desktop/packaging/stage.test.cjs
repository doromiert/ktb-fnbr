const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { stage, source } = require('./stage.cjs')

function fixture(t) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ktb-stage-'))
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
  const root=path.join(temp,'src/app')
  stage(source,path.join(temp,'src'),'darwin')
  fs.copyFileSync(path.join(source,'desktop/package.json'),path.join(root,'desktop/package.json'))
  const host=path.join(root,'desktop/local/host')
  fs.mkdirSync(host,{recursive:true})
  for (const file of ['KtbHost.exe','LICENSE','private.json','Core.dll']) fs.writeFileSync(path.join(host,file),file)
  for (const file of ['desktop/local/athena.jpg','desktop/local/eliminations.html','desktop/local/1.jpg',
    'desktop/local/Burbank.ttf','desktop/launcher.test.cjs','desktop/smoke.cjs','desktop/other.exe',
    'settings.json','graphics.local.json']) fs.writeFileSync(path.join(root,file),'private fixture')
  return {temp,root,host}
}

test('Package ships a real launcher directory without saved data or game assets',t=>{
  const {temp,root} = fixture(t)
  for (const platform of ['linux','win32','darwin']) {
    const dest=path.join(temp,platform)
    stage(root,dest,platform)
    const app=path.join(dest,'app')
    const manifest=JSON.parse(fs.readFileSync(path.join(app,'package.json'),'utf8'))
    assert.equal(manifest.main,'desktop/main.cjs')
    const beta=manifest.version.split('-beta.')[1]
    if(beta)assert.ok(fs.readFileSync(path.join(app,'desktop/index.html'),'utf8').includes('>KTB BETA '+beta+'<'))
    assert.ok(fs.existsSync(path.join(app,manifest.main)))
    const files=fs.readdirSync(app,{recursive:true}).map(f=>f.replaceAll('\\','/'))
    for (const f of ['catalog.json','download-sources.json','launch-in-steam','manager.py','graphics.py','parallel.py',
      'desktop/install.py','desktop/preload.cjs','desktop/art.json','desktop/assets/Anton-OFL.txt','desktop/index.html',
      'desktop/chapters.js','desktop/runtimes.cjs','desktop/linked-launcher.cjs','desktop/chapter-install.cjs',
      'desktop/buildpatch.cjs','desktop/buildpatch-install.cjs','desktop/buildpatch-cli.cjs',
      'desktop/download-sources.cjs','desktop/download-queue.cjs','desktop/downloads.js','desktop/downloads.css',
      'desktop/malware.cjs']) {
      assert.ok(files.includes(f),f)
    }
    const scripts=fs.readdirSync(path.join(source,'desktop')).filter(f=>f.endsWith('.cjs')&&!f.endsWith('.test.cjs')&&f!=='smoke.cjs')
    for (const f of scripts) assert.ok(files.includes('desktop/'+f),f)
    if(process.platform!=='win32') fs.accessSync(path.join(app,'desktop/start-linux'),fs.constants.X_OK)
    const local=files.filter(f=>f.startsWith('desktop/local/')).sort()
    assert.deepEqual(local,platform==='darwin'?[]:['desktop/local/host','desktop/local/host/KtbHost.exe','desktop/local/host/LICENSE'])
    assert.ok(!files.some(f=>/(?:^|\/)(?:settings\.json|graphics\.local\.json|smoke\.cjs|other\.exe|.*\.test\.cjs)$/.test(f)))
    assert.equal(fs.readFileSync(path.join(dest,'resources/icon.png')).subarray(1,4).toString(),'PNG')
  }
})

test('An optional Remix client travels with the Windows and Linux host only',t=>{
  const {temp,root,host}=fixture(t)
  const dll=path.join(host,'KtbRemix.dll')
  fs.writeFileSync(dll,'bundled client')
  assert.throws(()=>stage(root,path.join(temp,'missing-notices'),'linux'),/KtbRemix\.NOTICES\.txt/)
  fs.writeFileSync(path.join(host,'KtbRemix.NOTICES.txt'),'upstream notices')
  for(const platform of ['linux','win32','darwin']){
    const dest=path.join(temp,platform)
    stage(root,dest,platform,host)
    const dir=path.join(dest,'app/desktop/local/host')
    if(platform==='darwin')assert.equal(fs.existsSync(dir),false)
    else {
      assert.deepEqual(fs.readdirSync(dir).sort(),['KtbHost.exe','KtbRemix.NOTICES.txt','KtbRemix.dll','LICENSE'])
      assert.equal(fs.readFileSync(path.join(dir,'KtbRemix.dll'),'utf8'),'bundled client')
      assert.equal(fs.readFileSync(path.join(dir,'KtbRemix.NOTICES.txt'),'utf8'),'upstream notices')
    }
  }
  if(process.platform==='win32')return
  fs.unlinkSync(dll)
  fs.symlinkSync(path.join(root,'settings.json'),dll)
  assert.throws(()=>stage(root,path.join(temp,'private'),'linux'),/regular file/)
})

test('Refuse an incomplete host or a symlink to a private file',t=>{
  const {temp,root,host}=fixture(t)
  fs.unlinkSync(path.join(host,'LICENSE'))
  assert.throws(()=>stage(root,path.join(temp,'missing'),'linux'),/LICENSE/)
  if(process.platform==='win32') return
  fs.symlinkSync(path.join(root,'settings.json'),path.join(host,'LICENSE'))
  assert.throws(()=>stage(root,path.join(temp,'symlink'),'linux'),/regular file/)
})

test('KTB keeps the same transparent dock margins at small and large sizes',()=>{
  const icon=require('./icon.cjs')
  const {inflateSync}=require('node:zlib')
  for(const size of [32,64,128,512]){
    const png=icon(size)
    const start=png.indexOf('IDAT')
    const rows=inflateSync(png.subarray(start+4,start+4+png.readUInt32BE(start-4)))
    const alpha=(x,y)=>rows[y*(size*4+1)+4*x+4]
    const axis=Array.from({length:size},(_,i)=>i)
    const pad=size*12/128
    for(const i of axis){
      const expected=i<pad || i>=size-pad ? 0 : 255
      assert.equal(alpha(i,size/2),expected)
      assert.equal(alpha(size/2,i),expected)
    }
  }
  assert.match(icon.svg(),/translate\(12 12\)/)
})

test('Only Windows includes the patched server and licenses from the dedicated bots directory',t=>{
 const {root,host,temp}=fixture(t)
 const bots=path.join(host,'bots')
 fs.mkdirSync(bots)
 const files=['Core.dll','LICENSE','Memcury.txt','MinHook.txt']
 for(const name of [...files,'private.log'])fs.writeFileSync(path.join(bots,name),'fixture')
 for(const platform of ['linux','win32']){
  const dest=path.join(temp,platform)
  stage(root,dest,platform)
  const dir=path.join(dest,'app/desktop/local/host/bots')
  if(platform==='win32')assert.deepEqual(fs.readdirSync(dir).sort(),files)
  else assert(!fs.existsSync(dir))
 }
})
