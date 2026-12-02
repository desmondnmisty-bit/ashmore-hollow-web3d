/**
 * Farm module (port of scripts/farm/*.gd): crops from data/farm.json (the Godot crop .tres values), plots on a snapped
 * grid inside the farm lot, growth by game day, watering / blight / drought / rain pressure hooks, player click menu,
 * farmhands, Grocery Store seed + sell cards. Logic classes have no three.js dependency except Plot3D visuals.
 */
import * as THREE from 'three';
import { bus } from './signals.js';
import { CFG } from './config.js';
import { fmt } from './state.js';

export const State = { EMPTY: 0, GROWING: 1, RIPE: 2, WITHERED: 3 };
export const Job = { NONE: 0, PLANT: 1, WATER: 2, HARVEST: 3, CLEAR: 4, CURE: 5 };
export const VERBS = ['', 'Plant', 'Water', 'Harvest', 'Clear', 'Treat'];
export const STAGE_NAMES = ['Planted', 'Sprout', 'Growing', 'Ripe'];

export class Crop {
  constructor(d) { Object.assign(this, d); this.seed_item = `seed:${d.id}`; this.crop_item = `crop:${d.id}`; }
  stageFor(growth) {
    if (growth >= this.grow_days) return 3;
    if (growth <= 0) return 0;
    return growth / this.grow_days < 0.67 ? 1 : 2;
  }
  waterNeed(weather) {
    if (weather === 'rain') return 0;
    if (weather === 'drought' && !this.drought_tolerant && this.water_per_day > 0) return this.water_per_day + 1;
    return this.water_per_day;
  }
}

export class FarmEconomy {
  constructor(game, data) { this.game = game; this.crops = data.crops.map((c) => new Crop(c)); this.starter = data.starter_seeds; this.plotCost = data.plot.cost; this.plotRefund = data.plot.refund; }
  crop(id) { return this.crops.find((c) => c.id === id) || null; }
  grantStarterSeeds() {
    if (this.game.farm.seeded) return;
    this.game.farm.seeded = true;
    for (const [id, n] of Object.entries(this.starter)) this.game.addItem(`seed:${id}`, n);
  }
  seeds(c) { return this.game.itemCount(c.seed_item); }
  produce(c) { return this.game.itemCount(c.crop_item); }
  buySeed(c) {
    if (this.game.coin < c.seed_price) { this.game.toast(`${c.display_name} seeds cost ${fmt(c.seed_price)}.`); return false; }
    this.game.addCoin(-c.seed_price); this.game.addItem(c.seed_item, 1);
    this.game.toast(`Bought ${c.display_name} seeds for ${fmt(c.seed_price)}.`); return true;
  }
  sellAll(c) {
    const n = this.produce(c); if (n <= 0 || !this.game.takeItem(c.crop_item, n)) return 0;
    const pay = n * c.sell_price; this.game.addCoin(pay); this.game.toast(`Sold ${n} ${c.display_name} for ${fmt(pay)}.`); return pay;
  }
  eat(c) {
    if (!this.game.takeItem(c.crop_item, 1)) return false;
    this.game.addNeed('hunger', c.hunger_value); this.game.toast(`Ate ${c.display_name}. +${Math.round(c.hunger_value)} Hunger.`); return true;
  }
}

