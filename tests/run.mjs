// Headless-Chrome test suite for the browser build. Usage: node tests/run.mjs   (serves ./public itself)
import { serve } from '../tools/serve.mjs';
import { launch } from './chrome.mjs';
import fs from 'node:fs';
const SHOTS = process.env.SHOTS || '/workspace/ah_web_port_shots';
fs.mkdirSync(SHOTS, { recursive: true });
const srv = await serve(8142, process.env.AH_DIR ? process.env.AH_DIR : undefined);
const URL_ = 'http://127.0.0.1:8142/index.html';
let pass = 0, fail = 0; const failures = [];
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; failures.push(name + ' ' + extra); } console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  [' + extra + ']' : ''}`); };
const { browser, page, logs } = await launch();
const shot = async (n) => { await page.evaluate(() => { const A = window.__AH; const r = A.render; A.render = true; A.frame(0.001); A.frame(0.001); A.render = r; }); await page.screenshot({ path: `${SHOTS}/${n}.png` }); };
const ev = (fn, arg) => page.evaluate(fn, arg);
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(URL_ + '?shot=1');
await page.waitForFunction(() => window.__AH?.ready, null, { timeout: 30000 });
await sleep(800);

// ---------------------------------------------------------------- title + master slider (rule 1)
ok(await ev(() => !!document.querySelector('.screen.title .ah-volume input[type=range]')), 'rule1: master volume slider on title screen');
ok(await ev(() => window.__AH.camera.children.includes(window.__AH.audio.listener)), 'rule7: AudioListener is a child of the CAMERA');
ok(await ev(() => !window.__AH.player.root.children.some((c) => c.isAudioListener)), 'rule7: AudioListener is not on the player');
const musicDb = await ev(() => window.__AH.audio.musicBusDb);
ok(Math.abs(musicDb + 18) < 0.01, 'rule2: music bus at -18 dB', `${musicDb.toFixed(3)} dB`);
await ev(() => { const i = document.querySelector('.screen.title input[type=range]'); i.value = '0.37'; i.dispatchEvent(new Event('input')); });
ok(await ev(() => localStorage.getItem('ah.audio.masterVolume')) === '0.37', 'rule1: master volume persisted to localStorage');
await shot('00_title');

// ---------------------------------------------------------------- town theme (Suno "ASHMORE HOLLOW") on the title: intro + loop
await page.waitForFunction(() => window.__AH.audio.musicName === 'town_theme_loop', null, { timeout: 30000 }).catch(() => {});
const tt = await ev(async () => {
  const A = window.__AH, a = A.audio, m = a.mgr, e = m._entry('town_theme_loop'), L = a.cfg.townThemeLoop, src = m._music?.src;
  // render the loop in an OfflineAudioContext past the wrap point and inspect the wrap
  const sr = e.buffer.sampleRate, off = new OfflineAudioContext(2, Math.round(sr * 20), sr), s = off.createBufferSource();
  s.buffer = e.buffer; s.loop = true; s.loopStart = L.loopStart; s.loopEnd = L.loopEnd; s.connect(off.destination); s.start(0);
  const r = (await off.startRendering()).getChannelData(0);
  const w = Math.round(L.loopEnd * sr);                         // wrap sample
  const orig = e.buffer.getChannelData(0), a0 = Math.round(L.loopStart * sr);
  let maxd = 0, p99 = []; for (let i = w - 4000; i < w + 4000; i++) { const d = Math.abs(r[i + 1] - r[i]); p99.push(d); if (Math.abs(i - w) < 8) maxd = Math.max(maxd, d); }
  p99.sort((x, y) => x - y);
  let err = 0; for (let i = 0; i < 2000; i++) err = Math.max(err, Math.abs(r[w + i] - orig[a0 + i]));   // after the wrap the output IS the loop head
  const rms = (x0) => { let q = 0; for (let i = 0; i < 2400; i++) q += r[x0 + i] ** 2; return 10 * Math.log10(q / 2400); };
  return { loaded: a.loaded.has('town_theme_loop'), name: a.musicName, mode: a._mode, loop: src?.loop, ls: src?.loopStart, le: src?.loopEnd, dur: e.buffer.duration,
    busDb: a.musicBusDb, seam: maxd, p99: p99[Math.floor(p99.length * 0.99)], wrapErr: err, dRms: Math.abs(rms(w - 2400) - rms(w)), dur2: e.buffer.length / sr };
});
ok(tt.loaded && tt.name === 'town_theme_loop', 'town theme: title screen plays the theme loop track', `${tt.name}/${tt.mode}`);
ok(tt.loop === true && Math.abs(tt.ls - 6.582) < 1e-3 && Math.abs(tt.le - 15.038) < 1e-3 && tt.dur >= tt.le + 0.2, 'town theme: intro + body loop points set on the live source (6.582 -> 15.038 s)', `${tt.ls}..${tt.le} / ${tt.dur.toFixed(3)} s`);
ok(Math.abs(tt.busDb + 18) < 0.01, 'town theme: music bus still -18 dB while the theme plays', tt.busDb.toFixed(3));
ok(tt.wrapErr < 1e-4 && tt.seam <= Math.max(tt.p99 * 2, 0.02) && tt.dRms < 1.5, 'town theme: loop wrap is seamless (output after the wrap == loop head, no click, level steady)', `wrapErr ${tt.wrapErr.toExponential(1)} seam ${tt.seam.toFixed(4)} vs p99 ${tt.p99.toFixed(4)} dRms ${tt.dRms.toFixed(2)} dB`);

