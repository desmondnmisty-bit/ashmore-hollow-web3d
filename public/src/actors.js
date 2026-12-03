/** Characters: GLB model library (meshopt + WebP, rigged idle/walk/run), player, wandering NPCs, farmhands, cooks. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { bus } from './signals.js';
import { CFG } from './config.js';

const MODEL_BASE = new URL('../models/', import.meta.url).href;

export class ModelLibrary {
  constructor() { this.loader = new GLTFLoader(); this.loader.setMeshoptDecoder(MeshoptDecoder); this.cache = new Map(); }
  load(file) {
    if (!this.cache.has(file)) {
      this.cache.set(file, this.loader.loadAsync(MODEL_BASE + file).then((g) => {
        const box = new THREE.Box3().setFromObject(g.scene);
        g.userData.height = box.getSize(new THREE.Vector3()).y || 1; g.userData.minY = box.min.y;
        return g;
      }));
    }
    return this.cache.get(file);
  }
  /** A fresh skinned clone fitted to `height` metres, feet on y=0. */
  async instance(file, height = 1.75) {
    const g = await this.load(file);
    const root = cloneSkinned(g.scene);
    const s = height / g.userData.height;
    const wrap = new THREE.Group(); root.scale.setScalar(s); root.position.y = -g.userData.minY * s; wrap.add(root);
    wrap.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; const m = o.material; if (m) { m.metalness = Math.min(m.metalness ?? 0, 0.1); } } });
    return { model: wrap, clips: g.animations };
  }
}

export class Actor {
  constructor({ id, name, species = 'human', height = 1.75 }) {
    this.id = id; this.name = name; this.species = species; this.height = height;
    this.root = new THREE.Group(); this.root.userData.actor = this;
    this.mixer = null; this.actions = {}; this.current = null; this.speed = 0; this.yaw = 0; this.radius = 0.4;
  }
  async setModel(lib, file) {
    const { model, clips } = await lib.instance(file, this.height);
    this.root.add(model); this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    for (const c of clips) this.actions[c.name] = this.mixer.clipAction(c);
    this.play('idle');
    return this;
  }
  play(name, timeScale = 1) {
    const a = this.actions[name]; if (!a) return;
    a.timeScale = timeScale;
    if (this.current === a) return;
    a.reset().fadeIn(0.18).play();
    if (this.current) this.current.fadeOut(0.18);
    this.current = a;
  }
  face(dx, dz, dt = 1, rate = 10) {
    if (Math.abs(dx) + Math.abs(dz) < 1e-4) return;
    const target = Math.atan2(dx, dz);
    let d = target - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, rate * dt); this.root.rotation.y = this.yaw;
  }
  update(dt) { this.mixer?.update(dt); }
  get pos() { return this.root.position; }
}

export class Player extends Actor {
  constructor(o) { super(o); this.isPlayer = true; this.vel = new THREE.Vector3(); this.running = false; }
  move(dt, input, camYaw, world) {
    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0), iz = (input.back ? 1 : 0) - (input.forward ? 1 : 0);
    if (input.axisX || input.axisZ) { ix = input.axisX; iz = input.axisZ; }
    const len = Math.hypot(ix, iz);
    this.running = !!input.run && len > 0;
    let spd = 0;
    if (len > 0.01) {
      ix /= Math.max(1, len); iz /= Math.max(1, len);
      // camera-relative: forward = away from the camera
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      const wx = ix * cos + iz * sin, wz = -ix * sin + iz * cos;
      spd = (this.running ? CFG.player.runSpeed : CFG.player.walkSpeed) * Math.min(1, len);
      this.root.position.x += wx * spd * dt; this.root.position.z += wz * spd * dt;
      world.collide(this.root.position, this.radius);
      this.face(wx, wz, dt, CFG.player.turnRate);
    }
    this.speed = spd;
    this.play(spd < 0.3 ? 'idle' : this.running ? 'run' : 'walk', spd < 0.3 ? 1 : (this.running ? 1 : 1));
  }
}

/** Wanders the plaza; stops to talk; optional task provider (farmhand / cook). */
export class Npc extends Actor {
  constructor(o) {
    super(o);
    this.cue = o.cue || 'townsfolk'; this.silent = !!o.silent; this.home = o.home || new THREE.Vector3();
    this.walkSpeed = o.walkSpeed ?? 1.6; this.wanderRadius = o.wanderRadius ?? 12; this.stationary = !!o.stationary;
    this.target = null; this.wait = Math.random() * 3; this.talking = false; this.task = null; this.rng = o.rng || Math.random;
  }
  pickTarget(world) {
    for (let i = 0; i < 12; i++) {
      const a = this.rng() * Math.PI * 2, r = 2 + this.rng() * this.wanderRadius;
      const x = this.home.x + Math.cos(a) * r, z = this.home.z + Math.sin(a) * r;
      if (world.free(x, z, 0.6)) return new THREE.Vector3(x, 0, z);
    }
    return null;
  }
  update(dt, world, provider) {
    super.update(dt);
    if (this.talking) { this.play('idle'); this.speed = 0; return; }
    if (provider && !this.task) this.task = provider(this);
    if (this.task) { this.runTask(dt, world); return; }
    if (this.stationary) { this.play('idle'); this.speed = 0; return; }
    if (!this.target) {
      this.wait -= dt; this.play('idle'); this.speed = 0;
      if (this.wait <= 0) { this.target = this.pickTarget(world); this.wait = 2 + this.rng() * 5; }
      return;
    }
    const before = this.pos.x + this.pos.z;
    if (this.walkToward(this.target, dt, world)) { this.target = null; this.stuck = 0; return; }
    this.stuck = Math.abs(this.pos.x + this.pos.z - before) < this.walkSpeed * dt * 0.2 ? (this.stuck || 0) + dt : 0;
    if (this.stuck > 1.5) { this.target = null; this.stuck = 0; }    // blocked by a solid: pick somewhere else
  }
  /** Returns true when arrived. */
  walkToward(t, dt, world, speed = this.walkSpeed) {
    const dx = t.x - this.pos.x, dz = t.z - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.25) { this.speed = 0; this.play('idle'); return true; }
    const step = Math.min(d, speed * dt);
    this.pos.x += dx / d * step; this.pos.z += dz / d * step;
    world.collide(this.pos, this.radius, 'gate');
    this.face(dx, dz, dt, 8); this.speed = speed; this.play('walk', 0.85 * speed / 1.6);
    return false;
  }
  runTask(dt, world) {
    const t = this.task;
    if (t.phase === 'walk') { if (this.walkToward(t.at, dt, world)) { t.phase = 'work'; t.left = t.seconds; t.onStart?.(); } }
    else if (t.phase === 'work') {
      this.speed = 0; this.play('idle'); if (t.face) this.face(t.face.x - this.pos.x, t.face.z - this.pos.z, dt, 8);
      t.left -= dt; if (t.left <= 0) { t.onDone?.(); this.task = null; this.wait = 1 + this.rng() * 2; }
    }
  }
}