export class FarmPlot {
  constructor(field, tx, tz, x, z) {
    this.field = field; this.tx = tx; this.tz = tz; this.x = x; this.z = z;
    this.crop = null; this.state = State.EMPTY; this.growthDays = 0; this.waterToday = 0; this.dryStreak = 0; this.blightDays = 0; this.blighted = false;
    this.user = null;      // farmhand claim (smart-object lock)
    this.plantSeconds = 4; this.waterSeconds = 3; this.harvestSeconds = 6; this.clearSeconds = 3; this.cureSeconds = 5;
    this.view = null;      // Plot3D
  }
  get key() { return `${this.tx},${this.tz}`; }
  displayName() { return this.crop ? `${this.crop.display_name} plot` : 'Farm plot'; }
  waterNeeded() { return this.crop ? this.crop.waterNeed(this.field.weather) : 0; }
  currentJob() {
    switch (this.state) {
      case State.EMPTY: return this.field.farmhandPlant && this.field.autoCrop() ? Job.PLANT : Job.NONE;
      case State.GROWING: return this.blighted ? Job.CURE : (this.waterToday < this.waterNeeded() ? Job.WATER : Job.NONE);
      case State.RIPE: return Job.HARVEST;
      case State.WITHERED: return Job.CLEAR;
      default: return Job.NONE;
    }
  }
  jobSeconds(job) { return [1, this.plantSeconds, this.waterSeconds, this.harvestSeconds, this.clearSeconds, this.cureSeconds][job] ?? 1; }
  /** Does `job`; false when the plot is not in a state that job applies to. */
  perform(job, who, withCrop = null, fromPlayer = false) {
    const f = this.field, game = f.game;
    switch (job) {
      case Job.PLANT: {
        const c = withCrop || f.autoCrop();
        if (this.state !== State.EMPTY || !c) return false;
        Object.assign(this, { crop: c, state: State.GROWING, growthDays: 0, waterToday: 0, dryStreak: 0, blightDays: 0, blighted: false });
        bus.emit('farm_planted', c.id, who); break;
      }
      case Job.WATER:
        if (this.state !== State.GROWING || !this.crop || this.waterToday >= Math.max(this.waterNeeded(), 1)) return false;
        this.waterToday++; break;
      case Job.CURE:
        if (this.state !== State.GROWING || !this.blighted) return false;
        this.blighted = false; this.blightDays = 0; break;
      case Job.HARVEST: {
        if (this.state !== State.RIPE || !this.crop) return false;
        const amount = fromPlayer ? this.crop.yield_amount : Math.max(this.crop.yield_amount - 1, 0);
        if (amount > 0) game.addItem(this.crop.crop_item, amount);
        bus.emit('farm_harvested', this.crop.id, amount, who);
        this.reset(); break;
      }
      case Job.CLEAR:
        if (this.state !== State.WITHERED) return false;
        this.reset(); break;
      default: return false;
    }
    this.refresh();
    return true;
  }
  reset() { Object.assign(this, { crop: null, state: State.EMPTY, growthDays: 0, waterToday: 0, dryStreak: 0, blightDays: 0, blighted: false }); }
  advanceDay(weather, rng, blightScale) {
    if (this.state !== State.GROWING || !this.crop) { this.waterToday = 0; return; }
    const need = this.crop.waterNeed(weather);
    if (weather === 'rain') this.waterToday = Math.max(this.waterToday, need);
    if (this.blighted) { this.blightDays++; if (this.blightDays >= this.crop.blight_days_before_wilt) this.state = State.WITHERED; }
    else if (this.waterToday >= need) { this.growthDays++; this.dryStreak = 0; }
    else { this.dryStreak++; if (this.dryStreak >= this.crop.dry_days_before_wilt) this.state = State.WITHERED; }
    this.waterToday = 0;
    if (this.state === State.GROWING && this.growthDays >= this.crop.grow_days) this.state = State.RIPE;
    if (this.state === State.GROWING && !this.blighted && this.crop.blight_chance > 0 && blightScale > 0 && rng() < this.crop.blight_chance * blightScale) { this.blighted = true; this.blightDays = 0; }
    this.refresh();
  }
  forceBlight() { if (this.state === State.GROWING && !this.blighted) { this.blighted = true; this.blightDays = 0; this.refresh(); } }
  stage() { return !this.crop ? -1 : this.state === State.RIPE ? 3 : this.crop.stageFor(this.growthDays); }
  statusText() {
    if (this.state === State.EMPTY) return 'Empty soil';
    if (this.state === State.WITHERED) return `${this.crop.display_name} — withered. Clear the plot.`;
    if (this.state === State.RIPE) return `${this.crop.display_name} — ripe! Harvest it.`;
    const line = `${this.crop.display_name} — ${STAGE_NAMES[this.stage()]}, day ${this.growthDays} of ${this.crop.grow_days}`;
    return this.blighted ? `${line} · BLIGHT (treat it)` : `${line} · water ${this.waterToday}/${this.waterNeeded()}`;
  }
  info() {
    const d = { title: this.displayName(), status: this.statusText(), state: this.state, blighted: this.blighted };
    if (this.crop) Object.assign(d, { crop: this.crop.id, sell: this.crop.sell_price, hunger: this.crop.hunger_value, grow_days: this.crop.grow_days, growth_days: this.growthDays, blurb: this.crop.blurb });
    return d;
  }
  /** Click-menu actions for the player (label + run()). */
  actions() {
    const f = this.field, out = [], plot = this;
    const mk = (job, label, crop) => ({ label, job, run: () => {
      if (job === Job.PLANT && crop && !f.game.takeItem(crop.seed_item, 1)) { f.game.toast(`No ${crop.display_name} seeds left.`); return false; }
      const ok = plot.perform(job, f.game.player.name || 'You', crop, true);
      if (ok) { f.game.addNeed('fun', job === Job.HARVEST ? 0 : 2); bus.emit('farm_plot_inspected', plot); f.save(); }
      return ok;
    } });
    if (this.state === State.EMPTY) for (const c of f.econ.crops) if (f.econ.seeds(c) > 0) out.push(mk(Job.PLANT, `Plant ${c.display_name} (${f.econ.seeds(c)} seeds)`, c));
    if (this.state === State.GROWING) out.push(this.blighted ? mk(Job.CURE, 'Treat blight') : mk(Job.WATER, `Water ${this.crop.display_name}`));
    if (this.state === State.RIPE) out.push(mk(Job.HARVEST, `Harvest ${this.crop.display_name}`));
    if (this.state === State.WITHERED) out.push(mk(Job.CLEAR, 'Clear plot'));
    out.push({ label: 'Inspect plot', run: () => { bus.emit('farm_plot_inspected', plot); return true; } });
    return out;
  }
  refresh() { this.view?.refresh(); bus.emit('farm_plot_changed', this); }
  toJSON() { return { tx: this.tx, tz: this.tz, crop: this.crop?.id || null, state: this.state, growth: this.growthDays, water: this.waterToday, dry: this.dryStreak, bd: this.blightDays, blight: this.blighted }; }
}