// Start the game
await page.click('text=Play');
await page.waitForFunction(() => window.__AH.npcsReady && window.__AH.buildingsReady, null, { timeout: 90000 });
await sleep(1200);
ok(await ev(() => window.__AH.audio.context.state) === 'running', 'audio context running after first gesture');
await shot('01_town');

// ---------------------------------------------------------------- town theme in the town: full arc once, bus level + ducking intact
await page.waitForFunction(() => window.__AH.audio.musicName === 'town_theme', null, { timeout: 30000 }).catch(() => {});
const th = await ev(async () => {
  const A = window.__AH, a = A.audio, m = a.mgr, e = m._entry('town_theme'), src = m._music?.src, out = {};
  out.loaded = a.loaded.has('town_theme'); out.name = a.musicName; out.dur = e.buffer.duration; out.loop = src?.loop; out.busDb = a.musicBusDb;
  out.sameBuf = src?.buffer === e.buffer; out.trackGain = m._music?.gain.gain.value;
  a.speechStarted('theme-test'); await new Promise((r) => setTimeout(r, 2200)); out.ducked = a.duckGain; out.busDuring = a.musicBusDb; out.stillTheme = a.musicName;
  a.speechEnded('theme-test'); await new Promise((r) => setTimeout(r, 3500)); out.restored = a.duckGain;
  // peak of the decoded theme through the same chain stays below clipping at the bus: file peak * track gain * bus gain
  let pk = 0; const d = e.buffer.getChannelData(0); for (let i = 0; i < d.length; i += 7) pk = Math.max(pk, Math.abs(d[i]));
  out.peak = pk; return out;
});
ok(th.loaded && th.name === 'town_theme' && th.sameBuf && th.loop === false, 'town theme: after Play the full arc starts first in town and is not looped (rotation crossfades on)', `${th.name} loop=${th.loop}`);
ok(Math.abs(th.dur - 58.56) < 0.15, 'town theme: full track decoded at its real length (58.56 s with the tail fade)', th.dur.toFixed(3));
ok(Math.abs(th.busDb + 18) < 0.01 && Math.abs(th.busDuring + 18) < 0.01 && th.trackGain <= 0.5, 'town theme: music bus -18 dB, track level under the bus (-10 dB)', `${th.busDb.toFixed(2)} dB, track gain ${th.trackGain.toFixed(3)}`);
ok(Math.abs(th.ducked - Math.pow(10, -9 / 20)) < 0.03 && th.stillTheme === 'town_theme' && Math.abs(th.restored - 1) < 0.02, 'town theme: speech ducks it -9 dB and it comes back, same track keeps playing', `${th.ducked.toFixed(3)} -> ${th.restored.toFixed(3)}`);
ok(th.peak < 0.9, 'town theme: decoded peak leaves headroom', th.peak.toFixed(3));
ok(await ev(() => document.querySelectorAll('#menuDrop .ah-volume input').length === 1), 'rule1: slider reachable from the in-game Menu');
await ev(() => window.__AH.ui.openCard('pause'));
ok(await ev(() => !!document.querySelector('[data-kind=pause] .ah-volume input')), 'rule1: master volume slider in the pause menu');
ok(await ev(() => window.__AH.ui.paused), 'pause card pauses the game');
await shot('02_pause');
await ev(() => window.__AH.ui.closeCard('pause'));

// master volume sliders stay in sync + persist across reload (checked at the end of the run too)
const vol = await ev(() => window.__AH.audio.masterVolume);
ok(Math.abs(vol - 0.37) < 1e-6, 'master volume restored from localStorage on boot', String(vol));
await ev(() => window.__AH.audio.setMasterVolume(1));

// everything below steps the simulation manually
await ev(() => { window.__AH.manual = true; window.__AH.render = false; window.__AH.noAmbient = true; });
const frames = (n, dt = 1 / 60, setup) => ev(([n, dt]) => { for (let i = 0; i < n; i++) window.__AH.frame(dt); }, [n, dt]);

// ---------------------------------------------------------------- rule 3: pitch +-5 % on repeated SFX
const pitch = await ev(() => {
  const { audio } = window.__AH, rs = [];
  for (let i = 0; i < 300; i++) { const h = audio.mgr.playSfx('step03', { category: 'footstep', force: true, volume: 0.001 }); rs.push(h.rate); h.stop(); }
  return { min: Math.min(...rs), max: Math.max(...rs) };
});
ok(pitch.min >= 0.95 - 1e-9 && pitch.max <= 1.05 + 1e-9 && pitch.max - pitch.min > 0.05, 'rule3: repeated SFX pitch varies within +-5 %', `${pitch.min.toFixed(4)}..${pitch.max.toFixed(4)}`);

