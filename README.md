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

## Town theme (Suno "ASHMORE HOLLOW")
- Source: 58.56 s MP3 (113.5 BPM, measured beat grid). It does not contain the 2 s of silence from the sheet; it plays to ~54 s, then a sparse
  tail/sting (hits at 55.1, 55.8, 56.3 s) fading to about -52 dB at the end.
- `AH_MUS_ashmore_hollow_theme_v001.{ogg,mp3}`: the whole arc, untouched except a 0.3 s fade at the very last samples. First track of the town
  session, played once; the calm rotation then crossfades on (2 s), so there is never a hard cut. Later rotation picks it like any calm track.
- `AH_MUS_ashmore_hollow_theme_loop_v001.{ogg,mp3}`: title-screen version. Plays the intro (0 -> 6.582 s) once, then loops 6.582 -> 15.038 s
  (16 beats / 4 bars, the "day work" body) with the Web Audio loop points. The last 1.06 s before the loop end is an equal-power cross-fade of
  the audio just before the loop start, so the wrap is sample-continuous (tested). Starting the game crossfades into the full arc.
- Level: through the music duck node and the -18 dB music bus, track gain -10 dB like the other music. Speech ducks it -9 dB as usual.
- `python3 tools/prep_theme.py <theme.mp3> <step.mp3>` regenerates the files (loop points are constants at its top).
- Footsteps 18..22 come from the second "Hollow Oak Step" take (the clean steps at 0.42, 0.72, 1.04, 1.44, 3.48 s; the 2.3 s scuff is skipped).

## Config slots (`public/src/config.js`)
`doorSound: ''` (no door asset yet; positional wiring is tested with a stub). `townThemeTrack` / `townThemeLoop` / `townThemeDb` are filled (see below).

## Gaps
Not listened to by ear (verified by analysers/tests only); music is 40 kbps mono; raids, villages, trains, schools and full Sims Build mode are not ported; layout and NPC model assignments are compact re-choices; touch controls only tested via synthetic pointer events.
