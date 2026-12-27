// SPDX-License-Identifier: GPL-3.0-only
// Optional Core-Backend adapter for Season 3.6. Loaded by backend-requeue.cjs.
// Check every source anchor before advertising support or changing any route.
const {readFileSync,realpathSync}=require('node:fs')
const {pathToFileURL}=require('node:url')
const {isMainThread}=require('node:worker_threads')

function replace(source,anchor,replacement){
 const pos=source.indexOf(anchor)
 if(pos<0||pos!==source.lastIndexOf(anchor))throw Error('unexpected '+anchor.slice(0,55))
 return source.slice(0,pos)+replacement+source.slice(pos+anchor.length)
}

// 3.6 predates Core's HTTP party service. The game sends its XMPP party
// roster on each player's authenticated ticket. Both must name the same
// pair, including the host who explicitly opted in on this backend.
function tickets(src){
 src=replace(src,'function ticketRoutes({ tokens, accounts,','function ticketRoutes({ dataDir, tokens, accounts,')
 src=replace(src,'/player/:accountId`, requireAuth(tokens), (req, res) => {',
  '/player/:accountId`, requireAuth(tokens), async (req, res) => {')
 src=replace(src,'    const { ticket, response } = matchmaker.playerTicket({',`
    let ktbPoiDuel = false;
    if (Number(currentBuild()) === 4019403 && playlistId === 10 && !customKey && !islandCode && dataDir) {
      let config;
      try {
        config = JSON.parse(await readKtbMode(ktbPath(dataDir, "ktb-poi-duel.json"), "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") log("Matchmaking", "KTB could not read ktb-poi-duel.json");
      }
      if (config?.enabled === true && String(config.build) === "4019403" && typeof config.username === "string") {
        const host = accounts.findByLogin(config.username.trim())?.id;
        if (host && (accountId === host || party.includes(host))) {
          if (party.length !== 2 || new Set(party).size !== 2 || !party.includes(accountId) ||
              !party.includes(host) || !party.every(id => {
                const account = accounts.get(id);
                return account && !ktbServerName(account.displayName);
              })) {
            const reason = "POI Duel requires two players in the same party. Invite a friend and ready up in Duos.";
            log("Matchmaking", reason);
            return sendError(res, 400, "errors.com.epicgames.fortnite.matchmaking_disabled", reason);
          }
          ktbPoiDuel = true;
        }
      }
    }
    const { ticket, response } = matchmaker.playerTicket({
      ...(ktbPoiDuel ? { ktbPoiDuel: true } : {}),`)
 src=replace(src,'      customMatchOptions: customMatchOptionsOf(req.query),',
  '      customMatchOptions: ktbPoiDuel ? null : customMatchOptionsOf(req.query),')
 return `import { isServerAccountName as ktbServerName } from "../../accounts/password.js";
import { readFile as readKtbMode } from "node:fs/promises";
import { join as ktbPath } from "node:path";
`+src
}

// A single party may normally reserve a match from its first ticket. Wait
// for two distinct authenticated sockets here, then let Core queue/requeue
// the pair as a unit. Never follow a previous assignment on a rematch.
const pair=`
  const ktbWaiting = new Map();
  function ktbPair(party) {
    const { key, ticket, ws } = party;
    const first = ktbWaiting.get(key);
    if (!first) {
      ktbWaiting.set(key, party);
      const forget = () => {
        if (ktbWaiting.get(key) === party) ktbWaiting.delete(key);
      };
      party.ktbTimer = setTimeout(() => {
        forget();
        ws.close(1008, "POI Duel needs both players to ready up.");
      }, partyMemberMs);
      party.ktbTimer.unref?.();
      ws.once("close", () => { clearTimeout(party.ktbTimer); forget(); });
      party.queued = true;
      ws.send(status("Queued", { ticketId: ticket.ticketId, queuedPlayers: 1, estimatedWaitSec: 0, status: {} }));
      return false;
    }
    if (first.ticket.accountId === ticket.accountId) {
      ws.close(1008, "Already waiting for your POI Duel partner.");
      return false;
    }
    clearTimeout(first.ktbTimer);
    ktbWaiting.delete(key);
    party.key = first.key = "ktb-duel:" + newId();
    party.members.push(first);
    say("POI Duel: both party members ready. Waiting for a compatible 3.6 server.");
    // A standard server may register successfully without supporting duel
    // rules. Don't leave both friends waiting forever in that situation.
    const timer = setTimeout(() => {
      if (party.done || ws.closed || sessions.list().some(session => !session.ended && ktbServers.has(session))) return;
      ws.close(1008, "No POI Duel server found. Start the updated KTB 3.6 server.");
    }, partyMemberMs);
    timer.unref?.();
    for (const [member, other] of [[first, party], [party, first]]) {
      member.ws.once("close", () => {
        clearTimeout(timer);
        if (other.done || other.ws.closed) return;
        other.ws.closed = true;
        other.ws.close(1008, "Your POI Duel partner left matchmaking.");
      });
    }
    return true;
  }
`

