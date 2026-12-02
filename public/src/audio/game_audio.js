/**
 * GameAudio: Ashmore Hollow's audio layer on top of AudioManager (Misty's locked audio rules).
 *  1 master slider (title / pause / menu, persisted)   2 Music bus -18 dB   3 +-5 % pitch on repeated SFX
 *  4 clean silence between sounds (scheduler, footstep/kitchen caps)   5 UI sweeps trimmed + preloaded
 *  6 smooth music duck while anyone speaks             7 AudioListener on the camera, PositionalAudio on world objects
 */
import { AudioManager, dbToGain } from './AudioManager.js';
import { CFG } from '../config.js';

const ASSET = new URL('../../audio/', import.meta.url).href;

function pickExt() {
  try {
    const a = document.createElement('audio');
    return a.canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'mp3';
  } catch (_) { return 'ogg'; }
}

export class GameAudio {
  /** @param {THREE.Camera} camera @param {import('../signals.js').SignalBus} bus @param {object} [opts] */
  constructor(camera, bus, opts = {}) {
    this.bus = bus;
    this.cfg = CFG.audio;
    this.ext = opts.ext || pickExt();
    this.mgr = new AudioManager(camera, {
      context: opts.context,
      musicLevelDb: this.cfg.musicBusDb,
      pitchVariation: this.cfg.pitchVariation,
      duck: this.cfg.duck,
      storageKey: 'ah.audio.masterVolume',
      random: opts.random,
      // sweeps: 0.12 s throttle (Godot ui_sweep_min_interval); footstep/kitchen pacing is done by their own systems (force:true)
      categories: { sweep: { bus: 'sfx', minInterval: this.cfg.uiSweepMinInterval }, footstep: { bus: 'sfx', minInterval: 0 }, prop: { bus: 'sfx', minInterval: 0 } },
    });
    this.speakers = new Map();   // who -> {token, timer}
    this.ducked = false;
    this.uiOpenPlayed = 0; this.uiClosePlayed = 0; this.uiThrottled = 0;
    this.musicName = null; this._bag = []; this._lastTrack = null; this._mode = null; this._themePlayed = false;
    this.loaded = new Set();
    this.stepNames = Array.from({ length: CFG.footsteps.clipCount }, (_, i) => 'step' + String(i + 1).padStart(2, '0'));
    bus.on('speech_started', (who) => this.speechStarted(who));
    bus.on('speech_ended', (who) => this.speechEnded(who));
    bus.on('ui_panel_opened', () => this.playSweep(true));
    bus.on('ui_panel_closed', () => this.playSweep(false));
    this.unlock = this.mgr.unlockOnFirstGesture();
  }

  get context() { return this.mgr.context; }
  get listener() { return this.mgr.listener; }

  async _load(name, rel, opts) {
    const base = ASSET + rel;
    try { await this.mgr.load(name, `${base}.${this.ext}`, opts); }
    catch (e) {
      const alt = this.ext === 'ogg' ? 'mp3' : 'ogg';
      await this.mgr.load(name, `${base}.${alt}`, opts);   // decode failure / 404: try the other codec
    }
    this.loaded.add(name);
  }

  /** UI sweeps, footsteps, kettle: small, decoded up-front (no decode at play time). */
  async loadSfx() {
    const jobs = [
      this._load('ui_open', 'sfx/AH_SFX_ui_sweep_open'), this._load('ui_close', 'sfx/AH_SFX_ui_sweep_close'),
      this._load('pour', 'sfx/AH_SFX_kettle_pour'), this._load('simmer', 'sfx/AH_SFX_kettle_simmer_loop', { trim: false }),
    ];
    this.stepNames.forEach((n, i) => jobs.push(this._load(n, `sfx/AH_SFX_footstep_hollow_oak_${String(i + 1).padStart(2, '0')}`)));
    await Promise.all(jobs);
  }

  /** Music is the large part of the audio payload: load after the game is playable. */
  async loadMusic() {
    const tryLoad = (n, rel) => this._load(n, rel, { trim: false }).catch((e) => console.warn('music', n, e.message));
    // small files first (menu + title loop): the title can play the theme almost at once
    const loop = this.cfg.townThemeLoop;
    await Promise.all([tryLoad('menu', 'music/AH_MUS_menu_shop_build_v001'), loop?.track ? tryLoad('town_theme_loop', loop.track) : null]);
    if (this._mode === 'title') this.setMusicMode('title');
    const tracks = { ambient: 'music/AH_MUS_ambient_loop_v001', tavern: 'music/AH_MUS_tavern_night_v001' };
    if (this.cfg.townThemeTrack) tracks.town_theme = this.cfg.townThemeTrack;
    await Promise.all(Object.entries(tracks).map(([n, rel]) => tryLoad(n, rel)));
    if (this.cfg.doorSound) { try { await this.mgr.load('door', this.cfg.doorSound); this.loaded.add('door'); } catch (_) { /* optional */ } }
    if (this._mode) this.setMusicMode(this._mode);
  }

