# CoreV2 changes

Kiedyś To Było changes seven files relative to [CoreV2 1996ab2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394). The patch includes upstream context. CoreV2 copyright remains with its contributors and the patch is distributed under [GPL version 3](LICENSE). Changes prepared on 2026-12-21.

* CoreAthenaBotController.cpp and its header handle bot decisions, combat pacing, building, looting, voice orders and status.
* CoreAthenaBotManager.cpp changes team and match handling, including local solo pause.
* FortPlayerControllerBuilding.cpp reports nearby player construction to the bots.
* GameEngine.cpp keeps the pause control responsive when simulation time stops.
* BotRoaming.h adds movement and destination selection.
* BotCrowd.h handles the optional higher population and allocation of bot teams.

Run `python3 prepare-bots.py` from the repository root. Applying it again checks the patch in reverse without modifying the tree. For a clean rebuild after header changes, move aside the Linux cross-compiler's bot-build/obj directory. The patch targets the pinned source only. Keep the matching sources and license available if redistributing builds.

## Local solo pause

Open the in-game menu during a local Battle Royale match to pause the simulation. Closing the menu resumes play. Opening the inventory alone leaves play running. This experimental feature requires the local player to be the only connected human, with living bots and a match in progress. A second connection cancels the pause. It does not apply to the lobby, warmup or remote servers.

The patched server reads new panel events in the local FortniteGame.log on a worker and checks that the current process owns the local match port. It only sets the world’s native pauser if the build exposes that property. Builds without the menu events or UDP ownership information continue normally. No client DLL change is required. Run `./bot-build/test-pause` after preparing sources to verify menu and player-count handling. Actual pause, resume and guest behavior still need a live match check.

## Experimental large matches

In Match Controls, a bot limit up to 100 follows Core's usual rules. Values from 101 through 300 set a total population target for standard Chapter 1 Solo, Duos and Squads on the patched local server. KTB stores that target in `PrivateBots/KtbMatchSize.txt` under Core-Launcher's local application data. Core still reads 100 through the backend. A lower per-mode count, disabled bots or a smaller playlist prevents expansion. The server reads the local file when a player enters warmup. Saving a limit of 100 or less clears it.

Extra bot teams use the engine team number plus a server-side group index. Human teams keep their own slots. Team fill takes priority and only whole opposing teams spawn. A 300 target with one human and fill on should yield 299 opponents in Solo, 150 pairs in Duos or 75 squads. The warmup allows roughly 35 seconds at 300, with a fixed deadline even if spawning stalls. Check the server log for “the bus leaves with” to see the actual population. Network admission for humans is unchanged. Engine features that only read the replicated team number may still group unrelated bots.

Run `./bot-build/test-crowd` with a host C++ compiler and linker to simulate allocation across all expanded limits.

## Close-range encounters

When bot fights are enabled, a standing enemy with a usable weapon or recent shots can enter target selection regardless of fear. The radius is 10 m within 40 m of a human, tapering to 6 m at 140 m and 2.3 m at 180 m before the final ten bots. A shot within 8 m cues a turn. A rival alongside the bot within 6 m has a wider visibility cone. Both still require line of sight. A bot that just took a hit from a visible player can switch to a rival closer than 65% of the player's distance.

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

## Editing an exit

A route crossing a wall can trigger an arch only when a trace hits that panel. New cover gets 1.65 seconds to settle. Storm escapes and bots already stuck can skip that wait. Window peeks wait for weapon readiness and a pause in incoming damage. Bots with a clear view keep their firing lane.

Bots check whether the next stretch of their path crosses a recent wall they built. With a clear landing, they can edit an arch before getting stuck or convert a window into an exit. They remember the opening and steer through its center while the navigation mesh updates. A nearby threat can delay the edit unless the storm forces movement. If traversal fails, normal recovery resumes after 2.25 seconds. Run `./bot-build/test-arch` to check crossing, combat and alignment decisions.

## Forts at 50 players

