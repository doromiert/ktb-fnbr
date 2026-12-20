# CoreV2 changes

Kiedyś To Było changes four files relative to [CoreV2 1996ab2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394). The patch includes upstream context. CoreV2 copyright remains with its contributors and the patch is distributed under [GPL version 3](LICENSE). Changes prepared on 2026-12-20.

* CoreAthenaBotController.cpp and its header handle bot decisions, combat pacing, building, looting, voice orders and status.
* CoreAthenaBotManager.cpp changes team and match handling.
* BotRoaming.h adds movement and destination selection.

Run `python3 prepare-bots.py` from the repository root. Applying it again checks the patch in reverse without modifying the tree. For a clean rebuild after header changes, move aside the Linux cross-compiler's bot-build/obj directory. The patch targets the pinned source only. Keep the matching sources and license available if redistributing builds.

## Close-range encounters

When bot fights are enabled, a standing enemy with a usable weapon or recent shots can enter target selection regardless of fear. The radius is 10 m within 40 m of a human, tapering to 6 m farther away. A shot within 8 m cues a turn. A rival alongside the bot within 6 m has a wider visibility cone. Both still require line of sight. A bot that just took a hit from a visible player can switch to a rival closer than 65% of the player's distance.

Fearful bots try to give ground while aiming, checking for a wall, a drop or a teammate's exclusion zone behind them. This is a movement preference. Storm movement, stairs and weapon availability can take priority.

After running `python3 prepare-bots.py`, use `./bot-build/test-fear` with Clang and Bash to check the decision rules. The Salty Springs case models a rival 5 m away and a human 21 m away. It does not simulate full matches or sight traces.
