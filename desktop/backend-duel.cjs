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

// 3.6 reads a single LTM from FortGameInstance.PlaylistOverrides. Use
// Impact Duos' native two-person party size and a disabled marker so KTB's
// lobby only relabels this particular offer. Never change LastSelectedPlaylist.
function cloudStorage(src){
 src=replace(src,'function forcedQueueSection(changelist) {',`function forcedQueueSection(changelist, ktbDuel) {
  if (ktbDuel && Number(changelist) === 4019403) return [
    "[/Script/FortniteGame.FortGameInstance]", "!PlaylistOverrides=ClearArray",
    "+PlaylistOverrides=(PlaylistName=Playlist_Impact_Duos,bEnabled=true)",
    "+PlaylistOverrides=(PlaylistName=KTB_POIDuel,bEnabled=false)", ""
  ].join("\\r\\n");`)
 src=replace(src,'gameserver = false, unvaulting = null) {','gameserver = false, unvaulting = null, ktbDuel = false) {')
 src=replace(src,'+ forcedQueueSection(build)', '+ forcedQueueSection(build, ktbDuel)')
 src=replace(src,'function cloudStorageRoutes({ tokens, accounts,','function cloudStorageRoutes({ dataDir, matchmaker, tokens, accounts,')
 // Keep the advertised hash and the downloaded ini together if availability
 // changes between requests. A fresh listing always reevaluates the offer.
 const files='systemFiles(req, network, settings, vivox, islandLinks, isGameserver(req.session), unvaulting)'
 src=replace(src,'  router.get("/fortnite/api/cloudstorage/system", requireAuth(tokens), (req, res) => {',`
  const ktbOffers = matchmaker.ktbDuelOffers;
  async function ktbFiles(req, listing) {
    const server = isGameserver(req.session);
    let offer = false;
    if (!server && Number(getBuild(req)) === 4019403 && (listing || req.params.filename === "DefaultGame.ini")) {
      const last = ktbOffers.get(req.session);
      if (!listing && last && last.expires > Date.now()) offer = last.offer;
      else {
        offer = await matchmaker.ktbDuelAvailable(dataDir, settings?.get?.(), listing);
        ktbOffers.set(req.session, { offer, expires: Date.now() + 60000 });
      }
    }
    return systemFiles(req, network, settings, vivox, islandLinks, server, unvaulting, offer);
  }
  router.get("/fortnite/api/cloudstorage/system", requireAuth(tokens), async (req, res) => {`)
 src=replace(src,'Object.entries('+files+')','Object.entries(await ktbFiles(req, true))')
 src=replace(src,'"/fortnite/api/cloudstorage/system/:filename", requireAuth(tokens), (req, res) => {',
  '"/fortnite/api/cloudstorage/system/:filename", requireAuth(tokens), async (req, res) => {')
 return replace(src,files+'[req.params.filename]', '(await ktbFiles(req, false))[req.params.filename]')
}

// 3.6 predates Core's HTTP party service. Each authenticated ticket carries
// its XMPP party roster. A singleton requests a bot. A pair must independently
// name the same two players, even if a member is still loading or disconnects.
function tickets(src){
 src=replace(src,'function ticketRoutes({ tokens, accounts,','function ticketRoutes({ dataDir, tokens, accounts,')
 src=replace(src,'/player/:accountId`, requireAuth(tokens), (req, res) => {',
  '/player/:accountId`, requireAuth(tokens), async (req, res) => {')
 src=replace(src,'    if (mode && off) {',`    const ktbCarrier = Number(currentBuild()) === 4019403 && playlistId === 45 && ltm?.id === "impactDuos";
    const ktbPoiDuel = ktbCarrier && off && await matchmaker.ktbDuelAvailable(dataDir, settingsValue);
    const ktbShown = ktbCarrier && matchmaker.ktbDuelOffers.get(req.session);
    if (ktbShown && ktbShown.offer !== ktbPoiDuel) {
      const reason = "The limited-time mode changed. Return to the lobby and select it again.";
      log("Matchmaking", reason);
      return sendError(res, 400, "errors.com.epicgames.fortnite.matchmaking_disabled", reason);
    }
    if (mode && off && !ktbPoiDuel) {`)
 src=replace(src,'    const { ticket, response } = matchmaker.playerTicket({',`
    if (ktbPoiDuel && (customKey || islandCode || party.length > 2 || new Set(party).size !== party.length ||
        !party.includes(accountId) || !party.every(id => {
          const account = accounts.get(id);
          return account && !ktbServerName(account.displayName);
        }))) {
      const reason = "POI Duel takes one player or a party of two with no custom key.";
      log("Matchmaking", reason);
      return sendError(res, 400, "errors.com.epicgames.fortnite.matchmaking_disabled", reason);
    }
    if (ktbPoiDuel && party.length === 1 && !matchmaker.ktbDuelServers(settingsValue, true)) {
      const reason = "POI Duel needs an available 3.6 server with bot opponent support.";
      log("Matchmaking", reason);
      return sendError(res, 400, "errors.com.epicgames.fortnite.matchmaking_disabled", reason);
    }
    const { ticket, response } = matchmaker.playerTicket({
      ...(ktbPoiDuel ? { ktbPoiDuel: true } : {}),`)
 src=replace(src,'      customMatchOptions: customMatchOptionsOf(req.query),',
  '      customMatchOptions: ktbPoiDuel ? null : customMatchOptionsOf(req.query),')
 return `import { isServerAccountName as ktbServerName } from "../../accounts/password.js";
`+src
}