  // ---- UI sweeps (rule 5): 0.12 s throttle, +-5 % pitch, first sample at full attack (leading silence trimmed)
  playSweep(opening) {
    const name = opening ? 'ui_open' : 'ui_close';
    if (!this.loaded.has(name)) return null;
    const h = this.mgr.playUI(name, { category: 'sweep', volume: dbToGain(opening ? this.cfg.uiOpenDb : this.cfg.uiCloseDb) });
    if (!h) { this.uiThrottled++; return null; }
    if (opening) this.uiOpenPlayed++; else this.uiClosePlayed++;
    return h;
  }

  // ---- speech ducking (rule 6)
  speechStarted(who) {
    const prev = this.speakers.get(who);
    if (prev) clearTimeout(prev.timer);
    const token = prev ? prev.token : this.mgr.beginSpeech();
    const timer = setTimeout(() => this.speechEnded(who), this.cfg.duckMaxSeconds * 1000);   // failsafe
    this.speakers.set(who, { token, timer });
    this.ducked = true;
  }
  speechEnded(who) {
    const s = this.speakers.get(who);
    if (!s) return;
    clearTimeout(s.timer);
    this.speakers.delete(who);
    this.mgr.endSpeech(s.token);
    if (this.speakers.size === 0) this.ducked = false;
  }
  get speaking() { return this.speakers.size > 0; }

  // ---- music: menu loop on title/pause/shop/build, shuffled calm rotation in gameplay (no immediate repeat)
  setMusicMode(mode) {
    this._mode = mode;
    if (!this.loaded.size || !this.loaded.has('menu')) return;
    if (mode === 'title') {
      // town theme loop on the title screen; menu track if the theme is not configured / not loaded
      if (!this.loaded.has('town_theme_loop')) return this.setMusicMode('menu');
      this._mode = 'title';
      if (this.musicName === 'town_theme_loop') return;
      this.musicName = 'town_theme_loop';
      const l = this.cfg.townThemeLoop;
      this.mgr.playMusic('town_theme_loop', { loop: true, loopStart: l.loopStart, loopEnd: l.loopEnd, volume: dbToGain(this.cfg.townThemeDb), fade: 1.2 });
      return;
    }
    if (mode === 'menu') {
      if (this.musicName === 'menu') return;
      this.musicName = 'menu';
      this.mgr.playMusic('menu', { loop: true, volume: dbToGain(this.cfg.menuDb), fade: 0.8 });
    } else if (mode === 'calm') {
      if (this.musicName && this.musicName !== 'menu' && this.musicName !== 'town_theme_loop') return;   // a calm track is already playing
      this._nextCalm();
    } else if (mode === 'off') { this.mgr.stopMusic(0.8); this.musicName = null; }
  }
  _nextCalm() {
    const list = [...(this.loaded.has('town_theme') ? ['town_theme'] : []), ...this.cfg.calmPlaylist].filter((n) => this.loaded.has(n));
    if (!list.length) return;
    if (!this._bag.length) {
      this._bag = [...list].sort(() => Math.random() - 0.5);
      if (this._bag[this._bag.length - 1] === this._lastTrack && this._bag.length > 1) this._bag.reverse();
    }
    // the town theme opens the first gameplay session (title -> town); after that the shuffled bag decides
    let name;
    if (!this._themePlayed && list.includes('town_theme')) { name = 'town_theme'; this._bag = this._bag.filter((n) => n !== name); }
    else name = this._bag.pop();
    if (name === 'town_theme') this._themePlayed = true;
    this._lastTrack = name; this.musicName = name;
    const db = name === 'town_theme' ? this.cfg.townThemeDb : this.cfg.calmDb;
    const src = this.mgr.playMusic(name, { loop: false, volume: dbToGain(db), fade: 2.0 });
    src.onended = () => { if (this.musicName === name && this._mode === 'calm') this._nextCalm(); };
  }

  // ---- master volume sliders (rule 1)
  mountVolumeSlider(parent, opts) { return this.mgr.createVolumeSlider(parent, opts); }
  setMasterVolume(v) { this.mgr.setMasterVolume(v); }
  get masterVolume() { return this.mgr.getMasterVolume(); }
  /** Music bus level in dB (static mix level, without the speech duck). */
  get musicBusDb() { return 20 * Math.log10(this.mgr.musicBus.gain.value); }
  get duckGain() { return this.mgr.musicDuck.gain.value; }

  /** One-shot positional audio from a world object (door, prop, monster). Silent when the slot has no file. */
  playAt(object, name, opts) { return this.loaded.has(name) ? this.mgr.playAt(object, name, opts) : null; }
  playVoiceAt(object, name, opts) { return this.loaded.has(name) ? this.mgr.playVoice(name, { ...opts, object }) : null; }
}