export class FarmField {
  constructor(game, econ, opts = {}) {
    this.game = game; this.econ = econ;
    this.cell = opts.cellSize ?? CFG.farm.cellSize;
    this.lot = opts.lot ?? { x: -12, z: -52, w: 28, h: 20 };      // world rect (x, z, width, depth)
    this.maxPlots = opts.maxPlots ?? CFG.farm.maxPlots;
    this.starterOrigin = opts.starterOrigin ?? { x: 0, z: -44 };
    this.starterOffsets = [[0, 0], [1, 0], [0, 1], [1, 1]];
    this.weather = 'clear'; this.blightEnabled = false; this.blightScale = 1; this.farmhandPlant = false; this.autoCropId = 'turnip';
    this.plots = new Map(); this.rng = opts.rng ?? mulberry32(7);
    this.onPlotAdded = null; this.onPlotRemoved = null;
  }
  autoCrop() { return this.econ.crop(this.autoCropId); }
  tileOf(x, z) { return [Math.floor(x / this.cell), Math.floor(z / this.cell)]; }
  snap(x, z) { const [tx, tz] = this.tileOf(x, z); return { tx, tz, x: (tx + 0.5) * this.cell, z: (tz + 0.5) * this.cell }; }
  plotAt(x, z) { const [tx, tz] = this.tileOf(x, z); return this.plots.get(`${tx},${tz}`) || null; }
  nearest(x, z, maxDist = Infinity) { let best = null, bd = maxDist; for (const p of this.plots.values()) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } } return best; }
  isNear(x, z, margin) { const l = this.lot; return x >= l.x - margin && x <= l.x + l.w + margin && z >= l.z - margin && z <= l.z + l.h + margin; }
  placementProblem(x, z) {
    const s = this.snap(x, z), h = this.cell / 2, l = this.lot;
    if (s.x - h < l.x || s.x + h > l.x + l.w || s.z - h < l.z || s.z + h > l.z + l.h) return 'Plots go on the farm lot.';
    if (this.plots.has(`${s.tx},${s.tz}`)) return 'There is already a plot here.';
    if (this.plots.size >= this.maxPlots) return `The lot is full (${this.maxPlots} plots).`;
    return '';
  }
  placePlot(x, z, charge = true) {
    const problem = this.placementProblem(x, z);
    if (problem) { if (charge) this.game.toast(problem); return null; }
    if (charge) {
      if (this.game.coin < this.econ.plotCost) { this.game.toast(`A plot costs ${fmt(this.econ.plotCost)}.`); return null; }
      this.game.addCoin(-this.econ.plotCost);
    }
    const s = this.snap(x, z), p = new FarmPlot(this, s.tx, s.tz, s.x, s.z);
    this.plots.set(p.key, p); this.onPlotAdded?.(p);
    if (charge) this.save();
    return p;
  }
  removePlot(p) {
    if (!p || p.state !== State.EMPTY || !this.plots.has(p.key)) return 0;
    this.game.addCoin(this.econ.plotRefund); this.plots.delete(p.key); this.onPlotRemoved?.(p); this.save();
    this.game.toast(`Plot removed. +${fmt(this.econ.plotRefund)}.`); return this.econ.plotRefund;
  }
  init() {
    const saved = this.game.farm.plots;
    if (Array.isArray(saved)) {
      for (const d of saved) {
        const p = this.placePlot((d.tx + 0.5) * this.cell, (d.tz + 0.5) * this.cell, false); if (!p) continue;
        p.crop = d.crop ? this.econ.crop(d.crop) : null;
        Object.assign(p, { state: d.state, growthDays: d.growth, waterToday: d.water, dryStreak: d.dry, blightDays: d.bd, blighted: !!d.blight });
        p.refresh();
      }
      if (this.game.farm.weather) this.weather = this.game.farm.weather;
    } else {
      for (const [ox, oz] of this.starterOffsets) this.placePlot(this.starterOrigin.x + ox * this.cell, this.starterOrigin.z + oz * this.cell, false);
    }
    this.econ.grantStarterSeeds();
    bus.on('day_changed', () => this.advanceDay());
  }
  /** One day on every plot; returns how many plots just ripened. */
  advanceDay() {
    const before = [...this.plots.values()].filter((p) => p.state === State.RIPE).length;
    for (const p of this.plots.values()) p.advanceDay(this.weather, this.rng, this.blightEnabled ? this.blightScale : 0);
    const now = [...this.plots.values()].filter((p) => p.state === State.RIPE).length;
    this.save();
    const fresh = Math.max(0, now - before);
    if (fresh > 0) this.game.toast(`Farm: ${fresh} plot${fresh === 1 ? '' : 's'} ripe.`);
    return fresh;
  }
  setWeather(flag) { if (['clear', 'rain', 'drought'].includes(flag)) { this.weather = flag; this.save(); bus.emit('weather_changed', flag); } }
  save() { this.game.farm.plots = [...this.plots.values()].map((p) => p.toJSON()); this.game.farm.weather = this.weather; this.game.save(); }
}

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export { mulberry32 };