// Only select the specific local server that announced support. Multiple
// gameservers can be running (including stock servers on the same build).
// Use the session object as the identity so a recycled slot must check in
// again. A player can be in an old match and its rematch at the same time.
const warmupLookup=`
  const ktbServers = new WeakSet();
  function ktbServerSeen(session) {
    if (!ktbServers.has(session)) {
      ktbServers.add(session);
      say("POI Duel: 3.6 gameserver confirmed on UDP port " + session.serverPort);
      if (waiting.length) placeWaiting();
    }
  }
  function ktbDuelPlayers(sessionId) {
    // The server can register players before acknowledging AssignMatch.
    const forming = hosts.get(sessionId)?.forming;
    if (forming?.sent && forming.parties[0]?.ticket.ktbPoiDuel) {
      return new Set(forming.parties[0].ticket.partyPlayerIds);
    }
    const match = matches.get(sessionId);
    return match?.ktbPoiDuel ? match.players : null;
  }
`

function matchmaking(src){
 src=replace(src,'  function canHost(server, party, bucketId, options = {}) {',`  function canHost(server, party, bucketId, options = {}) {
    if (party.ticket.ktbPoiDuel && !ktbServers.has(sessions.get(server.sessionId))) return false;`)
 src=replace(src,'  function acceptPlayer(ws, ticket) {',pair+`
  function acceptPlayer(ws, ticket) {
    if (ticket.ktbPoiDuel) {
      if (Date.now() - ticket.issued > partyMemberMs) return ws.close(1008, "POI Duel ticket expired.");
      const parts = ticket.bucketId.split(":");
      parts[3] = "2";
      ticket.bucketId = parts.join(":");
      ticket.fillTeam = false;
    }`)
 src=replace(src,'    if (!place(party)) waiting.push(party);',`    if (ticket.ktbPoiDuel && !ktbPair(party)) return;
    if (!place(party)) waiting.push(party);`)
 src=replace(src,'  function queueKey(party) {',`  function queueKey(party) {
    if (party.ticket.ktbPoiDuel) return party.key;`)
 src=replace(src,'  function recordWait(party) {',`  function recordWait(party) {
    if (party.ticket.ktbPoiDuel) return;`)
 src=replace(src,'    servers.add(server);',`    // A re-registered slot belongs to a fresh match.
    if (matches.get(server.sessionId)?.ktbPoiDuel) matches.delete(server.sessionId);
    servers.add(server);`)
 src=replace(src,'    const partyOnly = isPartyOnlyBucket(bucketId, party.ticket.build)',
  '    const partyOnly = party.ticket.ktbPoiDuel || isPartyOnlyBucket(bucketId, party.ticket.build)')
 src=replace(src,'    const teams = teamsFor(forming.parties, forming.bucketId, server.build) ??',`    const ktbPoiDuel = forming.parties[0].ticket.ktbPoiDuel === true;
    if (ktbPoiDuel) say("POI Duel: reserving two opposing teams on " + server.sessionId);
    const teams = ktbPoiDuel ? forming.parties[0].ticket.partyPlayerIds.map(id => [[id]])
      : teamsFor(forming.parties, forming.bucketId, server.build) ??`)
 src=replace(src,'    const options = { ...matchOptions,',`    const options = { ...matchOptions,
      ...(ktbPoiDuel ? { "match.option.warmupRequiredPlayerCount": "2" } : {}),`)
 src=replace(src,'      partyOnly: Boolean(forming.partyOnly), maxPlayers:',`      ktbPoiDuel: forming.parties[0].ticket.ktbPoiDuel === true,
      partyOnly: Boolean(forming.partyOnly), maxPlayers:`)
 // In Core 35ae56f partyMatch also evicts the match after two minutes.
 // Keep its settings available until the server goes away, as newer Core does.
 if(src.includes('|| now - match.assigned > partyMemberMs)')){
  src=replace(src,'|| now - match.assigned > partyMemberMs)',
   '|| (!match.ktbPoiDuel && now - match.assigned > partyMemberMs))')
 }
 src=replace(src,'  function matchSessionOf(accountIds) {',warmupLookup+'\n  function matchSessionOf(accountIds) {')
 src=replace(src,'      if ([...match.players].some((id) => ids.has(id))) return sessionId;',
  '      if (!match.ktbPoiDuel && [...match.players].some((id) => ids.has(id))) return sessionId;')
 return replace(src,'    handleUpgrade,\n    warmup,',`    handleUpgrade,
    ktbServerSeen,
    ktbDuelPlayers,
    ktbDuelServers: () => sessions.list().filter(session => !session.ended && ktbServers.has(session)).length,
    warmup,`)
}

