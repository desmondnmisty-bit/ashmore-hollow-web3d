/** Town: ground, plaza + fountain, Meshy buildings (optimised GLBs), trees, farm lot, kitchen yard with cook smart objects. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { COOK_WORDS } from './audio/kitchen.js';

const MODEL_BASE = new URL('../models/', import.meta.url).href;
export const WORLD_RADIUS = 70;

export const BUILDINGS = [
  // Meshy town buildings (already in the web build; kept, the village grows around them)
  { id: 'grocery', file: 'AH_BLD_02_StoneShop.glb', name: 'Grocery Store', x: -17, z: -9, h: 7.5, shop: true, kind: 'grocery' },
  { id: 'potion', file: 'AH_BLD_03_PotionShopCutaway.glb', name: 'Potion Shop', x: -9, z: -22, h: 7.5, kind: 'potion' },
  { id: 'smith', file: 'AH_BLD_06_Blacksmith.glb', name: 'Blacksmith', x: 17, z: -14, h: 7, kind: 'smith' },
  { id: 'chapel', file: 'AH_BLD_09_Chapel.glb', name: 'Chapel', x: 27, z: 3, h: 9, kind: 'chapel' },
  { id: 'green', file: 'AH_BLD_14_GreenDoorCottage.glb', name: 'Green Door Cottage', x: -27, z: 8, h: 6.5, kind: 'home', species: 'Human' },
  { id: 'brown', file: 'AH_BLD_15_BrownDoorCottage.glb', name: 'Brown Door Cottage', x: -22, z: 22, h: 6.5, kind: 'home', species: 'Human' },
  { id: 'rune', file: 'AH_BLD_04_PurpleRuneHouse.glb', name: 'Rune House', x: 8, z: 26, h: 7.5, kind: 'home', species: 'Demon' },
  { id: 'orc', file: 'AH_BLD_10_OrcBullSkullHouse.glb', name: 'Orc Bull-Skull House', x: 26, z: 22, h: 7, kind: 'home', species: 'Orc' },
  { id: 'yurt', file: 'AH_BLD_11_OrcGreenYurt.glb', name: 'Orc Green Yurt', x: 38, z: 12, h: 5.5, kind: 'home', species: 'Orc' },
  // Added from the Godot project (same GLBs as ashmore-hollow-godot/assets/ENV)
  { id: 'home', file: 'env/AH_ENV_CottageCream_Game_v01.glb', name: 'Your Cottage', x: 9, z: -26, fit: [8, 6], kind: 'home', species: 'Orc', player: true },
  { id: 'tavern', file: 'env/AH_ENV_Tavern_Human_v01.glb', name: 'The Hollow Tavern', x: -35, z: -16, fit: [10, 8], kind: 'tavern', species: 'Human' },
  { id: 'runetree', file: 'AH_BLD_05_RuneHouseWithTree.glb', name: 'Rune House with Tree', x: -31, z: 35, h: 7.5, kind: 'home', species: 'Demon' },
  { id: 'teal', file: 'env/AH_ENV_House_CottageTeal_v01.glb', name: 'Teal Cottage', x: -41, z: 2, fit: [7, 6], kind: 'home', species: 'Human' },
  { id: 'yellowblue', file: 'env/AH_ENV_House_CottageYellowBlue_v01.glb', name: 'Yellow-Blue Cottage', x: -8, z: 36, fit: [7, 6], kind: 'home', species: 'Skeleton' },
  { id: 'terracotta', file: 'env/AH_ENV_House_CottageTerracotta_v01.glb', name: 'Terracotta Cottage', x: 22, z: 37, fit: [7, 6], kind: 'home', species: 'Human' },
  { id: 'porch', file: 'env/AH_ENV_House_PorchWide_v01.glb', name: 'Wide-Porch House', x: 43, z: -5, fit: [8, 6], kind: 'home', species: 'Zombie' },
  { id: 'orangepurple', file: 'env/AH_ENV_House_CottageOrangePurple_v01.glb', name: 'Orange-Purple Cottage', x: 36, z: -24, fit: [7, 6], kind: 'home', species: 'Demon' },
  { id: 'browncottage', file: 'env/AH_ENV_House_CottageBrown_v01.glb', name: 'Brown Cottage', x: -45, z: 18, fit: [7, 6], kind: 'home', species: 'Orc' },
  { id: 'orctavern', file: 'env/AH_ENV_Tavern_Orc_v01.glb', name: 'Orc Tavern', x: 41, z: 30, fit: [10, 8], kind: 'tavern', species: 'Orc' },
];

/** Oriented-box / circle colliders on the XZ plane. Boxes: {x,z,hw,hd,rot}; circles: {x,z,r}. */
function pushOut(c, p, r) {
  if (c.off) return false;
  if (c.hw === undefined) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
    if (d >= m) return false;
    if (d > 1e-5) { p.x += dx / d * (m - d); p.z += dz / d * (m - d); } else p.x += m;
    return true;
  }
  const cs = Math.cos(c.rot || 0), sn = Math.sin(c.rot || 0);
  const dx = p.x - c.x, dz = p.z - c.z;
  const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;          // world -> box local (rotation.y = rot)
  const qx = Math.max(-c.hw, Math.min(c.hw, lx)), qz = Math.max(-c.hd, Math.min(c.hd, lz));
  let ox = lx - qx, oz = lz - qz, d = Math.hypot(ox, oz), nx, nz;
  if (d >= r) return false;
  if (d > 1e-6) { nx = ox / d * (r - d); nz = oz / d * (r - d); }
  else {                                                          // centre inside the box: shortest way out
    const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
    if (px < pz) { nx = Math.sign(lx || 1) * (px + r); nz = 0; } else { nx = 0; nz = Math.sign(lz || 1) * (pz + r); }
  }
  p.x += nx * cs + nz * sn; p.z += -nx * sn + nz * cs;            // local -> world
  return true;
}
function overlaps(c, x, z, r) { const p = { x, z }; return pushOut(c, p, r); }

