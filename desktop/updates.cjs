const path=require('node:path')
const repo='doromiert/ktb-fnbr'

// Only the standalone builder opts in. Extracted AppImages (including AUR
// repacks), source checkouts and the Nix staging tree stay package-managed.
function standalone(pkg,platform=process.platform,env=process.env,execPath=process.execPath){
 if(pkg.ktbDistribution!=='standalone'||env.KTB_MANAGED==='1'||env.FLATPAK_ID||env.SNAP)return false
 if(platform==='linux'){
  const managed=/^\/(?:usr|opt|app|nix|snap|var\/lib|run\/current-system)(?:\/|$)/
  return !!env.APPIMAGE&&path.posix.isAbsolute(env.APPIMAGE)&&
   ![env.APPIMAGE,execPath].some(file=>managed.test(path.posix.normalize(file)))
 }
 if(platform==='win32')return !!env.PORTABLE_EXECUTABLE_FILE&&!/[\\/](?:scoop|chocolatey|WinGet)[\\/]/i.test(env.PORTABLE_EXECUTABLE_FILE)
 return platform==='darwin'&&!/\/(?:Caskroom|Cellar|MacPorts)\//i.test(execPath)
}

// The first KTB release uses "beta-1" on GitHub and "0.1.0-beta.1" in Electron.
function version(tag){
 if(typeof tag!=='string')return null
 const v=tag.replace(/^beta-(\d+(?:\.\d+)?)$/,'0.1.0-beta.$1')
 const m=/^(?:desktop-)?v?(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta|rc)[.-]?(\d+)(?:\.(\d+))?)?$/.exec(v)
 if(!m)return null
 const parts=[+m[1],+m[2],+m[3],['alpha','beta','rc',undefined].indexOf(m[4]),+(m[5]||0),m[6]===undefined?-1:+m[6]]
 return parts.every(Number.isSafeInteger)?parts:null
}
function newer(a,b){
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]>b[i]
 return false
}
function latest(current,releases){
 let best=version(current),tag=null
 if(!best||!Array.isArray(releases))throw Error('Invalid release information')
 const stable=best[3]===3
 for(const release of releases){
  const next=version(release?.tag_name)
  if(!next||release.draft||(stable&&(release.prerelease||next[3]!==3)))continue
  if(newer(next,best)){best=next;tag=release.tag_name}
 }
 return tag
}
function updates(pkg,shell,request=fetch){
 let pending,available
 return async op=>{
  if(!pkg)return null
  if(op==='update-info')return pkg.version
  if(op==='open-release'){
   if(!available)throw Error('Check for updates first.')
   // Never accept a URL from a renderer, release description or API response.
   await shell.openExternal('https://github.com/'+repo+'/releases/tag/'+encodeURIComponent(available))
   return true
  }
  if(!pending)pending=(async()=>{
   try{
    const response=await request('https://api.github.com/repos/'+repo+'/releases?per_page=30',{
     signal:AbortSignal.timeout(6000),redirect:'error',
     headers:{Accept:'application/vnd.github+json','User-Agent':'KTB-Desktop/'+pkg.version}
    })
    if(!response.ok)throw Error('GitHub unavailable')
    available=latest(pkg.version,await response.json())
    return available
   }catch{throw Error('Couldn’t check GitHub for updates. Try again later.')}
  })().finally(()=>{pending=null})
  return pending
 }
}
module.exports={standalone,latest,updates}
