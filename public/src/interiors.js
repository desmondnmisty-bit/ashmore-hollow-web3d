/**
 * Enterable interiors (port of ashmore-hollow-godot scenes/world/Cottage.tscn + scripts/world/cottage_furniture.gd).
 * Every town building has a door; using it moves the player into that building's room, built on first entry far from the
 * town (x >= 600) so the town never shows through. Rooms: 8 x 6 m cottage shell (0.3 m walls, 1.8 x 2.4 m front door,
 * 1.2 x 1 m windows, corner beams), no roof (top-down like the Godot InteriorVisualCheck), species furniture GLBs placed at
 * the Godot CottageFurniture coordinates. Every piece is a smart object (SmartObjectData verbs/need/duration, interaction
 * point, is_in_use lock) and solid (oriented box) except rugs / floor lamps / TV, exactly like DressingAssets.furniture().
 */
import * as THREE from 'three';
import { SmartObject } from './actions.js';

const SPECIES = ['Human', 'Orc', 'Demon', 'Skeleton', 'Zombie'];
export const FURNITURE_KINDS = ['Bed', 'Armchair', 'Cabinet', 'Desk', 'Fridge', 'Stove', 'TV', 'Ottoman', 'Nightstand', 'NightstandLamp', 'Stool', 'Rug', 'Lamp', 'LampGlobe'];
export const NON_SOLID = ['Rug', 'Lamp', 'LampGlobe', 'TV', 'CrestRail', 'Headboard', 'Footboard', 'ChandelierCyan', 'ChandelierEgg'];
export const furnitureFile = (kind, species) => (species === 'DemonSet' ? `AH_PROP_Demon_${kind}_v01.glb` : `AH_PROP_${kind}_${species}_v01.glb`);

/** CottageFurniture.install(): official set per species (positions in the 8 x 6 cottage, metres, yaw degrees). */
export function officialSet(species) {
  if (species === 'Demon') return [
    ['DemonSet', 'Bed', -2.6, -1.5, 0], ['DemonSet', 'FridgeSpiked', 3.1, -2.2, 0], ['DemonSet', 'StoveHearth', 1.5, -2.2, 0], ['DemonSet', 'Desk', -2.6, 1.9, 0],
    ['DemonSet', 'Armchair', -1.1, 0.5, 0], ['DemonSet', 'LampOrb', 3.3, -0.5, 0], ['DemonSet', 'ChestTV', 2.8, 1.8, 0], ['DemonSet', 'Stool', 1.4, 1.6, 0],
    ['Demon', 'Rug', 0, 0, 0], ['Demon', 'NightstandLamp', -1.1, -2.2, 0], ['Demon', 'Ottoman', 0.4, 1.8, 0], ['Demon', 'Nightstand', 2.8, 0.6, 0], ['Demon', 'Cabinet', 3.3, 0.8, 0], ['Demon', 'Lamp', -3.4, 0, 0],
  ];
  return [
    [species, 'Bed', -2.6, -1.5, 0], [species, 'Fridge', 3.1, -2.2, 0], [species, 'Stove', 1.9, -2.2, 0], [species, 'Desk', -2.6, 1.9, 0],
    [species, 'TV', -2.6, 1.9, 180, 0.865], [species, 'Armchair', -1.2, 0.7, -45], [species, 'Ottoman', 1.4, 1.8, 0], [species, 'Cabinet', 3.0, 1.9, 0],
    [species, 'Nightstand', 2.9, 0.65, 0], [species, 'NightstandLamp', -1.15, -2.2, 0], [species, 'Stool', 1.5, -0.1, 0], [species, 'Rug', 0.25, 0.1, 0],
    [species, 'Lamp', -3.15, 0.2, 0], [species, 'LampGlobe', 3.3, -0.6, 0],
  ];
}

const ROOM = { home: [8, 6], tavern: [12, 9], chapel: [10, 9], grocery: [10, 7], potion: [9, 7], smith: [10, 7] };
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, ...o });

