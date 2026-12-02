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
    /** Drop-in slot for the Suno "ASHMORE HOLLOW" town theme (MP3 not delivered yet). '' = off, nothing is invented. */
    townThemeTrack: '',
    /** Door creak slot (no door sound has been delivered). '' = doors are silent. */
    doorSound: '',
    calmPlaylist: ['ambient', 'tavern'],
    menuTrack: 'menu',
    calmDb: -10, menuDb: -10,
  },
  footsteps: {
    walkStride: 1.0, runStride: 1.7, walkMinInterval: 0.36, runMinInterval: 0.25,
    minSpeed: 0.6, runSpeedThreshold: 6.5, teleportSpeed: 25, firstStepFraction: 0.7, velocitySmoothing: 0.5, tick: 0.05,
    playerDb: -6, npcDb: -11, runExtraDb: 3, volumeJitterDb: 1.5, pitchVariation: 0.05, runPitchScale: 1.05,
    npcRadius: 14, maxDistance: 16, maxNpcVoices: 8, speechPlayerDb: -8,
    profiles: {   // data/audio/footsteps/*.tres
      default: { pitch: 1.0, volumeDb: 0, filterHz: 20500 },
      human: { pitch: 1.0, volumeDb: 0, filterHz: 20500 },
      orc: { pitch: 0.84, volumeDb: 1.5, filterHz: 12000 },
      demon: { pitch: 0.92, volumeDb: -0.5, filterHz: 4200 },
    },
    clipCount: 17,
  },
  kitchen: {
    pourDb: -8, simmerDb: -13, fadeOutSeconds: 0.5, pitchVariation: 0.05, simmerMaxSeconds: 14,
    silenceDuringSpeech: true, startRadius: 20, maxDistance: 14, maxVoices: 4,
  },
  player: { walkSpeed: 5.5, runSpeed: 8.0, turnRate: 12 },
  time: { realSecondsPerGameDay: 360 },   // one game day = 6 min real time (Godot TimeManager is faster/longer; tuning only)
  farm: { maxPlots: 24, cellSize: 2.0, farmhandCount: 2, farmhandNames: ['Orla', 'Bram', 'Wren'] },
};
