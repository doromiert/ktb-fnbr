# Radarnite 14.x steering adapter

This source experiment exercises the same [KTB decisions](../../policy/KtbBotPolicy.h) used by the Core server. It targets the ground steering callback in [Radarnite's Reboot server at c03fc8f](https://github.com/Radarnite/radarnite-launcher/blob/c03fc8ff14a8403faad07315b6e9d159cbbe2f28/gameserver-reboot/Project%20Reboot%203.0/bots.h#L1876-L1880). That callback runs only on the 14.x AI controller path. KTB beta 1.11 launches stock Radarnite with its own bots. A server maintainer would need to rebuild and validate a fork to use this adapter.

## What carries over

- Visible enemies keep a modest preference while already targeted. The original team filter, sight test and 60 m limit still apply.
- A per-bot health history feeds KTB's injury and recent damage rules. Injured bots stop farther from an opponent when carrying a ranged weapon. Melee reach stays at 1.5 m.
- The unarmed loot search ranks wanted guns and matching ammunition by travel cost within the original 50 m limit. Pickup interaction uses physical distance and the floor check, so a discount in the ranking cannot give extra reach.
- Reaching the horizontal coordinates of a goal on another floor no longer counts as arrival.

The adapter uses only observations already available to this callback. It leaves weapon firing, navigation, storm response, construction and matchmaking to the server. It does not expose the full KTB bot settings or support later runtime versions.

## Reproduce the test

From the repository root with Python 3.10 or later, Git and a C++17 compiler, run the first test independently and the second against an unmodified server checkout.

```sh
bot-build/test-radarnite
bots="/path/to/radarnite-launcher/gameserver-reboot/Project Reboot 3.0/bots.h"
bot-build/test-radarnite "$bots"
```

The second command verifies the source after normalizing Windows line endings, applies the patch to a temporary copy and compiles the changed decision block against simulated game observations. It tests team and visibility filtering, target retention, damage response, melee range, weapon and ammunition selection, floor separation, interaction range and unreachable loot. It also checks that a mismatched input and an existing destination are rejected. This is a source integration test. Live server build and match testing remain open.

To inspect the generated headers in a new directory, run `python3 bot-build/adapters/radarnite/stage.py "$bots" ./radarnite-overlay`. The output contains `bots.h`, `KtbRadarnitePolicy.h` and `KtbBotPolicy.h`. The input checkout and installed launcher stay untouched.

The upstream excerpts in `steering.patch` are from Project Reboot, copyright 2023 Milxnor, under the [BSD 3-Clause license](LICENSE.radarnite). The KTB policy and adapter are GPL-3.0-only. Retain the applicable notices and source when distributing a modified server.
