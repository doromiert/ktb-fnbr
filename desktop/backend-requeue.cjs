// SPDX-License-Identifier: GPL-3.0-only
// Loaded with --require only in Core backends started by KTB. Keep the
// installed backend intact, including updates and the user's own changes.
const {register,registerHooks}=require('node:module')
const {isMainThread}=require('node:worker_threads')
const {pathToFileURL}=require('node:url')
const {realpathSync}=require('node:fs')
const duel=require('./backend-duel.cjs')

// Core-Backend 35ae56f follows an earlier party member for two minutes.
// In 3.6 a solo player can request a new match while still spectating.
// Assigning the existing session in that case fails with AlreadyInSession.
const follow='if (match.parties.has(party.key)) return [sessionId, match];'
const solo=`if (match.parties.has(party.key)) {
        const session = sessions.get(sessionId);
        const build = party.ticket.build ?? session?.hostBuild;
        if (Number(build) === 4019403 && party.size === 1 && !party.customKey
            && (session?.ended || (session?.started
                && (session.publicPlayers?.includes(party.ticket.accountId)
                    || session.privatePlayers?.includes(party.ticket.accountId))))) continue;
        return [sessionId, match];
      }`

function patch(result){
 const src=result.source==null?'':Buffer.from(result.source).toString('utf8')
 if(result.format!=='module'||!src?.includes('function partyMatch(party) {')||
    !src.includes(follow)||src.indexOf(follow)!==src.lastIndexOf(follow)){
  console.warn('[KTB] Unrecognized Core matchmaking service. Leaving party matching unchanged.')
  return result
 }
 console.info('[KTB] Season 3 solo requeue enabled')
 return {...result,source:src.replace(follow,solo)}
}

let target
try{target=pathToFileURL(realpathSync('src/matchmaking/service.js')).href}
catch{if(isMainThread)console.warn('[KTB] No Core matchmaking service found. Skipping solo requeue.')}
if(isMainThread&&target){
 if(registerHooks){
  registerHooks({load(url,context,next){
   const result=next(url,context)
   return duel.patch(url,url===target?patch(result):result)
  }})
 }else{
  // Node 22 before 22.15 supports only asynchronous module hooks.
  register(pathToFileURL(__filename).href)
 }
}
exports.load=async function(url,context,next){
 const result=await next(url,context)
 return duel.patch(url,url===target?patch(result):result)
}
