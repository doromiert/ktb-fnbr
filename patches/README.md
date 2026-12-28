# CoreV2 changes

The Chapter 1 patch, `corev2-classic.patch`, targets [CoreV2 1996ab2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394). The patch includes upstream context. CoreV2 copyright remains with its contributors and the patch is distributed under [GPL version 3](LICENSE). The chapter profile below uses a different revision.

* CoreAthenaBotController.cpp and its header handle bot decisions, combat pacing, building, looting, voice orders and status.
* CoreAthenaBotManager.cpp changes team and match handling, including local solo pause.
* FortPlayerControllerBuilding.cpp reports nearby player construction to the bots.
* GameEngine.cpp keeps the pause control responsive when simulation time stops.
* BotRoaming.h adds movement and destination selection.
* BotCrowd.h handles the optional higher population and allocation of bot teams.
* In v3.6, FortGameModeAthena.cpp uses the backend's POI Duel flag to set a two-player warmup, a short flight over one named location and a storm centered on its bounds. See [POI Duel setup](../desktop/README.md#poi-duel).
* Only standard Battle Royale Solo, Duos and Squads give jeyphr a rocket launcher with unlimited reserve ammunition and restrict pickups to health and shield items. POI Duel and other modes use normal bot inventories and pickups.

Run `python3 prepare-bots.py --classic` from the repository root for Chapter 1. Applying it again checks the patch in reverse without modifying the tree. For a clean rebuild after header changes, move aside the Linux cross-compiler's bot-build/obj directory. The patch targets the pinned source only. Keep the matching sources and license available if redistributing builds.

## Checking a return flight in POI Duel

On v3.6 the first warmup deadline expires before the second flight. The host gives each return flight a fresh countdown and a short window for both players to acknowledge possession. A controller can report the bus as its view target while still spectating. The client samples the normal first-flight camera and uses a local camera only if a later flight puts the view too close to the bus. Possessing the new pawn releases that camera.

On the first drop, look for the client's “recorded first-drop level setup” messages for terrain, POIs and buildings. On later flights, compare the client's boarding, host package and visible level counts with the host's per-player visible level counts. The client can recreate an absent stream only when the first drop established its class and placement convention and the destination has an unambiguous package name. It leaves the global streaming distances alone. A successful request alone does not establish that collision is present. Check a distant drop and a return to a previously visited area after both winning and losing a round.

On each drop, check both “starts with 200 each of wood, stone and metal” messages and confirm that spending materials does not trigger a refill. Solo Duel uses the bot's building inventory for this grant. A two-person lobby uses both players' inventories.

## Chapter runtime