export class World {
  constructor(scene, renderer) {
    this.scene = scene; this.colliders = []; this.interactables = []; this.cooks = []; this.doors = [];
    this.buildings = new Map(); this.animated = []; this.floating = [];
    this.loader = new GLTFLoader(); this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.glbCache = new Map();
    this.buildBase();
    this.buildFountain();
    this.buildPlaza();
    this.buildTrees();
    this.buildKitchenYard();
    this.buildFarmFence();
  }

  // ---------------------------------------------------------------- collision
  addBox(x, z, w, d, rot = 0, name = '') { const c = { x, z, hw: w / 2, hd: d / 2, rot, name }; this.colliders.push(c); return c; }
  addCircle(x, z, r, name = '') { const c = { x, z, r, name }; this.colliders.push(c); return c; }
  removeCollider(c) { const i = this.colliders.indexOf(c); if (i >= 0) this.colliders.splice(i, 1); }
  /** Pushes p out of every solid (sliding: only the penetrating component is removed). */
  collide(p, r, skip = '') {
    for (let i = 0; i < 4; i++) { let any = false; for (const c of this.colliders) if (c.name !== skip && pushOut(c, p, r)) any = true; if (!any) break; }
    const d = Math.hypot(p.x, p.z); if (d < 200 && d > WORLD_RADIUS) { p.x *= WORLD_RADIUS / d; p.z *= WORLD_RADIUS / d; }
  }
  free(x, z, r) { for (const c of this.colliders) if (overlaps(c, x, z, r)) return false; const d = Math.hypot(x, z); return d < WORLD_RADIUS - 2 || d > 200; }
  /** Ground type for footsteps. */
  surfaceAt(x, z) {
    if (x > 500) return 'wood';                                                  // interiors
    if (Math.abs(x) < 14 && Math.abs(z) < 14) return 'stone';                    // plaza
    if (x > -13 && x < 1 && z > 12 && z < 18) return 'wood';                     // kitchen-yard deck
    const l = this.lot; if (l && x > l.x && x < l.x + l.w && z > l.z && z < l.z + l.h) return 'dirt';
    for (const [rx, rz] of this.roads || []) { const L2 = rx * rx + rz * rz, t = Math.max(0, Math.min(1, (x * rx + z * rz) / L2)); if (Math.hypot(x - rx * t, z - rz * t) < 1.6) return 'dirt'; }
    return 'grass';
  }
  blockedBy(x, z, r) { return this.colliders.filter((c) => overlaps(c, x, z, r)).map((c) => c.name); }

