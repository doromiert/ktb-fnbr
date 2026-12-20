# CoreV2 changes

Kiedyś To Było changes four files relative to [CoreV2 1996ab2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394). The patch includes upstream context. CoreV2 copyright remains with its contributors and the patch is distributed under [GPL version 3](LICENSE). Changes prepared on 2026-12-20.

* CoreAthenaBotController.cpp and its header handle bot decisions, combat pacing, building, looting, voice orders and status.
* CoreAthenaBotManager.cpp changes team and match handling.
* BotRoaming.h adds movement and destination selection.

Run `python3 prepare-bots.py` from the repository root. Applying it again checks the patch in reverse without modifying the tree. For a clean rebuild after header changes, move aside the Linux cross-compiler's bot-build/obj directory. The patch targets the pinned source only. Keep the matching sources and license available if redistributing builds.