`corev2.patch` targets [CoreV2 ca099f9](https://github.com/PongooDev/CoreV2/tree/ca099f9f5dd3925057f490f380702a4f72d21da2). The build uses a patched server and a separate matching stock tree for client components. The host enables advanced player bots on the configured changelists and BR playlists. Special NPCs keep their own behavior. Decisions shared across engine versions live in [KtbBotPolicy.h](../bot-build/policy/KtbBotPolicy.h).

From a Linux build host with Python 3.12+, Git, Node.js 24, .NET 10, Clang and lld-link (tested with LLVM 21.1.8), set `KTB_SDK` to an x64 xwin SDK as described in the [build instructions](../README.md#build-the-host-patch). Run the following in a fresh checkout. The output path must be new.

```sh
python3 prepare-bots.py
./bot-build/test-policy
./bot-build/test-chapters
./bot-build/build-chapters "$PWD/out/runtimes/core-chapters"
```

The builder uses temporary source trees. For local mirrors, set `KTB_CORE_SRC`, `KTB_MINHOOK_SRC`, `KTB_LAUNCHER_SRC`, `KTB_BACKEND_SRC` and `KTB_BACKEND_DEPS` to the corresponding repositories or dependency directory. Keep both patches, the policy header, build scripts and the corresponding sources with redistributed builds. Use a separate tree or an explicit `--out` when switching between classic and chapter profiles.

## Local solo pause

Open the in-game menu during a local Battle Royale match to pause the simulation. Closing the menu resumes play. Opening the inventory alone leaves play running. This experimental feature requires the local player to be the only connected human, with living bots and a match in progress. A second connection cancels the pause. It does not apply to the lobby, warmup or remote servers.

The patched server reads new panel events in the local FortniteGame.log on a worker and checks that the current process owns the local match port. It only sets the world’s native pauser if the build exposes that property. Builds without the menu events or UDP ownership information continue normally. No client DLL change is required. Run `./bot-build/test-pause` after preparing sources to verify menu and player-count handling. Actual pause, resume and guest behavior still need a live match check.

## Experimental large matches

In Match Controls, a bot limit up to 100 follows Core's usual rules. Values from 101 through 300 set a total population target for standard Chapter 1 Solo, Duos and Squads on the patched local server. KTB stores that target in `PrivateBots/KtbMatchSize.txt` under Core-Launcher's local application data. Core still reads 100 through the backend. A lower per-mode count, disabled bots or a smaller playlist prevents expansion. The server reads the local file when a player enters warmup. Saving a limit of 100 or less clears it.

Extra bot teams use the engine team number plus a server-side group index. Human teams keep their own slots. Team fill takes priority and only whole opposing teams spawn. A 300 target with one human and fill on should yield 299 opponents in Solo, 150 pairs in Duos or 75 squads. The warmup allows roughly 35 seconds at 300, with a fixed deadline even if spawning stalls. Check the server log for “the bus leaves with” to see the actual population. Network admission for humans is unchanged. Engine features that only read the replicated team number may still group unrelated bots.

Run `./bot-build/test-crowd` with a host C++ compiler and linker to simulate allocation across all expanded limits.

## Close-range encounters

When bot fights are enabled, a standing enemy with a usable weapon or recent shots can enter target selection regardless of fear. The radius is 10 m within 40 m of a human, tapering to 6 m at 140 m and 2.3 m at 180 m before the final ten competitors. A shot within 8 m cues a turn. A rival alongside the bot within 6 m has a wider visibility cone. Both still require line of sight. A bot that just took a hit from a visible player can switch to a rival closer than 65% of the player's distance. Final-ten human pursuit overrides these bot-fight rules.

Fearful bots try to give ground while aiming, checking for a wall, a drop or a teammate's exclusion zone behind them. This is a movement preference. Storm movement, stairs and weapon availability can take priority.

After running `python3 prepare-bots.py`, use `./bot-build/test-fear` with Clang and Bash to check the decision rules. The Salty Springs case models a rival 5 m away and a human 21 m away. It does not simulate full matches or sight traces.

## Perception and tactics

Bots estimate movement from the last two sightings. Prediction slows to a stop within 0.8 seconds and includes a small sideways error. Search time varies, capped at 7.5 seconds. Doubling back after breaking sight can fool a pursuer. Longer-range hunts steer toward an approximate area for up to nine seconds.

Bots compare up to three candidates with sight traces. Within 35 m, low health makes a target more attractive. Bots can also notice another bot healing, reloading or firing at someone else. Bolder bots close distance during an opening. Some stop short of a sound and watch the approach. Running players and bots make footstep cues. Building, healing and chest cues come from bot actions. These are server-side approximations of noise, independent of voice chat.

During a fight, bots occasionally test up to four nearby positions for reachable cover with ground support and a clear side peek. After taking damage, a cautious bot may break contact, wait for the healing cooldown, use a consumable and reappear at the edge. Skilled builders can try a second ramp or a recovery box. A bot can briefly open and reset its own window, or attempt normal wall placement after a nearby enemy wall breaks. Materials and placement rules still apply.

Run `./bot-build/test-instinct` after preparing sources to check the decision rules with Clang. A match is required to assess navigation, timing, building placement and actual combat balance.

## Bot names

The match shuffle mixes AI references and jokes into the usual tags. The server still skips names in use or reported as taken by the backend. To add private names, create `KtbLocalNames.inc` beside `CoreAthenaBotManager.cpp` in the prepared source tree. Put comma-separated wide string literals in it, such as `L"Loot Goblin", L"One More Game",`. Recompile the manager after editing the list. Names appear in matches and are embedded in your local server DLL.

The shuffle reserves one slot in five for themed names while available. Run `./bot-build/test-names` with Clang to check the order and uniqueness of name indices.

## Looting and movement

After four seconds on the ground without a usable weapon, a bot can take a short harvesting detour for one wall. It checks nearby props within 4.6 m, favors useful materials per pickaxe swing and skips anything above 150 health. A single stack must cover the cost of the wall. It gives each prop up to 2.8 seconds and checks for a reachable gun within 6.5 m every 0.4 seconds while harvesting. Danger, healing and storm movement take priority.

An unarmed bot fleeing a threat keeps moving for up to three seconds after losing sight. It favors supported routes away from the last known danger and can spend its own materials on a single wall facing the shooter. If the way out is blocked, a sidestep no longer sends the bot back to where the dodge began.

Bots remember the last five rooms where they found loot for 42 seconds. A room is approximated by distance and floor height. Nearby pickups still count, and a bot looking for its first weapon can revisit a room. Between fights, armed bots scan longer routes and harvest useful props along the way. Caution, ambush preference and fort building change how often they look around and how many materials they try to carry.

A goal directly above or below the bot still needs a route. Nearby destinations on another floor require a complete path to that level. If a chest blocks the target tile, the bot tries an adjacent approach. When stalled against a wall, it checks up to 9.6 m to either side for a doorway or gap with enough clearance and ground on both sides. It lines up, opens a closed door within reach and walks through. Fighting or changing goals cancels the detour.

Routine farming skips structural pieces. Loot and chests no longer trigger vertical pickaxe shortcuts. After repeated stalls a bot can still clear a prop or drop through a roof onto supported ground. A bot caught in the storm can also breach a solid wall. Doors, stairs and floors stay protected during navigation. Combat fire on enemy cover uses separate rules. Run `./bot-build/test-navigation` and `./bot-build/test-harvest` for the decision and classification checks.

Repeated attempts to escape the same spot share a budget of two interventions in 32 seconds, including at most one ramp. Moving to a different area or floor refreshes it. Storm escapes take priority. A bot gives up on a healing pickup after nine seconds of pursuit without getting at least 1.25 m closer. Time spent fighting does not count toward that limit. Run `./bot-build/test-route` and `./bot-build/test-downtime` to check these rules.

## Weapon choices

Bots weigh loaded rounds, effective range, time until a gun can fire, reload and swap delays, and whether the target is exposed or behind a structure. A loaded SMG can follow a slow pump shot. A nearly empty SMG can give way to a rifle during a chase. The existing warning shots and fire delays still apply. Run `./bot-build/test-weapons` to check those decisions.

## Healing and counterplay

When the area seems quiet, bots can use medicine or shields in the open. For a recently seen opponent or nearby sound they check whether cover blocks both head and body from the remembered direction. An unidentified recent hit makes them more cautious. Long heals need a longer quiet interval than quick shields. If exposed, they can step behind nearby cover, build protection or defer the item. They check again during use and before spending it. Damage, a visible enemy or loss of protection can interrupt the heal.

Bots prioritize an enemy they see using a heal within 45 m. Close healing sounds within 9 m can prompt investigation or extend the memory of a previously seen opponent. The human signal uses an active ability or a matching use animation when the ability state is unavailable. Holding a potion alone is insufficient. A healthy bot can push instead of waiting to peek or replacing the enemy wall. The bot still needs a clear shot to damage the player.

Run `./bot-build/test-healing` to check the safety decisions and target weighting. Compare `[quiet]`, `[covered]`, `interrupts healing` and `notices a` in server logs. Confirm actual player ability and montage timing in a live match.

## Editing an exit

Bots can open a wide corner with a single four-tile swipe or cut an L-shaped corner to leave a triangular opening. They favor the triangle near the edge of a panel or when ambushing. Both edits can be mirrored. A centered arch is a fallback. Before editing, bots check the approach, landing and reserved areas. After editing, they trace both edges of the opening at body and head height and steer through the clear lane for up to 2.25 seconds.

A wounded bot can finish an enclosed box with a roof and an inside ramp when it has enough materials. It keeps the wall closed during healing, checks for another usable item, then looks for a side exit away from the last known threat. It can leave with a loaded shotgun or SMG. A blocked exit gets a second collision check before the bot tries another panel. Damage and visible opponents interrupt recovery. Ordinary path edits still require an obstruction or a stuck bot, and fresh defensive walls have a short grace period outside storm escapes.

Run `./bot-build/test-arch` to check the decision rules. In server logs, compare `edits own wall` and `starts healing box exit` with `edited passage: crossed` or `edited passage: interrupted`. The latter two describe the observed position relative to the opening. Use a live match to check collision, ramp placement and orientation.

## Forts during nearby fights and at 50 players

Within 90 m of a human, seeing multiple nearby opponents or staying in contact with an opponent for 1.55 seconds can trigger a fort earlier. Ambush bots wait 2.4 seconds on single targets. These decisions use existing sight checks and still require an appropriate range, enough materials and room to build.

At 50 survivors, including humans, armed bots start building on sustained contact in addition to taking damage and reloading. The compact layout uses a front wall, one or two side walls and a ramp. The wider layout adds a second firing position for six pieces total. Both leave the rear open. Bots move to the low end before placing the main ramp, then try to shoot over the wall. Retreats and recovery still use a quick shield or a closed box.

Bots spend real materials, switching stacks between pieces when needed. They gather extra materials between fights. Terrain, the structural grid and nearby builds can limit the finished layout. Run `./bot-build/test-forts` for decision checks. Search server logs for `finished ramp fort` and `finished wide fort` to see successful placements versus queued pieces and the remaining player count.

## Final ten competitors

The server counts living players and bots together. At ten or fewer survivors, each landed bot with an enemy human to pursue drops its bot target and focuses exclusively on human opponents. In Solo this starts with you and nine bots. Bots prefer standing players and close the distance even beyond normal hunting range. They use the player’s position for movement and need a clear shot to fire at the player. When no enemy human remains, normal target selection resumes.

A bot checks whether it has made progress toward the player over roughly three seconds. A new path alone does not count. A stalled bot can use an entrance or ramp, try a side route with ground under it or, after repeated stalls, break through an eligible wall. Storm escape and urgent healing can still interrupt the push.

With enough materials for eight pieces, clear space and structural grid support, bots can build a ramp behind two walls, climb to a landing, turn 90 degrees up a second ramp and extend a floor for a firing position. A missing ramp, blocked floor or failed climb cancels the sequence. Older builds without grid queries use the simpler forts.

In a fresh server log, look for `pursues … in the final ten` when a chase starts out of sight. A bot already engaging a visible player may skip that message. The placement checks in `./bot-build/test-endgame` cover geometry. Confirm pursuit, collisions and recovery in a live match.

## Breaking cover and supports

After losing sight, an armed bot checks the remembered firing lane before topping up its magazine. In local fights it can fire at hostile player builds within 65 m for up to 5.5 seconds, bounded by sight memory. Hearing a previously seen enemy healing can extend that window to ten seconds from the last sighting. Ordinary map walls and distant duels normally keep the four-second, 45 m limits. Rifles and SMGs can sustain longer bursts against player builds. The shots spend ammo, keep normal spread and have to hit the intended piece. The bot keeps its original reaction timer while shooting the obstruction. A sighting after more than a second triggers a fresh reaction. Doors and friendly builds stay available for interaction and edits.

Against an elevated opponent, bots trace toward the bottom and sides of the build and favor weaker, lower enemy pieces near the last sighting. Each attempt normally lasts up to 2.6 seconds. Opposing bots in the final ten scan a wider area, favor rifles and SMGs against exposed supports and can commit for 3.6 seconds at a time within 90 m, for up to six seconds after losing sight. A support is an estimate based on visible geometry. The game decides whether the rest falls when a piece breaks. Remote bot duels skip this tactic.

Run `./bot-build/test-instinct` and `./bot-build/test-breach` for the decision checks. In a server log, search for `breach hit` and `support hit` to see which pieces took damage. Each bot reports at most one such hit per second.

## Distant bot fights

A nearby fight keeps normal speed when a human can plausibly see either bot. The server approximates this with a 90 m range, horizontal view direction and a trace to the human’s eye height. Within 12 m the trace alone is enough. Each bot checks at most once every 0.4 seconds and retains visibility for 1.25 seconds. This does not grant bots knowledge of a human target. The server cannot reproduce the exact third-person camera.

Unseen AI opponents are less likely to start fights or investigate a burst, even in the next room. The range filter still uses the nearer participant, with a stable preference per opponent. Self-defense, protecting a revive and continuing an engagement bypass the initiation filter. A human participant, bots on a human team and bots in the final ten are exempt from the extra pacing.

Cautious armed bots can break contact for 3–6 seconds, using a single wall facing the threat when there is space and material. They continue moving away from its last visible position after breaking sight. Recent damage, low health and distance from the action favor withdrawal. Higher storm aggression favors standing and fighting.

The survivor target moves from 100% of the observed starting bot population to 88%, 71%, 51% and 29% at the ends of circles one through four. For 99 bots, the aim is about 70 entering circle three. Falling behind this curve reduces unseen fight starts and lengthens pauses between shots. Ten percentage points below target gives the strongest response. The extra pacing ends at circle five. No damage or elimination is suppressed. Run `./bot-build/test-fear` to check the curve and targeting rules.

During travel, bots check the next 2.15 m for unsupported drops. A turn along the edge requires ground under both the midpoint and the far end. When every direction looks unsafe the bot stops and retries. This applies to both navigation paths and direct steering. Run `./bot-build/test-navigation` for the turn selection checks.

## Storm progression

Near the live storm edge, bots measure how far they move toward safety over 1.25 seconds. If they gain less than 1.6 m, they check the terrain one building tile ahead. A steep rise can trigger up to two connected stairs using the bot's own materials and the normal building rules. The bot walks up the stairs it placed while navigation updates. If it can't build, it looks for a short step on supported ground that brings it closer to safety. Longer detours remain available farther inside the circle.

The aggression threshold for starting bot fights and investigating gunfire begins at 0.55×. Each completed circle adds 0.15×, up to 1.60× after seven circles. Holding and shrinking count together. With ten or fewer competitors alive, the multiplier stays at or above 1.00×. The bot fight setting controls the base threshold, but a bot pursuing a human in the final ten ignores bot targets altogether. Weapon damage and aim are unchanged.