/** Visuals: soil tile + up to 4 crop clumps by growth stage. */
export class Plot3D {
  constructor(plot, cell = CFG.farm.cellSize) {
    this.plot = plot; plot.view = this;
    this.group = new THREE.Group(); this.group.position.set(plot.x, 0, plot.z);
    const inset = 0.2;
    this.soilMat = new THREE.MeshStandardMaterial({ color: 0x61432b, roughness: 1 });
    this.soil = new THREE.Mesh(new THREE.BoxGeometry(cell - inset, 0.14, cell - inset), this.soilMat);
    this.soil.position.y = 0.07; this.soil.receiveShadow = true; this.group.add(this.soil);
    this.cropRoot = new THREE.Group(); this.group.add(this.cropRoot);
    this.spots = [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]];
    this.group.userData.plot = plot;
    this.refresh();
  }
  refresh() {
    const p = this.plot;
    const wet = p.state === State.GROWING && p.waterToday >= Math.max(p.waterNeeded(), 1) || p.field.weather === 'rain';
    this.soilMat.color.setHex(p.state === State.WITHERED ? 0x5c4728 : p.blighted ? 0x6b3880 : wet ? 0x38261a : 0x61432b);
    while (this.cropRoot.children.length) { const c = this.cropRoot.children.pop(); c.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); }
    if (!p.crop) return;
    const stage = p.stage(), c = p.crop;
    const leaf = p.state === State.WITHERED ? '#6a5a30' : p.blighted ? '#7a4a90' : c.leaf_color;
    const sizes = [0.1, 0.22, 0.42, 0.55];
    for (const [sx, sz] of this.spots) {
      const g = new THREE.Group(); g.position.set(sx, 0.14, sz);
      const h = sizes[stage] ?? 0.2;
      const stem = new THREE.Mesh(new THREE.ConeGeometry(0.12 + stage * 0.04, h, 6), new THREE.MeshStandardMaterial({ color: leaf, roughness: 0.9 }));
      stem.position.y = h / 2; stem.castShadow = true; g.add(stem);
      if (stage === 3 && p.state === State.RIPE) {
        const fr = new THREE.Mesh(new THREE.SphereGeometry(c.fruit_size, 10, 8), new THREE.MeshStandardMaterial({ color: c.fruit_color, roughness: 0.6 }));
        fr.position.set(0.05, c.fruit_size * 0.8, 0.05); fr.castShadow = true; g.add(fr);
      }
      this.cropRoot.add(g);
    }
  }
}