// A single party may normally reserve a match from its first ticket. Wait
// for two distinct authenticated sockets for PvP. A solo ticket reserves its
// own private match immediately. Never follow an earlier assignment on replay.
const pair=`
  const ktbWaiting = new Map();
  function ktbBoundWait(party) {
    const timer = setTimeout(() => {
      if (party.done || party.ws.closed || !waiting.includes(party)) return;
      party.ws.close(1008, "No POI Duel server found. Start the updated KTB 3.6 server.");
    }, partyMemberMs);
    timer.unref?.();
    party.ws.once("close", () => clearTimeout(timer));
  }
  function ktbPair(party) {
    const { key, ticket, ws } = party;
    if (ticket.partyPlayerIds.length === 1) {
      party.key = "ktb-duel:" + newId();
      ktbBoundWait(party);
      say("POI Duel: solo player ready for one bot opponent.");
      return true;
    }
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
    // A compatible server may have gone away since the lobby was loaded.
    // Bound the wait even if a stale session or busy server still exists.
    ktbBoundWait(party);
    for (const [member, other] of [[first, party], [party, first]]) {
      member.ws.once("close", () => {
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
  const ktbBotServers = new WeakSet();
  function ktbServerRegistered(session) {
    // Core can reuse a session whose previous match has ended. The new
    // open matchmaking socket is the signal that the slot is available.
    return [...servers].some(server => server.sessionId === session.id && !server.ws.closed);
  }
  function ktbServerSeen(session, botCapable) {
    if (botCapable) ktbBotServers.add(session);
    if (!ktbServers.has(session)) {
      ktbServers.add(session);
      say("POI Duel: 3.6 gameserver confirmed on UDP port " + session.serverPort + (botCapable ? " (PvP and bot)" : " (PvP only)"));
      if (waiting.length) placeWaiting();
    }
  }
  function ktbDuelServers(settingsValue, needsBot = false) {
    // A live event or an administrator running the actual Impact playlist
    // owns the tile. The same numeric id is also reused after Season 3.
    if (!servers.size || ktbEventLock(4019403, settingsValue) || ktbLtmOn("impactDuos", 4019403, settingsValue)) return 0;
    let count = 0;
    for (const server of servers) {
      const session = sessions.get(server.sessionId);
      if (!session || !(needsBot ? ktbBotServers : ktbServers).has(session) || server.forming ||
          server.ws.closed || server.maxPlayers < 2 || reserved(server) || !tournamentTakes(server, 2) ||
          (server.regionField && !allowsServerAssignment(server.regionField, 2))) continue;
      // Duel is assigned as two solo teams. Check the actual server's
      // advertised buckets, including its network version and exclusions.
      if (server.patterns.some(pattern => {
        const bucket = pattern.split(":").slice(0, 3).concat("2").join(":");
        return takesBucket(server, bucket, { anyRegion: true }) && hostsMode(server, bucket, 4019403);
      })) count++;
    }
    return count;
  }
  async function ktbDuelAvailable(dataDir, settingsValue, listing = false) {
    if (!dataDir || !servers.size) return false;
    try {
      const config = JSON.parse(await readKtbMode(ktbPath(dataDir, "ktb-poi-duel.json"), "utf8"));
      if (config?.enabled !== true || String(config.build) !== "4019403") return false;
    } catch (error) {
      if (error.code !== "ENOENT") {
        say("POI Duel: could not read ktb-poi-duel.json. Keeping the normal rotation.");
        return false;
      }
    }
    // A server can register with matchmaking just before its first 2 s
    // capability retry. Only a lobby listing in that window waits for it.
    const deadline = Date.now() + 2200;
    while (listing && Date.now() < deadline && [...servers].some(server =>
        server.ktbCheckUntil > Date.now() && !ktbServers.has(sessions.get(server.sessionId)))) {
      if (ktbDuelServers(settingsValue)) return true;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return ktbDuelServers(settingsValue) > 0;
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
 src=`import { readFile as readKtbMode } from "node:fs/promises";
