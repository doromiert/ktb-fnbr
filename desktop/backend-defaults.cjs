const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')

async function create(file,value){
 try{
  await fs.writeFile(file,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600})
  return true
 }catch(error){
  if(error.code!=='EEXIST')throw error
  return false
 }
}

// Only upgrade the old KTB seed or Core's expanded version of it. Never
// repeat this after a player saves different settings (including zero bots).
async function upgrade(file){
 if(!(await fs.lstat(file)).isFile())throw Error('Expected regular Core backend settings.')
 const original=await fs.readFile(file,'utf8')
 let s
 try{s=JSON.parse(original.replace(/^\uFEFF/,''))}
 catch{throw Error('Core backend settings could not be read. Check Backend/data/settings.json.')}
 if(s?.matchmakingGatherSeconds!==0)return
 const bots=s.bots
 const stock=!bots||(bots.forcePlayerAIs===false&&bots.count===0)
 if(stock)s.bots={...bots,forcePlayerAIs:true,count:100}
 if(s.warmupSeconds===undefined||s.warmupSeconds===120)s.warmupSeconds=10
 else if(!stock)return
 const tmp=file+'.ktb-'+randomUUID()
 try{
  await fs.writeFile(tmp,JSON.stringify(s,null,2)+'\n',{flag:'wx',mode:0o600})
  if(await fs.readFile(file,'utf8')!==original)throw Error('Core backend settings changed. Close Core and retry Play.')
  await fs.rename(tmp,file)
 }finally{await fs.rm(tmp,{force:true})}
}

async function seedBackend(data,windowsManaged=false,chapter=false){
 await fs.mkdir(data,{recursive:true})
 const file=path.join(data,'settings.json')
 if(chapter){
  await create(file,{matchmakingGatherSeconds:0,warmupSeconds:10,bots:{forcePlayerAIs:true,count:100,fillPlayerTeams:true,level:10,botFightChance:10}})
  if(windowsManaged)await create(path.join(data,'ktb-config.json'),{giveAllCosmetics:true})
  return
 }
 if(!windowsManaged){
  await create(file,{matchmakingGatherSeconds:0})
  return
 }
 // giveAllCosmetics is a startup option, separate from Admin's settings.
 // Its persistent config doubles as the one-time migration marker.
 const config=path.join(data,'ktb-config.json')
 const fresh=await create(file,{matchmakingGatherSeconds:0,warmupSeconds:10,bots:{forcePlayerAIs:true,count:100}})
 if(!fresh){
  const existing=await fs.lstat(config).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(existing)return
  await upgrade(file)
 }
 await create(config,{giveAllCosmetics:true})
}
if(require.main===module)seedBackend(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1})
module.exports={seedBackend}
