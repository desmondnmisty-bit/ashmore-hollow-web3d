/**
 * @file AudioManager.js
 * Game-agnostic Web Audio manager for Three.js (ES module, no build step).
 *
 * Features (each maps to one of the Ashmore Hollow audio rules):
 *  1. Master volume GainNode + a small persisted DOM slider helper.
 *  2. Music bus mixed at -18 dB by default (configurable).
 *  3. Randomised SFX pitch (+/-5 % by default) through playbackRate or detune.
 *  4. Per-category scheduler: min interval / min silence gap / exclusivity /
 *     cross-category separation (e.g. hits <-> monster voices) so sounds don't stack.
 *  5. Low-latency UI audio: buffers decoded up-front, optional leading-silence
 *     trimming, plays on the already-running AudioContext, resumes on first gesture.
 *  6. Voice ducking: music passes through its own duck GainNode that ramps down
 *     while any speaker is active (counter-based, overlapping speakers OK).
 *  7. Spatial audio: THREE.AudioListener is attached to the CAMERA and
 *     THREE.PositionalAudio is attached to any Object3D (monsters, doors, props).
 *
 * Signal graph:
 *
 *   music src -> musicTrackGain -> musicDuck -> musicBus(-18 dB) ---+
 *   sfx   src -> sfxBus ---------------------------------------------+-> listener.gain (MASTER) -> destination
 *   voice src -> voiceBus -------------------------------------------+
 *   PositionalAudio (panner -> sound.gain) -> its category bus -------+
 *
 * @module AudioManager
 */
import * as THREE from 'three';

/** Convert decibels to linear gain. @param {number} db @returns {number} */
export const dbToGain = (db) => Math.pow(10, db / 20);
/** Convert linear gain to decibels. @param {number} g @returns {number} */
export const gainToDb = (g) => 20 * Math.log10(g);
/** Pitch ratio -> cents. @param {number} ratio @returns {number} */
export const ratioToCents = (ratio) => 1200 * Math.log2(ratio);

/** Default music bus level: -18 dB (~0.1259). Override via options.musicLevelDb. */
export const DEFAULT_MUSIC_DB = -18;
/** Default +/- pitch variation (0.05 = +/-5 %). */
export const DEFAULT_PITCH_VARIATION = 0.05;

/**
 * Scheduler rules for one sound category.
 * @typedef {Object} CategoryRule
 * @property {'sfx'|'voice'|'music'} [bus='sfx']  Bus the category is routed to.
 * @property {number} [minInterval=0]   Min seconds between STARTS of this category.
 * @property {number} [minGap=0]        Min seconds of SILENCE after the previous sound of this category ENDS.
 * @property {boolean} [exclusive=false] If true, never overlap with the previous sound of the same category.
 * @property {boolean} [speech=false]   If true, playing this category ducks the music for its duration.
 * @property {boolean} [pitchVariation=true] Randomise pitch for this category.
 */

/**
 * @typedef {Object} DuckOptions
 * @property {number} [depthDb=-12]   How far the music drops while someone speaks (dB, negative).
 * @property {number} [attack=0.20]   Seconds to reach ~95 % of the ducked level.
 * @property {number} [release=0.80]  Seconds to return to ~95 % of full level.
 * @property {number} [holdAfter=0.15] Seconds to wait after speech ends before releasing (avoids pumping between lines).
 */

/**
 * @typedef {Object} AudioManagerOptions
 * @property {AudioContext} [context]          Use an existing context (e.g. a stub in tests).
 * @property {number} [masterVolume=1]         Initial master volume 0..1 (overridden by saved value if storageKey is set).
 * @property {number} [masterTaper=2]          Slider->gain exponent (2 = perceptual-ish; 1 = linear).
 * @property {string|null} [storageKey='ah.audio.masterVolume'] localStorage key; null disables persistence.
 * @property {number} [musicLevelDb=-18]       Music bus level in dB.
 * @property {number} [sfxLevelDb=0]           SFX bus level in dB.
 * @property {number} [voiceLevelDb=0]         Voice bus level in dB.
 * @property {number} [pitchVariation=0.05]    Default +/- pitch variation (fraction).
 * @property {'rate'|'detune'} [pitchMode='rate'] Apply variation via playbackRate or detune (same range).
 * @property {DuckOptions} [duck]              Ducking configuration.
 * @property {number} [trimThreshold=0.005]    Abs sample amplitude counted as "sound" when trimming leading silence.
 * @property {number} [maxTrim=0.25]           Never trim more than this many seconds.
 * @property {Object<string,CategoryRule>} [categories] Extra / overriding category rules.
 * @property {Array<[string,string,number]>} [separations] [catA, catB, seconds] required silence between the two categories.
 * @property {() => number} [random=Math.random] RNG (inject for deterministic tests).
 */

