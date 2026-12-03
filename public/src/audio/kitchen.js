/**
 * Kettle pour + simmer loop on cooking smart objects (port of scripts/audio/kitchen_sfx.gd).
 * Smart objects with use_sfx_id "cook" (stove, oven, cauldron, grill, kettle, coffee maker) emit
 * smart_object_sfx_started / _stopped; a one-shot pour plays, the looping simmer fades in as it tails off and fades out
 * on stop. Voices are capped, only start when the player is close, the simmer is not constant foley (it fades itself out
 * after simmerMaxSeconds) and is hushed while anyone speaks.
 */
import { CFG } from '../config.js';
import { dbToGain } from './AudioManager.js';

export const COOK_WORDS = ['stove', 'oven', 'cauldron', 'grill', 'kettle', 'coffee'];

export class KitchenSfx {
  constructor(audio, bus, getPlayerPos, cfg = CFG.kitchen) {
    this.audio = audio; this.cfg = cfg; this.getPlayerPos = getPlayerPos;
    this.voices = new Map(); this.startedCount = 0; this.stoppedCount = 0; this.rejected = 0;
    bus.on('smart_object_sfx_started', (key, obj, id) => this.start(key, obj, id));
    bus.on('smart_object_sfx_stopped', (key) => this.stop(key));
  }
  start(key, obj, id = 'cook') {
    if (id !== 'cook' || this.voices.has(key)) return false;
    const a = this.audio;
    if (!a.loaded.has('pour') || !a.loaded.has('simmer')) return false;
    if (this.voices.size >= this.cfg.maxVoices) { this.rejected++; return false; }
    obj.updateWorldMatrix?.(true, false);
    const pp = this.getPlayerPos();
    if (pp && pp.distanceTo(obj.getWorldPosition(_v)) > this.cfg.startRadius) { this.rejected++; return false; }
    const rate = 1 + (Math.random() * 2 - 1) * this.cfg.pitchVariation;
    const pour = a.mgr.playAt(obj, 'pour', { category: 'prop', force: true, volume: dbToGain(this.cfg.pourDb), pitchScale: 1, refDistance: 4, maxDistance: this.cfg.maxDistance });
    const simmer = a.mgr.attachPositional(obj, 'simmer', { loop: true, volume: 0, autoplay: true, refDistance: 4, maxDistance: this.cfg.maxDistance, category: 'prop' });
    try { simmer.setPlaybackRate(rate); } catch (_) { /* source not ready */ }
    const pourLen = a.mgr.sounds.get('pour').duration;
    this.voices.set(key, { pour, simmer, obj, age: 0, fadeInAt: Math.max(0, pourLen - 0.4), pourLen, faded: false, hushed: false });
    this.startedCount++;
    return true;
  }
  stop(key) {
    const v = this.voices.get(key);
    if (!v) return;
    this.voices.delete(key); this.stoppedCount++;
    const t = this.audio.context.currentTime, f = this.cfg.fadeOutSeconds;
    const g = v.simmer.gain.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.0001, t + f);
    if (v.pour?.stop) setTimeout(() => v.pour.stop(), f * 1000);
    setTimeout(() => { try { if (v.simmer.isPlaying) v.simmer.stop(); v.simmer.parent?.remove(v.simmer); v.simmer.disconnect(); } catch (_) { /* gone */ } }, f * 1000 + 50);
  }
  update(dt) {
    const hush = this.cfg.silenceDuringSpeech && this.audio.speaking;
    const t = this.audio.context.currentTime;
    for (const [key, v] of [...this.voices]) {
      v.age += dt;
      if (v.age >= this.cfg.simmerMaxSeconds + v.pourLen) { this.stop(key); continue; }
      const g = v.simmer.gain.gain;
      const want = (hush || v.age < v.fadeInAt) ? 0.0001 : dbToGain(this.cfg.simmerDb);
      if (v.target !== want) { v.target = want; g.cancelScheduledValues(t); g.setValueAtTime(Math.max(g.value, 0.0001), t); g.linearRampToValueAtTime(want, t + (hush ? 0.25 : 0.4)); }
    }
  }
}
import * as THREE from 'three';
const _v = new THREE.Vector3();