function warmup(src){
 src=replace(src,'    const match = accountIds.length',`    let ktbServerSeen = false;
    if (req.body?.ktbPoiDuelCapable === true && ktbLocal(ktbAddress(req))) {
      // Dedicated client tokens have no account. 3.6 can also report its
      // launcher slot before GetGameSessionId has returned a native ID.
      const { ktbServerSlot: slot, ktbSessionId: id } = req.body;
      const owner = Number.isInteger(slot) && slot > 0 && accounts.findByName("CoreServer" + slot)?.id;
      const byId = typeof id === "string" && sessions.get(id.toLowerCase());
      const session = byId || (owner && sessions.hostedBy(owner).find(entry => !entry.remoteHost));
      if (session && !session.ended && !session.remoteHost && Number(session.hostBuild) === 4019403 &&
          (!owner || session.hostAccountId === owner) && (!req.session.accountId || session.hostAccountId === req.session.accountId)) {
        ktbServerSeen = true;
        matchmaker.ktbServerSeen(session);
        const players = matchmaker.ktbDuelPlayers(session.id);
        if (players) return res.json({
          ktbServerSeen, ktbPoiDuel: true, sessionId: session.id, noFill: [...players],
          warmupSeconds: Math.max(10, current.warmupSeconds ?? 10),
          lateJoin: false, open: false, maxPlayers: 2, parties: [],
          bots: null, botsMode: { id: "solo", enabled: false }, stormDestructionPercent: 0
        });
      }
    }
    const match = accountIds.length`)
 src=replace(src,'    res.json({\n', '    res.json({\n      ...(ktbServerSeen ? { ktbServerSeen: true } : {}),\n')
 return 'import { isLoopback as ktbLocal, requestAddress as ktbAddress } from "../../network.js";\n'+src
}

function sessions(src){
 // Restrict both the session itself and its two connection keys. The
 // hosting server needs both keys. A player only needs their own.
 src=replace(src,'    if (!session) return notFound(res, req.originalUrl);',`    if (!session) return notFound(res, req.originalUrl);
    const duel = matchmaker.ktbDuelPlayers(session.id);
    if (duel) {
      const caller = req.session.accountId;
      const server = caller && caller === session.hostAccountId || ktbDedicated(req.session) && isLoopback(requestAddress(req));
      const player = req.params.accountId;
      if ((!server && !duel.has(caller)) || (player && (!duel.has(player) || (!server && caller !== player)))) {
        return sendError(res, 403, "errors.com.epicgames.common.missing_permission", "This POI Duel is private.");
      }
    }
`)
 src=replace(src,'    .post(auth, asHost((session, req, res) => res.json(playerLists(sessions.addPlayers(session.id, req.body)))))',`    .post(auth, asHost((session, req, res) => {
      const duel = matchmaker.ktbDuelPlayers(session.id);
      if (duel && ["publicPlayers", "privatePlayers"].some(key =>
          Array.isArray(req.body?.[key]) && req.body[key].some(id => !duel.has(id)))) {
        return sendError(res, 403, "errors.com.epicgames.common.missing_permission", "This POI Duel is private.");
      }
      res.json(playerLists(sessions.addPlayers(session.id, req.body)));
    }))`)
 return 'import { isDedicatedServerToken as ktbDedicated } from "../../accounts/clients.js";\n'+src
}

function status(src){
 return replace(src,'const base = { name: "Core-Backend",','const base = { ktbPoiDuel: true, ktbPoiDuelServers: context.matchmaker.ktbDuelServers(), name: "Core-Backend",')
}

const transforms=new Map()
try{
 // A newer independently installed backend can rename a helper. Check
 // imports as well as injection points before enabling any of the routes.
 for(const [file,names] of [
  ['src/accounts/password.js',['isServerAccountName']],
  ['src/accounts/clients.js',['isDedicatedServerToken']],
  ['src/network.js',['isLoopback','requestAddress']]
 ]){
  const source=readFileSync(file,'utf8')
  for(const name of names)if(!source.includes('export const '+name+' =')&&!source.includes('export function '+name+'('))
   throw Error('missing '+name)
 }
 for(const [file,fn] of [
  ['src/services/matchmaking/ticket.js',tickets],
  ['src/matchmaking/service.js',matchmaking],
  ['src/services/matchmaking/warmup.js',warmup],
  ['src/services/matchmaking/sessions.js',sessions],
  ['src/services/core/status.js',status]
 ]){
  const target=realpathSync(file)
  const transform=source=>fn(source.replaceAll('\r\n','\n'))
  transform(readFileSync(target,'utf8'))
  transforms.set(pathToFileURL(target).href,transform)
 }
 if(isMainThread)console.info('[KTB] Season 3 POI Duel available')
}catch(error){
 transforms.clear()
 if(isMainThread)console.warn('[KTB] POI Duel unavailable on this Core backend:',error.message)
}

exports.patch=function(url,result){
 const fn=transforms.get(url)
 if(!fn||result.format!=='module'||result.source==null)return result
 return {...result,source:fn(Buffer.from(result.source).toString('utf8'))}
}