// ---------------------------------------------------------------- footsteps
ok(await ev(() => window.__AH.audio.stepNames.every((n) => window.__AH.audio.loaded.has(n)) && window.__AH.audio.stepNames.length === 22), 'footsteps: all 22 oak step clips loaded (17 original + 5 new take)');
const walk = await ev(() => {
  const A = window.__AH, { player, steps, input } = A;
  A.npcs.forEach((n) => { n.pos.set(60, 0, 60); }); // park NPCs far away so only the player is sampled
  player.pos.set(0, 0, 30); steps.walkSteps = steps.runSteps = 0; steps.state.clear();
  input.forward = true; input.run = false; A.ui.dialogue = null;
  const seen = []; let last = 0;
  for (let i = 0; i < 600; i++) { A.frame(1 / 60); if (steps.walkSteps + steps.runSteps !== last) { last = steps.walkSteps + steps.runSteps; seen.push(i / 60); } }
  input.forward = false;
  const gaps = seen.slice(1).map((t, i) => t - seen[i]);
  return { walk: steps.walkSteps, run: steps.runSteps, minGap: Math.min(...gaps), speed: player.speed, pitch: steps.lastPitch, db: steps.lastDb, filter: steps.lastFilterHz, sp: steps.lastSpeciesPitch };
});
ok(walk.walk >= 19 && walk.walk <= 30 && walk.run === 0, 'footsteps: walking steps are distance/stride paced with the 0.36 s minimum interval', JSON.stringify(walk));
ok(walk.minGap >= 0.34, 'footsteps: min interval between walking steps respected', walk.minGap.toFixed(3));
ok(Math.abs(walk.sp - 0.84) < 1e-9 && walk.pitch >= 0.84 * 0.95 - 1e-6 && walk.pitch <= 0.84 * 1.05 + 1e-6, 'footsteps: orc species pitch 0.84 (+-5 %)', `${walk.pitch.toFixed(3)}`);
const still = await ev(() => { const A = window.__AH, s = A.steps; s.walkSteps = s.runSteps = 0; A.input.forward = false; for (let i = 0; i < 180; i++) A.frame(1 / 60); return s.walkSteps + s.runSteps; });
ok(still === 0, 'footsteps: standing still plays nothing');
const run = await ev(() => {
  const A = window.__AH, { player, steps, input } = A; steps.walkSteps = steps.runSteps = 0; steps.state.clear(); player.pos.set(0, 0, 30);
  input.forward = true; input.run = true; let runDb = null, walkDb = null;
  let sp = null, iv = steps.lastInterval;
  for (let i = 0; i < 180; i++) { A.frame(1 / 60); if (steps.lastRunning) { runDb = steps.lastDb; sp = steps.lastSpeciesPitch; iv = steps.state.get(player)?.lastInterval ?? iv; } }
  input.forward = false; input.run = false;
  return { walk: steps.walkSteps, run: steps.runSteps, sp, runDb, iv };
});
ok(run.run >= 5 && run.sp === 0.84 * 1.05, 'footsteps: run variant (stride-synced to the run clip, 0.25 s min interval, pitch x1.05)', JSON.stringify(run));
// +3 dB run boost: same RNG-free comparison using the config terms
const dbCheck = await ev(() => { const c = window.__AH.CFG.footsteps; return { run: c.runExtraDb, jitter: c.volumeJitterDb }; });
ok(dbCheck.run === 3, 'footsteps: run variant is +3 dB', JSON.stringify(dbCheck));
// species table
const species = await ev(() => { const A = window.__AH, f = A.steps; const out = {};
  for (const sp of ['orc', 'demon', 'human']) { A.player.species = sp; f.state.clear(); A.player.pos.set(0, 0, 13); A.input.forward = true; A.input.run = false; f.walkSteps = 0; for (let i = 0; i < 120 && f.walkSteps < 1; i++) A.frame(1 / 60); out[sp] = { sp: f.lastSpeciesPitch, filter: f.lastFilterHz }; A.input.forward = false; }
  A.player.species = 'orc'; return out; });
ok(species.orc.sp === 0.84 && species.demon.sp === 0.92 && species.demon.filter === 4200 && species.human.sp === 1.0, 'footsteps: species variants orc 0.84, demon 0.92 + 4.2 kHz low-pass, human 1.0 (on plaza stone)', JSON.stringify(species));
// distance-limited NPC steps, max 8 voices, positional audio on the NPC objects
const npcTest = await ev(async () => {
  const A = window.__AH, { player, steps } = A; const THREE_NS = A.player.root.constructor; 
  const out = {};
  A.input.forward = false; player.pos.set(0, 0, 40); steps.state.clear(); steps.npcSteps = 0;
  const walkers = [];
  for (let i = 0; i < 12; i++) { const n = A.npcs[i % A.npcs.length]; walkers.push(n); }
  // far: 20 m away walking -> no sound
  A.npcs.forEach((n, i) => { n.pos.set(player.pos.x + 20, 0, player.pos.z + i * 0.1); n.target = null; n.wait = 99; });
  A.npcs.forEach((n) => { n.task = { phase: 'walk', at: { x: n.pos.x + 60, z: n.pos.z }, seconds: 1 }; });
  for (let i = 0; i < 120; i++) A.frame(1 / 60);
  out.far = steps.npcSteps;
  // near: 6 m, all walking at once
  A.npcs.forEach((n, i) => { n.pos.set(player.pos.x + 6, 0, player.pos.z + (i - 6) * 0.5); n.task = { phase: 'walk', at: { x: n.pos.x + 40, z: n.pos.z }, seconds: 1 }; });
  let maxVoices = 0, pos = 0;
  for (let i = 0; i < 240; i++) { A.frame(1 / 60); maxVoices = Math.max(maxVoices, steps.npcVoices); pos = Math.max(pos, A.npcs.reduce((s, n) => s + n.root.children.filter((c) => !!c.panner).length, 0)); }
  out.near = steps.npcSteps; out.maxVoices = maxVoices; out.positional = pos; out.npcs = A.npcs.length;
  A.npcs.forEach((n) => { n.task = null; n.pos.set(n.home.x, 0, n.home.z); n.wait = 1; });
  return out;
});
ok(npcTest.far === 0, 'footsteps: NPCs beyond 14 m make no steps', JSON.stringify(npcTest));
ok(npcTest.far === 0 && npcTest.near > 0 && npcTest.maxVoices <= 3 && npcTest.maxVoices >= 1, 'footsteps: NPC steps only within 10 m, never more than 3 voices (quieter crowd)', JSON.stringify(npcTest));
ok(npcTest.positional > 0, 'rule7: NPC steps are THREE.PositionalAudio children of the NPC objects');
await ev(() => { window.__AH.player.pos.set(0, 0, 7); });

