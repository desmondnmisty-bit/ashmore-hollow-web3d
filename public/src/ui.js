/** DOM UI: title, HUD, menu dropdown, cards (map / spellbook / build / farm / grocery / pause), dialogue panel. */
import { bus } from './signals.js';
import { fmt } from './state.js';
import { Job, State } from './farm.js';

const $ = (sel, root = document) => root.querySelector(sel);
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
function btn(label, fn, cls = '') { const b = el('button', 'btn ' + cls); b.textContent = label; b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(ev); }); return b; }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(ctx) {
    Object.assign(this, ctx);   // game, audio, names, econ, field, dialogue, startEnabled
    this.root = $('#ui'); this.openKind = null; this.cards = {}; this.dialogue = null; this.mana = 30; this.maxMana = 30;
    this.buildHud(); this.buildCards(); this.buildDialogue();
    bus.on('toast', (m) => this.toast(m));
    bus.on('pack_changed', () => { this.refreshHud(); if (this.openKind === 'farm' || this.openKind === 'grocery') this.refreshOpen(); });
    bus.on('needs_changed', () => this.refreshHud());
    bus.on('farm_plot_inspected', (p) => { this.focusPlot = p; this.refreshCropCard(p); if (this.openKind === 'farm') this.refreshOpen(); });
    bus.on('farm_harvested', (id, n) => { const c = this.econ.crop(id); this.banner('Harvested', `${n} ${c?.display_name ?? id}`); });
    bus.on('farm_planted', (id) => { const c = this.econ.crop(id); this.banner('Planted', c?.display_name ?? id); });
    bus.on('farm_plot_changed', (p) => { if (p === this.focusPlot) this.refreshCropCard(p); });
  }

  // ------------------------------------------------------------------ title
  showTitle(onStart) {
    const t = this.title = el('div', 'screen title');
    const hasSave = !!this.game.storage?.getItem('ah.web3d.save.v1');
    t.innerHTML = `<div class="logo">ASHMORE HOLLOW</div><div class="sub">A cozy monster town — browser edition</div>`;
    const picks = el('div', 'picks');
    const mk = (id, name, enabled) => { const b = btn(name, () => { [...picks.children].forEach((c) => c.classList.remove('sel')); b.classList.add('sel'); this.pick = id; }, 'pick'); if (!enabled) { b.disabled = true; b.title = 'Coming later'; } if (id === 'flower') b.classList.add('sel'); return b; };
    this.pick = 'flower';
    picks.append(mk('flower', 'Flower', true), mk('five', this.startEnabled.five ? 'Five' : 'Five (soon)', this.startEnabled.five));
    const row = el('div', 'row');
    if (hasSave) row.append(btn('Continue', () => this.startFrom(onStart, true), 'big'));
    row.append(btn(hasSave ? 'New game' : 'Play', () => this.startFrom(onStart, false), 'big'));
    const vol = el('div', 'volrow'); this.audio.mountVolumeSlider(vol);
    t.append(picks, row, vol, el('div', 'hint', 'WASD move · Shift run · Q/E turn camera · F interact · M map · K spells · B build · G farm · P pause'));
    this.root.append(t);
  }
  startFrom(onStart, cont) { this.title.remove(); this.title = null; onStart({ continue: cont, pick: this.pick }); }

  // ------------------------------------------------------------------ HUD
  buildHud() {
    const hud = this.hud = el('div', 'hud');
    hud.innerHTML = `<div class="topleft"><div id="clock"></div><div id="coins"></div><div class="bar"><i id="hunger"></i><span>Hunger</span></div></div>
      <div class="topright"><button class="btn" id="menuBtn">Menu ▾</button><div class="dropdown" id="menuDrop" hidden></div></div>
      <div id="prompt" hidden></div><div id="toasts"></div><div id="banner" hidden></div>
      <div class="card crop" id="cropCard" hidden><b id="cropTitle"></b><div id="cropStatus"></div><small id="cropDetail"></small></div>
      <div id="speechBubble" hidden></div>`;
    this.root.append(hud);
    const drop = $('#menuDrop', hud);
    const items = [['Map [M]', () => this.toggleCard('map')], ['Spells [K]', () => this.toggleCard('spellbook')], ['Build [B]', () => this.toggleCard('build')], ['Farm [G]', () => this.toggleCard('farm')], ['Pause [P]', () => this.toggleCard('pause')], ['Mute', () => this.toggleMute()], ['Fullscreen', () => this.toggleFullscreen()]];
    for (const [l, f] of items) drop.append(btn(l, () => { f(); }));
    const vol = el('div', 'volrow'); this.audio.mountVolumeSlider(vol); drop.append(vol);   // slider reachable in-game at all times
    $('#menuBtn', hud).addEventListener('click', () => { drop.hidden = !drop.hidden; });
    this.cropCard = $('#cropCard', hud);
  }
  toggleMute() { this.muted = !this.muted; this.audio.context[this.muted ? 'suspend' : 'resume'](); this.toast(this.muted ? 'Muted' : 'Sound on'); }
  toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
  refreshHud() {
    $('#clock').textContent = this.game.clockText();
    $('#coins').textContent = fmt(this.game.coin);
    $('#hunger').style.width = Math.round(this.game.needs.hunger) + '%';
  }
  toast(msg) {
    const t = el('div', 'toast'); t.textContent = msg; $('#toasts').append(t);
    setTimeout(() => t.remove(), 3200);
    const all = $('#toasts').children; while (all.length > 4) all[0].remove();
  }
  banner(title, sub) { const b = $('#banner'); b.hidden = false; b.innerHTML = `<b>${esc(title)}</b><br>${esc(sub)}`; clearTimeout(this._bt); this._bt = setTimeout(() => { b.hidden = true; }, 2400); }
  setPrompt(text) { const p = $('#prompt'); if (!text) { p.hidden = true; return; } p.hidden = false; p.textContent = text; }
  refreshCropCard(p) {
    if (!p) { this.cropCard.hidden = true; return; }
    const i = p.info(); this.cropCard.hidden = false;
    $('#cropTitle').textContent = i.title; $('#cropStatus').textContent = i.status;
    $('#cropDetail').textContent = i.crop ? `Sells ${fmt(i.sell)} each · Eating restores ${Math.round(i.hunger)} Hunger — ${i.blurb}` : 'Plant seeds from your pack. Buy more at the Grocery Store.';
  }

  // ------------------------------------------------------------------ cards (every open/close emits ui_panel_*; AudioManager throttles 0.12 s)
  buildCards() {
    const mk = (kind, title, build) => { const c = el('div', 'card panel'); c.hidden = true; c.dataset.kind = kind; c.append(el('h3', '', title)); const body = el('div', 'body'); c.append(body); c.append(btn('Close', () => this.closeCard(kind), 'closeBtn')); this.root.append(c); this.cards[kind] = { el: c, body, build }; };
    mk('map', 'Ashmore Hollow', (b) => this.buildMap(b));
    mk('spellbook', 'Spellbook', (b) => this.buildSpells(b));
    mk('build', 'Build', (b) => this.buildBuild(b));
    mk('farm', 'Farm', (b) => this.buildFarm(b));
    mk('grocery', 'Grocery Store', (b) => this.buildGrocery(b));
    mk('pause', 'Paused', (b) => this.buildPause(b));
    this._mk = mk;
  }
  registerCard(kind, title, build) { this._mk(kind, title, build); }
  /** Timed-action progress bar (label + fill); null hides it. */
  setAction(label, f = 0) {
    let b = document.getElementById('actbar');
    if (!b) { b = document.createElement('div'); b.id = 'actbar'; b.style.cssText = 'position:fixed;left:50%;bottom:130px;transform:translateX(-50%);width:min(70vw,320px);background:rgba(24,16,30,.88);border-radius:12px;padding:8px 12px;font-size:14px;z-index:16;pointer-events:none'; b.innerHTML = '<div class="lbl"></div><div class="bar"><i style="width:0"></i></div>'; document.body.append(b); }
    if (!label) { b.hidden = true; return; }
    b.hidden = false; b.querySelector('.lbl').textContent = label; b.querySelector('i').style.width = Math.round(f * 100) + '%';
  }
  get paused() { return this.openKind === 'pause'; }
  get modal() { return !!this.openKind || !!this.dialogue || !!this.title; }
  toggleCard(kind) { if (this.openKind === kind) this.closeCard(kind); else this.openCard(kind); }
  openCard(kind) {
    if (this.dialogue || this.title) return;
    const swapping = !!this.openKind && this.openKind !== kind;
    if (swapping) { this.cards[this.openKind].el.hidden = true; }
    this.openKind = kind; const c = this.cards[kind]; c.el.hidden = false; this.refreshOpen();
    $('#menuDrop').hidden = true;
    if (kind === 'pause' || kind === 'build' || kind === 'grocery' || kind === 'furniture') this.audio.setMusicMode('menu');
    bus.emit('ui_panel_opened', kind);
  }
  closeCard(kind = this.openKind) {
    if (!kind || this.openKind !== kind) return;
    this.cards[kind].el.hidden = true; this.openKind = null;
    this.audio.setMusicMode('calm');
    if (kind === 'build') this.endPlacement?.();
    bus.emit('ui_panel_closed', kind);
  }
  refreshOpen() { const c = this.cards[this.openKind]; if (!c) return; c.body.innerHTML = ''; c.build(c.body); }

  buildMap(b) {
    const cv = el('canvas'); cv.width = 360; cv.height = 360; b.append(cv);
    const g = cv.getContext('2d'), S = 360 / 150, X = (x) => 180 + x * S, Z = (z) => 180 + z * S;
    g.fillStyle = '#6f9a58'; g.fillRect(0, 0, 360, 360);
    g.fillStyle = '#b9ab92'; g.beginPath(); g.arc(X(0), Z(0), 10 * S, 0, 7); g.fill();
    const l = this.field.lot; g.fillStyle = '#8a7a4a'; g.fillRect(X(l.x), Z(l.z), l.w * S, l.h * S);
    g.fillStyle = '#222'; g.font = '11px system-ui'; g.textAlign = 'center';
    g.fillText('Farm lot', X(l.x + l.w / 2), Z(l.z + l.h / 2));
    g.fillText('Fountain', X(0), Z(0) + 3);
    for (const bd of this.world.buildings.values()) { g.fillStyle = '#7a4a3a'; g.fillRect(X(bd.x) - 5, Z(bd.z) - 5, 10, 10); g.fillStyle = '#111'; g.fillText(bd.name, X(bd.x), Z(bd.z) + 17); }
    g.fillStyle = '#7a5a38'; g.fillRect(X(-6) - 20, Z(15) - 6, 40, 12); g.fillStyle = '#111'; g.fillText('Kitchen', X(-6), Z(15) + 18);
    const p = this.player.pos; g.fillStyle = '#e63946'; g.beginPath(); g.arc(X(p.x), Z(p.z), 5, 0, 7); g.fill();
  }
  buildSpells(b) {
    b.append(el('div', 'spell', `<b>Tidy Hearth</b> <small>Hearth · Starter cantrip (Tier 1)</small><p>A Hearth-school day spell: sweeps, warms and mends the home. +Fun and a little Harmony.</p><p>Teacher: Witch mentor · Mana ${this.mana}/${this.maxMana} (10 per cast)</p>`));
    b.append(btn('Cast [X]', () => { this.cast(); this.refreshOpen(); }));
  }
  cast() {
    if (this.mana < 10) { this.toast('Not enough mana.'); return false; }
    this.mana -= 10; this.game.addNeed('fun', 12); this.game.harmony += 1; this.toast('Tidy Hearth: the room feels warmer. +Fun'); return true;
  }
  buildBuild(b) {
    const f = this.field;
    b.append(el('p', '', `Farm plots go on the farm lot. A plot costs ${fmt(this.econ.plotCost)}; selling an empty plot refunds ${fmt(this.econ.plotRefund)}.<br>Plots: ${f.plots.size}/${f.maxPlots}`));
    b.append(btn(this.placeMode === 'place' ? 'Placing… (click the lot, Esc to stop)' : 'Place plots', () => { this.setPlacement('place'); }));
    b.append(btn(this.placeMode === 'remove' ? 'Removing… (click an empty plot)' : 'Sell empty plots', () => { this.setPlacement('remove'); }));
  }
  setPlacement(mode) { this.placeMode = this.placeMode === mode ? null : mode; this.onPlacement?.(this.placeMode); this.refreshOpen(); if (this.placeMode) { this.cards.build.el.classList.add('ghosted'); } else this.cards.build.el.classList.remove('ghosted'); }
  buildFarm(b) {
    const f = this.field, p = this.focusPlot || f.nearest(this.player.pos.x, this.player.pos.z, 6);
    if (p) {
      const i = p.info(); b.append(el('div', 'plotinfo', `<b>${esc(i.title)}</b><br>${esc(i.status)}`));
      for (const a of p.actions()) b.append(btn(a.label, () => { a.run(); this.refreshOpen(); }));
    } else b.append(el('p', '', 'Walk up to a plot to work it.'));
    b.append(el('h4', '', 'Pack'));
    const seeds = this.econ.crops.filter((c) => this.econ.seeds(c) > 0).map((c) => `${c.display_name} ×${this.econ.seeds(c)}`);
    b.append(el('p', '', seeds.length ? `Seeds: ${seeds.join(', ')}` : 'No seeds. Buy some at the Grocery Store.'));
    let any = false;
    for (const c of this.econ.crops) { const n = this.econ.produce(c); if (n > 0) { any = true; b.append(btn(`Eat ${c.display_name} ×${n} (+${Math.round(c.hunger_value)} Hunger)`, () => this.econ.eat(c))); } }
    if (!any) b.append(el('p', '', 'No harvest in your pack yet.'));
    b.append(el('h4', '', `Weather: ${f.weather}`));
    const w = el('div', 'row'); for (const k of ['clear', 'rain', 'drought']) w.append(btn(k, () => { f.setWeather(k); this.refreshOpen(); })); b.append(w);
    b.append(btn('Sleep until morning [Z]', () => { this.sleep?.(); this.refreshOpen(); }));
  }
  buildGrocery(b) {
    b.append(el('p', '', `Coins: ${fmt(this.game.coin)}`));
    for (const c of this.econ.crops) { const n = this.econ.produce(c); if (n > 0) b.append(btn(`Sell ${c.display_name} ×${n} — ${fmt(c.sell_price)} each (all: ${fmt(n * c.sell_price)})`, () => { this.econ.sellAll(c); this.refreshOpen(); })); }
    for (const c of this.econ.crops) b.append(btn(`Seeds: ${c.display_name} — ${fmt(c.seed_price)} (${c.grow_days} days)`, () => { this.econ.buySeed(c); this.refreshOpen(); }));
    if (this.game.coin >= 15) b.append(btn('Buy a snack (15 AC, +15 Hunger)', () => { this.game.addCoin(-15); this.game.addNeed('hunger', 15); this.toast('Enjoy. Crumbs go outside.'); this.refreshOpen(); }));
  }
  buildPause(b) {
    b.append(el('p', '', 'Master volume'));
    const v = el('div', 'volrow'); this.audio.mountVolumeSlider(v); b.append(v);   // slider in the pause menu
    b.append(btn('Save', () => { this.game.save(); this.toast('Saved.'); }));
    b.append(btn('New game (erase save)', () => { if (confirm('Erase your save and start over?')) { import('./state.js').then((m) => { m.GameState.clearSave(); location.reload(); }); } }));
  }

  // ------------------------------------------------------------------ dialogue
  buildDialogue() {
    const d = this.dlgEl = el('div', 'dialogue'); d.hidden = true;
    d.innerHTML = `<div class="who"></div><div class="text"></div><div class="opts"></div>`;
    this.root.append(d);
  }
  fill(s, npc) {
    return this.names.sub(s.replace(/\{\{pname\}\}/g, this.game.player.name).replace(/\{\{village\}\}/g, 'Ashmore Hollow').replace(/\{\{npc\}\}/g, npc.name)
      .replace(/\{\{mood\}\}/g, this.mood()).replace(/\{\{species_name\}\}/g, 'Orc'));
  }
  mood() { const v = Object.values(this.game.needs); const a = v.reduce((x, y) => x + y, 0) / v.length; return a > 70 ? 'cheerful' : a > 45 ? 'steady' : a > 25 ? 'frazzled' : 'miserable'; }
  line(l) { if (l.variants) l = l.variants[Math.floor(Math.random() * l.variants.length)]; return l; }
  openDialogue(npc) {
    if (npc.silent) { this.toast(`${npc.name} says nothing.`); return false; }
    const cue = this.dialogue_data[npc.cue] || this.dialogue_data.townsfolk;
    if (this.modal) return false;
    this.dialogue = { npc, cue }; npc.talking = true;
    bus.emit('speech_started', npc.id);          // NPC speaking: music ducks, foley hushes
    bus.emit('ui_panel_opened', 'dialogue');
    const first = this.line(cue.greeting[0] || { who: npc.name, text: '…' });
    this.showLines([first], npc); this.showOptions();
    this.dlgEl.hidden = false; return true;
  }
  showLines(lines, npc) {
    const n = npc || this.dialogue.npc;
    const who = this.fill(lines[0].who || n.name, n);
    this.dlgEl.querySelector('.who').textContent = who;
    this.dlgEl.querySelector('.text').innerHTML = lines.map((l) => esc(this.fill(this.line(l).text ?? l.text, n))).join('<br>');
  }
  showOptions() {
    const { npc, cue } = this.dialogue, o = this.dlgEl.querySelector('.opts'); o.innerHTML = '';
    for (const opt of cue.options) o.append(btn(this.fill(opt.text, npc), () => this.choose(opt)));
    o.append(btn('Goodbye', () => this.closeDialogue()));
  }
  choose(opt) {
    const { npc } = this.dialogue, e = opt.effects || {}, g = this.game;
    const onceKey = e.once ? `${e.once}${g.day}_d` : null;
    let lines = opt.lines.map((l) => this.line(l));
    if (onceKey && g.flag(onceKey)) { lines = [{ who: npc.name, text: (e.repeat || '').replace(/^[^:]*: /, '') || '…' }]; }
    else {
      if (onceKey) g.mark(onceKey);
      if (e.cheer) g.addNeed('fun', e.cheer); if (e.feed) g.addNeed('hunger', e.feed); if (e.rest) g.addNeed('comfort', e.rest);
      if (e.earn) { g.addCoin(e.earn); g.toast(`+${fmt(e.earn)}`); }
      if (e.harmony) { g.harmony += e.harmony[0]; g.toast(`Harmony +${e.harmony[0]}: ${e.harmony[1]}`); }
    }
    this.showLines(lines, npc);
  }
  closeDialogue() {
    if (!this.dialogue) return;
    const { npc } = this.dialogue; npc.talking = false; this.dialogue = null; this.dlgEl.hidden = true;
    bus.emit('speech_ended', npc.id); bus.emit('ui_panel_closed', 'dialogue');
  }
  /** Ambient NPC line (speech bubble above the head; also ducks the music while it is on screen). */
  ambient(npc, text, seconds = 3.6) {
    const b = $('#speechBubble'); b.hidden = false; b.textContent = `${npc.name}: ${text}`; this.ambientNpc = npc;
    bus.emit('speech_started', npc.id);
    clearTimeout(this._amb); this._amb = setTimeout(() => { b.hidden = true; bus.emit('speech_ended', npc.id); this.ambientNpc = null; }, seconds * 1000);
  }
}
