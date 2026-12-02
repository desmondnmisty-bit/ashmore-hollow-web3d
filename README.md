# Ashmore Hollow — browser (three.js) build

Runs in any modern browser. No Godot, no build step for dev. Three.js r0.187, ES modules.

## Run
    node tools/serve.mjs 8140          # dev, serves public/  -> http://127.0.0.1:8140/
    node tools/build.mjs               # esbuild bundle + assets -> release/ (static, host anywhere)
    node tools/serve.mjs 8143 release  # try the release build
    node tests/run.mjs                 # headless Chrome suite (64 checks), shots -> /workspace/ah_web_port_shots/
    AH_DIR=release node tests/run.mjs  # same suite against the release bundle
Keys: WASD move, Shift run, F interact, Esc pause. Touch devices get a stick + Run + F. Add `?touch=1` to force.

## Port map (Godot -> web)
| Godot | here |
|---|---|
| AUDIO.md rules, AudioManager | `public/src/audio/AudioManager.js`, `game_audio.js` — master slider (title/pause/menu, localStorage), music -18 dB, ±5% pitch, silence trim (UI sweeps zero lead), duck -9 dB on dialogue/ambient NPC speech, AudioListener on camera, PositionalAudio for NPC steps/kitchen/door |
| footsteps | `audio/footsteps.js` — distance-driven, run +3 dB/longer stride, orc 0.84, demon 0.92 + 4.2 kHz LP, human 1.0, NPCs <=14 m, 8 voices, 17 `AH_SFX_footstep_hollow_oak` clips |
| UI sweeps | `ui.js` — 0.12 s throttle on menu/map/spellbook/pause/build/farm cards |
| kettle/stove smart-object sfx | `audio/kitchen.js` — pour + simmer loop, 4 voices |
| farm module | `farm.js`, `data/farm.json` (crops from the .tres), HUD/cards in `ui.js`, saved in localStorage |
| dialogue | `tools/convert_dialogue.py` -> `data/dialogue.json` |

Lore locks: `macy` shows as Racy, `capone` as Kapone (silent), only Flower/Five playable (Five locked at start, as in Godot).

## Config slots (`public/src/config.js`)
`townThemeTrack: ''` (town theme MP3 not supplied — drop a file in audio/music and set the path), `doorSound: ''` (no door asset yet; positional wiring is tested with a stub).

## Gaps
Not listened to by ear (verified by analysers/tests only); music is 40 kbps mono; raids, villages, trains, schools and full Sims Build mode are not ported; layout and NPC model assignments are compact re-choices; touch controls only tested via synthetic pointer events.
