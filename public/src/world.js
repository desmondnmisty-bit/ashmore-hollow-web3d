/** Town: ground, plaza + fountain, Meshy buildings (optimised GLBs), trees, farm lot, kitchen yard with cook smart objects. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { COOK_WORDS } from './audio/kitchen.js';

const MODEL_BASE = new URL('../models/', import.meta.url).href;
export const WORLD_RADIUS = 70;

export const BUILDINGS = [
  { id: 'grocery', file: 'AH_BLD_02_StoneShop.glb', name: 'Grocery Store', x: -17, z: -9, h: 7.5, shop: true },
  { id: 'potion', file: 'AH_BLD_03_PotionShopCutaway.glb', name: 'Potion Shop', x: -9, z: -22, h: 7.5 },
  { id: 'smith', file: 'AH_BLD_06_Blacksmith.glb', name: 'Blacksmith', x: 17, z: -14, h: 7 },
  { id: 'chapel', file: 'AH_BLD_09_Chapel.glb', name: 'Chapel', x: 27, z: 3, h: 9 },
  { id: 'green', file: 'AH_BLD_14_GreenDoorCottage.glb', name: 'Green Door Cottage', x: -27, z: 8, h: 6.5 },
  { id: 'brown', file: 'AH_BLD_15_BrownDoorCottage.glb', name: 'Brown Door Cottage', x: -22, z: 22, h: 6.5 },
  { id: 'rune', file: 'AH_BLD_04_PurpleRuneHouse.glb', name: 'Rune House', x: 8, z: 26, h: 7.5 },
  { id: 'orc', file: 'AH_BLD_10_OrcBullSkullHouse.glb', name: 'Orc Bull-Skull House', x: 26, z: 22, h: 7 },
  { id: 'yurt', file: 'AH_BLD_11_OrcGreenYurt.glb', name: 'Orc Green Yurt', x: 38, z: 12, h: 5.5 },
];

export class World {
  constructor(scene, renderer) {
    this.scene = scene; this.colliders = []; this.interactables = []; this.cooks = []; this.doors = [];
    this.buildings = new Map();
    this.loader = new GLTFLoader(); this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.buildBase();
    this.buildFountain();
    this.buildTrees();
    this.buildKitchenYard();
    this.buildFarmFence();
  }

  // ---------------------------------------------------------------- collision
  collide(p, r) {
    for (let i = 0; i < 3; i++) {
      for (const c of this.colliders) {
        const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
        if (d < m) { const k = d > 1e-5 ? (m - d) / d : 0; if (d > 1e-5) { p.x += dx * k; p.z += dz * k; } else p.x += m; }
      }
    }
    const d = Math.hypot(p.x, p.z); if (d > WORLD_RADIUS) { p.x *= WORLD_RADIUS / d; p.z *= WORLD_RADIUS / d; }
  }
  free(x, z, r) { for (const c of this.colliders) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false; return Math.hypot(x, z) < WORLD_RADIUS - 2; }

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
    for (const b of BUILDINGS) addRoad(b.x * 0.78, b.z * 0.78);
    addRoad(2, -46);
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

  buildFountain() {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0x9c9a94, roughness: 0.9 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.2, 0.8, 32), stone); basin.position.y = 0.4; basin.castShadow = basin.receiveShadow = true; g.add(basin);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.05, 32), new THREE.MeshStandardMaterial({ color: 0x4da6c9, roughness: 0.1, transparent: true, opacity: 0.85 })); water.position.y = 0.78; g.add(water);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 1.8, 16), stone); pillar.position.y = 1.3; pillar.castShadow = true; g.add(pillar);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.5, 0.35, 20), stone); bowl.position.y = 2.1; bowl.castShadow = true; g.add(bowl);
    this.scene.add(g); this.colliders.push({ x: 0, z: 0, r: 3.35, name: 'fountain' });
    this.fountain = g;
  }

  buildTrees() {
    const rng = (() => { let a = 1113; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
    const trunkG = new THREE.CylinderGeometry(0.2, 0.3, 2, 6), topG = new THREE.IcosahedronGeometry(1.7, 0);
    const N = 90, trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x6b4a2b }), N), tops = new THREE.InstancedMesh(topG, new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 1, flatShading: true }), N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    let n = 0;
    while (n < N) {
      const a = rng() * Math.PI * 2, r = 34 + rng() * 40, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.nearBuilding(x, z, 8) || (x > -16 && x < 20 && z < -22 && z > -60)) continue;   // keep the farm lot clear
      const s = 0.8 + rng() * 0.9;
      pos.set(x, 1 * s, z); sc.setScalar(s); m.compose(pos, q, sc); trunks.setMatrixAt(n, m);
      pos.set(x, 3 * s, z); sc.set(s, s * (0.9 + rng() * 0.4), s); m.compose(pos, q, sc); tops.setMatrixAt(n, m);
      this.colliders.push({ x, z, r: 0.35 * s });
      n++;
    }
    trunks.castShadow = tops.castShadow = true; this.scene.add(trunks, tops);
  }
  nearBuilding(x, z, pad) { return BUILDINGS.some((b) => Math.hypot(b.x - x, b.z - z) < pad + 4); }

  /** Loads building GLBs one at a time (keeps the first frame fast). */
  async loadBuildings(onProgress) {
    let i = 0;
    for (const b of BUILDINGS) {
      try {
        const g = await this.loader.loadAsync(MODEL_BASE + b.file);
        const root = g.scene, box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
        const s = b.h / size.y; root.scale.setScalar(s);
        const box2 = new THREE.Box3().setFromObject(root), c = box2.getCenter(new THREE.Vector3());
        root.position.set(-c.x, -box2.min.y, -c.z);
        const wrap = new THREE.Group(); wrap.add(root); wrap.position.set(b.x, 0, b.z);
        wrap.rotation.y = Math.atan2(-b.x, -b.z) + (b.yaw ?? 0);    // face the fountain
        root.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.material) o.material.metalness = Math.min(o.material.metalness ?? 0, 0.1); } });
        this.scene.add(wrap);
        const sz = box2.getSize(new THREE.Vector3());
        this.colliders.push({ x: b.x, z: b.z, r: Math.max(sz.x, sz.z) * 0.42, name: b.id });
        this.buildings.set(b.id, { ...b, group: wrap });
        if (b.shop) {
          const dx = -b.x, dz = -b.z, d = Math.hypot(dx, dz);
          const front = new THREE.Vector3(b.x + dx / d * (Math.max(sz.x, sz.z) * 0.42 + 1.4), 0, b.z + dz / d * (Math.max(sz.x, sz.z) * 0.42 + 1.4));
          this.shopSpot = front;
        }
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
      this.colliders.push({ x, z: cz, r: 0.6, name: id });
      const so = { id, name: names[id], object: o, useSfxId: COOK_WORDS.some((w) => id.includes(w)) ? 'cook' : '', inUse: false, pos: new THREE.Vector3(x, 0, cz) };
      this.cooks.push(so);
    });
  }
}
