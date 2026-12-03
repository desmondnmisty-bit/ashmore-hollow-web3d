/**
 * Hand-painted swappable furniture (port of ashmore-hollow-godot build_mode.gd / build_mode_controller.gd, DecorCatalog,
 * Prices + data/economy/prices.json, CottageFurniture, DressingAssets.furniture). Species sets Human / Orc / Demon /
 * Skeleton / Zombie (AH_PROP_<Piece>_<Species>_v01.glb) plus the Demon evening set (AH_PROP_Demon_<Piece>_v01.glb).
 *  - Buy at a shop counter (Grocery Store "Furniture catalog"): charges Prices.buy(id), toast when short on coin.
 *  - Sell from the pack (Prices.sell = buy * 0.5 unless set) or sell a placed piece (refund).
 *  - Place from the pack inside an interior: grid snap 0.5 m, R rotates 90 deg, ghost turns red when it overlaps a wall /
 *    furniture / the player or leaves the room, click confirms.
 *  - Every placed piece is a smart object; in editable rooms (your cottage, taverns) pieces also offer
 *    Pick up / Swap style (pays the price difference) / Sell.
 */
import * as THREE from 'three';
import { FURNITURE_KINDS, NON_SOLID, kettleMesh } from './interiors.js';
import { PRESETS } from './actions.js';

const SPECIES = ['Human', 'Orc', 'Demon', 'Skeleton', 'Zombie'];
export const EVENING = ['Bed', 'FridgeSpiked', 'StoveHearth', 'Desk', 'Armchair', 'LampOrb', 'ChestTV', 'Stool', 'RoundTable', 'HighBackChair', 'FirePit', 'PicnicTable', 'PicnicBench'];
const EVENING_BASE = { Bed: 'Bed', FridgeSpiked: 'Fridge', StoveHearth: 'Stove', Desk: 'Desk', Armchair: 'Armchair', LampOrb: 'LampGlobe', ChestTV: 'TV', Stool: 'Stool' };
const BASE_EVENING = Object.fromEntries(Object.entries(EVENING_BASE).map(([a, b]) => [b, a]));
const CHEAP = ['PicnicTable', 'Firepit', 'BakersRack', 'ArmorStand', 'Coffeemaker', 'ChestOfDrawers'];

export function idForFile(file) {
  let m;
  if ((m = /^AH_PROP_Demon_(\w+?)_v01\.glb$/.exec(file))) return 'evening:' + m[1];
  if ((m = /^AH_PROP_Cheap_(\w+?)_v01\.glb$/.exec(file))) return 'cheap:' + m[1];
  if ((m = /^AH_PROP_(\w+?)_(Human|Orc|Demon|Skeleton|Zombie)_v01\.glb$/.exec(file))) return `furniture:${m[2].toLowerCase()}:${m[1]}`;
  return 'so:' + file;
}
export function fileForId(id) {
  const [a, b, c] = id.split(':');
  if (a === 'evening') return `AH_PROP_Demon_${b}_v01.glb`;
  if (a === 'cheap') return `AH_PROP_Cheap_${b}_v01.glb`;
  if (a === 'furniture') return `AH_PROP_${c}_${b[0].toUpperCase() + b.slice(1)}_v01.glb`;
  return null;
}
const kindOf = (id) => { const p = id.split(':'); return p[0] === 'furniture' ? p[2] : p[1]; };
const speciesOf = (id) => { const p = id.split(':'); return p[0] === 'furniture' ? p[1][0].toUpperCase() + p[1].slice(1) : p[0] === 'evening' ? 'Demon set' : 'Cheap'; };

