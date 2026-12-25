const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('ktb',{platform:process.platform,
 transfer:(op,id,connections,choice,fastest)=>ipcRenderer.invoke('transfer',op,id,connections,choice,fastest),
 testSources:id=>ipcRenderer.invoke('test-download-sources',id),
 onTransfer:fn=>{ipcRenderer.on('transfer-progress',(_,message)=>fn(message))},core:(op,arg)=>ipcRenderer.invoke('core',op,arg),window:a=>ipcRenderer.send('window-action',a),
 onRuntime:fn=>{ipcRenderer.on('chapter-progress',(_,message)=>fn(message))},
 onMaximized:fn=>{ipcRenderer.on('window-maximized',(_,maximized)=>fn(maximized))},
 protons:()=>ipcRenderer.invoke('protons'),bytes:id=>ipcRenderer.invoke('bytes',id),layout:()=>ipcRenderer.invoke('layout'),library:()=>ipcRenderer.invoke('library')})
