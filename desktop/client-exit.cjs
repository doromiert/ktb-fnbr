const path=require('node:path')

// Core rotates Launcher.log on the next Play. Keep the most recent exit
// available even after a restart. Only include structured fields, never
// names, command lines or whole crash reports.
async function clientExit(logs,tail){
 for(const launcher of ['Launcher.log','Launcher.previous.log']){
  const text=await tail(path.join(logs,launcher)).catch(()=>'')
  const exit=[...text.matchAll(/Client [^:\n]+: pid (\d+) exited with (0x[\da-f]{8}) after ([\d:]+)/ig)].at(-1)
  if(!exit)continue
  const [,pid,code,duration]=exit
  const build=[...text.slice(0,exit.index).matchAll(/KTB: preparing CL-(\d+)/g)].at(-1)?.[1]
  const lines=[build?'Build CL-'+build:'Build unknown','Client PID '+pid+' exited with '+code+' after '+duration]
  const file='Client_log_'+pid+'.txt'
  const client=await tail(path.join(logs,'Core',file)).catch(()=>'')
  const errors=client.match(/Exception 0x[\da-f]{8}[^\n]*? at [\w.+-]+/ig)||[]
  lines.push(...errors.slice(-4))
  if(client)lines.push('Logs\\Core\\'+file)
  return lines.join('\n')
 }
 return 'No client exit recorded in this session or the previous one.'
}
module.exports={clientExit}
