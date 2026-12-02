/** Tiny signal bus (mirrors the Godot SignalBus names the audio / farm code listens to). */
export class SignalBus {
  constructor() { this._h = new Map(); }
  on(name, fn) { (this._h.get(name) || this._h.set(name, new Set()).get(name)).add(fn); return () => this._h.get(name)?.delete(fn); }
  emit(name, ...args) { this._h.get(name)?.forEach((fn) => fn(...args)); }
}
export const bus = new SignalBus();
