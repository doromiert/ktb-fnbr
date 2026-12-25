// The optional Linux web manager shares the desktop transfer implementation.
const {install}=require('./native-install.cjs')
const [root,id,op,choice,fastest]=process.argv.slice(2)
const report=message=>process.stdout.write(JSON.stringify(message)+'\n')
async function main(){
 const b=require('../catalog.json').find(build=>build.id===id&&build.format==='buildpatch')
 if(!root||!b||!['download','clear'].includes(op))throw Error('Unknown BuildPatch transfer.')
 const controller=new AbortController()
 const pause=()=>controller.abort()
 process.stdin.on('data',pause).on('end',pause)
 process.once('SIGTERM',pause)
 try{
  await install({root,b,op,choice,fastest,signal:controller.signal,report})
  report({complete:true})
 }catch(e){
  if(!controller.signal.aborted)throw e
  report({complete:true,paused:true})
 }finally{process.stdin.destroy()}
}
main().catch(e=>{report({error:e.message});process.exitCode=1})
