const fs=require('node:fs/promises')
const p=require('node:path')

// KtbHost publishes a new heartbeat once a second in the Core profile.
// Re-opening the launcher can reconnect without relying on process names.
async function session(local){
 const file=p.join(local,'ktb-session.json')
 try{
  const f=await fs.open(file,'r')
  try{
   const stat=await f.stat()
   if(Math.abs(Date.now()-stat.mtimeMs)>8000||stat.size>512)return null
   const {id,token,phase}=JSON.parse(await f.readFile('utf8'))
   if(typeof id!=='string'||!/^\d+$/.test(id)||typeof token!=='string'||!/^([a-f0-9]{32})$/.test(token)||
      !['hosting','starting','playing','guests'].includes(phase))return null
   return {id,token,phase}
  }finally{await f.close()}
 }catch(e){if(e.code==='ENOENT'||e instanceof SyntaxError)return null;throw e}
}
async function stop(local,arg){
 const live=await session(local)
 if(!live||live.token!==arg?.token||live.id!==arg?.id)throw Error('This game has already ended.')
 if(live.phase==='guests')throw Error('Other players are still connected.')
 await fs.writeFile(p.join(local,'ktb-stop-'+live.token),'',{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
 return 'Stopping Fortnite…'
}
module.exports={session,stop}