/**
 * @typedef {Object} SoundEntry
 * @property {AudioBuffer} buffer
 * @property {number} offset   Leading-silence offset in seconds (0 if not trimmed).
 * @property {number} duration Audible duration (buffer.duration - offset).
 */

/**
 * @typedef {Object} PlayOptions
 * @property {string} [category]        Scheduler category (default per method).
 * @property {number} [volume=1]        Linear one-shot volume.
 * @property {number|false} [pitchVariation] Override variation fraction, or false for none.
 * @property {boolean} [force=false]    Skip the scheduler (never skip for critical sounds).
 * @property {number} [pitchScale=1]    Base pitch multiplier (species voicing); the random +/-variation is applied on top.
 * @property {number} [filterHz]        Low-pass cutoff in Hz for this one-shot (<20000 enables the filter).
 * @property {THREE.Object3D} [object]  playVoice/playAt: play positionally from this object.
 */

/**
 * @typedef {Object} PlayHandle
 * @property {string} name
 * @property {string} category
 * @property {number} rate         Playback-rate ratio actually used (1 +/- variation).
 * @property {number} cents        The same value in cents.
 * @property {number} startTime    AudioContext time the sound starts.
 * @property {number} endTime      AudioContext time it ends.
 * @property {AudioBufferSourceNode|THREE.PositionalAudio} source
 * @property {() => void} stop
 */

/** Built-in category rules; override/extend through options.categories. @type {Object<string,CategoryRule>} */
const DEFAULT_CATEGORIES = {
  ui:       { bus: 'sfx',   minInterval: 0.03 },
  footstep: { bus: 'sfx',   minInterval: 0.12 },
  pickup:   { bus: 'sfx',   minInterval: 0.05 },
  hit:      { bus: 'sfx',   minInterval: 0.06 },
  prop:     { bus: 'sfx',   minInterval: 0.05 },
  monster:  { bus: 'voice', minInterval: 0.4, minGap: 0.25, speech: true },
  npc:      { bus: 'voice', exclusive: true, minGap: 0.2,   speech: true, pitchVariation: false },
  sfx:      { bus: 'sfx' },
  voice:    { bus: 'voice', speech: true },
};

/** Required silence (seconds) between category pairs: clean air between hits and vocalisations. */
const DEFAULT_SEPARATIONS = [['hit', 'monster', 0.12], ['hit', 'npc', 0.12]];

