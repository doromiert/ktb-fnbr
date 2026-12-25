const fields={forcePlayerAIs:null,count:[0,300],level:[1,10],botFightChance:[0,100],startingHealth:[1,100],startingShield:[0,100],fillPlayerTeams:null,eliminationsCountForQuests:null}
function select(data){
 const result={}
 for(const [key,range] of Object.entries(fields)){
  const value=data?.[key]
  if(range ? !Number.isInteger(value)||value<range[0]||value>range[1] : typeof value!=='boolean')throw Error('Invalid bot setting '+key)
  result[key]=value
 }
 return result
}
// The stock backend accepts up to 100. KTB's local server reads the
// optional higher total when a player enters warmup, before bots spawn.
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
async function localLimit(file){
 if(!file)return 100
 try{
  const value=await fs.readFile(file,'utf8')
  return /^(10[1-9]|1[1-9][0-9]|2[0-9]{2}|300)$/.test(value)?Number(value):100
 }catch(e){if(e.code==='ENOENT')return 100;throw e}
}
async function match(data,request=fetch,directory,port=5595){
 const url='http://127.0.0.1:'+port+'/admin/api/settings'
 const file=directory&&path.join(directory,'KtbMatchSize.txt')
 const call=async payload=>{
  const response=await request(url,{redirect:'error',signal:AbortSignal.timeout(6000),
   ...(payload?{method:'POST',headers:{'content-type':'application/json',origin:new URL(url).origin},body:JSON.stringify({bots:payload})}:{})})
  if(!response.ok)throw Error('Local Core refused bot settings ('+response.status+').')
  if(!payload)return select((await response.json()).bots)
 }
 const read=async()=>{
  const bots=await call()
  if(bots.count===100)bots.count=await localLimit(file)
  return bots
 }
 if(!data)return read()
 const original=select(data.original),updated=select(data.updated)
 const live=await read()
 const changed={}
 for(const key of Object.keys(fields)){
  if(original[key]===updated[key])continue
  if(live[key]!==original[key]&&live[key]!==updated[key])throw Error('Bot settings changed in Admin. Reload before saving.')
  changed[key]=updated[key]
 }
 if(!Object.keys(changed).length)return live
 const resize=Object.hasOwn(changed,'count')
 const oversized=resize&&changed.count>100
 const payload={...changed}
 let tmp
 try{
  if(oversized){
   if(!file)throw Error('Large matches require the local KTB server.')
   await fs.access(path.join(directory,'Core.dll')).catch(()=>{throw Error('Install the KTB server in PrivateBots first.')})
   tmp=file+'.'+randomUUID()
   await fs.writeFile(tmp,String(changed.count),{flag:'wx',mode:0o600})
   payload.count=100
  }
  await call(payload)
  const saved=await call()
  if(Object.keys(payload).some(k=>saved[k]!==payload[k]))throw Error('Core did not confirm the changes. Reload bot settings.')
  if(tmp)await fs.rename(tmp,file)
  else if(resize&&file)await fs.rm(file,{force:true})
 }finally{if(tmp)await fs.rm(tmp,{force:true})}
 const confirmed=await read()
 if(Object.keys(changed).some(k=>confirmed[k]!==changed[k]))throw Error('Core did not confirm the changes. Reload bot settings.')
 return confirmed
}
module.exports={match}
