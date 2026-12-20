# CoreV2 changes

Kiedyś To Było changes four files relative to [CoreV2 1996ab2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394). The patch includes upstream context. CoreV2 copyright remains with its contributors and the patch is distributed under [GPL version 3](LICENSE). Changes prepared on 2026-12-20.

* CoreAthenaBotController.cpp and its header handle bot decisions, combat pacing, building, looting, voice orders and status.
* CoreAthenaBotManager.cpp changes team and match handling.
* BotRoaming.h adds movement and destination selection.

Run `python3 prepare-bots.py` from the repository root. Applying it again checks the patch in reverse without modifying the tree. For a clean rebuild after header changes, move aside the Linux cross-compiler's bot-build/obj directory. The patch targets the pinned source only. Keep the matching sources and license available if redistributing builds.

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

Bots check whether the next stretch of their path crosses a recent wall they built. With a clear landing, they can edit an arch before getting stuck or convert a window into an exit. They remember the opening and steer through its center while the navigation mesh updates. A nearby threat can delay the edit unless the storm forces movement. If traversal fails, normal recovery resumes after 2.25 seconds. Run `./bot-build/test-arch` to check crossing, combat and alignment decisions.

## Distant bot fights

When both opponents are bots away from human teams, short bursts are followed by pauses. The delay scales from zero at 90 m to 1.8–3.4 seconds at 180 m, measured from the closer combatant to the nearest living human. Shotguns and slow weapons pause after one round. The extra delay clears on switching to a player or entering nearby combat. The last ten bots fight at ordinary speed. Distance approximates what players can see. The code does not test the camera view.

## Storm progression

The aggression threshold for starting bot fights and investigating gunfire begins at 0.55×. Each completed circle adds 0.15×, up to 1.60× after seven circles. Holding and shrinking count together. With ten or fewer bots alive, the multiplier stays at or above 1.00×. The bot fight setting still controls the base threshold. Retaliation, immediate close threats, weapon damage and aim retain their existing rules.
