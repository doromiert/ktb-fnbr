// Battle Royale history through v44.10. The season key is the global ordinal,
// including short seasons, so a new chapter never reuses a saved build choice.
// https://esports.gg/news/fortnite/all-fortnite-season-start-and-end-dates/
// https://www.fortnite.com/news/fortnite-treasure-hunters-the-greatest-adventure-of-all-time
// https://www.fortnite.com/@epic/battle-royale
const ktbChapters=(()=>{
 const horizon='radial-gradient(circle at 68% 28%,#fffbd9cc 0 8%,transparent 8.5%),linear-gradient(145deg,transparent 48%,#11224544 48.4% 61%,transparent 61.4%)'
 const rays='repeating-conic-gradient(from 25deg at 68% 36%,#ffffff15 0deg 12deg,transparent 12deg 32deg)'
 const rings='repeating-radial-gradient(circle at 68% 32%,transparent 0 11%,#f4fcff38 11.4% 12%,transparent 12.4% 15%)'
 const speed='repeating-linear-gradient(121deg,transparent 0 14%,#ffffff22 14.3% 15%,transparent 15.3% 18%,#09184125 18.3% 23%)'
 function season(s,n,title,pattern,bright,dark){
  const label=typeof n==='number'?'Season '+n:n
  const gradient=pattern+',linear-gradient(155deg,'+bright+','+dark+' 76%)'
  return {s,label,title,art:'',gradient}
 }
 return [
  // All cards use the global season key to resolve artwork in art.json.
  {number:1,seasons:[
   season(0,0,'Preseason',horizon,'#74c7ed','#233a77'),
   ...Array.from({length:10},(_,i)=>({s:i+1,label:'Season '+(i===9?'X':i+1),art:''}))
  ]},
  {number:2,seasons:[
   season(11,1,'New World',horizon,'#65f0ee','#1560a6'),
   season(12,2,'Top Secret',speed,'#ffcb59','#52320b'),
   season(13,3,'Splashdown!',rings,'#15dce9','#1246a2'),
   season(14,4,'Nexus War',rays,'#fa535e','#282177'),
   season(15,5,'Zero Point',rings,'#e1a3ff','#3e2598'),
   season(16,6,'Primal',horizon,'#ffa035','#9b274e'),
   season(17,7,'Invasion',rays,'#fe52c8','#361a8f'),
   season(18,8,'Cubed',speed,'#ac65ff','#3e1761')
  ]},
  {number:3,seasons:[
   season(19,1,'Flipped',horizon,'#8becfe','#3659ab'),
   season(20,2,'Resistance',speed,'#f99354','#24375d'),
   season(21,3,"Vibin’",rays,'#60ffd5','#a332b6'),
   season(22,4,'Paradise',rings,'#f5aefa','#3c5aab')
  ]},
  {number:4,seasons:[
   season(23,1,'A New Beginning',rays,'#f6c26c','#285694'),
   season(24,2,'MEGA',speed,'#ff4fbf','#231999'),
   season(25,3,'Wilds',horizon,'#9ccf46','#03545a'),
   season(26,4,'Last Resort',rings,'#ff5059','#551442'),
   season(27,'Season OG','Fortnite OG',horizon,'#7bdaf9','#3855c0')
  ]},
  {number:5,seasons:[
   season(28,1,'Underground',speed,'#f98b68','#332c78'),
   season(29,2,'Myths & Mortals',rays,'#ffdf97','#006da9'),
   season(30,3,'Wrecked',horizon,'#ff982e','#81304b'),
   season(31,4,'Absolute Doom',rings,'#56e48e','#003d55'),
   season(32,'Remix','Chapter 2 Remix',speed,'#f376ed','#3d5fc5')
  ]},
  {number:6,seasons:[
   season(33,1,'Hunters',horizon,'#ff7572','#4d288d'),
   season(34,2,'Lawless',speed,'#fff160','#0a755f'),
   season(35,'Mini Season 1','Galactic Battle',rings,'#7292ef','#1c1956'),
   season(36,3,'Super',rays,'#48dbfd','#ac205e'),
   season(37,4,'Shock ’N Awesome',speed,'#ee8045','#821b49'),
   season(38,'Mini Season 2','The Simpsons',horizon,'#ffe43b','#0081ba')
  ]},
  {number:7,seasons:[
   season(39,1,'Pacific Break',horizon,'#ffb759','#bd379e'),
   season(40,2,'Showdown',rays,'#fd6252','#214dac'),
   season(41,3,'Runners',speed,'#41f0fc','#352aa7'),
   season(42,4,'Override',rings,'#fc6ee5','#21378a'),
   season(43,'Mini Season','Treasure Hunters',horizon,'#ffbf63','#008c87')
  ]},
  {number:8,label:'Fortnite Infinite',live:true,seasons:[
   season(44,1,'Infinite',rings,'#51efff','#661ac6')
  ]}
 ]
})()

// Optional extra hotfixes with incomplete or unavailable download sources.
// Each season has downloadable releases in catalog.json. Build numbers from
// https://github.com/polynite/fn-releases
const ktbLocalBuilds=[
 ['11.10','9844520'],
 ['11.20','10328358'],
 ['11.30','10639804'],
 ['11.31','10760473','10795579'],
 ['11.40','10951104','11109625'],
 ['11.50','11204868'],
 ['12.00','11566760','11586896'],
 ['12.10','11794982'],
 ['12.20','12236980'],
 ['12.50','13044369','13193885'],
 ['12.60','13477524'],
 ['13.00','13696059'],
 ['13.40','14008768','14036559'],
 ['14.00','14173417','14199892'],
 ['14.10','14276912','14288110'],
 ['14.20','14375974','14384759'],
 ['14.40','14512399'],
 ['14.50','14617811'],
 ['14.60','14756138','14785135'],
 ['15.00','14826719'],
 ['15.10','14904303'],
 ['15.20','15033494'],
 ['15.30','15233634','15316852'],
 ['15.40','15385160','15419568','15424013','15496915'],
 ['15.50','15570449'],
 ['16.00','15713390','15727376'],
 ['16.10','15851811','15862581','15883297','15898731'],
 ['16.20','15961073','15998392','16042441'],
 ['16.30','16086208'],
 ['17.00','16555138'],
 ['17.10','16701187'],
 ['17.21','16949556'],
 ['17.40','17162853','17215766'],
 ['17.50','17328477'],
 ['18.00','17519952'],
 ['19.00','18380290'],
 ['19.01','18415863'],
 ['19.10','18581131','18640491'],
 ['19.40','19167615'],
 ['20.00','19381079','19532288'],
 ['20.20','19896998'],
 ['20.30','20037261'],
 ['20.40','20175294'],
 ['21.00','20548557'],
 ['21.10','20756627','20829351'],
 ['21.20','20890025'],
 ['21.30','21102315'],
 ['21.40','21348157'],
 ['22.00','22026835','22072684','22107157'],
 ['22.10','22240570'],
 ['22.20','22523251'],
 ['23.20','23659353'],
 ['23.30','23901854'],
 ['23.50','24376996'],
 ['24.01','24757023'],
].flatMap(([v,...ids])=>ids.map(id=>({s:Number(v.split('.')[0]),id,v,localOnly:true})))

if(typeof module!=='undefined')module.exports={ktbChapters,ktbLocalBuilds}
