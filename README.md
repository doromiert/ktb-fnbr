# Kiedyś To Było · KTB FNBR

Play Season 3 Remix and classic private matches with friends or bots. KTB manages builds, local hosting, graphics and match controls. **Friends need the same Fortnite build.** Windows and Linux players can use the same host.

**[Download beta 1.17 for Windows, Linux or macOS](https://github.com/doromiert/ktb-fnbr/releases/tag/beta-1.17)** · [Launcher setup and controls](desktop/README.md)

Windows sets up Core automatically and includes the patched Chapter 1 server. Linux needs initial Core setup. The macOS apps support management only. For later seasons, see [chapter support](desktop/README.md#chapter-support).

This independent project has no affiliation with Epic Games. KTB offers downloads for every listed season. Season 0 includes two Save the World builds (v1.1 and v1.2) and Battle Royale v1.7.2. You can also reuse an existing installation. No Fortnite game files, account database, voice models or credentials are bundled. Use a separate private-server account and a unique password. Keep this setup separate from your regular game installation.

Queue versions in **Downloads**, reorder them, and [choose a download source](desktop/README.md#install-manager) for each build. Auto compares speeds and retries other mirrors. KTB verifies new downloads and requires a local antivirus scan before installation. Windows uses Microsoft Defender. Linux and macOS use ClamAV, included with the Nix package.

| Goal | Start here |
| --- | --- |
| Join an existing game | [Windows](#windows) or [Linux](#linux), then [join](#join-a-host) |
| Play alone | Set up your platform, then [host solo](#host-solo) |
| Play together | One player [hosts](#host-for-friends), everyone else [joins](#join-a-host) |
| Use custom bots | [Build the host patch](#build-the-host-patch) |
| Change resolution or upscaling | [Graphics](#graphics) |

## Windows

On Windows 10 or 11 x64, open the portable EXE, download a version and click **Play** on its season. KTB registers the downloaded build, including builds installed with older releases. Close any running Core Launcher before playing.

The bundled host downloads the required components from Core and Node.js on first use. Keep the internet connection active and watch the footer for progress. New profiles start with one local Battle Royale server, a generated player name and a random password stored in Core’s local settings. You can change these in **Player profile**. KTB keeps existing Core accounts and connections.

On the default Windows or Linux host, Play selects KTB’s advanced bots. The default bot limit is **100** with opponents forced on, **0 seconds** gathering parties and **10 seconds** of island warmup. A standard Solo match has room for 99 bots plus you. The local backend grants every player the cosmetics available for their build. See [Windows defaults and upgrades](desktop/README.md#windows-local-matches) for overrides.

To join a friend, choose **Servers → Play on → Join a friend**, enter the host address and save the connection before pressing **Play**.

Only rebuilding the patch and using the optional graphics tools require the KTB checkout on Windows. The Linux launch scripts, manager and voice service use Linux-specific dependencies.

## Linux

The original host uses Wayland, a systemd user session, Vulkan, Gamescope 3.17, Steam with Proton 11.0, Python 3.14 and Node.js 24. Install Git, Bash, Python 3.10+ with python-xlib, curl, xdg-utils, Gamescope, Xwayland and Proton. Hosts also need Node.js 22+ with npm. The optional manager uses 7-Zip (`7zz`) and Bubblewrap (`bwrap`) for extraction. On NixOS the launcher uses `steam-run` when available. Ensure these tools are on the PATH of your user services.

```sh
git clone https://github.com/doromiert/ktb-fnbr.git
cd ktb-fnbr
mkdir -p builds
```

Save [CoreLauncher.exe](https://github.com/PongooDev/Core-Launcher/releases/latest) in the repository root. Use `./open-manager` to download a build. To reuse an existing one, put its two game folders directly under `builds/CL-4019403/` or substitute your own changelist.

**Joining only?** Run `./launcher` directly and choose **Connect to a friend's backend**. Skip the backend install below. The first run creates a dedicated Proton prefix under `compat/` and maps the builds folder to `C:\Chapter1`. Select `C:\Chapter1\CL-4019403` in Core.

**Solo or hosting?** Run the native backend to avoid installing the Windows Node runtime under Proton.

```sh
git clone https://github.com/PongooDev/Core-Backend.git
git -C Core-Backend checkout --detach 35ae56ff1678f09694f69331e79a1022a8ee4547
(cd Core-Backend && npm ci)
node loot.mjs
./start-controls
curl -fsS http://127.0.0.1:5595/core/api/status
./launcher
```

Allow the first startup to finish before checking status. In the first-run wizard you can connect to the running backend as a friend's backend at `127.0.0.1:5595` to skip downloading Windows Node. After setup, switch to your own backend under **Settings → Backend**, choose **Already running (started outside the launcher)**, set port **5595**, and save. This last step lets Core host local servers. For later host launches use `./open-core`.

If Steam lives elsewhere, set `STEAM_COMPAT_CLIENT_INSTALL_PATH` to the directory containing `steamapps` and `KTB_PROTON` to the full path of the Proton executable before running `./launcher` directly. **Ctrl+Tab** switches between the game and Core within Gamescope.

### Linux manager and controls

* `./open-manager` opens [Build manager](http://127.0.0.1:18741/). The web manager needs Node.js 22 or later and ClamAV with `clamscan` and `freshclam`. Choose a host or keep Auto to compare speeds at the start of a download. Downloads use up to eight connections. Cancel retains the partial download. Close the game and server before deleting a managed build. Deletion removes the entire managed folder.
* `./open-controls` opens [Match controls](http://127.0.0.1:18742/). Pick the correct build and refresh after signing in. Locker changes affect only local profiles. Event, loot and time controls depend on the build, permissions and match phase. Regenerate loot lists with `node loot.mjs` after catalog changes.
* These wrappers start host services. Keep both web tools on loopback. Logs are available with `journalctl --user -u fortnite-ch1-backend -u fortnite-ch1-launcher -n 100`. After exiting Core, stop local services with `systemctl --user stop chapter1-manager chapter1-controls fortnite-ch1-backend`. Units that were never started may be absent.

## Keep a build offline

In **Manage → Install manager**, choose **Archive** to make a local 7z backup. KTB verifies it before offering to free space. Use **Restore** to reinstall from that copy. The same list has a **Changelog** button where release notes are available. [Details](desktop/README.md#local-backups)

Season 3 Remix only needs Season 3 v3.6 (CL-4019403). Its Season 2 look is built in.

## Host solo

On a fresh Windows profile, **Play** already starts one local Battle Royale server and then the client. For manual hosting in Core Launcher, use the steps below.

1. Keep remote access off. Under **Servers**, enable a single Battle Royale server for the selected build. Wait for **Server ready**. Initial server assets may take time to download.
2. In Core's local **Admin panel**, configure Battle Royale bots and difficulty if desired. Set the player AI count above zero for opponents. Team fill is a separate setting.
3. Press **Play**, choose Battle Royale, select Solos and ready up. For the optional [voice teammate](voice/README.md), use a patched host and Duos with Fill. Voice is off by default. It can send transcripts and game state to Codex and consume your allowance.

## POI Duel

Season 3 v3.6 and Remix show **POI Duel** in the limited-time mode slot by default once the local Battle Royale host registers. You can queue while the server warms up. Select **POI Duel** and leave the custom key blank. Ready up alone to face exactly one bot at a random named location. In a party of two, you and your friend fight each other without bots. No strangers can join. Choose **Duos** to play on the same team. [See the setup and rules](desktop/README.md#poi-duel).

**First to 10 round wins takes the Duel.** Each round starts with 200 HP and 200 shield per player. When either player dies, the survivor scores one point. Both players board a fresh bus over a different named location and loot again. The same opponent stays with you for the whole series.

In standard Battle Royale Solo, Duos and Squads, **jeyphr** carries a rocket launcher with unlimited reserve rockets and only picks up health and shield items. In POI Duel and other modes, jeyphr uses the same loot rules as the other bots.

## Host for friends

Start with the solo instructions. In **Admin panel → Friends**, turn on remote access for the session. Leave remote administration off. For a LAN game, give friends the host's LAN IP. For direct internet access, the host needs a reachable public address and inbound firewall and router rules. Restrict access to your friends where possible.

| Transport | First server | Purpose |
| --- | --- | --- |
| TCP | 5595 | Backend and party traffic |
| UDP | 7777 | Match |
| UDP | 15000 | Beacon |

Use the actual ports shown on **Friends** or **Servers**. Each additional server typically increments both UDP ports by one. Forward the same external and internal port to the host. Never forward the manager or controls. Carrier-grade NAT prevents normal inbound IPv4 forwarding. A relay must carry TCP and UDP and route the advertised match address. An HTTP-only tunnel cannot carry the whole game.

When done, turn remote access off, remove the temporary router and firewall rules, stop any relay and shut down the servers. See [Core's multiplayer guide](https://github.com/PongooDev/Core-Launcher/tree/812c663b64b726ea4022c229d2423ea824476712#play-with-friends).

## Join a host

In KTB, open **Servers → Play on → Join a friend**, enter the address and save the connection. In the separate Core Launcher, use **Settings → Backend → A friend's backend**. Enter the host's address with port if nonstandard, choose **Test connection**, **Save to list**, then **Save**. Use a distinct player name. Press **Play**. Form a party, select the same playlist and ready up. For two humans, choose Duos without bot Fill. If the lobby works but joining times out, check both UDP ports, the advertised game address and matching build numbers.

## Build the host patch

These instructions target Chapter 1, including the server used by Season 3 Remix. For Chapter 2 use the [separate chapter bundle](patches/README.md#chapter-runtime).

The [patch](patches/README.md) changes bot movement, fear, aim, building, combat pacing, looting and Duos orders. It targets [CoreV2 1996ab2](https://github.com/PongooDev/CoreV2/tree/1996ab25ba461037b0a60b6e1662cabf23d92394). Only the host needs it. Keep a stock DLL folder for rollback.

**Windows** — Install Git, Python 3, Visual Studio 2022 with Desktop development with C++, MSVC v143 and the Windows 10 SDK. In PowerShell from the checkout run:

```powershell
py -3 prepare-bots.py --classic
Start-Process .\bot-build\src\Core.sln
```

Build **Release | x64**. Select `bot-build\src\x64\Release` as the local DLL folder in Core's Advanced settings. It should contain `Core.dll`, `CoreClient.dll` and `CoreRedirect.dll`.

**Linux** — Use the same Windows output under Proton, or cross-compile the server with Clang and lld-link (original host used LLVM 21.1.8). Supply a licensed x64 MSVC/Windows SDK tree in xwin splat layout under `bot-build/sdk`, with `crt/include`, `crt/lib/x86_64`, `sdk/include/{ucrt,shared,um,winrt}` and `sdk/lib/{um,ucrt}/x86_64`.

```sh
python3 prepare-bots.py --classic
(cd bot-build && KTB_JOBS=4 python3 build.py)
mkdir -p compat/pfx/drive_c/KTB
cp bot-build/Core.dll compat/pfx/drive_c/KTB/
```

Copy matching CoreClient.dll and CoreRedirect.dll from your Core installation into that same KTB directory. Select `C:\KTB` as the local DLL folder. Restart the game server after changing folders. To roll back, reselect the managed release in Core.

## Graphics

**Linux** — In Build manager open **Graphics & upscaling**, choose the output resolution of your display and select Native, NIS, FSR 1, linear, nearest or SGSR. Save and relaunch Core. The RTX 2060 shortcut selects NIS at 1632 × 918 for 1080p output. For 4K output from 2560 × 1440, choose 4K UHD, FSR 1 and 67%. The profile stays in `graphics.local.json`.

**Windows** — Close Fortnite and run `Graphics.cmd` with Python 3 installed. The tool changes Unreal's 3D resolution percentage in the shared Windows Fortnite user settings and saves the original as `GameUserSettings.ktb-backup.ini`. For driver scaling, enable [NVIDIA Image Scaling](https://www.nvidia.com/content/Control-Panel-Help/vLatest/en-us/mergedProjects/nv3d/Manage_3D_Settings_%28Reference%29.htm), keep the in-game scale at 100% and choose a lower supported fullscreen resolution. The script does not change NVIDIA settings or add DLSS.

## Verification and scope

The patch was reapplied to a fresh checkout and all four modified files matched the development tree. Linux fixture tests covered the manager, controls, graphics, voice gating and tactical decisions. Windows setup and cross-platform play still need live testing. The Linux scripts were adapted from a working ZenOS installation. A clean installation on every distribution has not been tested.

The CoreV2 changes include upstream context and are provided under [GPLv3](patches/LICENSE). Credits go to the [CoreV2](https://github.com/PongooDev/CoreV2), [Core-Launcher](https://github.com/PongooDev/Core-Launcher) and [Core-Backend](https://github.com/PongooDev/Core-Backend) contributors.