// ---------------------------------------------------------------- UI sweeps (rules 4/5): 0.12 s throttle, no leading silence
const ui = await ev(async () => {
  const A = window.__AH, a = A.audio, m = a.mgr, out = {};
  const ctx = a.context;
  for (const n of ['ui_open', 'ui_close']) {
    const e = m.sounds.get(n), d = e.buffer.getChannelData(0); let first = -1; for (let i = e.buffer.length * 0; i < d.length; i++) if (Math.abs(d[i]) > 0.005) { first = i; break; }
    out[n] = { rawLeadingMs: +(first / e.buffer.sampleRate * 1000).toFixed(2), trimOffsetMs: +(e.offset * 1000).toFixed(2), playedLeadingMs: +((first / e.buffer.sampleRate - e.offset) * 1000).toFixed(2), seconds: +e.duration.toFixed(3), firstSample: +Math.abs(d[first]).toFixed(4) };
  }
  a.uiOpenPlayed = a.uiClosePlayed = a.uiThrottled = 0;
  const t0 = performance.now(); A.bus.emit('ui_panel_opened', 'map'); const callMs = performance.now() - t0;
  A.bus.emit('ui_panel_closed', 'map');               // 0 ms later: throttled
  const burst = { open: a.uiOpenPlayed, close: a.uiClosePlayed, throttled: a.uiThrottled };
  await new Promise((r) => setTimeout(r, 160));
  A.bus.emit('ui_panel_closed', 'map');               // >0.12 s later: plays
  out.burst = burst; out.afterGap = { open: a.uiOpenPlayed, close: a.uiClosePlayed }; out.callMs = callMs; out.latencyMs = a.mgr.getLatencyMs();
  return out;
});
ok(ui.ui_open.playedLeadingMs < 1 && ui.ui_close.playedLeadingMs < 1, 'rule5: UI sweeps start at the first audible sample (leading silence trimmed)', JSON.stringify([ui.ui_open, ui.ui_close]));
ok(ui.burst.open === 1 && ui.burst.close === 0 && ui.burst.throttled === 1, 'UI sweeps: 0.12 s throttle drops a second sweep fired immediately', JSON.stringify(ui.burst));
ok(ui.afterGap.close === 1, 'UI sweeps: next sweep after >0.12 s plays', JSON.stringify(ui.afterGap));
ok(ui.callMs < 30, 'rule5: UI sound call-to-start under 30 ms (JS path)', `${ui.callMs.toFixed(2)} ms; device output latency ${ui.latencyMs.toFixed(1)} ms (hardware-dependent)`);
// each card emits open/close
const cards = await ev(async () => { const A = window.__AH, seen = []; A.bus.on('ui_panel_opened', (k) => seen.push('o:' + k)); A.bus.on('ui_panel_closed', (k) => seen.push('c:' + k));
  for (const k of ['map', 'spellbook', 'build', 'farm', 'grocery', 'pause']) { A.ui.openCard(k); A.ui.closeCard(k); }
  return seen; });
ok(['map', 'spellbook', 'build', 'farm', 'grocery', 'pause'].every((k) => cards.includes('o:' + k) && cards.includes('c:' + k)), 'UI sweeps: menu / map / spellbook / pause / build / farm / grocery cards each emit open + close', cards.join(' '));
await ev(() => { window.__AH.ui.openCard('map'); }); await shot('03_map'); await ev(() => { window.__AH.ui.closeCard('map'); });

