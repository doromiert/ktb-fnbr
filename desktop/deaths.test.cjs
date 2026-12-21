const test=require('node:test')
const assert=require('node:assert/strict')
const {parse}=require('./deaths.cjs')
test('midnight, names with spaces, player positions and consecutive rounds',()=>{
 const rows=parse(`[23:59:58.000] Battle Royale bots: the match is in Aircraft with 99 bots
[00:00:02.000] Battle Royale bots: IBM bob died at (101, -5, 6), eliminated by The Cat
[00:00:02.001] Battle Royale bots: IBM bob is out, place 100, eliminated by The Cat (98 bots left)
[00:00:03.002] LogFort: PlaceAtDeathLocation: PC_0 stands over its body at (1, 2, 3)
[00:00:03.002] LogFortDeath: FortGameModeAthena: Player [Tester] killed after 5 seconds
[00:00:03.002] LogFortDeath: OnPawnDied: PC_0 is out (place 99, 98 players left)
[00:00:06.000] Battle Royale bots: every player is out and gone with 98 bots left, so the match ends
[00:00:09.000] Battle Royale bots: the match is in Aircraft with 50 bots
[00:00:11.000] Battle Royale bots: New player died at (-2, 0, 3) (nobody's elimination)`)
 assert.equal(rows.length,2)
 assert.equal(rows[0].events.length,2)
 assert.deepEqual(rows[0].events[0],{who:'IBM bob',x:101,y:-5,z:6,by:'The Cat',t:4,clock:'00:00:02',rank:100,left:98})
 assert.equal(rows[0].events[1].human,true)
 assert.equal(rows[1].events[0].by,'')
 assert.equal(rows[1].events[0].t,2)
})
