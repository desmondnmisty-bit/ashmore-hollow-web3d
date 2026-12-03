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
import { Interiors } from './interiors.js';
import { ActionRunner, SmartObject, setSmartData } from './actions.js';
import { FurnitureShop } from './furniture.js';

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

  const [farmData, namesData, dialogueData, furnData] = await Promise.all([j('farm.json'), j('display_names.json'), j('dialogue.json'), j('furniture.json')]);
  setSmartData(furnData.smart);
  const names = new DisplayNames(namesData);
  const game = new GameState(farmData);
  const world = new World(scene, renderer);
  world.smart = [];
  const audio = new GameAudio(camera, bus, { ext: params.get('ext') || undefined });
  const econ = new FarmEconomy(game, farmData);
  const field = new FarmField(game, econ, { lot: world.lot });
  const lib = new ModelLibrary();
  const steps = new FootstepSystem(audio); steps.world = world;
  const kitchen = new KitchenSfx(audio, bus, () => player.pos);
  const input = { forward: false, back: false, left: false, right: false, run: false, axisX: 0, axisZ: 0 };

  // ---- plots: 3D views
  const plotViews = new Map();
  field.onPlotAdded = (p) => { const v = new Plot3D(p); plotViews.set(p, v); scene.add(v.group); };
  field.onPlotRemoved = (p) => { const v = plotViews.get(p); if (v) { scene.remove(v.group); plotViews.delete(p); } };

  const player = new Player({ id: 'flower', name: 'Flower', species: 'orc', height: 1.75 });
  const npcs = [];
  const A = { game, audio, steps, kitchen, field, econ, world, player, npcs, camera, scene, renderer, bus, names, errors, input, CFG, inside: null };
  window.__AH = A;
  A.actions = new ActionRunner(A);
  A.interiors = new Interiors(A);
  // kitchen-yard cook stations + notice board become smart objects (interaction point in front, facing the object)
  for (const so of world.cooks) {
    so.smart = SmartObject.make(A, { key: 'cook_' + so.id, name: so.name, object: so.object, pos: so.pos.clone(), point: new THREE.Vector3(so.pos.x, 0, so.pos.z + 1.3), faceYaw: Math.PI, verbs: so.id, collider: world.colliders.find((c) => c.name === so.id), canBoil: true });
    so.smart.npcLock = so;
  }
  { const nb = world.noticeBoard, f = new THREE.Vector3(Math.sin(nb.rotation.y), 0, Math.cos(nb.rotation.y));
    SmartObject.make(A, { key: 'notice', name: 'Notice board', object: nb, pos: nb.position.clone(), point: nb.position.clone().addScaledVector(f, 1.2), faceYaw: Math.atan2(-f.x, -f.z), verbs: 'notice' }); }

  const ui = new UI({ game, audio, names, econ, field, world, player, startEnabled: START_ENABLED, dialogue_data: dialogueData });
  A.ui = ui;
  A.furniture = new FurnitureShop(A, furnData);
  ui.refreshHud();
  document.getElementById('loading').remove();

  // ---- background loading (the title is already usable)
  const sfxReady = audio.loadSfx().catch((e) => { console.error('sfx', e); errors.push(String(e)); });
  const playerModelFor = (id) => (id === 'five' ? 'AH_CAST_five.glb' : 'AH_CAST_flower.glb');
  let startPromise = null;
  const buildingsReady = world.loadBuildings().then(() => { addDoors(); return world.loadPlazaTrees(); });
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
    const free = world.cooks.filter((c) => !c.inUse && !c.smart?.inUse); if (!free.length) return null;
    const so = free[Math.floor(Math.random() * free.length)]; so.inUse = true; cookTimer = 20 + Math.random() * 20;
    return { phase: 'walk', at: new THREE.Vector3(so.pos.x, 0, so.pos.z + 1.3), seconds: 9, face: { x: so.pos.x, z: so.pos.z },
      onStart: () => {},                                  // NPC cooking is silent: the boil/simmer only plays while the PLAYER uses it
      onDone: () => { so.inUse = false; } };
  };

  // ---- camera rig
  const cam = { yaw: 0.4, pitch: 0.55, dist: 9.5, pos: new THREE.Vector3(), look: new THREE.Vector3() }; A.cam = cam;
  addEventListener('keydown', (e) => keyEvent(e, true)); addEventListener('keyup', (e) => keyEvent(e, false));
  function keyEvent(e, down) {
    if (e.target?.tagName === 'INPUT') return;
    const k = e.code;
    const map = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'run', ShiftRight: 'run' };
    if (map[k]) { input[map[k]] = down; if (!k.startsWith('Shift')) e.preventDefault?.(); }
    if (!down) return;
    if (k === 'KeyQ') cam.yaw += 0.18; if (k === 'KeyC') cam.yaw -= 0.18;
    if (k === 'KeyE' || k === 'KeyF') interact();
    if (/^Digit[1-4]$/.test(k)) interact(Number(k.slice(5)) - 1);
    if (k === 'KeyR' && A.furniture.placing) A.furniture.rotate();
    if (k === 'KeyM') ui.toggleCard('map'); if (k === 'KeyK') ui.toggleCard('spellbook'); if (k === 'KeyB') ui.toggleCard('build'); if (k === 'KeyG') ui.toggleCard('farm');
    if (k === 'KeyP') ui.toggleCard('pause'); if (k === 'KeyX' && !ui.modal) ui.cast(); if (k === 'KeyZ' && !ui.modal) sleep();
    if (k === 'Escape' && A.actions.busy) { A.actions.cancel('esc'); return; }
    if (k === 'Escape' && A.furniture.placing) { A.furniture.stopPlacing(); return; }
    if (k === 'Escape') { if (ui.dialogue) ui.closeDialogue(); else if (placeMode) ui.setPlacement(placeMode); else if (ui.openKind) ui.closeCard(); else ui.toggleCard('pause'); }
  }
  let dragging = false, lx = 0;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 2) { dragging = true; lx = e.clientX; } else if (e.button === 0) onClickWorld(e); });
  addEventListener('pointerup', () => { dragging = false; });
  addEventListener('pointermove', (e) => { if (dragging) { cam.yaw -= (e.clientX - lx) * 0.006; lx = e.clientX; } if (placeMode) updateGhost(e); if (A.furniture.placing) A.furniture.hover(groundAt(e)); });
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
    if (A.furniture.placing) { A.furniture.click(groundAt(e)); return; }
    if (!placeMode) return; const h = groundAt(e); if (!h) return;
    if (placeMode === 'place') field.placePlot(h.x, h.z, true); else { const p = field.plotAt(h.x, h.z); if (p) field.removePlot(p); }
    ui.refreshOpen(); updateGhost(e);
  }
  ui.endPlacement = () => { if (placeMode) ui.setPlacement(placeMode); };

  // ---- interaction
  const gate = makeGate(scene, world);
  A.gate = gate;
  /** Things the player can use right now: in range of the interaction point, or near the object AND facing it. */
  const _f = new THREE.Vector3();
  function smartCandidates() {
    const pp = player.pos, out = [], room = A.inside;
    _f.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const list = room ? room.smart.concat(room.doorSmart ? [room.doorSmart] : []) : world.smart;
    for (const so of list) {
      if (!so.verbs.length) continue;
      const dp = Math.hypot(so.point.x - pp.x, so.point.z - pp.z), dx = so.pos.x - pp.x, dz = so.pos.z - pp.z, d = Math.hypot(dx, dz);
      const facing = d > 1e-3 ? (dx * _f.x + dz * _f.z) / d : 1;
      if (dp < 1.3 || (d < so.reach && facing > 0.35)) out.push({ d: Math.min(dp, d) - facing * 0.3, so, label: so.inUse && so.user === player ? `Stop: ${so.verbs[0].label}` : so.verbs[0].label + (so.verbs.length > 1 ? '' : '') + ` (${so.name})`, run: (vi = 0) => (A.actions.cur?.so === so ? A.actions.cancel('esc') : A.actions.start(so, vi)) });
    }
    return out;
  }
  function candidates() {
    const pp = player.pos, out = smartCandidates();
    if (!A.inside) {
      for (const n of npcs) { const d = Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z); if (d < 3 && n.root.visible) out.push({ d, label: n.silent ? `${n.name} (silent)` : `Talk to ${n.name}`, run: () => ui.openDialogue(n) }); }
      const p = field.nearest(pp.x, pp.z, 2.8); if (p) out.push({ d: Math.hypot(p.x - pp.x, p.z - pp.z), label: `${p.displayName()} — ${p.statusText()}`, run: () => { ui.focusPlot = p; bus.emit('farm_plot_inspected', p); ui.openCard('farm'); } });
      const gd = Math.hypot(gate.pos.x - pp.x, gate.pos.z - pp.z); if (gd < 3) out.push({ d: gd, label: gate.open ? 'Close gate' : 'Open gate', run: () => gate.toggle(audio) });
    }
    out.sort((a, b) => a.d - b.d); return out;
  }
  function interact(vi = 0) { if (ui.modal) return; if (A.actions.busy && vi === 0) { A.actions.cancel('esc'); return; } const c = candidates()[0]; c?.run(vi); }
  A.interact = interact; A.candidates = candidates;
  /** Old test hook: toggles the player's cook action at a kitchen-yard station. */
  function useCook(so) { const sm = so.smart; if (A.actions.cur?.so === sm) { A.actions.cancel('esc'); return; } player.pos.set(sm.point.x, 0, sm.point.z); A.actions.start(sm, 0); }
  A.useCook = useCook;

  // ---- doors: every building is enterable
  function addDoors() {
    for (const b of world.doors) {
      b.smart = SmartObject.make(A, { key: 'door_' + b.id, name: b.name, object: b.group, pos: b.door.clone().addScaledVector(b.fwd, -1.1), point: b.door.clone(), faceYaw: Math.atan2(-b.fwd.x, -b.fwd.z), reach: 2.2,
        verbs: [{ label: `Enter ${b.name}`, secs: 0.5, pose: 'stand', run: () => enterBuilding(b) }] });
    }
  }
  const fade = document.createElement('div'); fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .25s;z-index:19'; document.body.append(fade);
  async function enterBuilding(b) {
    if (A.entering) return; A.entering = true; fade.style.opacity = '1';
    audio.playAt(b.group, 'door', { refDistance: 3, rolloffFactor: 1.5 });
    try {
      const R = await A.interiors.room(b);
      if (!R.doorSmart) R.doorSmart = new SmartObject(A, { key: 'door_in_' + b.id, name: 'Door', object: R.door.panel, pos: R.door.pos.clone(), point: R.door.pos.clone().add(new THREE.Vector3(0, 0, -0.9)), faceYaw: 0, reach: 1.8, room: R,
        verbs: [{ label: `Leave ${b.name}`, secs: 0.4, pose: 'stand', run: () => exitBuilding() }, { label: 'Open / close the door', secs: 0.3, pose: 'stand', run: () => A.interiors.setDoor(R, !R.door.open) }] });
      A.interiors.setDoor(R, false, false);
      for (const r of A.interiors.rooms.values()) r.group.visible = r === R;
      A.inside = R; player.pos.copy(R.spawn); player.yaw = Math.PI; player.root.rotation.y = Math.PI;
      A.outYaw = cam.yaw; cam.yaw = 0.35; A.camInit = false; bus.emit('entered_building', b.id); ui.refreshHud();
    } catch (e) { console.error(e); errors.push(String(e)); }
    setTimeout(() => { fade.style.opacity = '0'; A.entering = false; }, 120);
  }
  function exitBuilding() {
    const R = A.inside; if (!R) return; const b = R.building;
    A.actions.cancel('exit'); A.interiors.setDoor(R, true);
    A.inside = null; player.pos.copy(b.door).addScaledVector(b.fwd, 0.4); player.yaw = Math.atan2(b.fwd.x, b.fwd.z); player.root.rotation.y = player.yaw;
    if (A.outYaw !== undefined) cam.yaw = A.outYaw; A.camInit = false; bus.emit('left_building', b.id); setTimeout(() => { A.interiors.setDoor(R, false, false); if (A.inside !== R) R.group.visible = false; }, 400);
  }
  A.enterBuilding = enterBuilding; A.exitBuilding = exitBuilding;
  function sleep() { if (A.actions.busy && A.actions.cur.v.pose !== 'sleep') A.actions.cancel('sleep'); game.hour = 6; game.nextDay(); game.addNeed('sleep', 40); game.toast('You slept until morning.'); game.save(); }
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
      if (A.actions.busy) { if (!ui.modal) A.actions.update(dt, input); }
      else if (!ui.modal) player.move(dt, input, cam.yaw, world); else { player.speed = 0; player.play('idle'); }
      if (A.inside && !A.entering && player.pos.z > A.inside.exitZ) exitBuilding();
      player.update(dt);
      for (const n of npcs) n.update(dt, world, n.role === 'farmhand' ? claimPlotTask : n.role === 'cook' ? cookTask : null);
      steps.update(dt); kitchen.update(dt); if (!A.inside) ambientLines(dt); gate.update(dt); A.interiors.update(dt); A.furniture.update(dt);
      for (const [p, v] of plotViews) { /* visuals refresh on state change */ }
      world.updateLight(game.hour, player.pos);
    }
    A.time = (A.time || 0) + dt; for (const f of world.animated) f(A.time);
    focus.set(player.pos.x, A.inside ? 0.8 : 1.5, player.pos.z);
    const camDist = A.inside ? 10 : cam.dist, camPitch = A.inside ? 1.08 : cam.pitch;
    const cp = Math.cos(camPitch), want = new THREE.Vector3(focus.x + Math.sin(cam.yaw) * cp * camDist, focus.y + Math.sin(camPitch) * camDist, focus.z + Math.cos(cam.yaw) * cp * camDist);
    if (!A.camInit) { cam.pos.copy(want); A.camInit = true; }
    cam.pos.lerp(want, 1 - Math.exp(-9 * dt));       // camera smoothing
    if (A.camOverride) { camera.position.copy(A.camOverride.pos); camera.lookAt(A.camOverride.look); } else { camera.position.copy(cam.pos); camera.lookAt(focus); }
    hudT += dt; promptT += dt;
    if (hudT > 0.25) { hudT = 0; ui.refreshHud(); }
    if (promptT > 0.1) {
      promptT = 0;
      if (A.started && !ui.modal && !A.actions.busy) { const c = candidates()[0]; ui.setPrompt(c ? `E — ${c.label}` + (c.so && c.so.verbs.length > 1 ? c.so.verbs.slice(1).map((v, i) => `   ${i + 2} — ${v.label}`).join('') : '') : ''); } else ui.setPrompt(A.actions.busy ? 'Move or Esc to cancel' : '');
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
  const col = world.addBox(x, z, 3.6, 0.25, 0, 'gate');
  const g = { pivot, open: false, t: 0, pos: new THREE.Vector3(x, 0, z), object: slab, collider: col,
    toggle(audio) { this.open = !this.open; col.off = this.open; audio.playAt(slab, 'door', { refDistance: 3, rolloffFactor: 1.5 }); bus.emit('ui_gate', this.open); },
    update(dt) { const target = this.open ? -Math.PI / 2 * 0.95 : 0; this.t += (target - this.t) * Math.min(1, dt * 6); pivot.rotation.y = this.t; } };
  return g;
}

boot().catch((e) => { console.error(e); errors.push(String(e)); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;top:0;color:#f88">${String(e.stack || e)}</pre>`); });
