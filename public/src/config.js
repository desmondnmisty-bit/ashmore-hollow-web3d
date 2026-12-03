/**
 * All tuning in one place (Godot @export_group equivalents). Values copied from the Godot project
 * (scripts/audio/*.gd, scripts/autoload/audio_manager.gd, scripts/farm/*.gd) unless noted.
 */
export const CFG = {
  audio: {
    musicBusDb: -18,                 // Misty rule 2
    pitchVariation: 0.05,            // rule 3: +-5 %
    duck: { depthDb: -9, attack: 0.35, release: 1.2, holdAfter: 0.15 },   // rule 6 (Godot duck_db/in/out)
    duckMaxSeconds: 20,              // failsafe: a speech with no end releases the duck
    uiOpenDb: -9, uiCloseDb: -10, uiSweepMinInterval: 0.12,
    /** Suno "ASHMORE HOLLOW" town theme (58.6 s cinematic arc). Played once at the front of the calm rotation, then the
     *  rotation crossfades on. '' = off. Path is relative to audio/ without extension (ogg, mp3 fallback). */
    townThemeTrack: 'music/AH_MUS_ashmore_hollow_theme_v001',
    /** Title-screen version: intro + 4-bar body loop (beat grid 113.5 BPM) with the tail cross-faded into the head, so the
     *  native Web Audio loop (loopStart..loopEnd) has no seam. '' = title uses the menu track. */
    townThemeLoop: { track: 'music/AH_MUS_ashmore_hollow_theme_loop_v001', loopStart: 6.582, loopEnd: 15.038 },
    townThemeDb: -10,
    /** Door creak slot (no door sound has been delivered). '' = doors are silent. */
    doorSound: '',
    calmPlaylist: ['ambient', 'tavern'],
    menuTrack: 'menu',
    calmDb: -10, menuDb: -10,
  },
  footsteps: {
    walkStride: 1.0, runStride: 1.7, walkMinInterval: 0.36, runMinInterval: 0.25,
    minSpeed: 0.6, runSpeedThreshold: 6.5, teleportSpeed: 25, firstStepFraction: 0.7, velocitySmoothing: 0.5, tick: 0.05,
    playerDb: -16, npcDb: -24,   // Misty 2026-12-03: steps were too loud/constant -> -10 dB player, -13 dB NPC
    runExtraDb: 3, volumeJitterDb: 1.5, pitchVariation: 0.05, runPitchScale: 1.05,
    npcRadius: 10, maxDistance: 12, maxNpcVoices: 3,
    /** surface under the walker: grass is soft and muffled, plaza stone and wood floors are crisper */
    surfaces: { grass: { name: 'grass', db: -6, hz: 2600 }, dirt: { name: 'dirt', db: -3, hz: 6000 }, stone: { name: 'stone', db: -1, hz: 14000 }, wood: { name: 'wood', db: 0, hz: 20500 } }, speechPlayerDb: -8,
    profiles: {   // data/audio/footsteps/*.tres
      default: { pitch: 1.0, volumeDb: 0, filterHz: 20500 },
      human: { pitch: 1.0, volumeDb: 0, filterHz: 20500 },
      orc: { pitch: 0.84, volumeDb: 1.5, filterHz: 12000 },
      demon: { pitch: 0.92, volumeDb: -0.5, filterHz: 4200 },
    },
    clipCount: 22,   // 17 original slices + 5 from the second "Hollow Oak Step" take (18..22)
  },
  kitchen: {
    pourDb: -8, simmerDb: -13, fadeOutSeconds: 0.5, pitchVariation: 0.05, simmerMaxSeconds: 14,
    silenceDuringSpeech: true, startRadius: 20, maxDistance: 14, maxVoices: 4,
  },
  player: { walkSpeed: 5.5, runSpeed: 8.0, turnRate: 12 },
  time: { realSecondsPerGameDay: 360 },   // one game day = 6 min real time (Godot TimeManager is faster/longer; tuning only)
  farm: { maxPlots: 24, cellSize: 2.0, farmhandCount: 2, farmhandNames: ['Orla', 'Bram', 'Wren'] },
};