export class AudioManager {
  /**
   * @param {THREE.Camera} camera  The CAMERA the listener is attached to (rule 7: never the player mesh).
   * @param {AudioManagerOptions} [options]
   */
  constructor(camera, options = {}) {
    if (!camera) throw new Error('AudioManager: a camera is required (listener must follow the camera).');
    /** @type {AudioManagerOptions} */
    this.options = options;
    this.random = options.random || Math.random;
    this.pitchVariation = options.pitchVariation ?? DEFAULT_PITCH_VARIATION;
    this.pitchMode = options.pitchMode || 'rate';
    this.trimThreshold = options.trimThreshold ?? 0.005;
    this.maxTrim = options.maxTrim ?? 0.25;
    this.masterTaper = options.masterTaper ?? 2;
    this.storageKey = options.storageKey === undefined ? 'ah.audio.masterVolume' : options.storageKey;
    this.duckOptions = { depthDb: -12, attack: 0.2, release: 0.8, holdAfter: 0.15, ...(options.duck || {}) };

    // --- Context: low-latency hint, shared with three's AudioContext singleton.
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    /** @type {AudioContext} */
    this.context = options.context || new Ctor({ latencyHint: 'interactive' });
    THREE.AudioContext.setContext(this.context);

    // --- Listener on the CAMERA. listener.gain is our MASTER GainNode.
    /** @type {THREE.AudioListener} */
    this.listener = new THREE.AudioListener();
    camera.add(this.listener);
    /** @type {GainNode} Master volume node. */
    this.master = this.listener.gain;

    // --- Buses.
    const ctx = this.context;
    const mk = (db) => { const g = ctx.createGain(); g.gain.value = dbToGain(db); g.connect(this.master); return g; };
    /** @type {GainNode} Music level bus (-18 dB default). Its gain.value is the static mix level. */
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = dbToGain(options.musicLevelDb ?? DEFAULT_MUSIC_DB);
    this.musicBus.connect(this.master);
    /** @type {GainNode} Ducking node: sits BEFORE the music bus, 1.0 normally, <1 while speech is active. */
    this.musicDuck = ctx.createGain();
    this.musicDuck.gain.value = 1;
    this.musicDuck.connect(this.musicBus);
    /** @type {GainNode} */ this.sfxBus = mk(options.sfxLevelDb ?? 0);
    /** @type {GainNode} */ this.voiceBus = mk(options.voiceLevelDb ?? 0);

    // --- State.
    /** @type {Map<string, SoundEntry>} */ this.sounds = new Map();
    /** @type {Object<string,CategoryRule>} */
    this.categories = { ...DEFAULT_CATEGORIES };
    for (const [k, v] of Object.entries(options.categories || {})) this.categories[k] = { ...(this.categories[k] || {}), ...v };
    /** @type {Array<[string,string,number]>} */
    this.separations = [...DEFAULT_SEPARATIONS, ...(options.separations || [])];
    /** @type {Map<string,{lastStart:number,lastEnd:number}>} */ this._cat = new Map();
    /** @type {Set<symbol>} */ this._speakers = new Set();
    this._releaseTimer = null;
    this._music = null;
    /** Counters useful for debugging / tests. */
    this.stats = { played: 0, dropped: 0 };

    // --- Master volume (restore saved value).
    let initial = options.masterVolume ?? 1;
    const saved = this._loadVolume();
    if (saved !== null) initial = saved;
    this._masterSlider = initial;
    this.master.gain.value = Math.pow(initial, this.masterTaper);
  }

  // ------------------------------------------------------------------ context

  /**
   * Resume the AudioContext on the first user gesture (browser autoplay policy).
   * Call once at startup; safe to call repeatedly. Also exposed as {@link AudioManager#resume}.
   * @param {EventTarget} [target=document]
   * @returns {Promise<void>} resolves when the context is running.
   */
  unlockOnFirstGesture(target = globalThis.document) {
    if (this.context.state === 'running') return Promise.resolve();
    return new Promise((resolve) => {
      const events = ['pointerdown', 'keydown', 'touchend', 'click'];
      const handler = async () => {
        events.forEach((e) => target.removeEventListener(e, handler, true));
        await this.resume();
        resolve();
      };
      events.forEach((e) => target.addEventListener(e, handler, true));
    });
  }

  /** @returns {Promise<void>} */
  async resume() { if (this.context.state !== 'running') await this.context.resume(); }

  /** Estimated output latency in ms (baseLatency + outputLatency) - for diagnostics against the 30 ms UI budget. @returns {number} */
  getLatencyMs() { return ((this.context.baseLatency || 0) + (this.context.outputLatency || 0)) * 1000; }

  // ------------------------------------------------------------------ buffers