import { join as ktbPath } from "node:path";
import { ltmEventLock as ktbEventLock, ltmOn as ktbLtmOn } from "../events/ltms.js";
`+src
 src=replace(src,'  function canHost(server, party, bucketId, options = {}) {',`  function canHost(server, party, bucketId, options = {}) {
    if (party.ticket.ktbPoiDuel) {
      const supported = party.ticket.partyPlayerIds.length === 1 ? ktbBotServers : ktbServers;
      if (!supported.has(sessions.get(server.sessionId))) return false;
    }`)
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
 // Newer Core clears persisted assignments as well as in-memory matches.
 const clear=src.includes('if (matches.delete(server.sessionId)) sessions.setMatch?.(server.sessionId, null)')
  ? '' : 'if (matches.get(server.sessionId)?.ktbPoiDuel) matches.delete(server.sessionId);'
 src=replace(src,'    servers.add(server);',`    ${clear}
    const ktbSession = sessions.get(server.sessionId);
    if (Number(ktbSession?.hostBuild) === 4019403 && !ktbSession.remoteHost) server.ktbCheckUntil = Date.now() + 2200;
    servers.add(server);`)
 src=replace(src,'    const partyOnly = isPartyOnlyBucket(bucketId, party.ticket.build)',
  '    const partyOnly = party.ticket.ktbPoiDuel || isPartyOnlyBucket(bucketId, party.ticket.build)')
 src=replace(src,'    const teams = teamsFor(forming.parties, forming.bucketId, server.build) ??',`    const ktbPoiDuel = forming.parties[0].ticket.ktbPoiDuel === true;
    if (ktbPoiDuel) say("POI Duel: reserving " + (forming.players === 1 ? "one player and one bot" : "two opposing players") + " on " + server.sessionId);
    const teams = ktbPoiDuel ? forming.parties[0].ticket.partyPlayerIds.map(id => [[id]])
      : teamsFor(forming.parties, forming.bucketId, server.build) ??`)
 src=replace(src,'    const options = { ...matchOptions,',`    const options = { ...matchOptions,
      ...(ktbPoiDuel ? { "match.option.warmupRequiredPlayerCount": String(forming.players) } : {}),`)
 src=replace(src,'      partyOnly: Boolean(forming.partyOnly), maxPlayers:',`      ktbPoiDuel: forming.parties[0].ticket.ktbPoiDuel === true,
      partyOnly: Boolean(forming.partyOnly), maxPlayers: forming.parties[0].ticket.ktbPoiDuel ? 2 :`)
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
    ktbServerRegistered,
    ktbDuelOffers: new WeakMap(),
    ktbDuelPlayers,
    ktbDuelServers,
    ktbDuelAvailable,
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
      if (session && (!session.ended || matchmaker.ktbServerRegistered(session)) &&
          !session.remoteHost && Number(session.hostBuild) === 4019403 &&
          (!owner || session.hostAccountId === owner) && (!req.session.accountId || session.hostAccountId === req.session.accountId)) {
        ktbServerSeen = true;
        matchmaker.ktbServerSeen(session, req.body.ktbPoiDuelBotCapable === true);
        const players = matchmaker.ktbDuelPlayers(session.id);
        if (players) return res.json({
          ktbServerSeen, ktbPoiDuel: true, ktbPoiDuelBot: players.size === 1, sessionId: session.id, noFill: [...players],
          warmupSeconds: Math.max(10, current.warmupSeconds ?? 10),
          lateJoin: false, open: false, maxPlayers: 2, parties: [],
          bots: players.size === 1 ? {
            count: 1, level: current.bots?.level ?? 5, health: 100, shield: 0,
            quests: current.bots?.eliminationsCountForQuests !== false,
            fights: current.bots?.botFightChance ?? 30, teams: false, noFill: [...players]
          } : null,
          botsMode: { id: "solo", enabled: players.size === 1 }, stormDestructionPercent: 0,
          takenBotNames: takenBotNames(accounts, req.body.botNames)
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
 return replace(src,'const base = { name: "Core-Backend",',
  'const base = { ktbPoiDuel: true, ktbPoiDuelPlaylist: 45, ktbPoiDuelServers: context.matchmaker.ktbDuelServers(context.settings?.get?.()), ktbPoiDuelBotServers: context.matchmaker.ktbDuelServers(context.settings?.get?.(), true), name: "Core-Backend",')
}

const transforms=new Map()
try{
 // A newer independently installed backend can rename a helper. Check
 // imports as well as injection points before enabling any of the routes.
 for(const [file,names] of [
  ['src/accounts/password.js',['isServerAccountName']],
  ['src/accounts/clients.js',['isDedicatedServerToken']],
  ['src/events/ltms.js',['ltmEventLock','ltmOn']],
  ['src/network.js',['isLoopback','requestAddress']]
 ]){
  const source=readFileSync(file,'utf8')
  for(const name of names)if(!source.includes('export const '+name+' =')&&!source.includes('export function '+name+'('))
   throw Error('missing '+name)
 }
 for(const [file,fn] of [
  ['src/services/fortnite/cloudstorage.js',cloudStorage],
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
 if(isMainThread)console.info('[KTB] Season 3 POI Duel LTM support loaded')
}catch(error){
 transforms.clear()
 if(isMainThread)console.warn('[KTB] POI Duel unavailable on this Core backend:',error.message)
}

exports.patch=function(url,result){
 const fn=transforms.get(url)
 if(!fn||result.format!=='module'||result.source==null)return result
 return {...result,source:fn(Buffer.from(result.source).toString('utf8'))}
}
