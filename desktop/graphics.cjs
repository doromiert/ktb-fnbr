const fs=require('node:fs/promises')
const p=require('node:path')
const {randomUUID}=require('node:crypto')
const sizes={'1080p':1080,'1440p':1440,'4K':2160}
const modes={Native:'native',FSR:'fsr',NIS:'nis',Linear:'linear',Nearest:'nearest',SGSR:'sgsr'}
const scales={'Ultra Quality':85,'High Quality':75,Quality:67,Balanced:59,Performance:50}
function label(options,value){
 const key=Object.keys(options).find(k=>options[k]===value)
 if(!key)throw Error('Unsupported graphics setting')
 return key
}
function encode({size,upscale,quality,sharp}){
 const output=sizes[size],mode=modes[upscale],scale=mode==='native'?100:scales[quality]
 if(!Number.isInteger(output)||typeof mode!=='string'||!Number.isInteger(scale)||!Number.isInteger(sharp)||sharp<0||sharp>20)throw Error('Choose a supported resolution, upscaler, quality and sharpness.')
 return {output,mode,scale,sharp}
}
async function graphics(root,data){
 const file=p.join(root,'graphics.local.json')
 if(data){
  const next=encode(data)
  const tmp=file+'.'+randomUUID()
  try{
   await fs.writeFile(tmp,JSON.stringify(next),{flag:'wx',mode:0o600})
   await fs.rename(tmp,file)
  }finally{await fs.rm(tmp,{force:true})}
  return 'Saved for the next Gamescope launch'
 }
 const current=await fs.readFile(file,'utf8').then(JSON.parse,error=>{if(error.code!=='ENOENT')throw error;return {output:1080,mode:'native',scale:100,sharp:15}})
 return {size:label(sizes,current.output),upscale:label(modes,current.mode),quality:current.scale===100?'Quality':label(scales,current.scale),sharp:current.sharp}
}
module.exports={graphics,encode}