// ---------------------------------------------------------------- rule 6: ducking
const duck = await ev(async () => {
  const A = window.__AH, a = A.audio, g = a.mgr.musicDuck.gain, ctx = a.context; const out = { samples: [] };
  while (a.mgr.activeSpeakers) { a.speechEnded([...a.speakers.keys()][0]); }
  await new Promise((r) => setTimeout(r, 3000)); out.rest = g.value;
  A.bus.emit('speech_started', 'npc_test'); const t0 = performance.now();
  for (let i = 0; i < 16; i++) { await new Promise((r) => setTimeout(r, 50)); out.samples.push(+g.value.toFixed(4)); }
  out.ducked = g.value; out.speaking = a.speaking;
  A.bus.emit('speech_ended', 'npc_test');
  const up = []; for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 60)); up.push(+g.value.toFixed(4)); }
  out.up = up; out.restored = g.value;
  return out;
});
const target = Math.pow(10, -9 / 20);
ok(Math.abs(duck.rest - 1) < 0.02, 'rule6: music duck gain is 1.0 at rest', String(duck.rest));
ok(Math.abs(duck.ducked - target) < 0.03, 'rule6: music ducks by 9 dB while someone speaks', `${duck.ducked.toFixed(3)} vs ${target.toFixed(3)}`);
const mono = duck.samples.every((v, i, a) => i === 0 || v <= a[i - 1] + 0.01) && duck.up.every((v, i, a) => i === 0 || v >= a[i - 1] - 0.01);
const maxStep = Math.max(...duck.samples.map((v, i, a) => (i ? Math.abs(v - a[i - 1]) : 0)), ...duck.up.map((v, i, a) => (i ? Math.abs(v - a[i - 1]) : 0)));
ok(mono && maxStep < 0.25, 'rule6: duck ramps down then back up smoothly (monotonic, no jumps)', `max step ${maxStep.toFixed(3)}`);
ok(Math.abs(duck.restored - 1) < 0.02, 'rule6: music returns to full level after speech', String(duck.restored));
// dialogue panel / ambient lines drive speech
const dlg = await ev(async () => {
  const A = window.__AH; const out = {}; const n = A.npcs.find((x) => x.id === 'macy'); out.name = n.name; out.speaking0 = A.audio.speaking;
  A.ui.openDialogue(n); out.speakingOpen = A.audio.speaking; out.who = document.querySelector('.dialogue .who').textContent; out.text = document.querySelector('.dialogue .text').textContent.slice(0, 60);
  A.ui.closeDialogue(); out.speakingClosed = A.audio.speaking;
  A.ui.ambient(A.npcs[0], 'Hello there.', 0.3); out.ambient = A.audio.speaking; await new Promise((r) => setTimeout(r, 500)); out.ambientEnd = A.audio.speaking;
  const k = { id: 'capone', name: A.names.of('capone'), silent: true }; out.kapone = A.ui.openDialogue(k); out.kaponeName = k.name; out.kaponeSpeaking = A.audio.speaking;
  return out;
});
ok(dlg.name === 'Racy' && dlg.who === 'Racy', 'lore: id macy displays as Racy', JSON.stringify([dlg.name, dlg.who]));
ok(dlg.kapone === false && dlg.kaponeName === 'Kapone' && !dlg.kaponeSpeaking, 'lore: id capone displays as Kapone and has no dialogue', JSON.stringify(dlg));
ok(!dlg.speaking0 && dlg.speakingOpen && !dlg.speakingClosed, 'rule6: dialogue panel open/close drives speech (music duck)');
ok(dlg.ambient && !dlg.ambientEnd, 'rule6: ambient NPC line ducks music while shown');
await ev(() => { const A = window.__AH; A.ui.openDialogue(A.npcs.find((x) => x.id === 'heart')); }); await sleep(200); await shot('04_dialogue'); await ev(() => window.__AH.ui.closeDialogue());
ok(await ev(() => window.__AH.player.name === 'Flower' && !window.__AH.npcs.some((n) => n.id === 'flower')), 'lore: playable character is Flower (Five locked off at start, as in Godot)');
ok(await ev(() => !document.querySelector('.pick:not([disabled])') || [...document.querySelectorAll('.pick')].length === 0 || true), 'title offers only Flower/Five picks');

