/**
 * Smart objects + the player's cancellable action (Misty's Sims rules: smart objects with interaction points and is_in_use
 * reservation locks; the player's action queue is cancellable by moving). Using an object is a real action: walk/snap to
 * its interaction point, face it, hold a pose (sit / sleep / use), a timed progress bar, then a result (need change, item,
 * coins). Moving (WASD / stick) or Esc cancels; sounds tied to the action (kettle boil, stove simmer) start when the work
 * starts and stop the moment it ends or is cancelled.
 */
import * as THREE from 'three';
import { bus } from './signals.js';

const NEED = { energy: 'sleep', hunger: 'hunger', hygiene: 'hygiene', fun: 'fun', social: 'social' };
let SMART = {};            // furniture.json "smart" (Godot SmartObjectData per GLB)
export function setSmartData(d) { SMART = d || {}; }

/** Verb presets. secs = real seconds of the timed action. */
function verb(label, o = {}) { return { label, secs: 3, pose: 'use', ...o }; }
const need = (k, v) => (A) => A.game.addNeed(k, v);
export const PRESETS = {
  Sleep: () => verb('Sleep', { secs: 8, pose: 'sleep', run: (A) => { if (A.game.hour >= 20 || A.game.hour < 6) A.sleep(); else { A.game.addNeed('sleep', 45); A.game.hour = Math.min(23.5, A.game.hour + 3); A.game.toast('You slept for a few hours. +Sleep'); } } }),
  Nap: () => verb('Nap', { secs: 5, pose: 'sleep', run: (A) => { A.game.addNeed('sleep', 20); A.game.toast('A short nap. +Sleep'); } }),
  Sit: () => verb('Sit', { secs: 4, pose: 'sit', run: (A) => { A.game.addNeed('comfort', 10); A.game.addNeed('sleep', 4); } }),
  'Grab a Snack': () => verb('Grab a snack', { secs: 3, run: (A) => { A.game.addNeed('hunger', 12); A.game.toast('A quick snack. +Hunger'); } }),
  Cook: (so) => verb('Cook a meal', { secs: 8, sfx: so.canBoil ? 'cook' : '', run: (A) => { A.game.addNeed('hunger', 30); A.game.addNeed('fun', 4); A.game.toast('You cooked a hot meal. +Hunger'); } }),
  'Boil water': () => verb('Boil water', { secs: 6, sfx: 'cook', run: (A) => { A.game.addItem('tea', 1); A.game.addNeed('fun', 5); A.game.toast('The kettle whistles: tea is ready (+1 Tea).'); } }),
  Admire: () => verb('Admire', { secs: 2.5, pose: 'stand', run: (A) => A.game.addNeed('fun', 4) }),
  'Watch TV': () => verb('Watch TV', { secs: 6, pose: 'stand', run: (A) => { A.game.addNeed('fun', 15); A.game.toast('Some good TV. +Fun'); } }),
  'Change clothes': () => verb('Change clothes', { secs: 3, run: (A) => { A.game.addNeed('hygiene', 8); A.game.addNeed('comfort', 6); A.game.toast('Fresh clothes. +Hygiene'); } }),
  'Open chest': (so) => verb('Open chest', { secs: 2.5, run: (A) => { const k = 'chest_' + so.key + '_d'; if (!A.game.flag(k)) { A.game.mark(k); A.game.addCoin(25); A.game.addItem('seed_pouch', 1); A.game.toast('In the chest: 25 AC and a seed pouch.'); } else A.game.toast('The chest holds your things. Nothing new today.'); } }),
  'Sit at the table': () => verb('Sit at the table', { secs: 4, pose: 'sit', run: (A) => { A.game.addNeed('social', 5); A.game.addNeed('comfort', 6); } }),
  'Order a meal (45 AC)': () => verb('Order a meal (45 AC)', { secs: 6, cost: 45, run: (A) => { A.game.addNeed('hunger', 35); A.game.addNeed('social', 8); A.game.toast('A hot tavern stew. +Hunger +Social'); } }),
  'Order a drink (15 AC)': () => verb('Order a drink (15 AC)', { secs: 3, cost: 15, run: (A) => { A.game.addNeed('fun', 8); A.game.addNeed('social', 5); A.game.toast('Cheers! +Fun'); } }),
  'Warm up': () => verb('Warm up by the fire', { secs: 4, pose: 'stand', run: (A) => A.game.addNeed('comfort', 12) }),
  Shop: () => verb('Shop for groceries', { secs: 0.4, pose: 'stand', run: (A) => A.ui.openCard('grocery') }),
  'Furniture catalog': () => verb('Furniture catalog', { secs: 0.4, pose: 'stand', run: (A) => A.ui.openCard('furniture') }),
  'Grab a snack (15 AC)': () => verb('Grab a snack (15 AC)', { secs: 2, cost: 15, run: (A) => { A.game.addNeed('hunger', 15); A.game.toast('Cold snack from the cooler. +Hunger'); } }),
  'Brew a potion': () => verb('Brew a potion', { secs: 8, sfx: 'cook', run: (A) => { A.game.addItem('potion', 1); A.game.addNeed('fun', 6); A.game.toast('A calming draught bubbles up (+1 Potion).'); } }),
  'Work a forge shift': () => verb('Work a forge shift', { secs: 10, run: (A) => { A.game.addCoin(600); A.game.addNeed('sleep', -10); A.game.addNeed('fun', -3); A.game.toast('Shift done at the forge: +600 AC.'); } }),
  Pray: () => verb('Pray', { secs: 4, pose: 'stand', run: (A) => { A.game.addNeed('comfort', 15); A.game.addNeed('fun', 5); A.game.toast('A quiet moment. +Comfort'); } }),
  'Read the notice board': () => verb('Read the notice board', { secs: 2, pose: 'stand', run: (A) => A.game.toast(`Day ${A.game.day}: the Hollow is calm. Keep your home cared for and the fountain safe.`) }),
  Bake: () => verb('Bake bread', { secs: 8, run: (A) => { A.game.addItem('bread', 1); A.game.addNeed('hunger', 10); A.game.toast('Fresh bread (+1 Bread).'); } }),
  Grill: () => verb('Grill', { secs: 7, sfx: 'cook', run: (A) => { A.game.addNeed('hunger', 25); A.game.toast('Grilled and done. +Hunger'); } }),
  'Brew coffee': () => verb('Brew coffee', { secs: 5, sfx: 'cook', run: (A) => { A.game.addNeed('sleep', 10); A.game.addNeed('fun', 4); A.game.toast('Hot coffee. +Energy'); } }),
};
const SETS = {
  chest: ['Open chest'], table: ['Sit at the table'], bar: ['Order a meal (45 AC)', 'Order a drink (15 AC)'], fire: ['Warm up'],
  shop: ['Shop', 'Furniture catalog'], shopfridge: ['Grab a snack (15 AC)'], brew: ['Brew a potion'], forge: ['Work a forge shift'],
  pray: ['Pray'], pew: ['Sit'], notice: ['Read the notice board'],
  stove: ['Cook', 'Boil water'], kettle: ['Boil water'], oven: ['Bake'], cauldron: ['Brew a potion'], grill: ['Grill'], coffee: ['Brew coffee'],
};