At 50 survivors, including humans, armed bots start building on sustained contact in addition to taking damage and reloading. The compact layout uses a front wall, one or two side walls and a ramp. The wider layout adds a second firing position for six pieces total. Both leave the rear open. Bots move to the low end before placing the main ramp, then try to shoot over the wall. Retreats and recovery still use a quick shield or a closed box.

Bots spend real materials, switching stacks between pieces when needed. They gather extra materials between fights. Terrain, the structural grid and nearby builds can limit the finished layout. Run `./bot-build/test-forts` for decision checks. Search server logs for `finished ramp fort` and `finished wide fort` to see successful placements versus queued pieces and the remaining player count.

## Last ten bots

With one to ten bots alive, landed opponents with a loaded or reloadable gun prioritize pursuit over optional loot and harvesting. They can look for a player within 450 m and approach a randomized spot near the player or a recent construction sound within 95 m. This gives them a search area. They still need sight to aim at a player. Storm movement, revives and emergency healing take priority. Bots on a human team keep following team orders.

With enough materials for eight pieces, clear space and structural grid support, bots can build a ramp behind two walls, climb to a landing, turn 90 degrees up a second ramp and extend a floor for a firing position. A missing ramp, blocked floor or failed climb cancels the sequence. Older builds without grid queries use the simpler forts.

Run `./bot-build/test-endgame` to check the pursuit, support and placement rules, including both turn directions on all four grid axes. Look for `goes after`, `finished 90 turn`, `abandons 90 turn` and `support hit` in a fresh server log. The placement tests exercise geometry. Actual movement and collisions require a live match.

## Breaking cover and supports

After losing sight of an opponent within 45 m, an armed bot can fire at an enemy build or a destructible wall along the remembered line for up to four seconds. The bot keeps its original reaction timer while shooting the obstruction. A sighting after more than a second triggers a fresh reaction. Doors and friendly builds stay available for interaction and edits.

Against an elevated opponent, bots trace toward the bottom and sides of the build and favor weaker, lower enemy pieces near the last sighting. Each attempt normally lasts up to 2.6 seconds. The last ten opposing bots scan a wider area, favor rifles and SMGs against exposed supports and can commit for 3.6 seconds at a time within 90 m, for up to six seconds after losing sight. A support is an estimate based on visible geometry. The game decides whether the rest falls when a piece breaks. Remote bot duels skip this tactic.

Run `./bot-build/test-instinct` for the decision checks. In a server log, search for `breach hit` and `support hit` to see which pieces took damage. The first 80 ordinary hits are logged per server process. Late support shots have a separate per-bot log timer.

## Distant bot fights

New fights between bots also depend on how far both opponents are from the nearest human. Within 90 m current targeting applies. During the first circle, about half of otherwise eligible initiators engage at 180 m, one in ten at 360 m, and two in a hundred at 700 m. Each bot keeps the same preference for a given opponent throughout the match. Storm progression expands that range. The distance rule exempts the last ten bots, human teammates, ongoing duels, self-defense and attempts to protect a revive.

Cautious armed bots can break contact for 3–6 seconds, using a single wall facing the threat when there is space and material. They continue moving away from its last visible position after breaking sight. Recent damage, low health and distance from the action favor withdrawal. Higher storm aggression favors standing and fighting.

Bot-only encounters slow down beyond 90 m from the nearest human to either combatant. At 180 m the base delay is 1.8–3.4 seconds. In circle one, bots pause for 2.6 times that delay, rising to 5.4 times if the field is down to 65 bots. They fire one round per exchange past 135 m while the extra pacing is active. The survivor targets are 80, 60, 40 and 20 over the first four circles. This extra delay fades by circle five. Switching to close action or a player clears the delay. Briefly losing a target does not. The last ten bots fight at ordinary speed. Distance approximates what players can see.

## Storm progression

The aggression threshold for starting bot fights and investigating gunfire begins at 0.55×. Each completed circle adds 0.15×, up to 1.60× after seven circles. Holding and shrinking count together. With ten or fewer bots alive, the multiplier stays at or above 1.00×. The bot fight setting still controls the base threshold. Weapon damage and aim are unchanged.