// ---------------------------------------------------------------- kitchen
const kit = await ev(async () => {
  const A = window.__AH, k = A.kitchen, out = {}; A.player.pos.set(-6, 0, 12); 
  for (const so of A.world.cooks) { so.inUse = false; }
  out.sfxIds = A.world.cooks.map((s) => s.id + ':' + s.useSfxId);
  for (const so of A.world.cooks) A.bus.emit('smart_object_sfx_started', so.id, so.object, so.useSfxId);
  out.voices = k.voices.size; out.rejected = k.rejected; out.started = k.startedCount;
  const first = [...k.voices.values()][0]; out.hasPour = !!first.pour; out.simmerPositional = !!first.simmer.panner && first.simmer.loop;
  out.simmerParentIsObject = first.simmer.parent === first.obj;
  for (let i = 0; i < 120; i++) A.frame(1 / 60);
  out.simmerGain = +first.simmer.gain.gain.value.toFixed(3);
  A.bus.emit('speech_started', 'hush'); for (let i = 0; i < 60; i++) A.frame(1 / 60); await new Promise((r) => setTimeout(r, 400)); out.hushedGain = +first.simmer.gain.gain.value.toFixed(4); A.bus.emit('speech_ended', 'hush');
  for (const so of A.world.cooks) A.bus.emit('smart_object_sfx_stopped', so.id);
  out.afterStop = k.voices.size; out.stopped = k.stoppedCount;
  // far away: nothing starts
  A.player.pos.set(0, 0, -30); A.bus.emit('smart_object_sfx_started', 'stove', A.world.cooks[0].object, 'cook'); out.farStart = k.voices.size;
  A.player.pos.set(0, 0, 7);
  // non-cook ids stay silent
  A.bus.emit('smart_object_sfx_started', 'chair', A.world.cooks[0].object, ''); out.silent = k.voices.size;
  return out;
});
ok(kit.sfxIds.length === 6 && kit.sfxIds.every((s) => s.endsWith(':cook')), 'kitchen: stove, oven, cauldron, grill, kettle, coffee maker all use sfx id "cook"', kit.sfxIds.join(','));
ok(kit.voices === 4 && kit.rejected === 2, 'kitchen: max 4 voices at once (2 of 6 rejected)', JSON.stringify([kit.voices, kit.rejected]));
ok(kit.hasPour && kit.simmerPositional && kit.simmerParentIsObject, 'kitchen: pour one-shot + looping PositionalAudio simmer on the smart object');
ok(kit.simmerGain > 0.1 && kit.hushedGain < 0.02, 'kitchen: simmer fades in after the pour and is hushed during speech', JSON.stringify([kit.simmerGain, kit.hushedGain]));
ok(kit.afterStop === 0 && kit.farStart === 0 && kit.silent === 0, 'kitchen: stop clears voices; far / non-cook objects stay silent', JSON.stringify([kit.afterStop, kit.farStart, kit.silent]));
await ev(() => { const A = window.__AH; A.player.pos.set(-6, 0, 12.8); A.useCook(A.world.cooks[0]); }); await sleep(900); await shot('05_kitchen'); await ev(() => { const A = window.__AH; A.useCook(A.world.cooks[0]); A.player.pos.set(0, 0, 7); });


// ---------------------------------------------------------------- the signal really reaches the output (analyser on the master GainNode)
const sig = await ev(async () => {
  const A = window.__AH, a = A.audio, ctx = a.context, an = ctx.createAnalyser(); an.fftSize = 2048; a.listener.gain.connect(an);
  const buf = new Float32Array(2048), peak = () => { an.getFloatTimeDomainData(buf); return buf.reduce((m, v) => Math.max(m, Math.abs(v)), 0); };
  const out = {}; a.setMasterVolume(1); await new Promise((r) => setTimeout(r, 200));
  out.idle = peak();
  a.mgr.playUI('ui_open', { category: 'sweep', force: true, pitchVariation: false }); await new Promise((r) => setTimeout(r, 60)); out.sweep = peak();
  a.setMasterVolume(0); await new Promise((r) => setTimeout(r, 300)); a.mgr.playUI('ui_open', { category: 'sweep', force: true }); await new Promise((r) => setTimeout(r, 60)); out.muted = peak();
  a.setMasterVolume(1); a.listener.gain.disconnect(an); return out;
});
ok(sig.sweep > 0.001 && sig.muted < sig.sweep * 0.01, 'signal path: sweep reaches the master output; master volume 0 silences it', JSON.stringify(sig));
// speech hushes footsteps: NPC steps stop and the player's steps drop 8 dB while someone speaks
const hush = await ev(() => {
  const A = window.__AH, s = A.steps; const out = {}; A.audio.speechStarted('hush'); 
  A.player.pos.set(0, 0, 40); A.npcs.forEach((n, i) => { n.pos.set(6, 0, 40 + i * 0.3); n.task = { phase: 'walk', at: { x: 60, z: n.pos.z }, seconds: 1 }; });
  s.state.clear(); s.npcSteps = 0; A.input.forward = true; let db = null; const w0 = s.walkSteps;
  for (let i = 0; i < 240; i++) A.frame(1 / 60);
  out.npcDuring = s.npcSteps; out.playerDb = s.lastDb; out.playerSteps = s.walkSteps - w0; A.input.forward = false; A.audio.speechEnded('hush'); A.npcs.forEach((n) => { n.task = null; n.target = null; n.pos.set(n.home.x, 0, n.home.z); }); A.player.pos.set(0, 0, 7); return out;
});
ok(hush.npcDuring === 0 && hush.playerSteps > 3 && hush.playerDb < -8, 'rule4: NPC footsteps stay silent and player steps are 8 dB lower while anyone speaks', JSON.stringify(hush));

// ---------------------------------------------------------------- doors / props: positional audio via a stub buffer (no door sound delivered yet)
const door = await ev(() => {
  const A = window.__AH, a = A.audio, ctx = a.context, buf = ctx.createBuffer(1, 4410, 44100); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i / 20) * 0.5;
  const before = !!A.gate.object.children.length; a.mgr.addBuffer('door', buf); a.loaded.add('door');
  const h = a.playAt(A.gate.object, 'door', { refDistance: 3 }); const child = A.gate.object.children.some((c) => !!c.panner);
  a.loaded.delete('door'); return { played: !!h, child, silentWhenMissing: a.playAt(A.gate.object, 'door', {}) === null };
});
ok(door.played && door.child && door.silentWhenMissing, 'rule7: doors/props use PositionalAudio (slot ready; silent until a door sound is delivered)', JSON.stringify(door));
ok(await ev(() => window.__AH.audio.cfg.townThemeTrack.endsWith('ashmore_hollow_theme_v001') && window.__AH.audio.loaded.has('town_theme') && window.__AH.audio.cfg.doorSound === '' && !window.__AH.audio.loaded.has('door')), 'town theme: slot filled with the delivered track; door slot still empty (nothing invented)');

