# Local Duos teammate

GPT-6 Luna through the signed-in Codex CLI chooses an action and generates every spoken reply. The game validates actions and retains control of combat, movement and survival. If the game cannot execute an order as requested, Luna gets the result for a follow-up reply. There is no local chat fallback.

Select Duos with Fill and land together. The server supports one human and one bot partner. The bot can follow, hold, search nearby loot, move to a visible map marker, leave a building and wait outside, or resume autonomous behavior. Orders expire after 20 seconds. Survival and immediate fights take priority.

Hands-free mode requires a fresh bot partner signal while Fortnite is focused inside Gamescope. The signal starts during the drop. The microphone stays closed in the lobby, Solos, and human-only teams. Switching to another desktop app may leave Fortnite focused inside Gamescope. Use system mic mute for privacy. Voice capture pauses while processing and playing a reply. The helper uses a 400 ms pre-roll, a 600 ms pause to finish a turn, and an eight-second maximum. The threshold file sets the minimum RMS amplitude in 16-bit samples (default 240, lower for more sensitivity). Restart the voice helper after changing it. The game and default audio output should match for echo cancellation.

Whisper and Kokoro run locally. Recognized speech, up to four recent exchanges and game state go to Codex for inference and use your Codex allowance. Each turn uses an ephemeral session. The helper keeps audio and chat in memory. The voice service has a 3 GiB memory limit and four-core CPU quota. This input is independent of Fortnite team chat.

Kokoro v1.0 uses the local Michael voice at 1.09x. The model archive is from https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2 and its license is in the model directory. The helper also checks the launcher’s local Battle Royale session when teammate stats are unavailable, including during the drop.

Run ./open-chat to show the live Duo Chat transcript on the rightmost monitor. The window holds up to 120 messages in memory and discards them when closed. The local voice stream is normalized to about −14 dB RMS during speech with a soft peak limiter. During a Duos drop, follow and ping orders steer the glider. Other ground orders start their 20-second timer on landing.

The helper screens audio locally with CED Tiny before Whisper and removes standalone sound annotations. Luna receives an uncertain transcript, recent conversation and match state. It can ignore likely noise or clarify ambiguous commands. Short speech uses a lower confidence threshold. No classifier catches every laugh.

The CED Tiny model comes from https://github.com/k2-fsa/sherpa-onnx/releases/tag/audio-tagging-models, converted from https://github.com/RicherMans/CED. The audio checks used temporary ESC-50 recordings from https://github.com/karolpiczak/ESC-50 and the whisper.cpp JFK speech sample. Test recordings are separate from live mic input.

## Tactical decisions

After landing in filled Duos, try “Leave this house to me”, “Stay away from my ping”, or “You can loot here again”. One 16 m exclusion stays at the player or ping position when accepted until cleared, replaced or the match ends. This is a radius, with no HUD marker. Combat, the storm or a rescue can take priority over detours.

Try “Pick a nearby chest and head there”, “Flank left”, “Rotate toward circle”, “Regroup”, “Equip your shotgun” or “Use a small shield”. Luna chooses a local waypoint within 120 m or an inventory slot. The server handles navigation and checks availability. A safe partner carrying several consumables can briefly wait up to five seconds before automatic healing.

While Fortnite has focus in Gamescope, Luna can also assess the match without a spoken request. These checks use Codex with the local game observations and recent chat, up to 12 requests per partner session, at least 35 seconds apart. Spoken requests take priority. Background actions appear under Tactics in Duo Chat without audio. Combat and routine decisions continue locally between checks.

## Optional Linux setup

The launcher scripts in this repository leave voice off by default. From the project root, install Python packages numpy, sherpa-onnx and python-xlib into the Python environment visible to the systemd user service. The original host used numpy 2.5.4 and sherpa-onnx 1.13.8. Install PipeWire's pw-cat, curl, whisper.cpp and a signed-in Codex CLI with access to the model configured in luna.py. Model availability depends on your account. The separate chat window uses PyGObject, GTK 4, libadwaita and X11.

Inside voice/, put the English whisper.cpp model at ggml-base.en.bin and link the whisper.cpp installation prefix as whisper so whisper/bin/whisper-cli exists. Extract the CED and Kokoro archives linked above into sherpa-onnx-ced-tiny-audio-tagging-2024-04-19/ and kokoro-int8-multi-lang-v1_0/ respectively. Model weights and recordings are excluded.

Start the patched Linux host with `KTB_VOICE=1 ./launcher` from the project root and run `./voice/open-chat` separately. Use the standard launcher with no KTB_VOICE setting for human multiplayer. The voice service requires the host's Proton prefix and a matching patched server. It is experimental and can mishear you. The tests test_luna.py and test_accent.py can send real model requests.
