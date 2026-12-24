const {app,BrowserWindow,ipcMain,screen}=require('electron')
const path=require('node:path')
const fs=require('node:fs/promises')
app.setName('Kiedyś To Było')
if(process.platform==="linux"){app.setDesktopName("ktb.desktop");app.commandLine.appendSwitch("class","ktb")}
const {execFile}=require('node:child_process')
ipcMain.handle('layout',async()=>{
 if(process.platform==='win32')return ':minimize,maximize,close'
 if(process.platform!=='linux')return ':'
 const fallback=process.env.XDG_CURRENT_DESKTOP?.includes('GNOME')?':close':':minimize,maximize,close'
 if(!process.env.XDG_CURRENT_DESKTOP?.includes('GNOME'))return fallback
 return new Promise(resolve=>execFile('gsettings',['get','org.gnome.desktop.wm.preferences','button-layout'],{timeout:1000},(err,out)=>{
  const layout=out?.trim().replaceAll("'",'')
  resolve(!err&&/^[a-z,]*:[a-z,]*$/.test(layout)?layout:fallback)
 }))
})
async function protonPaths(){
 if(process.platform!=='linux')return null
 const found=new Map()
 const home=app.getPath('home')
 const roots=[process.env.STEAM_COMPAT_CLIENT_INSTALL_PATH,...['.private/Packages/Steam','.steam/steam','.local/share/Steam','.var/app/com.valvesoftware.Steam/data/Steam'].map(d=>path.join(home,d))].filter(Boolean)
 await Promise.all(roots.flatMap(root=>['steamapps/common','compatibilitytools.d'].map(async dir=>{
  const base=path.join(root,dir)
  for(const name of await fs.readdir(base).catch(()=>[])){
   if(await fs.stat(path.join(base,name,'proton')).then(s=>s.isFile(),()=>false))found.set(name,{root,proton:path.join(base,name,'proton')})
  }
 })))
 return found
}
ipcMain.handle('protons',async()=>{
 const found=await protonPaths()
 return found?[...found.keys()].sort():null
})
async function diskSize(dir){
 let bytes=0
 for(const entry of await fs.readdir(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name)
  if(entry.isDirectory())bytes+=await diskSize(file)
  else if(entry.isFile())bytes+=(await fs.stat(file)).size
 }
 return bytes
}
ipcMain.handle('bytes',async(_,id)=>{
 if(!require('../catalog.json').some(b=>b.id===id))return null
 const base=process.env.KTB_HOME||path.join(app.getPath('home'),'Games','Fortnite-S1')
 return diskSize(path.join(base,'builds','CL-'+id)).catch(()=>null)
})
let win
app.whenReady().then(()=>{
 const display=screen.getPrimaryDisplay()
 const {width:w,height:h,x,y}=display.workArea
 const width=Math.max(760,Math.floor(Math.min(w*.88,h*1.48))),height=Math.max(490,Math.floor(width*9/16))
 win=new BrowserWindow({title:'Kiedyś To Było',width,height,x:x+Math.floor((w-width)/2),y:y+Math.floor((h-height)/2),
  minWidth:760,minHeight:490,frame:process.platform==='darwin',autoHideMenuBar:true,resizable:true,fullscreenable:true,fullscreen:process.argv.includes('--fullscreen'),backgroundColor:'#213d80',
  webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false}})
 if(process.platform==='win32'){
  const syncMaximized=()=>win.webContents.send('window-maximized',win.isMaximized())
  win.on('maximize',syncMaximized)
  win.on('unmaximize',syncMaximized)
  win.webContents.on('did-finish-load',syncMaximized)
 }
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 ipcMain.on('window-action',(e,action)=>{
  if(e.sender!==win.webContents)return
  if(action==='close')win.close()
  if(action==='min')win.minimize()
  if(action==='full')win.setFullScreen(!win.isFullScreen())
  if(action==='maximize')win.isMaximized()?win.unmaximize():win.maximize()
 })
 const base=process.env.KTB_HOME||path.join(app.getPath('home'),'Games','Fortnite-S1')
 const installer=require('./transfers.cjs')
 const transfers=installer.attach(win,base)
 ipcMain.handle('library',async()=>{
  const builds=require('../catalog.json').map(({s,id,v,size})=>({s,id,v,size}))
  return Promise.all(builds.map(async b=>Object.assign(b,await installer.inspect(base,b))))
 })
 require('./core.cjs')(win,protonPaths,transfers)
 win.loadFile(path.join(__dirname,'index.html'))
})
app.on('window-all-closed',()=>app.quit())
