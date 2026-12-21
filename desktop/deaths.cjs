const fs=require('node:fs/promises')
const p=require('node:path')
function parse(text){
 const matches=[]
 let match,last=0,day=0,body,person
 for(const line of text.split(/\r?\n/)){
  const ts=/^\[(\d\d):(\d\d):(\d\d\.\d+)\]/.exec(line)
  if(!ts)continue
  const clock=ts[1]+':'+ts[2]+':'+ts[3].slice(0,2)
  const seconds=Number(ts[1])*3600+Number(ts[2])*60+Number(ts[3])
  if(last-seconds>43200)day+=86400
  last=seconds
  const now=day+seconds
  const start=/the match is in Aircraft with (\d+) bots/.exec(line)
  if(start){
   match={start:now,clock,bots:+start[1],events:[],duration:0,phases:[]}
   matches.push(match);body=person=null;continue
  }
  if(!match||match.done)continue
  const t=match.duration=Math.max(0,Math.round(now-match.start))
  const phase=/step is StormHolding .*storm circle (\d+) of/.exec(line)
  if(phase)match.phases.push({t,n:+phase[1]})
  if(/so the match ends|step is EndGame/.test(line)){match.done=true;continue}
  const hit=/Battle Royale bots: (.+?) died at \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)(?:, eliminated by (.+))?/.exec(line)
  if(hit){
   match.events.push({who:hit[1],x:+hit[2],y:+hit[3],z:+hit[4],by:hit[5]||'',t,clock})
   continue
  }
  const rank=/Battle Royale bots: (.+?) is out, place (\d+), eliminated by (.+) \((\d+) bots left\)/.exec(line)
  if(rank){
   const event=match.events.findLast(e=>e.who===rank[1]&&!e.rank&&t-e.t<=2)
   if(event){event.rank=+rank[2];event.left=+rank[4]}
  }
  const spot=/PlaceAtDeathLocation: (\S+) stands over its body at \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/.exec(line)
  if(spot)body={id:spot[1],x:+spot[2],y:+spot[3],z:+spot[4],t,clock}
  const player=/LogFortDeath: FortGameModeAthena: Player \[(.+?)\] killed after/.exec(line)
  if(player&&body&&t-body.t<=1)person={...body,who:player[1],human:true,by:''}
  const out=/OnPawnDied: (\S+) is out \(place (\d+)/.exec(line)
  if(out&&person?.id===out[1]&&t-person.t<=1){
   match.events.push({...person,rank:+out[2]})
   person=body=null
  }
 }
 return matches
}
async function replay(root,logs){
 const candidates=[]
 const builds=await fs.readdir(p.join(root,'builds')).catch(()=>[])
 const dirs=[...builds.filter(x=>/^CL-\d+$/.test(x)).map(x=>p.join(root,'builds',x,'FortniteGame/Binaries/Win64')),p.join(logs,'Core')]
 for(const d of dirs){
  for(const name of (await fs.readdir(d).catch(()=>[])).filter(n=>/^Server_log_\d+\.txt$/.test(n))){
   const file=p.join(d,name),stat=await fs.stat(file).catch(()=>null)
   if(stat?.isFile())candidates.push({file,name,time:stat.mtimeMs})
  }
 }
 const matches=[]
 for(const {file,name} of candidates.sort((a,b)=>b.time-a.time).slice(0,10)){
  const f=await fs.open(file,'r').catch(()=>null)
  if(!f)continue
  try{
   const size=(await f.stat()).size,buf=Buffer.alloc(Math.min(size,16*1024*1024))
   const {bytesRead}=await f.read(buf,0,buf.length,size-buf.length)
   const source=file.match(/CL-(\d+)/)?.[1]
   const season=require('../catalog.json').find(b=>b.id===source)?.s
   const list=parse(buf.toString('utf8',0,bytesRead)).reverse()
   for(const m of list)if(m.events.length)matches.push({...m,name,season})
   if(matches.length>=8)break
  }finally{await f.close()}
 }
 return matches.slice(0,8)
}
module.exports={parse,replay}
if(require.main===module){
 const root=process.env.KTB_HOME||p.join(require('node:os').homedir(),'Games/Fortnite-S1')
 replay(root,p.join(root,'compat/pfx/drive_c/users/steamuser/AppData/Local/Core-Launcher/Logs')).then(async data=>{
  const css=await fs.readFile(p.join(__dirname,'map.css'),'utf8'),js=await fs.readFile(p.join(__dirname,'map.js'),'utf8')
  const src='data:image/jpeg;base64,'+(await fs.readFile(p.join(__dirname,'local/athena.jpg'))).toString('base64')
  const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KTB • Elimination map</title><style>body{margin:0;background:#081632;color:white;font:16px system-ui}'+css+'</style><div id="mapRoot"></div><script>'+js+'\nrenderMap(document.querySelector("#mapRoot"),'+JSON.stringify(data).replaceAll('<','\\u003c')+',"'+src+'")</script>'
  await fs.writeFile(p.join(__dirname,'local/eliminations.html'),html,{mode:0o600})
  console.log(data.map(m=>[m.clock,m.events.length,m.events.filter(e=>e.human).length,m.events.filter(e=>!e.rank).length,m.duration]))
 })
}
