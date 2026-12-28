# KTB desktop · beta-1.17

For development, run `./preview` or `./preview --fullscreen` from this directory. The Linux development installation expects Electron and the local KTB runtime in `$KTB_HOME` (defaults to `~/Games/Fortnite-S1`). Set `KTB_CORE` to override the Core data directory.

Arrow keys or the D-pad move across seasons. Enter or A opens Play or Download. M or X opens Manage. Page Up and Page Down or the shoulder buttons switch tabs. Escape or B goes back. F11 or Alt+Enter toggles fullscreen.

On Windows, drag the KTB header to move the window or double-click it to maximize and restore. The buttons on the right minimize, maximize or restore, and close the launcher.

## Chapter support

Every season from **Season 0** through **Fortnite Infinite** has a download in the install manager. Choose **Download**, pick a version and confirm the transfer. Importing an existing folder is optional. Some older hotfixes have no complete public source and appear only in the optional folder picker.

* **Season 0** includes [v1.1, CL-3532353](https://archive.org/details/fortnite-cert-cl-3532353-1.-7z) and [v1.2, CL-3541083](https://archive.org/details/fn-v0-archive) for Save the World. Core uses the community name v1.1 for the unnumbered Cert build. With local hosting set to Battle Royale only, KTB starts one Save the World server for either of these sessions. For Battle Royale, choose [v1.7.2, CL-3700114](https://archive.org/details/fn-v0-archive), from before [the v1.8 storm wall update](https://www.fortnite.com/news/fortnitemares-update-1-8-patch-notes).
* **Season 3 Remix** requires only Season 3 v3.6 (CL-4019403). Its visual settings are built in. Seasons 1 and 2 can stay uninstalled. Players and KTB bots get 25% less bullet spread. Shotguns, snipers, SMGs, the LMG and the minigun keep their original spread. With depth of field enabled, aiming a sniper or Hunting Rifle moves the start of distant blur from 150 m to 500 m. Releasing aim restores normal focus. Launch it from **KTB Remix**. The regular Season 3 card still launches stock play.
* **Chapter 2 with KTB bots** supports 26 specific builds from 11.00 through 14.00. Download the build, then select **Set up → Install runtime** on Windows or Linux. KTB verifies the chapter bundle and installs it under `runtimes/core-chapters` in the KTB root. This leaves Chapter 1 and its settings in place. If setup reports a pre-existing, incomplete bundle, close the chapter session and move that directory aside before retrying.
* **Radarnite** covers other known changelists from 11.x through 19.x. Select **Set up → Install runtime** to download and verify [Radarnite 3.0.13](https://github.com/Radarnite/radarnite-launcher/releases/tag/v3.0.13). KTB keeps the portable runtime in `runtimes/radarnite`. Pressing Play links only the selected build into its library, without copying game files. KTB can also detect an existing default installation pointing to a folder of `CL-<number>` directories. Radarnite supplies its own bots. Match support for 16.x through 19.x is experimental. Keep Bots AI off for 17.50.
* **Install only** means the build has no bundled match host. Use **Download** to install it. To reuse an existing copy, choose **Add local build** and select a folder containing both `Engine` and `FortniteGame`. Removing a local reference keeps the original files.
* **Link** lets you choose a trusted launcher already configured for that exact changelist. **Open** starts it after confirmation. A changed executable must be selected again. KTB passes `KTB_BUILD` (numeric changelist), `KTB_VERSION` and `KTB_GAME_DIR` in the environment. The selected application is responsible for compatibility, hosting and bots. Manage lets you change or unlink it.
* **Play live** opens the current game through Xbox Cloud Gaming or Epic. It does not launch a historical build or a KTB match.

The [Radarnite](../bot-build/adapters/radarnite/) and [Velora](../bot-build/adapters/velora/) source adapters test individual decisions from KTB's bot policy. Neither is included in the downloaded servers.

KTB selects the runtime by changelist. Two builds with the same version label can need different hosts. The chapter add-on contains the host, server, client components and local backend. It contains no game installation or news and tournament artwork. Some optional menu tiles can be blank. For source builds see [chapter runtime](../patches/README.md#chapter-runtime).

## Verify the portable launcher

The optional scanner test uses an existing copy of the pinned portable ZIP and 7-Zip. Run it from the desktop directory with a new, empty destination path. The test creates temporary client version markers and verifies that the launcher's own scanner reports the exact version, changelist and advertised match status for every assigned build. It never starts a match.

On Linux, point KTB_TEST_7ZIP at 7zz and use an isolated Wine prefix with a display. Run the scanner in the same Wine environment as the test library, with its normal Z drive mapping.

```sh
node packaging/check-radarnite.cjs prepare "$ZIP" "$NEW_DIRECTORY"
wine "$NEW_DIRECTORY/runtimes/radarnite/RadarniteLauncher.exe" --scan > "$NEW_DIRECTORY/scan.log"
node packaging/check-radarnite.cjs verify "$NEW_DIRECTORY/scan.log"
```

## Playing a match

On Windows, download a build and press **Play**. On Linux, run the initial Core setup and register your builds first. KTB uses the selected build, account and hosting settings. The local Battle Royale slot starts before Save the World. On a backend that lists sessions, the launcher waits for the slot to register before opening the client. A stalled first boot gets one early retry after 60 seconds with Core’s default timeout. A remote connection or disabled hosting skips this wait. The footer shows startup progress.

In local matches with advanced KTB bots, a bot still looking for a gun four seconds after landing can harvest nearby furniture or other easy targets for a defensive wall. A reachable weapon takes priority. If cornered without a gun, the bot tries to break sight, put a wall between itself and the shooter and keep moving around the corner.

The final push starts at **10 competitors left**, including you. Enemy bots stop fighting each other and rush human players. They try a different route if they get stuck and still need a clear shot to fire.

**Stop** appears on the active season when the beta session host is running. It closes the local client after confirmation. The card shows **Closing** while the game exits and **Hosting** if the server still lists players. Other builds show **Wait** until the host exits. Sessions started with an older host need to be relaunched once before the card can control them.

New local backends started by KTB use a **0-second queue gather time**. A ready server can assign the first party immediately. Join the same party before queuing with friends, or add a delay to let separate parties queue together. Server startup, travel and island warmup still take time.

Requeuing needs a free Battle Royale server. With the default local startup timeout, KTB retries each server that hasn't reported ready after its first minute, even after the client launches. This includes spare servers. Servers already registering or hosting a match are left alone. Later attempts use Core's normal timeout. Custom timeouts still apply.

On v3.6 the first local Battle Royale server must open its own UDP port before KTB accepts its ready message. This prevents a log left by an earlier process from blocking the startup retry. KTB gives the client time to reach the lobby before starting spare servers.

Existing settings stay in place. To change the delay, open **Admin → Matchmaking → Queue Gather Time (Seconds)**, enter the desired value and click **Save Matchmaking Config**. The next match uses the new value without restarting Core.

## Windows local matches

With the default managed Core installation, press **Play** to use the bundled KTB server for advanced bot behavior and fast spawning. Look for “advanced bots and fast fill selected” under **Logs → Launcher**. The server log shows the actual bot count at aircraft departure. The managed client and redirect still receive upstream updates. A custom DLL folder or repository takes precedence.

- **Match controls** starts with **Enable opponents** on and a **Bot limit** of **100**. A standard Solo match fits one player and up to 99 bots. Playlist limits and time available to load bots can lower this number.
- **Admin → Matchmaking** starts with 0 seconds gathering parties and 10 seconds of warmup. Increase warmup if your PC needs more time to spawn bots.
- The backend grants every local account the Battle Royale cosmetics available to the selected build. To turn this off, close the game and host, set `giveAllCosmetics` to `false` in `%LOCALAPPDATA%\Core-Launcher\Backend\data\ktb-config.json` and press **Play** again. Core removes automatically granted items that were never earned or purchased. A backend with its own `config.json` keeps using it.
- On the first Play after beta 1.9, a zero-gather configuration with stock disabled bots at zero gets the new bot defaults. A stock 120-second warmup becomes 10 seconds. Later edits persist, even if you turn bots off. Remote, external and custom data folders keep their own rules.

If the game closes mid-match, **Logs → Last client exit** shows the build, exit code, elapsed time and any recorded exception from the current or previous session. The matching client log is under **Open logs folder → Core**. Review logs before sharing them.

## Live features

- Admin embeds the local Core dashboard at `http://127.0.0.1:5595/admin/`. Admin changes take effect on the running backend. The dashboard frame has no desktop IPC bridge.
- Servers reads local sessions. A restart asks for confirmation, checks that the sessions are idle and targets the corresponding supervised Linux server processes. Core is responsible for replacing them.
- Logs reads the last 256 KiB of a log and refreshes it periodically. Linux backend output comes from the user journal when available. Check copied text before sharing.
- Profile and hosting saves update Core settings for the next start. A blank password preserves the current password. Core stores the password in its local settings file. Avoid editing the same settings concurrently in Core.
- Manage edits Core build definitions. Remove from Core leaves files on disk. Individual Linux launch profiles are stored in the desktop app data directory. Gamescope window and output options apply when Gamescope is enabled. Play uses the packaged KTB session host. Windows initializes missing Core settings for verified KTB downloads.

### Install Manager

**Changelog** opens the version’s release notes in your browser. The tooltip names the source. KTB uses Epic notes when available and community coverage for other releases. Several changelists can share one release. The early v1.1 certification build has no confirmed public notes.

Select **Download** on another version to add it to **Downloads**. One installer runs at a time. Use the arrows to reorder the queue or **Next** to put a version first. **Download now** saves the active transfer's progress, starts your selection and puts the interrupted version next. If installation has reached a step that cannot be paused, the selection starts when that step finishes.

The graph shows up to 90 seconds of transfer activity. Network speed counts newly received game data. Disk activity covers the reads and writes reported by the installer, including verification. Some steps, such as scanning, do not report byte counts. After restarting KTB, pending downloads appear paused until you resume them.

Select **Download** or **Resume** on a version to see its sources. **Auto** tests up to 512 KiB per mirror, starts with the fastest response and tries other hosts on request failure. The comparison includes connection setup and ends after six seconds. Speeds are estimates. Disable **Settings → Downloads → Test mirror speeds on open** to run comparisons only when you choose **Test speeds**.

Choose a specific host to keep game data on that mirror. KTB remembers the choice for that changelist and skips automatic speed tests on subsequent opens. Pause and resume to change hosts while keeping saved progress. The metadata and antivirus updates have separate sources. A mirror change always keeps the selected game version.

* **Archive builds** offer regional [Internet Archive](https://archive.org/developers/md-read.html) hosts. The v1.1 Cert build also has a [Data Dungeon mirror](https://archive.thedatadungeon.com/fortnite_2017/builds/2017-07-20_microsoft_windows_cert-cl-3532353/). For 75 matching builds, including Season 3 v3.6, you can also choose [Reboot](https://builds.rebootfn.org/versions.json). Some ZIPs contain the original 7z as a stored member. KTB requests that member directly and verifies the assembled archive against the same catalog hash.
* **BuildPatch downloads** offer Epic, Fastly and Akamai routes. All three rely on Epic keeping the underlying chunks available. The file list can come from GitHub or jsDelivr at the same pinned revision.

**Malware checks** run on staged game files and downloaded chapter runtimes before KTB makes them available. A detection, scanner error or interrupted scan stops installation. Resume to retry after resolving an error. For a detection, clear the saved download and review the source before retrying. These checks cover new installs. They do not rescan existing or manually linked folders.

* Windows uses [Microsoft Defender](https://learn.microsoft.com/en-us/defender-endpoint/command-line-arguments-microsoft-defender-antivirus). Keep it enabled for downloads.
* Linux and macOS use [ClamAV](https://docs.clamav.net/manual/Usage/Scanning.html). The Nix package includes it. Other installations need `clamscan` and `freshclam` on PATH. KTB also checks the standard Homebrew locations on macOS. First use downloads about 110 MB of [official signatures](https://docs.clamav.net/manual/Usage/SignatureManagement.html). KTB checks for updates every 12 hours when scanning and rejects definitions older than seven days.
* ClamAV scans programs and other nonempty files. Large Unreal data containers over 64 MiB in `FortniteGame/Content/Paks` normally receive the integrity check alone. Files with executable or ZIP headers stay on the scan list. KTB blocks files on that list over 1.5 GiB and requires the scanner to account for every listed file. A clean scan cannot guarantee safety. Only use sources you trust and are entitled to use.

**Windows x64** uses the portable EXE. Choose a season, click **Download**, select a version, then click **Play** when installed. KTB also registers older managed downloads when you first play them. Close the separate Core Launcher if it is running.

On a clean PC, KTB creates a local player with a generated name and password and enables one Battle Royale server. Use **Player profile** to change the name or password. Existing profiles, remote connections and custom launch settings are preserved. The first launch requires internet access while the host installs Core components, Node.js and the local backend. Watch the footer for progress or open **Logs → Launcher**.

**macOS** downloads, resumes, verifies, extracts and deletes managed builds directly. Choose **Finder** to open the installed folder. These builds contain the Windows client. KTB cannot run that executable natively on macOS.

**Epic CDN downloads** use pinned [Windows file manifests](https://github.com/polynite/fn-releases) and the BuildPatch format. KTB checks the manifest against its catalog SHA-256, verifies each chunk, and checks every assembled file before publishing the installation. Files are staged in the builds folder, so the free-space estimate covers one full installation and a small reserve. The download amount is an estimate based on compressed chunk sizes. A different container header on the CDN can change it slightly. Resume reuses saved pieces. If the CDN has retired part of a version, choose another version. KTB never requires an import to install a season.

Windows and macOS package their own 7-Zip extractor, license and corresponding source in `resources/ktb-tools`. Packaging fetches pinned [7-Zip 26.06 archives](https://github.com/ip7z/7zip/releases/tag/26.06) and checks their SHA-256 digests. For offline packaging set `KTB_7ZIP_ARCHIVES` to a directory containing those upstream archives. Installed game files default to `~/Games/Fortnite-S1/builds/CL-<number>` on every platform.

**Settings → Downloads → Parallel connections** applies to Windows, macOS and Linux. The default is 8. Enter a positive whole number or use 1 for sequential downloads. Pause and resume to apply a change to an active download. KTB reuses saved data and verifies the assembled files. BuildPatch keeps up to 64 chunks in flight to limit memory use. Actual concurrency depends on remaining work, system resources and server support. More connections may not improve throughput.

**Linux** requires Python 3, curl, 7zz, bwrap and ClamAV. The tool also checks `$KTB_HOME/zip-env/bin` and `$KTB_HOME/bubble-env/bin` for the local extraction helpers. The catalog checksum checks transfer integrity. It cannot verify the publisher.

On **Seasons**, choose **Open installs folder** to see all KTB-managed builds. On Windows this defaults to `%USERPROFILE%\Games\Fortnite-S1\builds`. During a download, click the footer progress to see the source host and open either the temporary download folder or the installs folder.

On Windows, KTB enables sparse files before parallel writes so gaps do not need to be filled with zeros. If the drive or account does not support this, KTB uses one connection for that transfer. Explorer’s **Size** can still jump ahead of **Size on disk**. Check the footer for received bytes and the Install Manager for saved progress. Windows and macOS save the list of missing ranges about every 10 seconds during writes and on pause.

Click the footer progress to open **Downloads**. **Pause** saves the active version and lets the next one start. **Cancel** removes the job and keeps any saved data. Use the season’s Install Manager to clear partial files or choose a different source. **Pause and exit** saves pending jobs for your next launch.

If an earlier version crashed and left a lock, first check Task Manager to make sure all KTB processes have exited. Remove only `native.lock` from the download folder. Keep the `.7z` and `.ranges` files together and choose **Resume**. Desktop downloads use `$KTB_HOME/cache/desktop`, separate from web downloads. Keep only one manager active for the same build.

On Windows and Linux, KTB registers the managed build in Core after extraction. Reinstalling a known build preserves its launch options. If Core is missing or another folder is already assigned, the game files stay installed. Open **Downloads → Needs attention** to retry registration or review the saved path in Manage. Deleting a build removes the entire managed folder, preserving Core settings and player accounts. Close that game and its servers before deleting. Unmanaged folders stay untouched.

### Local backups

Choose **Manage → Install manager → Archive** beside an installed build. KTB uses solid 7z compression with LZMA2 at the Ultra setting. Packing can take a while and needs room for both copies. **Downloads** shows progress and lets you cancel. The original stays in place while KTB checks the file list, tests the compressed data and records a SHA-256 checksum.

To keep only the backup, choose **Free space** and confirm. KTB rechecks the backup against the original checksum in your launcher profile before removing the managed installation. Changes made to that installation since the backup will be lost. Imported folders stay untouched.

**Restore** verifies the checksum and extracts the build into a temporary directory before putting it back under `builds`. A backup made in this launcher profile can be restored offline. A different profile also runs the normal malware scan and may need updated definitions. Keep `archives/CL-<number>/` intact, including both the `.7z` and `.sha256` files. You can also extract the 7z with a standard archive tool. To save another copy, move the existing backup folder elsewhere first.

The backup includes files and logs inside the selected game folder. Keep it private. Account data, launcher settings and separate match runtimes live outside that folder. Classic Season 3 v3.6 and Remix use one backup.

### POI Duel

Use the updated KTB client with Season 3 v3.6 (CL-4019403), either classic or Remix. The host enables a local Battle Royale server in **Servers** and launches the game. Select **POI Duel** in the lobby’s limited-time mode slot and leave the custom key blank.

- **Play alone.** Ready up by yourself to face exactly one bot. It lands near a weapon, gathers materials for cover and searches the town. If it loses sight of you, it checks your last known position and listens for nearby footsteps and building. It moves toward the next circle early and takes storm damage like you do. KTB never matches you with a stranger.
- **Play against a friend.** Your friend uses the same build and connects through **Servers → Play on → Join a friend**. [Host setup](../README.md#host-for-friends) covers remote access. Form a party of two, select **POI Duel** and both ready up. You face each other without bots. Choose **Duos** instead to play as teammates.

**First to 10 round wins takes the series.** Both opponents start each round with **200 HP, 200 shield, 200 wood, 200 brick and 200 metal**. When one dies, the survivor earns a point, including for a fall or storm elimination. The score appears below the compass. Both opponents board the next bus with their starting items after about three seconds. You keep the same opponent and score without queuing again.

Each 12-second flight crosses a randomly chosen named location and gives you eight seconds to jump. On return flights, press your usual Jump key or controller button once the doors open. Anyone still aboard at the end of the window drops automatically.

The location changes between rounds. The map previews the storm circle while you’re on the bus. It fits the location and holds for 75 seconds after the drop before it starts shrinking. The island persists, so opened chests and builds stay where you left them.

KTB records how the game loads terrain and buildings on the first drop. On return flights it restores the boarding sequence and checks the area around the new destination. If a level is missing, KTB can request it using the location and level names for that round.

In a solo Duel the bot can investigate a glider it saw or a shot it heard. It looks for a backup weapon, uses walls and ramps for cover, and changes firing positions based on its weapon and your last known location. Healing in sight of the bot can give it a chance to push.

In a two-player party, warmup waits up to two minutes for both players. The match closes to late joins.

The host’s **Match controls** prefer **POI Duel** by default. The slot appears when a local v3.6 Battle Royale host registers, even while the server is warming up. If the server is still starting or busy, ready up to wait up to two minutes for a compatible server. Solo Duel waits for one with bot support. A Duel queue never puts you into regular Solo.

Choose **Normal rotation** to give the slot back to Core. KTB preserves an earlier opt-out and respects locked live events and the administrator’s Impact Duos setting. If a change hasn’t appeared yet, return to the lobby or reopen the game to refresh the playlist.

The host needs the updated KTB server and backend adapter. Restart an older backend when idle. If you use local DLLs, update your `Core.dll` and any `Remix/Core.dll` override too. With a separate backend, keep `backend-duel.cjs` next to `backend-requeue.cjs` and use the preload command below.

### Bot settings

In standard Battle Royale Solo, Duos and Squads, **jeyphr** starts with a rocket launcher, reloads normally and never runs out of reserve rockets. This bot only picks up health and shield items. Players who pick up a dropped launcher use their own ammunition. In POI Duel and other modes, jeyphr uses the usual bot loadout and can loot weapons.

Use Match controls to read and update bot count, skill, aggression, team fill, health, shields and quest credit on the running local backend. Keep the default of 100 for a regular match. For an experimental larger match, set Bot limit to 101–300 and save before warmup. This sets the total number of humans and bots on the patched local KTB server. Solo, Duos and Squads keep their original team sizes. Lower per-mode overrides still apply. Return to 100 to clear the local override. See [large matches](../patches/README.md#experimental-large-matches). Servers can select the local backend or save a friend's `host:port` for the next launch. This does not open ports, configure a relay or change firewall rules. On Linux, Settings saves Gamescope graphics options for the next launch.

KTB uses local season art when available. Otherwise it requests season artwork from Epic’s CDN and the [text-free Season 2 holiday artwork](https://wallpaper.dog/large/17116674.jpg) from a third-party mirror. The URLs are in `art.json`. Offline tiles still show the season and available actions. The release packages exclude local artwork, the map image and the Burbank font. The elimination map falls back to a coordinate grid.

Headings use Burbank Big Condensed Black when installed for your account. If you have the font, install it with your system font manager and reopen KTB. The bundled fallback is Anton. Body text uses Source Sans. Both bundled fonts include their OFL licenses in `assets`.

Run `python3 -B install_test.py` and `node --test *.test.cjs` for temporary fixture tests. Set `KTB_BROWSER` to a headless Chromium binary and optionally `KTB_PLAYWRIGHT` to the Playwright module path to include the UI test. `./local/electron smoke.cjs` is a workstation integration check that opens a window, toggles fullscreen and reads local sessions, logs and the dashboard.

## Desktop packages

Use Node.js 24 and npm. Run these commands from the repository root. Packaging tools are pinned in `desktop/packaging/package-lock.json`. The output is in `desktop/dist/release/`. Packaging never publishes a release.

```sh
npm ci --prefix desktop/packaging --ignore-scripts
npm --prefix desktop run test:package
```

For direct Play on Linux and Windows, install the .NET 10 SDK, Git, Bash and tar. Build the Windows session host first with `bash desktop/build-host.sh`. This compiles the hosting library at the pinned upstream revision and places the standalone helper and its license in `desktop/local/host/`. The Linux and Windows packagers include the helper, license and any bundled `KtbRemix.dll`. Both Season 3 v3.6 (CL-4019403) cards use the bundled client to label the POI Duel tile. Only the Remix card enables the additional gameplay and graphics changes. The regular card retains the standard rules and server selection. Set `KTB_REQUIRE_HOST=1` to fail a build if the helper is missing. Without it, the launcher can still manage an existing installation. No game, accounts, private fonts, logs or backend installation ship in these packages.

To include the POI Duel label and Remix, build the matching client before packaging. The build uses Python 3.12 or newer and Git. On Windows, run `python remix/build.py` from a Visual Studio 2022 developer prompt with MSBuild, the v143 C++ tools and a Windows SDK. On Linux, put `clang` and `lld-link` on PATH and run `python3 remix/build.py --sdk /path/to/xwin` with an x64 xwin SDK containing `crt/` and `sdk/`.

The script stages the pinned [CoreV2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394) and [MinHook](https://github.com/TsudaKageyu/minhook/tree/8af6b4acae5a9388fd742b56fa79ece89d96f823) commits in a temporary directory, then applies the files in `remix/`. For an offline build, pass `--source /path/to/CoreV2` with the MinHook submodule initialized. Only committed files at those revisions enter the build. Use `--check` to verify staging without compiling or writing outputs. By default the script writes `KtbRemix.dll` and `KtbRemix.NOTICES.txt` together in `desktop/local/host/`. Use `--out /path/to/KtbRemix.dll` for a separate output directory. Both files ship together on Windows and Linux.

### Trying Season 3 Remix

Select **KTB Remix → Season 3 v3.6**. Download installs the required build if it is missing. **Manage** opens the same build settings as the regular Season 3 card. **Play** enables the Remix changes for that session. Launch from **Chapter 1** for the original rules and graphics.

Run by Default follows your existing sprint binding. Hold it to walk and release it to run. With Toggle Sprint enabled, press it once to walk and again to run. Your keys and game settings stay unchanged.

On a matching Remix server, breaking an unopened treasure chest drops the loot you would have found by searching it. A searched chest stays empty. Ammo boxes and llamas keep their usual behavior.

Remix uses the ground-loot outline colors and sweep brightness recorded in Season 2 v1.11 (CL-3807424). Weapons and consumables get their colors as their rarity and materials load, even beyond 32 m or during inventory swaps. The grid keeps its color while the item flies into the backpack. Inventory swatches and item rarity stay unchanged.

For the nearest 24 weapon and consumable pickups within 32 m, Remix draws the native long-distance flare at half brightness behind the grid. The flare faces the camera and fades smoothly to zero at its outer edge. It stays at the item's depth so the player and nearby walls can block it. The item keeps its normal spin, and the original grid still fades to the distant flare between 68 and 80 m.

On the bus and during the high part of a dive, the camera brings the far blur closer and suppresses the extra outline pass. While depth of field is enabled, Remix checks that translucent surfaces still render before the blur after graphics settings reload. The normal ground focus returns as you descend.

Both scope layers inherit the world's depth of field so nearby objects stay sharp. The bolt-action, semi-auto sniper and Hunting Rifle push distant blur out to 500 m while aiming. The scoped assault rifle and crossbow keep the usual 150 m ground focus. Scope reticles and night vision retain their own materials.

With Core's local DLL provider, you can put a matching Remix server at `Remix/Core.dll` inside the configured DLL folder. The host uses it only for Season 3 Remix. Otherwise it uses the usual `Core.dll`. Restart the game and its host together for changes to bullet spread to take effect.

For Linux playtests, set `KTB_REMIX_RUNTIME` to an absolute directory containing a matching `KtbHost.exe`, `KtbRemix.dll` and `bots/Core.dll`. Season 3 Remix resolves that directory once each time you press **Play**. You can point a symlink at the next complete build while a match is running. The change takes effect on your next launch and leaves regular Season 3 alone.

At the Tilted Towers underpass, the upper road slab casts a black rectangle onto itself. Remix excludes that one instance from distance-field lighting. Normal shadows and the lower road stay unchanged.

**Requeue** appears to the right of **Return to Lobby** after elimination. Core can otherwise send an early solo requeue back to the same match for up to two minutes. KTB loads `desktop/backend-requeue.cjs` when it starts a managed or folder backend for Season 3 v3.6, or starts the local Linux backend service. The adapter targets Core-Backend `35ae56f` and skips the old assignment only for solo players in v3.6 outside custom matches. It leaves installed backend files intact.

KTB leaves independently running servers alone. To enable the same handling on a separate Core host, run `node --require /path/to/desktop/backend-requeue.cjs src/main.js --data /path/to/data` from the Core-Backend directory with your usual data path. The startup log reports whether KTB recognized the matchmaking service.

To check the portable behavior tests from the project root, run `c++ -std=c++20 -Wall -Wextra -Werror -fsyntax-only remix/tests/*.cpp`. These tests use compile-time assertions. In-game verification still requires the matching client and a private match.

### Package formats

For the server bundled on Windows and Linux, run `./desktop/build-bots.ps1` from a clean checkout in a Visual Studio 2022 developer PowerShell with Python 3, Git, MSVC v143 and the Windows SDK installed. It builds the pinned CoreV2 checkout with KTB’s patch. Set `KTB_REQUIRE_BOTS=1` and `KTB_REQUIRE_HOST=1` for Windows and Linux releases. Distribute the corresponding patched source and licenses with the build.

| Platform | Build on that platform | Output |
| --- | --- | --- |
| Linux x86-64 | `npm --prefix desktop run package:linux` | AppImage |
| Windows x64 | `npm --prefix desktop run package:windows` | Portable EXE |
| macOS | `npm --prefix desktop run package:mac` | Separate Intel and Apple Silicon ZIPs containing KTB.app |

The Windows executable is unsigned. macOS builds use an ad hoc signature and are not notarized. To cross-build macOS ZIPs from Linux, provide `rcodesign` from apple-codesign on PATH. The Linux build machine needs a conventional Linux runtime for the packager's helper programs. On NixOS you can run the npm packaging commands through `steam-run` or use the Nix flake directly. macOS supports management only. The Linux Install Manager requires the tools listed above. Linux gameplay uses your existing Steam, Proton, systemd user services and local runtime under `KTB_HOME`. Gamescope is optional. Run the AppImage with `--fullscreen` for Steam. GitHub artifacts may lose their executable bit, so run `chmod +x KTB-*.AppImage` in the download directory if necessary.

### Nix on x86-64 Linux

The [beta-1.17 Nix archive](https://github.com/doromiert/ktb-fnbr/releases/download/beta-1.17/KTB-0.1.0-beta.1.17-nix.tar.gz) includes the host. Extract it, enter its directory, then run `nix run .#ktb --no-write-lock-file`. On ZenOS, enable `gaming.ktb` to install KTB from ZenPkgs. The package includes the launcher, desktop entry, icons and session host.

From a source checkout, a pure `nix build .#ktb` provides the management app with Electron, Python, curl, 7zz and bubblewrap. For direct Play, explicitly supply the compiled helper directory. The package accepts only `KtbHost.exe`, `LICENSE` and the optional Remix client, patched server in `bots/` and their licenses and notices from that directory.

```sh
bash desktop/build-host.sh
KTB_HOST_DIR="$PWD/desktop/local/host" nix build .#ktb --impure --no-write-lock-file
./result/bin/ktb --fullscreen
```

The desktop GitHub Actions workflow runs on manual dispatch, `desktop-v*` tags and relevant pull requests. It compiles the session host on Linux and the Remix client on Windows, checks both in the Linux, Windows and Nix packages, and uploads the desktop packages as workflow artifacts. It does not create GitHub Releases. Each package stages the runtime at `app/desktop` beside its parent catalog, Python modules and launch helper. Keeping them unpacked lets Python, Bash and Proton access regular files.

To test Battle Royale startup order and Remix client selection on Linux without launching a game, point `KTB_LAUNCHER_SRC` at a Core Launcher checkout containing the pinned revision and run `desktop/tests/server-order` with the .NET 10 SDK.

## Elimination map

Open Logs → Elimination map for a snapshot of recent matches. Reopen to refresh. Each aircraft departure starts a new timeline, even if the server log contains several rounds. The player name filter also matches eliminators. Coordinates are copied from logged deaths. The island overlay is approximate, using a fit to named landing spots. Logs without an identifiable season use the Season 3 reference. Human deaths appear when the server logs both a death location and a matching player elimination. Missing killers are left unattributed.

The local background in `local/athena.jpg` is the [archived Chapter 1 Season 3 map](https://github.com/yaelbrinkert/fortnite-archives/tree/main/chapter_1/season_3/3_5_0) listed by [FNDB](https://fndb.gg/map/history/). Run `node deaths.cjs` to generate a private standalone report in `local/eliminations.html`. This file includes player names and match data. Keep it out of Git.

## Release notifications

Standalone AppImages, portable Windows executables and macOS apps check for new [KTB releases](https://github.com/doromiert/ktb-fnbr/releases) in the background on startup. A beta can see newer betas and stable releases. Stable builds skip prereleases. **Settings → Check for updates** repeats the check. **View release** opens the tagged release in your browser. **Later** dismisses the prompt for this launch. KTB never installs updates automatically.

ZenPkgs, Nix, source checkouts and extracted Linux packages such as AUR repacks leave updates to the package manager. They omit the check and its Settings button. Standalone builds use the version in `desktop/package.json`. Tags can use `beta-1.11` for `0.1.0-beta.1.6`, `beta-2` for `0.1.0-beta.2`, `v0.1.0`, or `desktop-v0.1.0`. Bump the package version before packaging a new release.

Packagers distributing a standalone binary through a repository should set `KTB_MANAGED=1` during the Electron Builder step or in the launch environment. This also covers package managers that install a portable file in a user directory where it looks identical to a manual download.
