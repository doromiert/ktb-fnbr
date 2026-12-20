import {inBuild} from './Core-Backend/src/builds/context.js'
import {getItem,itemIds} from './Core-Backend/src/gamedata/items.js'
import fs from 'node:fs'
fs.mkdirSync('loot',{recursive:true})
for (const {id} of JSON.parse(fs.readFileSync('catalog.json'))) inBuild(+id,()=>{
 const rows=itemIds().map(getItem).filter(x=>x.profile==='theater'&&/^(Weapon|Ammo|Trap|WorldItem|Resource|Consumable|Gadget|BuildingItem|Ingredient|Deco|EditTool):/i.test(x.templateId)).map(x=>[x.name?.trim()||'',x.templateId.split(':')[1],x.rarity||'',x.templateId.split(':')[0]])
 fs.writeFileSync('loot/'+id+'.json',JSON.stringify(rows));console.log(id,rows.length)
})
