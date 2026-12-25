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
  // The original ten cards resolve artwork via the existing art.json manifest.
  {number:1,seasons:Array.from({length:10},(_,i)=>({s:i+1,label:'Season '+(i===9?'X':i+1),art:''}))},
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
  {number:8,label:'Fortnite Infinite',seasons:[
   season(44,1,'Infinite',rings,'#51efff','#661ac6')
  ]}
 ]
})()

// Local imports only. Versions for which no complete Windows archive was
// verified. Build numbers from https://github.com/polynite/fn-releases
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
 ['13.00','13696059','13715544'],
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
 ['18.10','17619277'],
 ['19.00','18380290'],
 ['19.01','18415863'],
 ['19.10','18581131','18640491'],
 ['19.40','19167615'],
 ['20.00','19381079','19532288'],
 ['20.20','19896998'],
 ['20.30','20037261'],
 ['20.40','20175294'],
 ['21.00','20548557'],
 ['21.10','20756627','20777648','20829351'],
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
 ['26.00','27233190','27424790'],
 ['26.10','27681420'],
 ['26.20','28096793'],
 ['26.30','28509302','28688692'],
 ['27.00','29072304'],
 ['27.10','29552510'],
 ['27.11','29739262'],
 ['28.00','29915848'],
 ['28.01','30106568','30313795'],
 ['28.10','30676362','30835064'],
 ['28.20','31165234','31286935'],
 ['29.00','31978752','32116959'],
 ['29.01','32291970'],
 ['29.10','32391220','32567225'],
 ['29.20','32716692'],
 ['29.30','32982357'],
 ['29.40','33291686','33502036','33629566'],
 ['30.00','33760522','33962396'],
 ['30.10','34184790','34261954','34399867'],
 ['30.20','34488544','34597766'],
 ['30.30','34891016'],
 ['30.40','35235494'],
 ['31.00','35447195'],
 ['31.10','35815136'],
 ['31.20','36253989','36348034'],
 ['31.30','36600465'],
 ['31.40','36874825','37076506'],
 ['31.41','37324991'],
 ['32.00','37505882','37770125'],
 ['32.10','37958378'],
 ['32.11','38202817','38371047'],
 ['33.00','38324112','38504598'],
 ['33.10','38630093'],
 ['33.11','38773622'],
 ['33.20','39277041'],
 ['33.30','39435251','39768313'],
 ['34.00','40085084','40228973','40398515'],
 ['37.00','44501951'],
 ['40.00','51746096'],
 ['40.20','52463280','52900211'],
 ['40.30','53093531'],
 ['40.40','53683214'],
 ['40.41','54326946'],
 ['41.00','54618515','54867060','54872343','55159917'],
 ['41.10','55227503'],
 ['41.30','55979764','56430492'],
 ['42.00','56878558','57316517'],
 ['42.10','57566230','57819926'],
 ['42.20','58011042'],
 ['42.30','58557680','58813929'],
 ['42.40','59086525','59343437'],
 ['43.00','59596594'],
 ['43.10','60118918'],
 ['43.11','60803671'],
 ['44.00','61084164','61384392'],
 ['44.10','61568780'],
].flatMap(([v,...ids])=>ids.map(id=>({s:Number(v.split('.')[0]),id,v,localOnly:true})))

if(typeof module!=='undefined')module.exports={ktbChapters,ktbLocalBuilds}