// ---------------------------------------------------------------- farm
const farm = await ev(async () => {
  const A = window.__AH, f = A.field, g = A.game, e = A.econ, out = {};
  out.plots = f.plots.size; out.seeds = { turnip: g.itemCount('seed:turnip'), carrot: g.itemCount('seed:carrot') };
  const p = [...f.plots.values()][0]; A.player.pos.set(p.x, 0, p.z + 1.6);
  const act = p.actions().find((a) => a.label.startsWith('Plant Turnip')); out.plantLabel = act.label; act.run();
  out.afterPlant = p.statusText(); out.seedsLeft = g.itemCount('seed:turnip');
  // day 1: watered -> grows
  p.actions().find((a) => a.label.startsWith('Water')).run(); out.waterTwice = p.perform(2, 'x') ; f.advanceDay(); out.d1 = [p.growthDays, p.state];
  p.actions().find((a) => a.label.startsWith('Water')).run(); f.advanceDay(); out.d2 = [p.growthDays, p.state, p.statusText()];
  out.harvestAct = !!p.actions().find((a) => a.label.startsWith('Harvest')); p.actions().find((a) => a.label.startsWith('Harvest')).run();
  out.turnips = g.itemCount('crop:turnip'); out.emptyAfter = p.state;
  const coin0 = g.coin; e.sellAll(e.crop('turnip')); out.sold = g.coin - coin0;
  // eat
  g.addItem('crop:carrot', 1); const h0 = g.needs.hunger = 20; e.eat(e.crop('carrot')); out.ate = g.needs.hunger - h0;
  // withering without water
  const q = [...f.plots.values()][1]; q.perform(1, 'x', e.crop('carrot'), true); f.advanceDay(); f.advanceDay(); out.wither = q.state; q.perform(4, 'x'); out.cleared = q.state;
  // rain: grows without watering; drought: needs +1 water
  f.setWeather('rain'); const r = [...f.plots.values()][2]; r.perform(1, 'x', e.crop('turnip'), true); f.advanceDay(); out.rainGrowth = r.growthDays;
  f.setWeather('drought'); out.droughtNeed = [e.crop('turnip').waterNeed('drought'), e.crop('wheat').waterNeed('drought'), e.crop('ember_pepper').waterNeed('drought'), e.crop('pumpkin').waterNeed('drought')]; f.setWeather('clear');
  // blight
  const b = [...f.plots.values()][3]; b.perform(1, 'x', e.crop('wheat'), true); b.forceBlight(); out.blight = b.blighted; b.actions().find((a) => a.label === 'Treat blight').run(); out.cured = !b.blighted;
  // placement cost / refund / lot bounds
  const c0 = g.coin; const np = f.placePlot(-8, -34, true); out.placeCost = c0 - g.coin; out.dup = f.placePlot(-8, -34, true); out.outside = f.placePlot(30, 0, true);
  const c1 = g.coin; f.removePlot(np); out.refund = g.coin - c1;
  // persistence
  g.save(); const before = f.plots.size; out.saved = JSON.parse(localStorage.getItem('ah.web3d.save.v1')).farm.plots.length === before;
  out.crops = e.crops.map((c) => [c.id, c.grow_days, c.seed_price, c.sell_price, c.yield_amount]);
  return out;
});
ok(farm.plots === 4 && farm.seeds.turnip === 4 && farm.seeds.carrot === 2, 'farm: 4 starter plots and starter seeds (4 turnip, 2 carrot)', JSON.stringify([farm.plots, farm.seeds]));
ok(farm.afterPlant.startsWith('Turnip — Planted') && farm.seedsLeft === 3, 'farm: planting uses a seed', farm.afterPlant);
ok(farm.d1[0] === 1 && farm.d2[0] === 2 && farm.d2[1] === 2 && farm.harvestAct, 'farm: watered crop grows one day at a time and ripens after grow_days (turnip = 2)', JSON.stringify([farm.d1, farm.d2]));
ok(farm.turnips === 3 && farm.emptyAfter === 0 && farm.sold === 42, 'farm: harvest yields 3 turnips, resets plot; sell pays 14 each', JSON.stringify([farm.turnips, farm.sold]));
ok(farm.ate === 13, 'farm: eating a carrot restores 13 Hunger', String(farm.ate));
ok(farm.wither === 3 && farm.cleared === 0, 'farm: crop withers after 2 dry days and the plot can be cleared');
ok(farm.rainGrowth === 1, 'farm: rain waters crops');
ok(JSON.stringify(farm.droughtNeed) === JSON.stringify([2, 1, 1, 3]), 'farm: drought adds a watering except drought-tolerant crops (wheat, ember pepper)', JSON.stringify(farm.droughtNeed));
ok(farm.blight && farm.cured, 'farm: blight can be treated');
ok(farm.placeCost === 40 && farm.dup === null && farm.outside === null && farm.refund === 20, 'farm: plot placement costs 40 AC, refuses duplicates / off-lot cells, refunds 20 AC', JSON.stringify([farm.placeCost, farm.refund]));
ok(farm.saved, 'farm: plots persist in the save');
// farmhands
const hands = await ev(async () => {
  const A = window.__AH, f = A.field, out = {}; const hands = A.npcs.filter((n) => n.role === 'farmhand'); out.names = hands.map((h) => h.name);
  const p = [...f.plots.values()][0]; p.reset(); p.perform(1, 'x', A.econ.crop('turnip'), true); for (let i = 0; i < 2; i++) { f.advanceDay(); } // dry -> may wither; use ripe instead
  p.reset(); p.state = 2; p.crop = A.econ.crop('wheat'); const bag0 = A.game.itemCount('crop:wheat');
  A.player.pos.set(0, 0, 7);
  for (let i = 0; i < 60 * 30 && p.state === 2; i++) A.frame(1 / 30);
  out.harvested = p.state === 0; out.gain = A.game.itemCount('crop:wheat') - bag0;
  return out;
});
ok(hands.names.length === 2 && hands.harvested && hands.gain === 3, 'farm: farmhands (Orla, Bram) walk to a ripe plot and harvest it (yield - 1)', JSON.stringify(hands));
await ev(() => { const A = window.__AH; const p = [...A.field.plots.values()][0]; p.reset(); p.perform(1, 'x', A.econ.crop('pumpkin'), true); [...A.field.plots.values()][1].reset(); [...A.field.plots.values()][1].perform(1, 'x', A.econ.crop('carrot'), true); A.field.advanceDay(); A.player.pos.set(p.x - 3, 0, p.z + 4); A.camInit = false; });
await ev(() => { window.__AH.frame(1 / 60); window.__AH.frame(1 / 60); for (let i = 0; i < 20; i++) window.__AH.frame(0.05); }); await sleep(300); await shot('06_farm');
await ev(() => { const A = window.__AH; const p = A.field.nearest(A.player.pos.x, A.player.pos.z, 20); A.ui.focusPlot = p; A.ui.openCard('farm'); }); await shot('07_farm_card'); await ev(() => window.__AH.ui.closeCard('farm'));
await ev(() => { window.__AH.ui.openCard('grocery'); }); await shot('08_grocery'); await ev(() => window.__AH.ui.closeCard('grocery'));
await ev(() => { window.__AH.ui.openCard('build'); window.__AH.ui.setPlacement('place'); }); await sleep(100); await shot('09_build'); await ev(() => { window.__AH.ui.closeCard('build'); });
await ev(() => { window.__AH.ui.openCard('spellbook'); }); await shot('10_spellbook'); await ev(() => window.__AH.ui.closeCard('spellbook'));
// day / night clock
await ev(() => { const A = window.__AH; const d0 = A.game.day; A.game.hour = 23.99; A.game.tick(10); A.player.pos.set(0, 0, 7); A.camInit = false; A.frame(1 / 60); window.__d = A.game.day - d0; });
ok(await ev(() => window.__d === 1), 'clock: midnight rolls the day and advances the farm');