export class Interiors {
  constructor(A) {
    this.A = A; this.rooms = new Map(); this.index = 0;
    this.wallMat = M(0xd8c6a4); this.innerMat = M(0xe9e4dc); this.beamMat = M(0x73493d); this.floorMat = M(0xa8805c); this.grassMat = M(0x6aa84f, { roughness: 1 });
    this.glassMat = M(0xcfe6ff, { emissive: 0xbfe0ff, emissiveIntensity: 0.9, transparent: true, opacity: 0.55 });
    this.doorMat = M(0x7a4b2e);
  }
  /** Room for building `b` (World.buildings entry). Built once. */
  async room(b) {
    if (this.rooms.has(b.id)) return this.rooms.get(b.id);
    const kind = b.kind || 'home', [w, d] = ROOM[kind] || ROOM.home;
    const origin = new THREE.Vector3(600 + this.index++ * 40, 0, 600);
    const R = { id: b.id, name: b.name, kind, species: b.species || 'Human', w, d, origin, group: new THREE.Group(), colliders: [], smart: [], building: b, pieces: [] };
    R.group.position.copy(origin); R.group.name = 'interior_' + b.id; this.A.scene.add(R.group);
    this.shell(R);
    await this.furnish(R);
    this.rooms.set(b.id, R);
    return R;
  }
  local(R, x, z) { return new THREE.Vector3(R.origin.x + x, 0, R.origin.z + z); }
  box(R, w, h, d, x, y, z, mat, solid = false, name = 'wall') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; R.group.add(m);
    if (solid) R.colliders.push(this.A.world.addBox(R.origin.x + x, R.origin.z + z, w, d, 0, name));
    return m;
  }
  /** Cottage.tscn shell scaled to the room: walls with a front door gap and four windows, beams, floor, warm light. */
  shell(R) {
    const { w, d } = R, t = 0.3, H = 3, g = R.group;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), this.grassMat); grass.rotation.x = -Math.PI / 2; grass.position.y = -0.01; grass.receiveShadow = true; g.add(grass);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 8), M(0xd9c8a6)); path.rotation.x = -Math.PI / 2; path.position.set(0, 0.005, d / 2 + 4); g.add(path);
    const floor = this.box(R, w - t, 0.04, d - t, 0, 0.02, 0, this.floorMat); floor.castShadow = false;
    const winX = w * 0.325, winW = 1.2, doorW = 1.8;
    // wall along x at z with openings [{x, w, y0, y1}]
    const wallX = (z, holes) => {
      let x0 = -w / 2; const segs = [...holes].sort((a, b) => a.x - b.x);
      for (const hl of segs) {
        const a = hl.x - hl.w / 2, b2 = hl.x + hl.w / 2;
        if (a > x0) this.box(R, a - x0, H, t, (x0 + a) / 2, H / 2, z, this.wallMat, true);
        if (hl.y0 > 0) this.box(R, hl.w, hl.y0, t, hl.x, hl.y0 / 2, z, this.wallMat, true);
        this.box(R, hl.w, H - hl.y1, t, hl.x, (H + hl.y1) / 2, z, this.wallMat);
        if (hl.glass) { const gl = new THREE.Mesh(new THREE.PlaneGeometry(hl.w, hl.y1 - hl.y0), this.glassMat); gl.position.set(hl.x, (hl.y0 + hl.y1) / 2, z); g.add(gl); }
        x0 = b2;
      }
      if (x0 < w / 2) this.box(R, w / 2 - x0, H, t, (x0 + w / 2) / 2, H / 2, z, this.wallMat, true);
    };
    const win = (x) => ({ x, w: winW, y0: 1.2, y1: 2.2, glass: true });
    wallX(-d / 2, [win(-winX), win(winX)]);
    wallX(d / 2, [win(-winX), { x: 0, w: doorW, y0: 0, y1: 2.4 }, win(winX)]);
    this.box(R, t, H, d, -w / 2, H / 2, 0, this.wallMat, true); this.box(R, t, H, d, w / 2, H / 2, 0, this.wallMat, true);
    for (const [x, z] of [[-w / 2, d / 2], [w / 2, d / 2], [-w / 2, -d / 2], [w / 2, -d / 2]]) this.box(R, 0.3, 3.05, 0.3, x, 1.525, z, this.beamMat);
    // window light: warm interior omni (Cottage InteriorLight) + daylight through the glass
    const l = new THREE.PointLight(0xffd19e, 10, Math.max(w, d) * 1.1, 1.4); l.position.set(0, 2.6, 0); g.add(l);
    for (const x of [-winX, winX]) { const s = new THREE.PointLight(0xdfefff, 2.5, 4, 2); s.position.set(x, 1.7, -d / 2 + 0.6); g.add(s); }
    // hinged door panel in the doorway (opens / closes with the door interaction; collider while closed)
    const pivot = new THREE.Group(); pivot.position.set(-doorW / 2, 0, d / 2); g.add(pivot);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(doorW - 0.06, 2.35, 0.08), this.doorMat); panel.position.set(doorW / 2, 1.18, 0); panel.castShadow = true; pivot.add(panel);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), M(0xd4af37, { metalness: 0.6 })); knob.position.set(doorW - 0.25, 1.05, 0.06); pivot.add(knob);
    const dc = this.A.world.addBox(R.origin.x, R.origin.z + d / 2, doorW, 0.3, 0, 'door');
    R.door = { pivot, panel, collider: dc, open: false, t: 0, pos: this.local(R, 0, d / 2) };
    R.colliders.push(dc);
    R.spawn = this.local(R, 0, d / 2 - 1.0); R.exitZ = R.origin.z + d / 2 + 0.45;
  }
  setDoor(R, open, sound = true) {
    if (R.door.open === open) return; R.door.open = open; R.door.collider.off = open;
    if (sound) this.A.audio.playAt(R.door.panel, 'door', { refDistance: 3, rolloffFactor: 1.5 });
  }
  update(dt) {
    for (const R of this.rooms.values()) { const dr = R.door, target = dr.open ? -Math.PI / 2 * 0.92 : 0; dr.t += (target - dr.t) * Math.min(1, dt * 7); dr.pivot.rotation.y = dr.t; }
  }

  /** Adds one GLB piece as a solid smart object. Returns the piece record. */
  async addPiece(R, file, x, z, yawDeg = 0, y = 0, opt = {}) {
    let o;
    try { o = await this.A.world.glb('furniture/' + file); } catch (e) { console.error('furniture', file, e); return null; }
    o.position.set(x, y + 0.045, z); o.rotation.y = THREE.MathUtils.degToRad(yawDeg);   // sit on the floor slab (top at 0.04)
    o.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
    R.group.add(o); R.group.updateMatrixWorld(true);   // world-space bounds even before the first render
    const kind = opt.kind || file.replace(/^AH_PROP_(Demon_|Cheap_)?/, '').replace(/_(Human|Orc|Demon|Skeleton|Zombie)?_?v01\.glb$/, '').replace(/_v01\.glb$/, '');
    const solid = opt.solid ?? !NON_SOLID.includes(kind);
    const p = new THREE.Box3().setFromObject(o); const size = p.getSize(new THREE.Vector3());
    // local footprint (before yaw)
    const lb = new THREE.Box3(); o.rotation.y = 0; o.updateMatrixWorld(true); lb.setFromObject(o); o.rotation.y = THREE.MathUtils.degToRad(yawDeg); o.updateMatrixWorld(true);
    const ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());
    const yaw = THREE.MathUtils.degToRad(yawDeg), ox = lc.x - R.origin.x - x, oz = lc.z - R.origin.z - z;
    const wx = R.origin.x + x + ox * Math.cos(yaw) + oz * Math.sin(yaw), wz = R.origin.z + z - ox * Math.sin(yaw) + oz * Math.cos(yaw);
    const piece = { R, file, kind, species: opt.species, object: o, y, size: ls, top: p.max.y, yaw, x, z, cx: wx, cz: wz, collider: null, smart: null, opt };
    if (solid && y < 0.5) piece.collider = this.A.world.addBox(wx, wz, Math.max(0.2, ls.x * 0.92), Math.max(0.2, ls.z * 0.92), yaw, kind);
    piece.smart = SmartObject.forPiece(this.A, piece, opt.verbs);
    if (piece.smart) R.smart.push(piece.smart);
    R.pieces.push(piece);
    return piece;
  }
  removePiece(piece) {
    const R = piece.R; R.group.remove(piece.object);
    if (piece.collider) this.A.world.removeCollider(piece.collider);
    R.pieces.splice(R.pieces.indexOf(piece), 1); if (piece.smart) R.smart.splice(R.smart.indexOf(piece.smart), 1);
  }

  async furnish(R) {
    const sx = R.w / 8, sz = R.d / 6;
    R.editable = !!R.building.player || R.kind === 'tavern';
    const saved = R.building.player && this.A.game.furniture?.[R.id];
    if (R.kind === 'home' && saved && saved.length) {
      for (const it of saved) await this.addPiece(R, it.file, it.x, it.z, it.yaw, it.y || 0, { itemId: it.id, verbs: /Chest/.test(it.file) ? 'chest' : undefined });
    } else if (R.kind === 'home') {
      for (const [sp, kind, x, z, yaw, y] of officialSet(R.species)) await this.addPiece(R, furnitureFile(kind, sp), x * sx, z * sz, yaw, y || 0, { species: sp === 'DemonSet' ? 'Demon' : sp, kind });
      if (R.species === 'Demon') await this.addPiece(R, 'AH_PROP_Chest_Demon_v01.glb', 1.5 * sx, -1.2 * sz, 0, 0, { species: 'Demon', kind: 'Chest', verbs: 'chest' });
      else await this.addPiece(R, 'AH_PROP_Cheap_ChestOfDrawers_v01.glb', -0.2 * sx, -2.35 * sz, 0, 0, { kind: 'ChestOfDrawers', verbs: 'chest' });
      // kettle on the stove (boils only while she uses it)
      const stove = R.pieces.find((p) => /Stove/.test(p.kind));
      if (stove && !R.editable) { const k = kettleMesh(); k.position.set(stove.x - 0.18, stove.top + 0.01, stove.z + 0.05); R.group.add(k); stove.kettle = k; }
    } else if (R.kind === 'tavern') {
      const sp = R.species === 'Orc' ? 'Orc' : 'Human';
      this.counter(R, 0, -R.d / 2 + 1.1, 5, 'bar');
      await this.addPiece(R, 'AH_PROP_Cheap_BakersRack_v01.glb', -1.6, -R.d / 2 + 0.35, 0, 0, { kind: 'BakersRack' });
      await this.addPiece(R, 'AH_PROP_Cheap_BakersRack_v01.glb', 1.6, -R.d / 2 + 0.35, 0, 0, { kind: 'BakersRack' });
      await this.addPiece(R, 'AH_PROP_Cheap_PicnicTable_v01.glb', -3.4, 0.6, 90, 0, { kind: 'PicnicTable', verbs: 'table' });
      await this.addPiece(R, 'AH_PROP_Cheap_PicnicTable_v01.glb', 3.4, 0.6, 90, 0, { kind: 'PicnicTable', verbs: 'table' });
      await this.addPiece(R, 'AH_PROP_Demon_RoundTable_v01.glb', 0, 1.6, 0, 0, { kind: 'RoundTable', verbs: 'table' });
      for (const [x, z, yaw] of [[-1.1, 1.6, 90], [1.1, 1.6, -90]]) await this.addPiece(R, furnitureFile('Stool', sp), x, z, yaw, 0, { species: sp, kind: 'Stool' });
      await this.addPiece(R, 'AH_PROP_Cheap_Firepit_v01.glb', -R.w / 2 + 1.3, -R.d / 2 + 1.4, 0, 0, { kind: 'Firepit', verbs: 'fire' });
      await this.addPiece(R, furnitureFile('Rug', sp), 0, 1.6, 0, 0, { species: sp, kind: 'Rug' });
      await this.addPiece(R, furnitureFile('LampGlobe', sp), R.w / 2 - 0.6, R.d / 2 - 0.8, 0, 0, { species: sp, kind: 'LampGlobe' });
    } else if (R.kind === 'grocery') {
      this.counter(R, 0, -R.d / 2 + 1.2, 4, 'shop');
      for (const x of [-3.6, -2.2, 2.2, 3.6]) await this.addPiece(R, 'AH_PROP_Cheap_BakersRack_v01.glb', x, -R.d / 2 + 0.35, 0, 0, { kind: 'BakersRack' });
      await this.addPiece(R, furnitureFile('Fridge', 'Human'), R.w / 2 - 0.6, 0.6, -90, 0, { species: 'Human', kind: 'Fridge', verbs: 'shopfridge' });
      await this.addPiece(R, furnitureFile('Rug', 'Human'), 0, 1.0, 0, 0, { species: 'Human', kind: 'Rug' });
    } else if (R.kind === 'potion') {
      this.cauldron(R, 0, -0.4);
      for (const x of [-2.8, 2.8]) await this.addPiece(R, 'AH_PROP_Cheap_BakersRack_v01.glb', x, -R.d / 2 + 0.35, 0, 0, { kind: 'BakersRack' });
      await this.addPiece(R, 'AH_PROP_Demon_LampOrb_v01.glb', R.w / 2 - 0.7, -R.d / 2 + 0.8, 0, 0, { species: 'Demon', kind: 'LampOrb' });
      await this.addPiece(R, furnitureFile('Rug', 'Demon'), 0, 1.4, 0, 0, { species: 'Demon', kind: 'Rug' });
    } else if (R.kind === 'smith') {
      try {
        const f = await this.A.world.glb('env/AH_ENV_Forge_v01.glb'); const bb = new THREE.Box3().setFromObject(f), s = 2.6 / Math.max(0.01, bb.getSize(new THREE.Vector3()).x);
        f.scale.setScalar(s); const b2 = new THREE.Box3().setFromObject(f); f.position.set(-1.8, -b2.min.y, -R.d / 2 + 1.3); f.traverse((m) => { if (m.isMesh) m.castShadow = true; }); R.group.add(f);
        const fs = b2.getSize(new THREE.Vector3()); const c = this.A.world.addBox(R.origin.x - 1.8, R.origin.z - R.d / 2 + 1.3, fs.x * 0.9, fs.z * 0.9, 0, 'forge'); R.colliders.push(c);
        const fl = new THREE.PointLight(0xff7a2a, 8, 7, 1.6); fl.position.set(-1.8, 1.2, -R.d / 2 + 2); R.group.add(fl);
        R.smart.push(SmartObject.make(this.A, { name: 'Forge', object: f, pos: this.local(R, -1.8, -R.d / 2 + 1.3), point: this.local(R, -1.8, -R.d / 2 + 1.3 + fs.z / 2 + 0.6), faceYaw: Math.PI, verbs: 'forge', room: R }));
      } catch (e) { console.error('forge', e); }
      const anvil = this.box(R, 0.9, 0.7, 0.45, 1.6, 0.35, -0.4, M(0x3a3a40, { metalness: 0.5 }), true, 'anvil');
      R.smart.push(SmartObject.make(this.A, { name: 'Anvil', object: anvil, pos: this.local(R, 1.6, -0.4), point: this.local(R, 1.6, 0.35), faceYaw: Math.PI, verbs: 'forge', room: R }));
      await this.addPiece(R, 'AH_PROP_Cheap_ArmorStand_v01.glb', R.w / 2 - 0.8, -R.d / 2 + 0.7, 0, 0, { kind: 'ArmorStand' });
      await this.addPiece(R, furnitureFile('Stool', 'Orc'), 3.0, 1.5, 0, 0, { species: 'Orc', kind: 'Stool' });
    } else if (R.kind === 'chapel') {
      const altar = this.box(R, 2.2, 1.0, 0.8, 0, 0.5, -R.d / 2 + 1.0, M(0xe8e2d6), true, 'altar');
      for (const x of [-0.8, 0.8]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), M(0xfff3d6, { emissive: 0xffcc66, emissiveIntensity: 1.5 })); c.position.set(x, 1.15, -R.d / 2 + 1.0); R.group.add(c); }
      const cl = new THREE.PointLight(0xffd28a, 4, 6, 1.8); cl.position.set(0, 1.6, -R.d / 2 + 1.4); R.group.add(cl);
      R.smart.push(SmartObject.make(this.A, { name: 'Altar', object: altar, pos: this.local(R, 0, -R.d / 2 + 1.0), point: this.local(R, 0, -R.d / 2 + 2.0), faceYaw: Math.PI, verbs: 'pray', room: R }));
      for (const z of [0, 1.8]) for (const x of [-2.3, 2.3]) await this.benchPiece(R, x, z);
    }
    if (R.editable) for (const p of R.pieces) if (/^AH_PROP_/.test(p.file)) this.A.furniture.decorate(p);
  }
  async benchPiece(R, x, z) {
    let o; try { o = await this.A.world.glb('env/AH_ENV_Street_Bench_Human_v01.glb'); } catch (e) { return; }
    o.position.set(x, 0, z); o.rotation.y = Math.PI; o.traverse((m) => { if (m.isMesh) m.castShadow = true; }); R.group.add(o);
    const bb = new THREE.Box3().setFromObject(o), s = bb.getSize(new THREE.Vector3());
    R.colliders.push(this.A.world.addBox(R.origin.x + x, R.origin.z + z, s.x * 0.9, s.z * 0.7, 0, 'bench'));
    R.smart.push(SmartObject.make(this.A, { name: 'Pew', object: o, pos: this.local(R, x, z), point: this.local(R, x, z - s.z / 2 - 0.5), faceYaw: 0, seatTop: bb.max.y * 0.5, verbs: 'pew', room: R }));
  }
  counter(R, x, z, len, verbs) {
    const top = this.box(R, len, 1.0, 0.7, x, 0.5, z, M(0x7a5a38), true, 'counter');
    this.box(R, len + 0.1, 0.06, 0.8, x, 1.03, z, M(0x5a3f28));
    R.smart.push(SmartObject.make(this.A, { name: verbs === 'bar' ? 'Bar' : 'Shop counter', object: top, pos: this.local(R, x, z), point: this.local(R, x, z + 0.95), faceYaw: Math.PI, verbs, room: R }));
  }
  cauldron(R, x, z) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const pot = new THREE.Mesh(new THREE.SphereGeometry(0.7, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.75), M(0x1d1d22, { metalness: 0.4 })); pot.position.y = 0.75; pot.scale.y = 0.9; pot.castShadow = true; g.add(pot);
    const liq = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), M(0x59d96b, { emissive: 0x2a8a3a, emissiveIntensity: 0.9 })); liq.rotation.x = -Math.PI / 2; liq.position.y = 1.05; g.add(liq);
    R.group.add(g); R.colliders.push(this.A.world.addCircle(R.origin.x + x, R.origin.z + z, 0.75, 'cauldron'));
    R.smart.push(SmartObject.make(this.A, { name: 'Cauldron', object: g, pos: this.local(R, x, z), point: this.local(R, x, z + 1.35), faceYaw: Math.PI, verbs: 'brew', room: R }));
  }
}

export function kettleMesh() {
  const g = new THREE.Group(); g.name = 'kettle';
  const k = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), M(0x9a3a2a, { metalness: 0.3 })); k.scale.y = 0.85; k.position.y = 0.11; k.castShadow = true; g.add(k);
  const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 0.14, 8), M(0x9a3a2a)); sp.position.set(0.14, 0.15, 0); sp.rotation.z = -0.9; g.add(sp);
  const h = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.015, 6, 12, Math.PI), M(0x2a2a2a)); h.position.y = 0.22; g.add(h);
  return g;
}
export { SPECIES };