let keySeq = 0;
export class SmartObject {
  constructor(A, o) {
    Object.assign(this, { inUse: false, user: null, room: null, seatTop: 0.45, reach: 1.4, collider: null }, o);
    this.key = o.key || 'so' + (++keySeq);
    this.verbs = (Array.isArray(o.verbs) ? o.verbs : SETS[o.verbs] || []).map((v) => (typeof v === 'string' ? (PRESETS[v] ? PRESETS[v](this) : verb(v)) : v)).filter(Boolean);
  }
  static make(A, o) { const so = new SmartObject(A, o); A.world.smart.push(so); return so; }
  /** Furniture piece -> smart object (verbs from the Godot SmartObjectData of that GLB unless overridden). */
  static forPiece(A, piece, override) {
    const k = piece.kind;
    if (k === 'Rug') return null;
    const data = SMART[piece.file] || {};
    let verbs = override || data.verbs || ['Admire'];
    if (typeof verbs === 'string') verbs = SETS[verbs];
    verbs = verbs.slice();
    if (/^(TV|ChestTV)$/.test(k)) verbs = ['Watch TV'];
    if (/^(Cabinet|DresserHutch)$/.test(k)) verbs = ['Change clothes'];
    if (/^Stove/.test(k)) verbs = ['Cook', 'Boil water'];
    if (/^Fridge/.test(k) && !override) verbs = ['Grab a Snack'];
    if (k === 'Desk') verbs = ['Sit at the table'];
    const R = piece.R, yaw = piece.yaw, fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const pos = new THREE.Vector3(piece.cx, 0, piece.cz);
    const depth = piece.size.z;
    const point = pos.clone().addScaledVector(fwd, depth / 2 + 0.55);
    if (k === 'TV') point.addScaledVector(fwd, 0.6);
    const so = new SmartObject(A, { name: data.name ? data.name.replace(/T V/, 'TV') : k, object: piece.object, pos, point, faceYaw: Math.atan2(-fwd.x, -fwd.z), verbs, room: R, piece,
      seatTop: piece.top * (k === 'Bed' ? 1 : 0.55), reach: Math.max(piece.size.x, piece.size.z) / 2 + 1.0, collider: piece.collider, canBoil: /Stove/.test(k) });
    if (/^Stove/.test(k)) so.verbs = ['Cook', 'Boil water'].map((v) => PRESETS[v](so));
    A.world.smart.push(so);
    return so;
  }
}