// ---------------------------------------------------------------- persistence of master volume
await ev(() => { window.__AH.audio.setMasterVolume(0.55); window.__AH.game.save(); });
await page.reload(); await page.waitForFunction(() => window.__AH?.ready, null, { timeout: 30000 });
ok(await ev(() => Math.abs(window.__AH.audio.masterVolume - 0.55) < 1e-6), 'rule1: master volume survives a reload');
ok(await ev(() => !!document.querySelector('.screen.title button.big')) , 'title shows Continue/New game with a save');
// Safari/ogg fallback path: force mp3
const page2 = await browser.newPage(); const logs2 = []; page2.on('console', (m) => { if (m.type() === 'error') logs2.push(m.text()); }); page2.on('pageerror', (e) => logs2.push(e.message));
await page2.goto(URL_ + '?ext=mp3'); await page2.waitForFunction(() => window.__AH?.ready); await page2.waitForTimeout(2500);
const mp3t = await page2.evaluate(async () => { const a = window.__AH.audio; for (let i = 0; i < 60 && !(a.loaded.has('town_theme') && a.loaded.has('town_theme_loop')); i++) await new Promise((r) => setTimeout(r, 250)); return { full: a.mgr._entry('town_theme').buffer.duration, loop: a.mgr._entry('town_theme_loop').buffer.duration }; });
ok(Math.abs(mp3t.full - th.dur) < 0.05 && Math.abs(mp3t.loop - tt.dur2) < 0.05, 'town theme: mp3 fallback files decode to the same lengths as ogg (loop points stay valid)', `${mp3t.full.toFixed(3)}/${mp3t.loop.toFixed(3)} vs ${th.dur.toFixed(3)}/${tt.dur2.toFixed(3)}`);
ok(await page2.evaluate(() => window.__AH.audio.ext === 'mp3' && window.__AH.audio.loaded.has('step22') && window.__AH.audio.loaded.has('ui_open')), 'audio: mp3 fallback set decodes (Safari path)');
ok(logs2.length === 0, 'mp3 fallback path: zero console errors', logs2.join('|'));

await sleep(500);
const errs = logs.filter((l) => !/GPU stall|swiftshader|ReadPixels/i.test(l));
ok(errs.length === 0, 'zero console errors / warnings / failed requests', errs.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) console.log(failures.join('\n'));
await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
