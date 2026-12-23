const fs=require('node:fs/promises')
const path=require('node:path')

// Core fills in the remaining defaults on first boot. Never replace an
// existing settings file, even if another launcher created it concurrently.
async function seedBackend(data){
 await fs.mkdir(data,{recursive:true})
 try{
  await fs.writeFile(path.join(data,'settings.json'),JSON.stringify({matchmakingGatherSeconds:0})+'\n',{flag:'wx',mode:0o600})
 }catch(error){
  if(error.code!=='EEXIST')throw error
 }
}
if(require.main===module)seedBackend(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1})
module.exports={seedBackend}
