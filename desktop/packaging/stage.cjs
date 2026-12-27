const fs = require('node:fs')
const path = require('node:path')
const icon = require('./icon.cjs')

const runtime = ['catalog.json','download-sources.json','launch-in-steam','manager.py','graphics.py','parallel.py']
const desktop = ['art.json','index.html','install.py','start-linux',
  'assets/Anton.ttf','assets/Anton-OFL.txt','assets/SourceSans.ttf','assets/SourceSans-OFL.txt','assets/mesh.svg']
const source = path.resolve(__dirname, '../..')
const target = path.join(source,'desktop/dist')
function stage(root, destination, platform, hostDir) {
  if (!['linux','win32','darwin'].includes(platform)) throw new Error('Unsupported packaging platform')
  const app = path.join(destination,'app')
  const ui = path.join(root,'desktop')
  const pkg = JSON.parse(fs.readFileSync(path.join(ui,'package.json'),'utf8'))
  delete pkg.scripts
  pkg.main = 'desktop/main.cjs'
  function copy(file, output=file, base=root) {
    const from = path.join(base,file)
    if (!fs.lstatSync(from).isFile() || fs.realpathSync(from)!==path.join(fs.realpathSync(base),file)) {
      throw new Error('Expected a regular file inside the source tree: '+file)
    }
    const to = path.join(app, output)
    fs.mkdirSync(path.dirname(to), {recursive:true})
    fs.copyFileSync(from,to)
    fs.chmodSync(to,['desktop/start-linux','launch-in-steam','desktop/local/host/KtbHost.exe'].includes(output)?0o755:0o644)
  }
  fs.mkdirSync(app,{recursive:true})
  fs.writeFileSync(path.join(app,'package.json'), JSON.stringify(pkg,null,2)+'\n')
  for (const file of runtime) copy(file)
  for (const file of [...desktop,...fs.readdirSync(ui).filter(f=>
    /^[\w-]+\.(?:cjs|js|css)$/.test(f) && f!=='smoke.cjs')]) copy('desktop/'+file)
  // The Nix source archive is staged twice. Replace the existing caption
  // on either pass so a packaged build always agrees with its manifest.
  const index = path.join(app,'desktop/index.html')
  const html = fs.readFileSync(index,'utf8')
  const footer = /<span class="preview">[^<]*<\/span>/
  if (!footer.test(html)) throw new Error('Missing KTB version footer')
  if (typeof pkg.version!=='string' || !/^[\dA-Za-z.+-]+$/.test(pkg.version)) throw new Error('Invalid KTB version')
  const label = pkg.version.replace(/^\d+\.\d+\.\d+-(alpha|beta|rc)[.-](\d+(?:\.\d+)*)$/,
    (_, channel, number) => channel.toUpperCase()+' '+number)
  fs.writeFileSync(index,html.replace(footer,'<span class="preview">KTB '+label+'</span>'))
  if (platform !== 'darwin') {
    const base=hostDir || path.join(ui,'local/host')
    if (hostDir || fs.existsSync(path.join(base,'KtbHost.exe'))) {
      const files=['KtbHost.exe','LICENSE']
      if (fs.existsSync(path.join(base,'KtbRemix.dll'))) files.push('KtbRemix.dll','KtbRemix.NOTICES.txt')
      for (const file of files) copy(file,'desktop/local/host/'+file,base)
      if (platform==='win32' && fs.existsSync(path.join(base,'bots'))) {
        for (const file of ['Core.dll','LICENSE','MinHook.txt','Memcury.txt'])
          copy('bots/'+file,'desktop/local/host/bots/'+file,base)
      } else if (platform==='win32' && process.env.KTB_REQUIRE_BOTS==='1') {
        throw new Error('Missing KTB server. Run desktop/build-bots.ps1 first.')
      }
    } else if (process.env.KTB_REQUIRE_HOST==='1') {
      throw new Error('Missing KtbHost.exe. Run bash desktop/build-host.sh first.')
    }
  }
  fs.mkdirSync(path.join(destination,'resources'),{recursive:true})
  fs.writeFileSync(path.join(destination,'resources/icon.png'),icon())
  if (platform==='linux') fs.writeFileSync(path.join(destination,'resources/ktb.svg'),icon.svg())
}
if (require.main===module) {
  // Always start empty, even when building multiple platforms in one worktree.
  if (fs.existsSync(target) && !fs.lstatSync(target).isDirectory()) throw new Error('Invalid dist directory')
  for (const dir of ['app','resources']) fs.rmSync(path.join(target,dir),{recursive:true,force:true})
  stage(source,target,process.argv[2]||process.platform,process.argv[3])
}
module.exports = { stage, source }