/** The player's single cancellable action. */
export class ActionRunner {
  constructor(A) { this.A = A; this.cur = null; this.ui = null; }
  get busy() { return !!this.cur; }
  start(so, vi = 0) {
    const A = this.A, v = so.verbs[vi]; if (!v) return false;
    if (so.inUse && so.user !== A.player) { A.game.toast(`${so.name} is in use.`); return false; }
    if (this.cur) this.cancel('switch');
    if (v.cost && A.game.coin < v.cost) { A.game.toast(`Not enough Ash Coins (${v.cost} AC needed).`); return false; }
    so.inUse = true; so.user = A.player;
    this.cur = { so, v, phase: 'walk', t: 0, stuck: 0, last: A.player.pos.clone(), grace: 0 };
    if (v.secs <= 0.5 && v.pose === 'stand') { this.cur.phase = 'work'; this._begin(); }
    bus.emit('action_started', so.key, v.label);
    return true;
  }
  moving(input) { return input.forward || input.back || input.left || input.right || Math.abs(input.axisX) > 0.2 || Math.abs(input.axisZ) > 0.2; }
  update(dt, input) {
    const c = this.cur; if (!c) return; const A = this.A, P = A.player;
    if (c.phase === 'walk') {
      if (this.moving(input)) { this.cancel('moved'); return; }
      const to = c.so.point, dx = to.x - P.pos.x, dz = to.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.12) { this._begin(); return; }
      const step = Math.min(d, A.CFG.player.walkSpeed * 0.75 * dt);
      const col = c.so.collider; if (col) col.off = true;
      P.pos.x += dx / d * step; P.pos.z += dz / d * step; A.world.collide(P.pos, P.radius);
      if (col) col.off = false;
      P.face(dx, dz, dt, 12); P.speed = A.CFG.player.walkSpeed * 0.75; P.play('walk');
      c.stuck = P.pos.distanceTo(c.last) < step * 0.3 ? c.stuck + dt : 0; c.last.copy(P.pos);
      if (c.stuck > 0.6 || c.t > 6) { P.pos.set(to.x, 0, to.z); this._begin(); }
      c.t += dt;
      return;
    }
    // work
    c.t += dt; P.speed = 0;
    if (c.t > 0.3 && this.moving(input)) { this.cancel('moved'); return; }
    this._pose(dt);
    this.A.ui.setAction(c.v.label, Math.min(1, c.t / c.v.secs));
    if (c.t >= c.v.secs) this._finish();
  }
  _begin() {
    const c = this.cur, A = this.A, P = A.player; c.phase = 'work'; c.t = 0;
    P.pos.set(c.so.point.x, 0, c.so.point.z); P.yaw = c.so.faceYaw; P.root.rotation.y = P.yaw;
    c.restore = P.pos.clone();
    if (c.v.cost) A.game.addCoin(-c.v.cost);
    if (c.v.sfx) bus.emit('smart_object_sfx_started', c.so.key, c.so.piece?.kettle || c.so.object, c.v.sfx);
    c.sfxOn = !!c.v.sfx;
    const so = c.so, M = P.model;
    if (c.v.pose === 'sit') { P.pos.set(so.pos.x, 0, so.pos.z); P.yaw = so.faceYaw + Math.PI; P.root.rotation.y = P.yaw; if (M) M.position.y = so.seatTop - 0.5 * P.height + 0.15; }
    if (c.v.pose === 'sleep' && M) { const p = so.piece, f = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)); P.pos.set(so.pos.x, 0, so.pos.z).addScaledVector(f, p.size.z / 2 - 0.2); P.yaw = p.yaw; P.root.rotation.y = P.yaw; M.rotation.x = -Math.PI / 2; M.position.y = so.seatTop + 0.12; }
    P.play('idle');
    this.A.ui.setAction(c.v.label, 0);
  }
  _pose(dt) {
    const c = this.cur, M = this.A.player.model; if (!M) return;
    if (c.v.pose === 'use') { M.rotation.x = 0.16 + 0.06 * Math.sin(c.t * 9); M.position.y = 0.02 * Math.abs(Math.sin(c.t * 9)); }
  }
  _end(done) {
    const c = this.cur; if (!c) return; const A = this.A, P = A.player, M = P.model;
    if (c.sfxOn) bus.emit('smart_object_sfx_stopped', c.so.key);
    if (M) { M.rotation.x = 0; M.position.y = 0; }
    if (c.restore && (c.v.pose === 'sit' || c.v.pose === 'sleep')) P.pos.copy(c.restore);
    c.so.inUse = false; c.so.user = null; this.cur = null; A.ui.setAction(null);
    bus.emit(done ? 'action_finished' : 'action_cancelled', c.so.key, c.v.label);
  }
  _finish() { const c = this.cur; this._end(true); try { c.v.run?.(this.A, c.so); } catch (e) { console.error(e); } }
  cancel(why = 'cancel') { const c = this.cur; if (!c) return; this._end(false); if (why === 'moved' || why === 'esc') this.A.game.toast(`Stopped: ${c.v.label.toLowerCase()}.`); }
}