export class FurnitureShop {
  constructor(A, data) {
    this.A = A; this.P = data.prices; this.placing = null; this.ghost = null; this.tab = 'Orc';
    A.ui.registerCard('furniture', 'Furniture catalog', (b) => this.buildCard(b));
  }
  // ---------------------------------------------------------------- Prices.gd
  entry(id) { return this.P.items[id] || {}; }
  tierPrice(t) { return Number(this.P.tiers[t] ?? this.P.fallback_buy); }
  category(id) { if (id.startsWith('evening:')) return 'furniture_demon_set'; if (id.startsWith('cheap:')) return 'furniture_cheap'; if (id.startsWith('furniture:')) return 'furniture_' + id.split(':')[1]; if (id.startsWith('so:')) return 'furniture_build'; return ''; }
  buy(id) { const e = this.entry(id); if ('buy' in e) return Number(e.buy); if (e.tier) return this.tierPrice(e.tier); const c = this.P.category_defaults[this.category(id)]; return c ? this.tierPrice(c) : Number(this.P.fallback_buy); }
  sell(id) { const e = this.entry(id); if ('sell' in e) return Number(e.sell); return Math.round(this.buy(id) * Number(this.P.default_sell_ratio ?? 0.5)); }
  name(id) { const e = this.entry(id); return e.name || `${kindOf(id).replace(/([a-z])([A-Z])/g, '$1 $2')} (${speciesOf(id)})`; }
  catalog(tab) {
    if (tab === 'Demon set') return EVENING.map((k) => 'evening:' + k);
    if (tab === 'Cheap') return CHEAP.map((k) => 'cheap:' + k);
    return FURNITURE_KINDS.map((k) => `furniture:${tab.toLowerCase()}:${k}`);
  }
  // ---------------------------------------------------------------- buy / sell (pack)
  purchase(id) {
    const g = this.A.game, p = this.buy(id);
    if (g.coin < p) { g.toast(`Not enough Ash Coins: ${this.name(id)} costs ${p} AC (you have ${Math.floor(g.coin)}).`); return false; }
    g.addCoin(-p); g.addItem(id, 1); g.toast(`Bought ${this.name(id)} for ${p} AC. It's in your pack.`); g.save(); return true;
  }
  sellFromPack(id) { const g = this.A.game; if (!g.takeItem(id, 1)) return false; const r = this.sell(id); g.addCoin(r); g.toast(`Sold ${this.name(id)} for ${r} AC.`); g.save(); return true; }
  packItems() { return Object.entries(this.A.game.items).filter(([k, n]) => n > 0 && /^(furniture|evening|cheap):/.test(k)).map(([k, n]) => ({ id: k, n })); }
  buildCard(b) {
    const A = this.A, g = A.game, el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
    const btn = (t, fn, dis) => { const x = el('button', 'btn', t); x.disabled = !!dis; x.onclick = () => { fn(); this.A.ui.refreshOpen(); }; return x; };
    b.append(el('div', '', `Coins: ${Math.floor(g.coin).toLocaleString('en-US')} AC · Flower's household set: Orc`));
    const tabs = el('div', 'row'); for (const t of [...SPECIES, 'Demon set', 'Cheap']) { const x = btn(t, () => { this.tab = t; }); if (t === this.tab) x.classList.add('pick', 'sel'); tabs.append(x); } b.append(tabs);
    b.append(el('h4', '', 'Buy'));
    for (const id of this.catalog(this.tab)) b.append(btn(`${this.name(id)} — ${this.buy(id)} AC`, () => this.purchase(id)));
    b.append(el('h4', '', 'Your pack'));
    const items = this.packItems(); if (!items.length) b.append(el('div', '', 'No furniture in your pack yet.'));
    for (const { id, n } of items) {
      const row = el('div', 'row'); row.append(el('span', '', `${this.name(id)} ×${n}`));
      row.append(btn(`Place`, () => { A.ui.closeCard('furniture'); this.startPlacing(id); }, !A.inside));
      row.append(btn(`Sell (${this.sell(id)} AC)`, () => this.sellFromPack(id)));
      b.append(row);
    }
    if (!A.inside) b.append(el('div', 'hint', 'Go inside a building to place furniture.'));
  }
  // ---------------------------------------------------------------- placement (grid, rotate, validity)
  async startPlacing(id) {
    const A = this.A, R = A.inside; if (!R) { A.game.toast('Go inside to place furniture.'); return; }
    const file = fileForId(id); let o;
    try { o = await A.world.glb('furniture/' + file); } catch (e) { A.game.toast('That piece could not be loaded.'); return; }
    o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.6; m.material.emissive = new THREE.Color(0x00ff55); m.material.emissiveIntensity = 0.5; } });
    const bb = new THREE.Box3().setFromObject(o), size = bb.getSize(new THREE.Vector3());
    this.ghost = o; R.group.add(o); this.placing = { id, file, R, yaw: 0, size, x: 0, z: 0, valid: false };
    this.hover(null); A.ui.setPrompt('Click to place · R rotate · Esc cancel');
  }
  rotate() { if (!this.placing) return; this.placing.yaw = (this.placing.yaw + 90) % 360; this.ghost.rotation.y = THREE.MathUtils.degToRad(this.placing.yaw); this.validate(); }
  hover(hit) {
    const p = this.placing; if (!p) return; const R = p.R, P = this.A.player;
    let lx, lz;
    if (hit) { lx = hit.x - R.origin.x; lz = hit.z - R.origin.z; }
    else { const f = new THREE.Vector3(Math.sin(P.yaw), 0, Math.cos(P.yaw)); lx = P.pos.x + f.x * 1.4 - R.origin.x; lz = P.pos.z + f.z * 1.4 - R.origin.z; }
    p.x = Math.round(lx * 2) / 2; p.z = Math.round(lz * 2) / 2; this.ghost.position.set(p.x, 0, p.z); this.validate();
  }
  footprint() { const p = this.placing, r = p.yaw % 180 === 0; return { hw: (r ? p.size.x : p.size.z) / 2, hd: (r ? p.size.z : p.size.x) / 2 }; }
  validate() {
    const p = this.placing, R = p.R, W = this.A.world, { hw, hd } = this.footprint();
    let ok = Math.abs(p.x) + hw <= R.w / 2 - 0.15 && Math.abs(p.z) + hd <= R.d / 2 - 0.15;
    const kind = kindOf(p.id), solid = !NON_SOLID.includes(kind);
    if (ok && solid) {
      const wx = R.origin.x + p.x, wz = R.origin.z + p.z;
      for (let i = -1; i <= 1 && ok; i++) for (let k = -1; k <= 1 && ok; k++) { const x = wx + i * Math.max(0, hw - 0.12), z = wz + k * Math.max(0, hd - 0.12); if (!W.free(x, z, 0.1)) ok = false; }
      if (ok && Math.abs(this.A.player.pos.x - wx) < hw + 0.4 && Math.abs(this.A.player.pos.z - wz) < hd + 0.4) ok = false;
      if (ok && p.z + hd > R.d / 2 - 1.3 && Math.abs(p.x) - hw < 1.2) ok = false;   // keep the doorway clear
    }
    p.valid = ok; this.ghost.traverse((m) => { if (m.isMesh) m.material.emissive.setHex(ok ? 0x00ff55 : 0xff2222); });
    return ok;
  }
  async click(hit) {
    const p = this.placing; if (!p) return; if (hit) this.hover(hit);
    if (!this.validate()) { this.A.game.toast("Can't place it there."); return; }
    if (!this.A.game.takeItem(p.id, 1)) { this.A.game.toast('That piece is no longer in your pack.'); this.stopPlacing(); return; }
    const { id, file, R, x, z, yaw } = p; this.stopPlacing();
    await this.place(R, id, file, x, z, yaw);
    this.A.game.toast(`Placed ${this.name(id)}.`); this.saveRoom(R);
  }
  stopPlacing() { if (this.ghost) this.ghost.parent?.remove(this.ghost); this.ghost = null; this.placing = null; this.A.ui.setPrompt(''); }
  async place(R, id, file, x, z, yaw) {
    const piece = await this.A.interiors.addPiece(R, file, x, z, yaw, 0, { kind: kindOf(id), species: speciesOf(id), itemId: id });
    if (piece) this.decorate(piece);
    return piece;
  }
  // ---------------------------------------------------------------- edit verbs on placed pieces
  decorate(piece) {
    const R = piece.R; if (!R.editable || !piece.smart) return;
    piece.itemId = piece.itemId || piece.opt.itemId || idForFile(piece.file);
    if (/Stove/.test(piece.kind) && !piece.kettle) { const k = kettleMesh(); k.position.set(piece.x - 0.18, piece.top + 0.01, piece.z + 0.05); R.group.add(k); piece.kettle = k; }
    const so = piece.smart, id = () => piece.itemId;
    so.verbs = so.verbs.filter((v) => !v.edit);
    so.verbs.push({ label: 'Pick up (to pack)', secs: 0.6, pose: 'stand', edit: true, run: () => this.pickUp(piece) });
    so.verbs.push({ label: 'Swap style', secs: 0.8, pose: 'stand', edit: true, run: () => this.swap(piece) });
    so.verbs.push({ label: `Sell (${this.sell(id())} AC)`, secs: 0.6, pose: 'stand', edit: true, run: () => this.sellPiece(piece) });
  }
  removeVisual(piece) { if (piece.kettle) piece.R.group.remove(piece.kettle); this.A.interiors.removePiece(piece); }
  pickUp(piece) { const id = piece.itemId; this.removeVisual(piece); this.A.game.addItem(id, 1); this.A.game.toast(`${this.name(id)} is in your pack. Open the catalog to place it.`); this.saveRoom(piece.R); }
  sellPiece(piece) { const id = piece.itemId, r = this.sell(id); this.removeVisual(piece); this.A.game.addCoin(r); this.A.game.toast(`Sold ${this.name(id)} for ${r} AC.`); this.saveRoom(piece.R); }
  swapTarget(id) {
    const k = kindOf(id);
    if (id.startsWith('furniture:')) { const sp = id.split(':')[1], i = SPECIES.findIndex((s) => s.toLowerCase() === sp); const nx = SPECIES[(i + 1) % SPECIES.length]; if (i === SPECIES.length - 1 && BASE_EVENING[k]) return 'evening:' + BASE_EVENING[k]; return `furniture:${nx.toLowerCase()}:${k}`; }
    if (id.startsWith('evening:') && EVENING_BASE[k]) return `furniture:human:${EVENING_BASE[k]}`;
    return null;
  }
  async swap(piece) {
    const g = this.A.game, from = piece.itemId, to = this.swapTarget(from);
    if (!to) { g.toast('This piece has no other style.'); return; }
    const cost = this.buy(to) - this.sell(from);
    if (cost > 0 && g.coin < cost) { g.toast(`Not enough Ash Coins to swap (${cost} AC needed).`); return; }
    const { R, x, z } = piece, yawDeg = THREE.MathUtils.radToDeg(piece.yaw), y = piece.y || 0;
    this.removeVisual(piece);
    const np = await this.A.interiors.addPiece(R, fileForId(to), x, z, yawDeg, y, { kind: kindOf(to), species: speciesOf(to), itemId: to });
    if (np) this.decorate(np);
    g.addCoin(-cost); g.toast(`Swapped to ${this.name(to)} (${cost >= 0 ? '-' : '+'}${Math.abs(cost)} AC).`); this.saveRoom(R);
    return np;
  }
  saveRoom(R) {
    if (!R.building.player) return;
    this.A.game.furniture[R.id] = R.pieces.filter((p) => p.itemId || p.opt.itemId || /^AH_PROP_/.test(p.file)).map((p) => ({ id: p.itemId || idForFile(p.file), file: p.file, x: p.x, z: p.z, yaw: Math.round(THREE.MathUtils.radToDeg(p.yaw)), y: p.y || 0 }));
    this.A.game.save();
  }
  update() {}
}
export { PRESETS };
