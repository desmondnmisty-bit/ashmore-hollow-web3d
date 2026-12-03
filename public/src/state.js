/** Game state (GameState autoload equivalent): coins, pack, needs, clock, flags, saves. Persists to localStorage. */
import { bus } from './signals.js';
import { CFG } from './config.js';

const KEY = 'ah.web3d.save.v1';

export class GameState {
  constructor(farmData, storage = globalThis.localStorage) {
    this.storage = storage;
    this.coin = farmData.start_coin ?? 20000;
    this.items = {};
    this.needs = { hunger: 55, sleep: 80, fun: 50, social: 60, hygiene: 70, comfort: 60 };
    this.day = 1; this.hour = 8;      // hour: 0..24 float
    this.player = { id: 'flower', name: 'Flower', species: 'orc' };
    this.farm = {};                   // saved farm dict (starter seeds granted, plots, weather)
    this.flags = {};
    this.furniture = {};              // room id -> [{id, file, kind, species, x, z, yaw}] (player-edited layouts)
    this.harmony = 0;
    this.toasts = [];
  }
  toast(msg) { this.toasts.push(msg); bus.emit('toast', msg); }
  addCoin(n) { this.coin += n; bus.emit('pack_changed'); }
  addItem(id, n = 1) { this.items[id] = (this.items[id] || 0) + n; bus.emit('pack_changed'); }
  itemCount(id) { return this.items[id] || 0; }
  takeItem(id, n = 1) { if (this.itemCount(id) < n) return false; this.items[id] -= n; bus.emit('pack_changed'); return true; }
  addNeed(k, n) { this.needs[k] = Math.max(0, Math.min(100, (this.needs[k] ?? 0) + n)); bus.emit('needs_changed'); }
  flag(k) { return !!this.flags[k]; }
  mark(k) { this.flags[k] = true; }
  /** Advance the clock by real seconds; emits day_changed when midnight passes. */
  tick(dt) {
    const gh = dt * 24 / CFG.time.realSecondsPerGameDay;
    this.hour += gh;
    this.needs.hunger = Math.max(0, this.needs.hunger - 5 * gh);
    while (this.hour >= 24) { this.hour -= 24; this.nextDay(); }
  }
  nextDay() { this.day++; this.flags = Object.fromEntries(Object.entries(this.flags).filter(([k]) => !/_d$/.test(k))); bus.emit('day_changed', this.day); }
  clockText() { const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60); return `Day ${this.day} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
  save(extra = {}) {
    try { this.storage?.setItem(KEY, JSON.stringify({ coin: this.coin, items: this.items, needs: this.needs, day: this.day, hour: this.hour, player: this.player, farm: this.farm, flags: this.flags, furniture: this.furniture, ...extra })); } catch (_) { /* private mode */ }
  }
  load() {
    try {
      const raw = this.storage?.getItem(KEY); if (!raw) return null;
      const d = JSON.parse(raw);
      Object.assign(this, { coin: d.coin, items: d.items || {}, needs: d.needs || this.needs, day: d.day || 1, hour: d.hour ?? 8, player: d.player || this.player, farm: d.farm || {}, flags: d.flags || {}, furniture: d.furniture || {} });
      return d;
    } catch (_) { return null; }
  }
  static clearSave(storage = globalThis.localStorage) { try { storage?.removeItem(KEY); } catch (_) { /* ignore */ } }
}
export const fmt = (n) => `${Math.round(n).toLocaleString('en-US')} AC`;
