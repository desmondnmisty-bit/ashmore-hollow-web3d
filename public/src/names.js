/** Privacy rename (Misty 2026-11-18): display names only. ids never change (macy -> "Racy", capone -> "Kapone", ...). */
export class DisplayNames {
  constructor(data) {
    this.byId = data.by_id || {};
    const text = data.text || {};
    this.map = new Map();
    for (const [k, v] of Object.entries(text)) { this.map.set(k, v); if (k.toUpperCase() !== k) this.map.set(k.toUpperCase(), v.toUpperCase()); }
    const keys = [...this.map.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    this.re = keys.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(${keys.join('|')})(?![\\p{L}\\p{N}_])`, 'gu') : null;
  }
  of(id) { return this.byId[id] || id.charAt(0).toUpperCase() + id.slice(1); }
  sub(s) { return this.re ? s.replace(this.re, (m) => this.map.get(m) ?? m) : s; }
}
