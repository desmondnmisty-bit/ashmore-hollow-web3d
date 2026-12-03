/**
 * Footsteps for the player and nearby walkers (port of scripts/audio/footstep_sfx.gd).
 * Distance-driven: a character that covers `walkStride` metres (`runStride` when running) plays one step, never
 * faster than the minimum interval; standing still plays nothing. Species voicing = pitch / volume / low-pass.
 * The player plays non-positionally; NPCs within `npcRadius` play PositionalAudio on their own object, max `maxNpcVoices`.
 */
import { CFG } from '../config.js';
import { dbToGain } from './AudioManager.js';

export class FootstepSystem {
  constructor(audio, cfg = CFG.footsteps, rng = Math.random) {
    this.audio = audio; this.cfg = cfg; this.rng = rng;
    this.state = new Map();      // actor -> {pos:[x,z], dist, since, v:[x,z]}
    this.actors = new Set();
    this.player = null;
    this.walkSteps = 0; this.runSteps = 0; this.npcSteps = 0;
    this.lastPitch = 1; this.lastSpeciesPitch = 1; this.lastClip = -1; this.lastFilterHz = 0; this.lastDb = 0; this.lastRunning = false;
    this._acc = 0; this._npcEnds = [];
  }
  register(actor, isPlayer = false) { this.actors.add(actor); if (isPlayer) this.player = actor; }
  unregister(actor) { this.actors.delete(actor); this.state.delete(actor); }
  profile(species) { return this.cfg.profiles[species] || this.cfg.profiles.default; }
  get npcVoices() { const n = this.audio.context.currentTime; this._npcEnds = this._npcEnds.filter((e) => e > n); return this._npcEnds.length; }

  update(dt) {
    this._acc += dt;
    if (this._acc < this.cfg.tick || !this.player) return;
    const step = this._acc; this._acc = 0;
    const pp = this.player.root.position;
    const quiet = this.audio.speaking;
    this._sample(this.player, step, true, true);
    const seen = new Set([this.player]);
    for (const a of this.actors) {
      if (a === this.player || !a.root.visible) continue;
      if (Math.hypot(a.root.position.x - pp.x, a.root.position.z - pp.z) > this.cfg.npcRadius) continue;
      seen.add(a);
      this._sample(a, step, this.npcVoices < this.cfg.maxNpcVoices && !quiet, false);
    }
    for (const k of this.state.keys()) if (!seen.has(k)) this.state.delete(k);
  }

  _sample(a, dt, mayPlay, isPlayer) {
    const c = this.cfg, p = a.root.position;
    let st = this.state.get(a);
    if (!st) { this.state.set(a, { x: p.x, z: p.z, dist: c.walkStride * c.firstStepFraction, since: 10, vx: 0, vz: 0 }); return false; }
    const dx = p.x - st.x, dz = p.z - st.z; st.x = p.x; st.z = p.z;
    const rx = dx / Math.max(dt, 0.001), rz = dz / Math.max(dt, 0.001);
    if (Math.hypot(rx, rz) > c.teleportSpeed) { this._reset(st); return false; }
    st.vx += (rx - st.vx) * c.velocitySmoothing; st.vz += (rz - st.vz) * c.velocitySmoothing;
    const spd = Math.hypot(st.vx, st.vz);
    st.since += dt;
    if (spd < c.minSpeed) { this._reset(st); return false; }
    const running = spd >= c.runSpeedThreshold;
    // Cadence follows the actual stride: one walk/run clip loop = two footfalls (left + right) at its playback rate.
    const act = a.current, clip = act?.getClip?.(), ts = Math.abs(act?.timeScale || 1);
    let interval = clip && clip.duration > 0.2 ? clip.duration / 2 / ts : (running ? c.runStride : c.walkStride) / spd;
    interval = Math.max(interval, running ? c.runMinInterval : c.walkMinInterval);
    st.phase = (st.phase ?? c.firstStepFraction) + dt / interval;
    if (st.phase < 1 || !mayPlay) { if (st.phase > 2) st.phase = 1; return false; }
    st.phase -= 1; st.since = 0; st.lastInterval = interval;
    return this._play(a, running, isPlayer);
  }
  _reset(st) { st.dist = this.cfg.walkStride * this.cfg.firstStepFraction; st.phase = this.cfg.firstStepFraction; st.vx = 0; st.vz = 0; }

  _play(a, running, isPlayer) {
    const c = this.cfg, names = this.audio.stepNames;
    const prof = this.profile(a.species);
    let pick = Math.floor(this.rng() * names.length);
    if (names.length > 1 && pick === this.lastClip) pick = (pick + 1 + Math.floor(this.rng() * (names.length - 1))) % names.length;
    this.lastClip = pick;
    const speciesPitch = prof.pitch * (running ? c.runPitchScale : 1);
    const surf = c.surfaces[this.world?.surfaceAt(a.root.position.x, a.root.position.z) || 'grass'] || c.surfaces.grass;
    this.lastSurface = surf.name;
    let db = (isPlayer ? c.playerDb : c.npcDb) + prof.volumeDb + surf.db + (running ? c.runExtraDb : 0) + (this.rng() * 2 - 1) * c.volumeJitterDb;
    if (isPlayer && this.audio.speaking) db += c.speechPlayerDb;   // speech and foley never stack
    const opts = { category: 'footstep', force: true, pitchScale: speciesPitch, pitchVariation: c.pitchVariation, volume: dbToGain(db), filterHz: Math.min(prof.filterHz, surf.hz) };
    let h;
    if (isPlayer) h = this.audio.mgr.playSfx(names[pick], opts);
    else h = this.audio.mgr.playAt(a.root, names[pick], { ...opts, refDistance: 4, rolloffFactor: 1, maxDistance: c.maxDistance, distanceModel: 'inverse' });
    if (!h) return false;
    this.lastSpeciesPitch = speciesPitch; this.lastPitch = h.rate; this.lastFilterHz = Math.min(prof.filterHz, surf.hz); this.lastDb = db; this.lastRunning = running;
    if (running) this.runSteps++; else this.walkSteps++;
    if (!isPlayer) { this.npcSteps++; this._npcEnds.push(h.endTime); }
    return true;
  }
}
