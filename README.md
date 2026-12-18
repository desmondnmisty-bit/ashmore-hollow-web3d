# Ashmore Hollow — browser build (Godot HTML5 export)

Play: https://desmondnmisty-bit.github.io/ashmore-hollow-web3d/

This is a Godot 4.7.2 web export of the Ashmore Hollow Godot project (branch `ah-combined-1203`, commit da7fcb71: rig + animation pass, footsteps, audio rules, town theme, raid music, farm module, on top of main).
Compatibility renderer, single-threaded (no SharedArrayBuffer / COOP-COEP needed on GitHub Pages), world textures capped at 256 px, music at 64 kbps.
The 170 MB game `.pck` is split into parts under GitHub's 100 MB file limit and joined by the page loader. First load is about 210 MB; use a desktop browser and click once to turn on sound.

The previous three.js port (deployed site + its source) is preserved at tag `threejs-backup-1203`.

## Current build (Dec 17)
Godot 4.7.2 export of `ashmore-hollow-godot` branch `sims-life-farm-1217` (on top of `ashmore-fixes-1215`): Sims Life farming fixes (FARM travel button, farm box no longer overlaps the goals panel, two-tap plot placement on touch, Village NPC Kit plant/water/harvest animations retargeted onto the Sims), phone UI scaling (readable text, nothing under the joystick or button wheel), a "Back to <Sim>" camera button, and quick-tap-only "walk here" on touch. The page now unlocks sound on the first tap (or a TAP TO PLAY button when loading ends) so the cold open has sound.

- Dec 17 (later): "Back to <Sim>" button hardened: fires on press, can't be swallowed by the phone controls, zooms back in if you zoomed far out, and drops a pink arrow + name tag over your Sim for a few seconds (visible through roofs). Desktop shortcut: H or Home.

- Dec 17 (evening): town filled in. 88 extra houses and shops line the streets and footpaths and 39 more market carts fill the plaza and sidewalks, all re-using the Tripo building models already in the game (no bigger download). 5 more vehicles drive the ring road (2 cars, 3 horse carts) and 5 more are parked. The ring-road traffic now uses the real south road instead of cutting across the grass.
- Dec 17 (night): shower in Flower's bathroom (Take a Shower), and her TV, a rug and an armchair in the living room.
