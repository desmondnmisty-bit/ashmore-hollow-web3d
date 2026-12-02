import * as THREE from 'three';
import { bus } from './signals.js';
import { CFG } from './config.js';
import { GameState, fmt } from './state.js';
import { DisplayNames } from './names.js';
import { World } from './world.js';
import { ModelLibrary, Player, Npc } from './actors.js';
import { FarmEconomy, FarmField, Plot3D, Job, State, mulberry32 } from './farm.js';
import { GameAudio } from './audio/game_audio.js';
import { FootstepSystem } from './audio/footsteps.js';
import { KitchenSfx } from './audio/kitchen.js';
import { UI } from './ui.js';

const DATA = new URL('../data/', import.meta.url).href;
const j = (f) => fetch(DATA + f).then((r) => r.json());
const params = new URLSearchParams(location.search);
const START_ENABLED = { flower: true, five: false };    // Godot playable_picks.json: start is Flower-only (Five defined, start_enabled=false)
if (params.get('five') === '1') START_ENABLED.five = true;

const errors = [];
addEventListener('error', (e) => errors.push(String(e.message)));
addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

async function boot() {
  const canvas = document.getElementById('gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 300);
  scene.add(camera);                                    // the AudioListener lives on the camera (rule 7)
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

  const [farmData, namesData, dialogueData] = await Promise.all([j('farm.json'), j('display_names.json'), j('dialogue.json')]);
  const names = new DisplayNames(namesData);
  const game = new GameState(farmData);
  const world = new World(scene, renderer);
  const audio = new GameAudio(camera, bus, { ext: params.get('ext') || undefined });
  const econ = new FarmEconomy(game, farmData);
  const field = new FarmField(game, econ, { lot: world.lot });
  const lib = new ModelLibrary();
  const steps = new FootstepSystem(audio);
  const kitchen = new KitchenSfx(audio, bus, () => player.pos);
  const input = { forward: false, back: false, left: false, right: false, run: false, axisX: 0, axisZ: 0 };

  // ---- plots: 3D views
  const plotViews = new Map();
  field.onPlotAdded = (p) => { const v = new Plot3D(p); plotViews.set(p, v); scene.add(v.group); };
  field.onPlotRemoved = (p) => { const v = plotViews.get(p); if (v) { scene.remove(v.group); plotViews.delete(p); } };

  const player = new Player({ id: 'flower', name: 'Flower', species: 'orc', height: 1.75 });
  const npcs = [];
  const A = { game, audio, steps, kitchen, field, econ, world, player, npcs, camera, scene, renderer, bus, names, errors, input, CFG };
  window.__AH = A;

  const ui = new UI({ game, audio, names, econ, field, world, player, startEnabled: START_ENABLED, dialogue_data: dialogueData });
  A.ui = ui;
  ui.refreshHud();
  document.getElementById('loading').remove();

  // ---- background loading (the title is already usable)
  const sfxReady = audio.loadSfx().catch((e) => { console.error('sfx', e); errors.push(String(e)); });
  const playerModelFor = (id) => (id === 'five' ? 'AH_CAST_five.glb' : 'AH_CAST_flower.glb');
  let startPromise = null;
  const buildingsReady = world.loadBuildings();
  audio.loadMusic().then(() => audio.setMusicMode(ui.title ? 'title' : 'calm')).catch((e) => console.warn('music', e));
  steps.register(player, true);

  // ---- NPC roster (ids -> display names through DisplayNames; Racy = macy, Kapone = capone)
  const ROSTER = [
    { id: 'heart', cue: 'heart', model: 'AH_CAST_heart.glb', species: 'human', home: [-4, 4] },
    { id: 'fin', cue: 'fin', model: 'AH_CAST_fin.glb', species: 'human', home: [5, 5] },
    { id: 'self', cue: 'self', model: 'AH_CAST_self.glb', species: 'human', home: [8, -4] },
    { id: 'nick', cue: 'nick', model: 'AH_CAST_human_old_yellowtunic.glb', species: 'human', home: [12, -8] },
    { id: 'macy', cue: 'macy', model: 'AH_CAST_demon_young_pinkshirt.glb', species: 'demon', home: [-10, 3] },
    { id: 'kelly', cue: 'kelly', model: 'AH_CAST_human_warrior_shield.glb', species: 'human', home: [14, 8] },
    { id: 'townsfolk_demon', name: 'Ashara', cue: 'townsfolk', model: 'AH_CAST_demon_old_mapshirt.glb', species: 'demon', home: [-12, -2] },
    { id: 'townsfolk_orc', name: 'Rurik', cue: 'townsfolk', model: 'AH_CAST_orc_man_darkcoat.glb', species: 'orc', home: [10, 12] },
    { id: 'guard', name: 'Orsik', cue: 'guard', model: 'AH_CAST_human_warrior_shield.glb', species: 'human', home: [6, -12], stationary: true },
    { id: 'shopkeeper', name: 'Clyde Harlan', cue: 'shopkeeper', model: 'AH_CAST_human_old_yellowtunic.glb', species: 'human', home: [-17, -2], stationary: true },
  ];
  const otherPlayable = (id) => ({ id: id === 'flower' ? 'five' : 'flower', cue: id === 'flower' ? 'five' : 'flower', model: playerModelFor(id === 'flower' ? 'five' : 'flower'), species: 'orc', home: [3, 9] });
  const spawnNpc = async (spec) => {
    const n = new Npc({ id: spec.id, name: spec.name || names.of(spec.id), species: spec.species, height: spec.species === 'orc' ? 1.95 : 1.75, cue: spec.cue, silent: spec.silent, stationary: spec.stationary, home: new THREE.Vector3(spec.home[0], 0, spec.home[1]), wanderRadius: spec.radius ?? 9, rng: mulberry32(spec.id.length * 977 + 13) });
    n.pos.set(spec.home[0], 0, spec.home[1]);
    await n.setModel(lib, spec.model); scene.add(n.root); steps.register(n); npcs.push(n); return n;
  };
  A.spawnNpc = spawnNpc;

  // farmhands (smart-object workers on the plots) and the kitchen cook
  const spawnFarmhand = async (name, model, species, i) => {
    const n = await spawnNpc({ id: 'farmhand_' + name.toLowerCase(), name, model, species, cue: 'townsfolk', home: [field.starterOrigin.x + 4 + i * 2, field.starterOrigin.z + 6] });
    n.role = 'farmhand'; return n;
  };
  const claimPlotTask = (n) => {
    for (const p of field.plots.values()) {
      const job = p.currentJob(); if (job === Job.NONE || p.user) continue;
      p.user = n;
      const secs = p.jobSeconds(job);
      return { phase: 'walk', at: new THREE.Vector3(p.x, 0, p.z + 1.35), seconds: secs, face: { x: p.x, z: p.z },
        onDone: () => { p.user = null; if (job === Job.HARVEST) game.addNeed('hunger', 0); p.perform(job, n.name, null, false); field.save(); },
        onStart: () => {} };
    }
    return null;
  };
  let cookTimer = 12;
  const cookTask = (n) => {
    if (cookTimer > 0) return null;
    const free = world.cooks.filter((c) => !c.inUse); if (!free.length) return null;
    const so = free[Math.floor(Math.random() * free.length)]; so.inUse = true; cookTimer = 20 + Math.random() * 20;
    return { phase: 'walk', at: new THREE.Vector3(so.pos.x, 0, so.pos.z + 1.3), seconds: 9, face: { x: so.pos.x, z: so.pos.z },
      onStart: () => bus.emit('smart_object_sfx_started', so.id, so.object, so.useSfxId),
      onDone: () => { bus.emit('smart_object_sfx_stopped', so.id); so.inUse = false; } };
  };

  // ---- camera rig
  const cam = { yaw: 0.4, pitch: 0.55, dist: 9.5, pos: new THREE.Vector3(), look: new THREE.Vector3() };
  addEventListener('keydown', (e) => keyEvent(e, true)); addEventListener('keyup', (e) => keyEvent(e, false));
  function keyEvent(e, down) {
    if (e.target?.tagName === 'INPUT') return;
    const k = e.code;
    const map = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'run', ShiftRight: 'run' };
    if (map[k]) { input[map[k]] = down; if (!k.startsWith('Shift')) e.preventDefault?.(); }
    if (!down) return;
    if (k === 'KeyQ') cam.yaw += 0.18; if (k === 'KeyE') cam.yaw -= 0.18;
    if (k === 'KeyF') interact();
    if (k === 'KeyM') ui.toggleCard('map'); if (k === 'KeyK') ui.toggleCard('spellbook'); if (k === 'KeyB') ui.toggleCard('build'); if (k === 'KeyG') ui.toggleCard('farm');
    if (k === 'KeyP') ui.toggleCard('pause'); if (k === 'KeyX' && !ui.modal) ui.cast(); if (k === 'KeyZ' && !ui.modal) sleep();
    if (k === 'Escape') { if (ui.dialogue) ui.closeDialogue(); else if (placeMode) ui.setPlacement(placeMode); else if (ui.openKind) ui.closeCard(); else ui.toggleCard('pause'); }
  }
  let dragging = false, lx = 0;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 2) { dragging = true; lx = e.clientX; } else if (e.button === 0) onClickWorld(e); });
  addEventListener('pointerup', () => { dragging = false; });
  addEventListener('pointermove', (e) => { if (dragging) { cam.yaw -= (e.clientX - lx) * 0.006; lx = e.clientX; } if (placeMode) updateGhost(e); });
  canvas.addEventListener('wheel', (e) => { cam.dist = Math.max(4, Math.min(18, cam.dist + e.deltaY * 0.01)); }, { passive: true });


  // ---- touch controls (phones / tablets): virtual stick + Run + F buttons
  if (matchMedia('(pointer: coarse)').matches || params.has('touch')) {
    const wrap = document.createElement('div'); wrap.style.cssText = 'position:fixed;inset:auto 0 0 0;height:180px;pointer-events:none;z-index:15';
    const stick = document.createElement('div'); stick.style.cssText = 'position:absolute;left:24px;bottom:24px;width:120px;height:120px;border-radius:60px;background:rgba(255,255,255,.15);pointer-events:auto;touch-action:none';
    const nub = document.createElement('div'); nub.style.cssText = 'position:absolute;left:40px;top:40px;width:40px;height:40px;border-radius:20px;background:rgba(255,255,255,.5)'; stick.append(nub);
    const mkb = (t, right) => { const b = document.createElement('button'); b.textContent = t; b.className = 'btn'; b.style.cssText = `position:absolute;right:${right}px;bottom:40px;width:64px;height:64px;border-radius:32px;pointer-events:auto;text-align:center;touch-action:none`; return b; };
    const fb = mkb('F', 24), rb = mkb('Run', 100);
    fb.addEventListener('pointerdown', (e) => { e.preventDefault(); interact(); }); rb.addEventListener('pointerdown', (e) => { e.preventDefault(); input.run = !input.run; rb.style.background = input.run ? '#c0652b' : ''; });
    const move = (e) => { const r = stick.getBoundingClientRect(), x = (e.clientX - r.left - 60) / 50, z = (e.clientY - r.top - 60) / 50, l = Math.hypot(x, z) || 1, k = Math.min(1, l) / l; input.axisX = x * k; input.axisZ = z * k; nub.style.left = 40 + x * k * 40 + 'px'; nub.style.top = 40 + z * k * 40 + 'px'; };
    stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); move(e); }); stick.addEventListener('pointermove', (e) => { if (e.buttons || e.pressure) move(e); });
    const end = () => { input.axisX = input.axisZ = 0; nub.style.left = nub.style.top = '40px'; }; stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    wrap.append(stick, fb, rb); document.body.append(wrap);
  }

  // ---- plot placement ghost (Build card)
  let placeMode = null, ghost = null;
  ui.onPlacement = (mode) => { placeMode = mode; if (!ghost) { ghost = new THREE.Mesh(new THREE.BoxGeometry(CFG.farm.cellSize - 0.2, 0.08, CFG.farm.cellSize - 0.2), new THREE.MeshBasicMaterial({ color: 0x55ff77, transparent: true, opacity: 0.5 })); scene.add(ghost); } ghost.visible = !!mode; };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  const groundAt = (e) => { ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray.intersectPlane(ground, hit) ? hit : null; };
  function updateGhost(e) { const h = groundAt(e); if (!h || !ghost) return; const s = field.snap(h.x, h.z); ghost.position.set(s.x, 0.1, s.z); ghost.material.color.setHex(placeMode === 'remove' ? 0xff9955 : (field.placementProblem(h.x, h.z) ? 0xff4444 : 0x55ff77)); }
  function onClickWorld(e) {
    if (!placeMode) return; const h = groundAt(e); if (!h) return;
    if (placeMode === 'place') field.placePlot(h.x, h.z, true); else { const p = field.plotAt(h.x, h.z); if (p) field.removePlot(p); }
    ui.refreshOpen(); updateGhost(e);
  }
  ui.endPlacement = () => { if (placeMode) ui.setPlacement(placeMode); };

  // ---- interaction
  const gate = makeGate(scene, world);
  A.gate = gate;
  function candidates() {
    const pp = player.pos, out = [];
    for (const n of npcs) { const d = Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z); if (d < 3 && n.root.visible) out.push({ d, label: n.silent ? `${n.name} (silent)` : `Talk to ${n.name}`, run: () => ui.openDialogue(n) }); }
    const p = field.nearest(pp.x, pp.z, 2.8); if (p) out.push({ d: Math.hypot(p.x - pp.x, p.z - pp.z), label: `${p.displayName()} — ${p.statusText()}`, run: () => { ui.focusPlot = p; bus.emit('farm_plot_inspected', p); ui.openCard('farm'); } });
    for (const so of world.cooks) { const d = Math.hypot(so.pos.x - pp.x, so.pos.z - pp.z); if (d < 2.6) out.push({ d, label: so.inUse ? `Stop using ${so.name}` : `Cook at ${so.name}`, run: () => useCook(so) }); }
    if (world.shopSpot) { const d = Math.hypot(world.shopSpot.x - pp.x, world.shopSpot.z - pp.z); if (d < 4) out.push({ d, label: 'Shop at the Grocery Store', run: () => ui.openCard('grocery') }); }
    const gd = Math.hypot(gate.pos.x - pp.x, gate.pos.z - pp.z); if (gd < 3) out.push({ d: gd, label: gate.open ? 'Close gate' : 'Open gate', run: () => gate.toggle(audio) });
    out.sort((a, b) => a.d - b.d); return out;
  }
  function interact() { if (ui.modal) return; const c = candidates()[0]; c?.run(); }
  A.interact = interact; A.candidates = candidates;
  function useCook(so) {
    if (so.inUse) { so.inUse = false; bus.emit('smart_object_sfx_stopped', so.id); clearTimeout(so.timer); return; }
    so.inUse = true; bus.emit('smart_object_sfx_started', so.id, so.object, so.useSfxId);
    so.timer = setTimeout(() => { if (so.inUse) { so.inUse = false; bus.emit('smart_object_sfx_stopped', so.id); game.addNeed('hunger', 10); game.addNeed('fun', 4); game.toast(`You cooked at the ${so.name.toLowerCase()}.`); } }, 8000);
  }
  A.useCook = useCook;
  function sleep() { game.hour = 6; game.nextDay(); game.addNeed('sleep', 40); game.toast('You slept until morning.'); game.save(); }
  ui.sleep = sleep; A.sleep = sleep;

  // ---- start / continue
  async function startGame({ continue: cont, pick }) {
    startPromise = (async () => {
      if (cont) game.load(); else GameState.clearSave();
      game.player = { id: pick, name: pick === 'five' ? 'Five' : 'Flower', species: 'orc' };
      player.id = pick; player.name = game.player.name; player.species = 'orc'; player.height = 1.95;
      await sfxReady;
      await player.setModel(lib, playerModelFor(pick)); scene.add(player.root); player.pos.set(0, 0, 7);
      field.init();
      await audio.unlock; audio.setMusicMode('calm');
      ui.refreshHud(); A.started = true;
      // NPCs stream in after the player can move
      for (const spec of [otherPlayable(pick), ...ROSTER]) { if (spec.id === pick) continue; await spawnNpc(spec); }
      await spawnFarmhand('Orla', 'AH_CAST_human_woman_blacktank.glb', 'human', 0);
      await spawnFarmhand('Bram', 'AH_CAST_orc_man_darkcoat.glb', 'orc', 1);
      const cook = await spawnNpc({ id: 'keisha', cue: 'keisha', model: 'AH_CAST_human_woman_blacktank.glb', species: 'human', home: [-6, 11], radius: 4 }); cook.role = 'cook';
      // Kapone: rare (about 1 day in 12), never speaks
      if (kaponeToday()) await spawnNpc({ id: 'capone', cue: null, silent: true, model: 'AH_CAST_orc_man_darkcoat.glb', species: 'orc', home: [-22, -6] });
      A.npcsReady = true;
    })().catch((e) => { console.error(e); errors.push(String(e)); });
    await startPromise;
  }
  const kaponeToday = () => ((game.day * 2654435761) >>> 0) % 12 === 0;
  A.kaponeToday = kaponeToday;
  ui.showTitle(startGame);
  window.__AH_BOOT = startGame;

  // ---- ambient NPC lines (dialogue panel, balloon and ambient lines all duck the music)
  let ambientCd = 20;
  function ambientLines(dt) {
    ambientCd -= dt; if (A.noAmbient || ambientCd > 0 || audio.speaking || ui.modal) return;
    const near = npcs.filter((n) => !n.silent && n.cue && Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z) < 8);
    if (!near.length) return;
    const n = near[Math.floor(Math.random() * near.length)], cue = dialogueData[n.cue] || dialogueData.townsfolk;
    const g = cue.greeting[0]; const l = g.variants ? g.variants[Math.floor(Math.random() * g.variants.length)] : g;
    ui.ambient(n, ui.fill(l.text, n)); ambientCd = 25 + Math.random() * 20;
  }

  // ---- main loop
  let last = performance.now(); const focus = new THREE.Vector3(); let hudT = 0, promptT = 0;
  A.frame = (dt) => {
    const live = A.started && !ui.paused;
    if (live) {
      game.tick(dt); cookTimer -= dt;
      if (!ui.modal) player.move(dt, input, cam.yaw, world); else { player.speed = 0; player.play('idle'); }
      player.update(dt);
      for (const n of npcs) n.update(dt, world, n.role === 'farmhand' ? claimPlotTask : n.role === 'cook' ? cookTask : null);
      steps.update(dt); kitchen.update(dt); ambientLines(dt); gate.update(dt);
      for (const [p, v] of plotViews) { /* visuals refresh on state change */ }
      world.updateLight(game.hour, player.pos);
    }
    focus.set(player.pos.x, 1.5, player.pos.z);
    const cp = Math.cos(cam.pitch), want = new THREE.Vector3(focus.x + Math.sin(cam.yaw) * cp * cam.dist, focus.y + Math.sin(cam.pitch) * cam.dist, focus.z + Math.cos(cam.yaw) * cp * cam.dist);
    if (!A.camInit) { cam.pos.copy(want); A.camInit = true; }
    cam.pos.lerp(want, 1 - Math.exp(-9 * dt));       // camera smoothing
    camera.position.copy(cam.pos); camera.lookAt(focus);
    hudT += dt; promptT += dt;
    if (hudT > 0.25) { hudT = 0; ui.refreshHud(); }
    if (promptT > 0.1) {
      promptT = 0;
      if (A.started && !ui.modal) { const c = candidates()[0]; ui.setPrompt(c ? `F — ${c.label}` : ''); } else ui.setPrompt('');
      const p = A.started ? field.nearest(player.pos.x, player.pos.z, 3.2) : null; if (p !== ui.focusPlotAuto) { ui.focusPlotAuto = p; ui.refreshCropCard(p || (ui.focusPlot && field.nearest(player.pos.x, player.pos.z, 8)) || null); }
    }
    if (A.render !== false) renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(() => { const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1); last = now; if (!A.manual) A.frame(dt); });
  addEventListener('beforeunload', () => game.save());
  setInterval(() => { if (A.started) game.save(); }, 15000);
  buildingsReady.then(() => { A.buildingsReady = true; });
  A.ready = true;
}

function makeGate(scene, world) {
  const l = world.lot, x = 2, z = l.z + l.h;
  const pivot = new THREE.Group(); pivot.position.set(x - 1.8, 0, z);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a6a3a })); slab.position.set(1.8, 0.55, 0); slab.castShadow = true; pivot.add(slab);
  scene.add(pivot);
  const g = { pivot, open: false, t: 0, pos: new THREE.Vector3(x, 0, z), object: slab,
    toggle(audio) { this.open = !this.open; audio.playAt(slab, 'door', { refDistance: 3, rolloffFactor: 1.5 }); bus.emit('ui_gate', this.open); },
    update(dt) { const target = this.open ? -Math.PI / 2 * 0.95 : 0; this.t += (target - this.t) * Math.min(1, dt * 6); pivot.rotation.y = this.t; } };
  return g;
}

boot().catch((e) => { console.error(e); errors.push(String(e)); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;top:0;color:#f88">${String(e.stack || e)}</pre>`); });