  /**
   * Fetch + decode a file up-front and register it. Await all of these during loading
   * so nothing is decoded at play time (rule 5).
   * @param {string} name
   * @param {string} url
   * @param {{trim?:boolean}} [opts] trim leading silence (default true)
   * @returns {Promise<SoundEntry>}
   */
  async load(name, url, opts = {}) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`AudioManager: failed to load ${url} (${res.status})`);
    const buffer = await this.context.decodeAudioData(await res.arrayBuffer());
    return this.addBuffer(name, buffer, opts);
  }

  /**
   * Load many files in parallel. @param {Object<string,string>} map name -> url
   * @returns {Promise<void>}
   */
  async loadAll(map, opts) { await Promise.all(Object.entries(map).map(([n, u]) => this.load(n, u, opts))); }

  /**
   * Register an already-decoded / generated AudioBuffer.
   * @param {string} name
   * @param {AudioBuffer} buffer
   * @param {{trim?:boolean}} [opts]
   * @returns {SoundEntry}
   */
  addBuffer(name, buffer, opts = {}) {
    const offset = opts.trim === false ? 0 : this.findLeadingSilence(buffer);
    const entry = { buffer, offset, duration: Math.max(0, buffer.duration - offset) };
    this.sounds.set(name, entry);
    return entry;
  }

  /**
   * Seconds of leading silence: time of the first sample whose |amplitude| exceeds trimThreshold in any channel.
   * Capped at maxTrim. The offset is used as the `start()` offset, so the file is never copied or modified.
   * @param {AudioBuffer} buffer @returns {number}
   */
  findLeadingSilence(buffer) {
    const limit = Math.min(buffer.length, Math.floor(this.maxTrim * buffer.sampleRate));
    let first = limit;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < first; i++) if (Math.abs(d[i]) > this.trimThreshold) { first = i; break; }
    }
    return first >= limit && limit === buffer.length ? 0 : first / buffer.sampleRate;
  }

  /** @param {string} name @returns {SoundEntry} */
  _entry(name) {
    const e = this.sounds.get(name);
    if (!e) throw new Error(`AudioManager: unknown sound "${name}" (load/addBuffer it first)`);
    return e;
  }

  // ------------------------------------------------------------------ pitch

  /**
   * Random pitch ratio in [1-v, 1+v].
   * @param {number|false} [variation] fraction; defaults to manager setting. false => exactly 1.
   * @returns {number}
   */
  randomPitch(variation = this.pitchVariation) {
    if (!variation) return 1;
    return 1 + (this.random() * 2 - 1) * variation;
  }

  // ------------------------------------------------------------------ scheduler

  /**
   * Define or update a category rule. @param {string} name @param {CategoryRule} rule
   */
  setCategory(name, rule) { this.categories[name] = { ...(this.categories[name] || {}), ...rule }; }

  /** Require `seconds` of silence between two categories. @param {string} a @param {string} b @param {number} seconds */
  setSeparation(a, b, seconds) { this.separations.push([a, b, seconds]); }

  /**
   * Would the scheduler allow `category` to start at `time`?
   * @param {string} category @param {number} [time=context.currentTime] @returns {boolean}
   */
  canPlay(category, time = this.context.currentTime) {
    const rule = this.categories[category] || {};
    const st = this._cat.get(category);
    if (st) {
      if (rule.minInterval && time - st.lastStart < rule.minInterval) return false;
      if (rule.exclusive && time < st.lastEnd) return false;
      if (rule.minGap && time < st.lastEnd + rule.minGap) return false;
    }
    for (const [a, b, gap] of this.separations) {
      const other = a === category ? b : b === category ? a : null;
      if (!other) continue;
      const o = this._cat.get(other);
      if (o && time < o.lastEnd + gap) return false;
    }
    return true;
  }

  /** @private record a started sound */
  _record(category, start, end) { this._cat.set(category, { lastStart: start, lastEnd: end }); }

  // ------------------------------------------------------------------ one-shots

  /**
   * Fire-and-forget non-positional one-shot (footsteps, pickups, hits, ...).
   * @param {string} name
   * @param {PlayOptions} [opts]
   * @returns {PlayHandle|null} null when dropped by the scheduler.
   */
  playSfx(name, opts = {}) { return this._play(name, { category: 'sfx', ...opts }); }

  /**
   * UI hover/click sound. Same as playSfx with category 'ui' and no ducking.
   * Plays immediately (`start(0)`) on the running context.
   * @param {string} name @param {PlayOptions} [opts] @returns {PlayHandle|null}
   */
  playUI(name, opts = {}) { return this._play(name, { category: 'ui', ...opts }); }

  /**
   * Speech-like sound (NPC line, monster roar). Ducks the music while it plays.
   * Pass `object` to play it positionally from a monster/NPC.
   * @param {string} name @param {PlayOptions} [opts] defaults to category 'monster'
   * @returns {PlayHandle|null}
   */
  playVoice(name, opts = {}) { return this._play(name, { category: 'monster', ...opts }); }

  /**
   * Positional one-shot from an Object3D (door creak, prop clank...). A fresh PositionalAudio is created
   * for each trigger and removed when it ends, so overlapping triggers are safe.
   * @param {THREE.Object3D} object @param {string} name @param {PlayOptions & PositionalOptions} [opts]
   * @returns {PlayHandle|null}
   */
  playAt(object, name, opts = {}) { return this._play(name, { category: 'prop', ...opts, object }); }

  /** @private */
  _play(name, opts) {
    const entry = this._entry(name);
    const category = opts.category;
    const rule = this.categories[category] || {};
    const ctx = this.context;
    const now = ctx.currentTime;

    if (!opts.force && !this.canPlay(category, now)) { this.stats.dropped++; return null; }

    const variation = opts.pitchVariation !== undefined ? opts.pitchVariation
      : rule.pitchVariation === false ? false : this.pitchVariation;
    const rate = this.randomPitch(variation) * (opts.pitchScale ?? 1);
    const cents = ratioToCents(rate);
    const volume = opts.volume ?? 1;
    const bus = this._bus(rule.bus);
    const audible = entry.duration / rate; // detune changes speed by the same ratio as playbackRate
    const endTime = now + audible;
    this._record(category, now, endTime);
    this.stats.played++;

    const speechToken = rule.speech ? this.beginSpeech() : null;
    let handle;
    const mgr = this;

    if (opts.object) {
      const sound = this._makePositional(opts.object, entry, { ...opts, bus, loop: false });
      const prevEnded = sound.onEnded;
      sound.onEnded = function () {
        prevEnded.call(this);
        if (speechToken) mgr.endSpeech(speechToken);
        this.parent && this.parent.remove(this);
        this.disconnect();
      };
      sound.gain.gain.value = volume;
      sound.offset = entry.offset;
      if (opts.filterHz && opts.filterHz < 20000) {
        const f = this.context.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.filterHz;
        sound.setFilter(f);
      }
      sound.play();
      this._applyPitch(sound.source, rate, cents);
      handle = { name, category, rate, cents, startTime: now, endTime, source: sound, stop: () => sound.isPlaying && sound.stop() };
      // PositionalAudio.stop() does not fire onended synchronously in all browsers; guarantee speech release.
      const origStop = handle.stop;
      handle.stop = () => { origStop(); if (speechToken) this.endSpeech(speechToken); };
    } else {
      const src = ctx.createBufferSource();
      src.buffer = entry.buffer;
      this._applyPitch(src, rate, cents);
      const g = ctx.createGain();
      g.gain.value = volume;
      let node = src;
      let filt = null;
      if (opts.filterHz && opts.filterHz < 20000) { filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = opts.filterHz; node.connect(filt); node = filt; }
      node.connect(g); g.connect(bus);
      src.onended = () => { try { g.disconnect(); if (filt) filt.disconnect(); } catch (_) { /* already gone */ } if (speechToken) this.endSpeech(speechToken); };
      src.start(0, entry.offset);
      handle = { name, category, rate, cents, startTime: now, endTime, source: src, stop: () => { try { src.stop(); } catch (_) { /* not started/ended */ } } };
    }
    return handle;
  }

  /** @private */
  _applyPitch(src, rate, cents) {
    if (this.pitchMode === 'detune' && src.detune) { src.detune.value = cents; }
    else { src.playbackRate.value = rate; }
  }

  /** @private @param {string} [which] */
  _bus(which) { return which === 'voice' ? this.voiceBus : which === 'music' ? this.musicDuck : this.sfxBus; }

  // ------------------------------------------------------------------ positional audio

  /**
   * @typedef {Object} PositionalOptions
   * @property {number} [refDistance=1]       Distance at which volume is 100 %.
   * @property {number} [rolloffFactor=1]     How quickly volume falls off.
   * @property {number} [maxDistance=10000]   Used by 'linear' model (and clamps 'inverse').
   * @property {'linear'|'inverse'|'exponential'} [distanceModel='inverse']
   * @property {boolean} [loop=false]
   * @property {GainNode} [bus]               Override destination bus.
   * @property {number} [coneInnerAngle] @property {number} [coneOuterAngle] @property {number} [coneOuterGain]
   */

  /** @private create a PositionalAudio on object, routed to a bus. */
  _makePositional(object, entry, o) {
    const sound = new THREE.PositionalAudio(this.listener);
    sound.setBuffer(entry.buffer);
    sound.setRefDistance(o.refDistance ?? 1);
    sound.setRolloffFactor(o.rolloffFactor ?? 1);
    sound.setMaxDistance(o.maxDistance ?? 10000);
    sound.setDistanceModel(o.distanceModel || 'inverse');
    sound.setLoop(!!o.loop);
    if (o.coneInnerAngle !== undefined) sound.setDirectionalCone(o.coneInnerAngle, o.coneOuterAngle ?? 360, o.coneOuterGain ?? 0);
    // Re-route from listener input to the right bus so categories keep their own level.
    sound.gain.disconnect();
    sound.gain.connect(o.bus || this.sfxBus);
    object.add(sound);
    return sound;
  }

  /**
   * Attach a persistent PositionalAudio to an Object3D (monster, door, prop). Use for loops
   * (torch crackle, fountain) or if you want to control play/stop yourself. Not scheduler-gated.
   * The listener is on the camera, so panning follows the screen, not the player model.
   * @param {THREE.Object3D} object
   * @param {string} name registered buffer
   * @param {PositionalOptions & {volume?:number, autoplay?:boolean, category?:string}} [opts]
   * @returns {THREE.PositionalAudio}
   */
  attachPositional(object, name, opts = {}) {
    const entry = this._entry(name);
    const rule = this.categories[opts.category || 'prop'] || {};
    const sound = this._makePositional(object, entry, { ...opts, bus: opts.bus || this._bus(rule.bus) });
    sound.setVolume(opts.volume ?? 1);
    sound.offset = entry.offset;
    if (opts.autoplay) sound.play();
    return sound;
  }

  // ------------------------------------------------------------------ ducking (rule 6)

  /**
   * Mark the start of a speaker (NPC line, monster roar, TTS...). Ducks the music on the first active speaker.
   * Overlapping speakers are counted; music returns only when ALL have ended.
   * @returns {symbol} token to pass to endSpeech
   */
  beginSpeech() {
    const token = Symbol('speech');
    if (this._releaseTimer) { clearTimeout(this._releaseTimer); this._releaseTimer = null; }
    const wasIdle = this._speakers.size === 0;
    this._speakers.add(token);
    if (wasIdle) this._rampDuck(dbToGain(this.duckOptions.depthDb), this.duckOptions.attack);
    return token;
  }

  /**
   * Mark the end of a speaker. Idempotent per token. When the last one ends, the music ramps back up
   * after `duck.holdAfter` seconds.
   * @param {symbol} token
   */
  endSpeech(token) {
    if (!this._speakers.delete(token)) return;
    if (this._speakers.size > 0) return;
    const release = () => { this._releaseTimer = null; if (this._speakers.size === 0) this._rampDuck(1, this.duckOptions.release); };
    const hold = this.duckOptions.holdAfter;
    if (hold > 0) this._releaseTimer = setTimeout(release, hold * 1000); else release();
  }

  /** Number of speakers currently ducking the music. @returns {number} */
  get activeSpeakers() { return this._speakers.size; }

  /**
   * Smoothly move the duck gain to `target` (no clicks): cancel pending automation, pin the current value,
   * then exponential-approach with setTargetAtTime. `seconds` ~ time to reach 95 % (timeConstant = seconds/3).
   * @private
   */
  _rampDuck(target, seconds) {
    const p = this.musicDuck.gain;
    const t = this.context.currentTime;
    if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t);
    else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); }
    p.setTargetAtTime(target, t, Math.max(0.001, seconds / 3));
  }

  // ------------------------------------------------------------------ music

  /**
   * Start looping background music through duck -> music bus (-18 dB). Cross-fades from the current track.
   * @param {string} name @param {{fade?:number, loop?:boolean, volume?:number, loopStart?:number, loopEnd?:number}} [opts]
   * @returns {AudioBufferSourceNode}
   */
  playMusic(name, opts = {}) {
    const entry = this._entry(name);
    const ctx = this.context, now = ctx.currentTime, fade = opts.fade ?? 1.0;
    this.stopMusic(fade);
    const src = ctx.createBufferSource();
    src.buffer = entry.buffer;
    src.loop = opts.loop ?? true;
    if (src.loop && opts.loopEnd > 0) { src.loopStart = opts.loopStart ?? 0; src.loopEnd = Math.min(opts.loopEnd, entry.buffer.duration); }   // intro plays once, then [loopStart, loopEnd] repeats
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(opts.volume ?? 1, now + Math.max(0.01, fade));
    src.connect(g); g.connect(this.musicDuck);
    src.start(0);
    this._music = { src, gain: g };
    return src;
  }

  /** Fade out and stop the current music. @param {number} [fade=1] seconds */
  stopMusic(fade = 1) {
    if (!this._music) return;
    const { src, gain } = this._music;
    const t = this.context.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + Math.max(0.01, fade));
    try { src.stop(t + fade + 0.05); } catch (_) { /* already stopped */ }
    src.onended = () => { try { gain.disconnect(); } catch (_) { /* gone */ } };
    this._music = null;
  }

  /** Change the music bus level at runtime. @param {number} db */
  setMusicLevelDb(db) { this.musicBus.gain.setTargetAtTime(dbToGain(db), this.context.currentTime, 0.02); }

  // ------------------------------------------------------------------ master volume (rule 1)

  /**
   * Set master volume from a 0..1 slider value (tapered by masterTaper). Smoothed, persisted.
   * @param {number} v 0..1
   */
  setMasterVolume(v) {
    v = Math.min(1, Math.max(0, v));
    this._masterSlider = v;
    this.master.gain.setTargetAtTime(Math.pow(v, this.masterTaper), this.context.currentTime, 0.015);
    if (this.storageKey) { try { globalThis.localStorage.setItem(this.storageKey, String(v)); } catch (_) { /* private mode */ } }
  }

  /** Slider-space master volume 0..1. @returns {number} */
  getMasterVolume() { return this._masterSlider; }

  /** @private @returns {number|null} */
  _loadVolume() {
    if (!this.storageKey) return null;
    try {
      const raw = globalThis.localStorage?.getItem(this.storageKey);
      const n = raw === null || raw === undefined ? NaN : parseFloat(raw);
      return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null;
    } catch (_) { return null; }
  }

  /**
   * Build a small master-volume slider (label + range + percent). Mount it in the main menu AND the pause
   * menu (call twice with different parents; both stay in sync) - or use `pin: true` for a fixed corner widget
   * so it's always reachable (rule 1: exposed at all times).
   * @param {HTMLElement} parent
   * @param {{label?:string, pin?:boolean, className?:string}} [opts]
   * @returns {{root:HTMLElement,input:HTMLInputElement,dispose:()=>void}}
   */
  createVolumeSlider(parent, opts = {}) {
    const doc = parent.ownerDocument;
    const root = doc.createElement('label');
    root.className = opts.className || 'ah-volume';
    root.style.cssText = 'display:inline-flex;gap:.5em;align-items:center;font:14px system-ui,sans-serif;color:inherit;'
      + (opts.pin ? 'position:fixed;right:12px;bottom:12px;padding:6px 10px;background:rgba(0,0,0,.6);color:#fff;border-radius:8px;z-index:9999;' : '');
    const text = doc.createElement('span'); text.textContent = opts.label || 'Master volume';
    const input = doc.createElement('input');
    Object.assign(input, { type: 'range', min: '0', max: '1', step: '0.01', value: String(this._masterSlider) });
    input.setAttribute('aria-label', 'Master volume');
    const pct = doc.createElement('span'); pct.style.minWidth = '3.2em';
    const show = () => { pct.textContent = Math.round(this._masterSlider * 100) + '%'; };
    show();
    input.addEventListener('input', () => { this.setMasterVolume(parseFloat(input.value)); show(); this._sliders.forEach((s) => s !== api && s.sync()); });
    const api = { root, input, dispose: () => { root.remove(); this._sliders.delete(api); }, sync: () => { input.value = String(this._masterSlider); show(); } };
    (this._sliders ||= new Set()).add(api);
    root.append(text, input, pct);
    parent.appendChild(root);
    return api;
  }

  // ------------------------------------------------------------------ teardown

  /** Stop everything and close the context. */
  dispose() {
    this.stopMusic(0.01);
    if (this._releaseTimer) clearTimeout(this._releaseTimer);
    this._sliders?.forEach((s) => s.root.remove());
    this.listener.parent?.remove(this.listener);
    return this.context.close?.();
  }
}

export default AudioManager;