  async glb(file) {
    if (!this.glbCache.has(file)) this.glbCache.set(file, this.loader.loadAsync(MODEL_BASE + file));
    const g = await this.glbCache.get(file); return g.scene.clone(true);
  }
  // ---------------------------------------------------------------- terrain
  buildBase() {
    const s = this.scene;
    s.background = new THREE.Color(0x9fc6e6); s.fog = new THREE.Fog(0xb7d3e8, 60, 150);
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#7d9a5a'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${60 + Math.random() * 60},${110 + Math.random() * 60},${50 + Math.random() * 40},.35)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(40, 40); tex.colorSpace = THREE.SRGBColorSpace;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 48), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(10, 40), new THREE.MeshStandardMaterial({ color: 0xb9ab92, roughness: 1 }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.02; plaza.receiveShadow = true; s.add(plaza);
    // dirt roads (square -> each building / farm lot)
    const road = new THREE.MeshStandardMaterial({ color: 0x9a8260, roughness: 1 });
    const addRoad = (x, z) => {
      const len = Math.hypot(x, z); const m = new THREE.Mesh(new THREE.PlaneGeometry(3, len), road);
      m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(x, z) + Math.PI; m.position.set(x / 2, 0.015, z / 2); m.receiveShadow = true; this.scene.add(m);
    };
    this.roads = [];
    for (const b of BUILDINGS) { addRoad(b.x * 0.78, b.z * 0.78); this.roads.push([b.x * 0.78, b.z * 0.78]); }
    addRoad(2, -46); this.roads.push([2, -46]);
    this.hemi = new THREE.HemisphereLight(0xdff0ff, 0x6a5a40, 1.1); s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.2); this.sun.position.set(30, 50, 20);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 140 });
    this.sun.shadow.bias = -0.0004; s.add(this.sun); s.add(this.sun.target);
  }
  updateLight(hour, focus) {
    const day = Math.max(0, Math.sin((hour - 6) / 12 * Math.PI));          // 0 at night, 1 at noon
    this.sun.intensity = 0.25 + 2.0 * day; this.hemi.intensity = 0.35 + 0.8 * day;
    const sky = new THREE.Color(0x0d1530).lerp(new THREE.Color(0x9fc6e6), Math.min(1, day * 1.6));
    this.scene.background.copy(sky); this.scene.fog.color.copy(sky);
    const a = (hour - 6) / 12 * Math.PI;
    this.sun.position.set(focus.x + Math.cos(a) * 40, focus.y + 20 + Math.sin(a) * 40, focus.z + 20);
    this.sun.target.position.copy(focus);
  }

  /** Town-square fountain as in the Godot build Misty played (town_districts.gd placeholder fountain: 12-sided basin,
   *  column, upper bowl, spout and a glowing orb with a light). Solid basin collider (Godot fountain_basin_radius). */
  buildFountain() {
    const g = new THREE.Group(); g.name = 'TownFountain';
    const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, ...o });
    const cyl = (r, h, y, m, top = r) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(top, r, h, 12), m); c.position.y = y; c.castShadow = c.receiveShadow = true; g.add(c); return c; };
    cyl(4.6, 0.9, 0.45, mat(0x8a8e96));
    const water = cyl(4.1, 0.5, 0.7, mat(0x5b7ea8, { roughness: 0.25, metalness: 0.1, emissive: 0x16304a, emissiveIntensity: 0.6 }));
    cyl(0.7, 4.2, 2.4, mat(0xc9c3b4));
    cyl(2.2, 0.45, 4.6, mat(0x8a8e96));
    const water2 = cyl(1.8, 0.25, 4.75, mat(0x6a8eb0, { roughness: 0.25, emissive: 0x1a3a5a, emissiveIntensity: 0.6 }));
    cyl(0.15, 2.0, 5.6, mat(0xb9d4ea));
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 14), mat(0x9ec4e6, { emissive: 0x7fb4ff, emissiveIntensity: 1.1, roughness: 0.3 }));
    orb.position.y = 6.4; g.add(orb);
    const light = new THREE.PointLight(0xcfe8ff, 14, 16, 1.6); light.position.y = 5; g.add(light);
    // spill: a few thin trickles from the bowl rim (the Godot placeholder has none; kept subtle)
    const trickle = new THREE.MeshStandardMaterial({ color: 0xa8d4f0, transparent: true, opacity: 0.45, emissive: 0x3a6a9a, emissiveIntensity: 0.4, depthWrite: false });
    const sheet = { material: trickle };
    for (let i = 0; i < 8; i++) { const an = i / 8 * Math.PI * 2, t = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 3.7, 6), trickle); t.position.set(Math.cos(an) * 2.15, 2.75, Math.sin(an) * 2.15); g.add(t); }
    // lily pads / wreath like the Godot shots
    const pad = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.12, 6, 14), mat(0x6f9a3a)); pad.rotation.x = -Math.PI / 2; pad.position.set(1.6, 0.97, 2.2); g.add(pad);
    this.scene.add(g);
    this.fountainCollider = this.addCircle(0, 0, 4.75, 'fountain');
    this.fountain = g; this.fountainOrb = orb;
    this.animated.push((t) => { water.material.emissiveIntensity = 0.5 + 0.15 * Math.sin(t * 2.1); water2.material.emissiveIntensity = 0.5 + 0.15 * Math.sin(t * 2.7 + 1); sheet.material.opacity = 0.38 + 0.08 * Math.sin(t * 5); orb.material.emissiveIntensity = 1.0 + 0.2 * Math.sin(t * 1.3); });
  }

  /** Plaza dressing from the Godot slice: stone square, lamp-post ring (AH_PROP_Lamp), purple ward stones
   *  (AH_PROP_WardStone), stumps, festival lantern strings (village.gd _build_festival_lanterns), plaza trees, notice board. */
  buildPlaza() {
    const s = this.scene, M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, ...o });
    const square = new THREE.Mesh(new THREE.BoxGeometry(28, 0.06, 28), M(0xc9b28f)); square.position.y = 0.03; square.receiveShadow = true; s.add(square);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(7.4, 12), M(0xb8a07c)); inner.rotation.x = -Math.PI / 2; inner.position.y = 0.065; inner.receiveShadow = true; s.add(inner);
    this.plazaHalf = 14;
    // lamp posts: dark iron post, warm glowing lantern (12 posts, every other one carries a real light)
    const lampMat = M(0x33333f), glow = M(0xff9a3a, { emissive: 0xff7414, emissiveIntensity: 1.25 });
    const addLamp = (x, z, light) => {
      const g = new THREE.Group(); g.position.set(x, 0, z);
      const part = (geo, y, m) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = true; g.add(o); };
      part(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 10), 0.1, lampMat); part(new THREE.CylinderGeometry(0.07, 0.07, 2.2, 8), 1.2, lampMat);
      part(new THREE.SphereGeometry(0.3, 14, 10), 2.5, glow); part(new THREE.CylinderGeometry(0.12, 0.2, 0.12, 10), 2.22, lampMat);
      if (light) { const l = new THREE.PointLight(0xffa860, 6, 9, 1.8); l.position.y = 2.4; g.add(l); }
      s.add(g); this.addCircle(x, z, 0.32, 'lamp'); return g;
    };
    this.lamps = [];
    for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * Math.PI * 2; this.lamps.push(addLamp(Math.cos(a) * 11, Math.sin(a) * 11, i % 2 === 0)); }
    // ward stones (purple monoliths with a glowing rune)
    const stoneMat = M(0x9a8cb8), runeMat = M(0xbf99ff, { emissive: 0x9966ff, emissiveIntensity: 1.4 });
    for (const [x, z] of [[-7.5, 1.5], [7.5, 1.5]]) {
      const g = new THREE.Group(); g.position.set(x, 0, z);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.45), stoneMat); st.position.y = 0.9; st.rotation.z = 0.105; st.castShadow = true; g.add(st);
      const rune = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 6, 16), runeMat); rune.position.set(0.1, 1.2, 0.25); g.add(rune);
      const l = new THREE.PointLight(0xb38cff, 3, 6, 2); l.position.y = 1.5; g.add(l);
      s.add(g); this.addBox(x, z, 0.8, 0.55, 0, 'ward_stone');
    }
    // stumps
    const bark = M(0x6b4a2b), ring = M(0xc8a36b);
    for (const [x, z, r] of [[-6, -6.5, 0.45], [6.5, -6, 0.4], [-5.5, 6.8, 0.42], [6, 7, 0.38]]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, 0.55, 10), [bark, ring, bark]); st.position.set(x, 0.275, z); st.castShadow = true; s.add(st);
      this.addCircle(x, z, r + 0.05, 'stump');
    }
    // festival lanterns: two strings north of the fountain on four poles
    const colors = [0xffb366, 0xff8099, 0xb3ccff, 0xe6f299], sph = new THREE.SphereGeometry(0.22, 10, 8), pole = M(0x80594d);
    for (let row = 0; row < 2; row++) {
      const z = -10.5 + row * 5;
      for (let i = 0; i < 9; i++) { const c = colors[(i + row) % 4]; const l = new THREE.Mesh(sph, M(c, { emissive: c, emissiveIntensity: 1.2 })); l.position.set(-8 + i * 2, 3.6 - 0.35 * Math.sin(i / 8 * Math.PI), z); s.add(l); }
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 18, 4), M(0x2a2a2a)); wire.rotation.z = Math.PI / 2; wire.position.set(0, 3.75, z); s.add(wire);
      for (const x of [-9, 9]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 8), pole); p.position.set(x, 1.9, z); p.castShadow = true; s.add(p); this.addCircle(x, z, 0.15, 'lantern_pole'); }
    }
    // notice board (Godot NoticeBoard: board + two posts)
    const nb = new THREE.Group(); nb.position.set(9, 0, 4); nb.rotation.y = -Math.PI / 2 + 0.3;
    const wood = M(0x7a5a38);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.1, 0.12), wood); board.position.y = 1.6; board.castShadow = true; nb.add(board);
    for (const x of [-0.8, 0.8]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.12), wood); p.position.set(x, 1.0, 0); nb.add(p); }
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), M(0xf0e6d0)); paper.position.set(-0.3, 1.6, 0.07); nb.add(paper);
    s.add(nb); this.addBox(9, 4, 0.4, 2.0, nb.rotation.y, 'notice_board'); this.noticeBoard = nb;
  }

  /** Plaza trees + scattered GLB trees from the Godot asset set (Willow, Oak, Pine, Birch, twisted Demon tree). */
  async loadPlazaTrees() {
    const put = async (file, x, z, yaw, scale = 1, r = 0.45) => {
      try { const o = await this.glb('env/' + file); o.position.set(x, 0, z); o.rotation.y = yaw; o.scale.setScalar(scale); o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); this.scene.add(o); this.addCircle(x, z, r * scale, 'tree'); return o; } catch (e) { console.error('tree', file, e); return null; }
    };
    await put('AH_ENV_Tree_Willow_Human_v01.glb', -9, 4, 0.7);
    await put('AH_ENV_Demon_TreeTwisted_v01.glb', -3.5, 7, 0.4, 1.0, 0.35);
    await put('AH_ENV_Tree_Oak_Human_v01.glb', -10.5, -8, 0.2);
    await put('AH_ENV_Tree_Pine_Human_v01.glb', 12.5, 12, 0, 1.2);
    await put('AH_ENV_Tree_Birch_Human_v01.glb', 12, -12.5, 1.1);
  }

  buildTrees() {
    const rng = (() => { let a = 1113; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
    const trunkG = new THREE.CylinderGeometry(0.2, 0.3, 2, 6), topG = new THREE.IcosahedronGeometry(1.7, 0);
    const N = 90, trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x6b4a2b }), N), tops = new THREE.InstancedMesh(topG, new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 1, flatShading: true }), N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    let n = 0, tries = 0;
    while (n < N && tries++ < 5000) {
      const a = rng() * Math.PI * 2, r = 34 + rng() * 40, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.nearBuilding(x, z, 8) || (x > -16 && x < 20 && z < -22 && z > -60)) continue;   // keep the farm lot clear
      if (Math.abs(x) < 2.5 || Math.abs(z) < 2.5) continue;                                       // keep the main roads clear
      const s = 0.8 + rng() * 0.9;
      pos.set(x, 1 * s, z); sc.setScalar(s); m.compose(pos, q, sc); trunks.setMatrixAt(n, m);
      pos.set(x, 3 * s, z); sc.set(s, s * (0.9 + rng() * 0.4), s); m.compose(pos, q, sc); tops.setMatrixAt(n, m);
      this.addCircle(x, z, 0.35 * s, 'tree');
      n++;
    }
    trunks.count = tops.count = n;
    trunks.castShadow = tops.castShadow = true; this.scene.add(trunks, tops);
  }
  nearBuilding(x, z, pad) { return BUILDINGS.some((b) => Math.hypot(b.x - x, b.z - z) < pad + 4); }

  /** Loads building GLBs one at a time (keeps the first frame fast). Each gets an oriented box collider that matches
   *  its scaled footprint, a door point on the side facing the fountain, and an entry in `doors`. */
  async loadBuildings(onProgress) {
    let i = 0;
    for (const b of BUILDINGS) {
      try {
        const g = await this.loader.loadAsync(MODEL_BASE + b.file);
        const root = g.scene, box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
        if (b.fit) { const sx = b.fit[0] / size.x, sz = b.fit[1] / size.z; root.scale.set(sx, (sx + sz) / 2, sz); }
        else root.scale.setScalar(b.h / size.y);
        const box2 = new THREE.Box3().setFromObject(root), c = box2.getCenter(new THREE.Vector3());
        root.position.set(-c.x, -box2.min.y, -c.z);
        const wrap = new THREE.Group(); wrap.add(root); wrap.position.set(b.x, 0, b.z); wrap.name = 'bld_' + b.id;
        const yaw = Math.atan2(-b.x, -b.z) + (b.yaw ?? 0);    // face the fountain
        wrap.rotation.y = yaw;
        root.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material) o.material.metalness = Math.min(o.material.metalness ?? 0, 0.1); } });
        this.scene.add(wrap);
        const sz = box2.getSize(new THREE.Vector3());
        const collider = this.addBox(b.x, b.z, sz.x * 0.86, sz.z * 0.86, yaw, b.id);
        const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const door = new THREE.Vector3(b.x, 0, b.z).addScaledVector(fwd, sz.z * 0.43 + 1.1);
        const entry = { ...b, group: wrap, collider, size: sz, yaw, door, fwd };
        this.buildings.set(b.id, entry); this.doors.push(entry);
        if (b.shop) this.shopSpot = door.clone();
      } catch (e) { console.error('building', b.file, e); }
      onProgress?.(++i, BUILDINGS.length);
      await new Promise((r) => requestAnimationFrame(r));
    }
  }

  // ---------------------------------------------------------------- farm lot
  buildFarmFence() {
    const l = { x: -12, z: -52, w: 28, h: 20 };
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h), new THREE.MeshStandardMaterial({ color: 0x8a7a4a, roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.position.set(l.x + l.w / 2, 0.01, l.z + l.h / 2); grass.receiveShadow = true; this.scene.add(grass);
    const post = new THREE.BoxGeometry(0.18, 1, 0.18), mat = new THREE.MeshStandardMaterial({ color: 0x7a5a38 });
    const rail = new THREE.BoxGeometry(2, 0.1, 0.08);
    const addSide = (x0, z0, x1, z1) => {
      const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 2);
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
        if (Math.abs(x - 2) < 2.2 && Math.abs(z - (l.z + l.h)) < 0.1) continue;   // gate gap on the south side
        const p = new THREE.Mesh(post, mat); p.position.set(x, 0.5, z); p.castShadow = true; this.scene.add(p);
        if (i < n) { const r = new THREE.Mesh(rail, mat); r.position.set((x + x0 + (x1 - x0) * (i + 1) / n) / 2, 0.75, (z + z0 + (z1 - z0) * (i + 1) / n) / 2); r.rotation.y = -Math.atan2(z1 - z0, x1 - x0); this.scene.add(r); }
      }
    };
    addSide(l.x, l.z, l.x + l.w, l.z); addSide(l.x, l.z, l.x, l.z + l.h); addSide(l.x + l.w, l.z, l.x + l.w, l.z + l.h); addSide(l.x, l.z + l.h, l.x + l.w, l.z + l.h);
    // fence colliders (south side leaves the gate gap at x = 2 +- 1.8; the gate panel has its own collider)
    this.addBox(l.x + l.w / 2, l.z, l.w + 0.2, 0.25, 0, 'fence'); this.addBox(l.x, l.z + l.h / 2, 0.25, l.h, 0, 'fence'); this.addBox(l.x + l.w, l.z + l.h / 2, 0.25, l.h, 0, 'fence');
    const gx0 = 2 - 1.8, gx1 = 2 + 1.8;
    this.addBox((l.x + gx0) / 2, l.z + l.h, gx0 - l.x, 0.25, 0, 'fence'); this.addBox((gx1 + l.x + l.w) / 2, l.z + l.h, l.x + l.w - gx1, 0.25, 0, 'fence');
    this.lot = l;
  }

  // ---------------------------------------------------------------- kitchen yard (smart objects with use_sfx_id = cook)
  buildKitchenYard() {
    const cx = -6, cz = 15;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.12, 6), new THREE.MeshStandardMaterial({ color: 0x8b7355, roughness: 1 }));
    floor.position.set(cx, 0.06, cz); floor.receiveShadow = true; this.scene.add(floor);
    const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
    const box = (w, h, d, c, y, x = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; };
    const makers = {
      stove: () => { const g = new THREE.Group(); g.add(box(1.4, 0.9, 0.9, 0x3a3a40, 0.45)); for (const [x, z] of [[-0.3, -0.2], [0.3, -0.2], [-0.3, 0.2], [0.3, 0.2]]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 14), M(0x1a1a1a)); b.position.set(x, 0.92, z); g.add(b); } const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.28, 14), M(0xb0b0b8, { metalness: 0.5 })); pot.position.set(-0.3, 1.08, -0.2); g.add(pot); return g; },
      oven: () => { const g = new THREE.Group(); g.add(box(1.2, 1.1, 0.9, 0x5a3a2e, 0.55)); const w = box(0.7, 0.45, 0.04, 0xffb347, 0.55, 0, 0.47); w.material = new THREE.MeshStandardMaterial({ color: 0xffa040, emissive: 0xff7a1a, emissiveIntensity: 0.6 }); g.add(w); return g; },
      cauldron: () => { const g = new THREE.Group(); const pot = new THREE.Mesh(new THREE.SphereGeometry(0.7, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.75), M(0x1d1d22, { metalness: 0.4 })); pot.position.y = 0.75; pot.scale.y = 0.9; pot.castShadow = true; g.add(pot); const liq = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshStandardMaterial({ color: 0x59d96b, emissive: 0x2a8a3a, emissiveIntensity: 0.7 })); liq.rotation.x = -Math.PI / 2; liq.position.y = 1.05; g.add(liq); for (const a of [0, 2.1, 4.2]) { const leg = box(0.1, 0.4, 0.1, 0x222222, 0.2, Math.cos(a) * 0.45, Math.sin(a) * 0.45); g.add(leg); } return g; },
      grill: () => { const g = new THREE.Group(); g.add(box(1.3, 0.2, 0.7, 0x2b2b2b, 0.8)); for (const [x, z] of [[-0.55, -0.28], [0.55, -0.28], [-0.55, 0.28], [0.55, 0.28]]) g.add(box(0.08, 0.8, 0.08, 0x222222, 0.4, x, z)); const grate = box(1.2, 0.03, 0.6, 0x777777, 0.92); g.add(grate); return g; },
      kettle: () => { const g = new THREE.Group(); g.add(box(0.7, 0.6, 0.7, 0x6b4a2b, 0.3)); const k = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), M(0xc0392b, { metalness: 0.3 })); k.position.y = 0.88; k.scale.y = 0.85; k.castShadow = true; g.add(k); const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.3, 8), M(0xc0392b)); sp.position.set(0.3, 0.95, 0); sp.rotation.z = -0.9; g.add(sp); return g; },
      coffee: () => { const g = new THREE.Group(); g.add(box(0.8, 0.6, 0.6, 0x7a5a38, 0.3)); g.add(box(0.4, 0.55, 0.35, 0x222226, 0.88, 0, -0.05)); const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 10), M(0x3a2a20)); pot.position.set(0, 0.72, 0.1); g.add(pot); return g; },
    };
    const names = { stove: 'Stove', oven: 'Oven', cauldron: 'Cauldron', grill: 'Grill', kettle: 'Kettle', coffee: 'Coffee maker' };
    const ids = Object.keys(makers);
    ids.forEach((id, i) => {
      const o = makers[id](); const x = cx - 6 + i * 2.4 + 1.2; o.position.set(x, 0.12, cz); o.name = `cook_${id}`; this.scene.add(o);
      this.addCircle(x, cz, 0.6, id);
      const so = { id, name: names[id], object: o, useSfxId: COOK_WORDS.some((w) => id.includes(w)) ? 'cook' : '', inUse: false, pos: new THREE.Vector3(x, 0, cz) };
      this.cooks.push(so);
    });
  }
}
