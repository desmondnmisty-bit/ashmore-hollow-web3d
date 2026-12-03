// Parity pass tests (restored square, collision, enterable buildings, smart-object USE, boil-only-when-used, footsteps, furniture economy).
// Usage: node tests/parity.mjs     (SHOTS=/dir to change where screenshots go)
import { serve } from '../tools/serve.mjs';
import { launch } from './chrome.mjs';
import fs from 'node:fs';
const SH = process.env.SHOTS || '/workspace/ah_web_parity/shots'; fs.mkdirSync(SH, { recursive: true });
const srv = await serve(8146, process.env.AH_DIR || undefined);
let pass = 0, fail = 0; const failures = [];
const ok = (c, n, x = '') => { if (c) pass++; else { fail++; failures.push(n + ' ' + x); } console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? '  [' + x + ']' : ''}`); };
const { browser, page, logs } = await launch({ width: 1024, height: 576 });
page.setDefaultTimeout(180000);
const ev = (f, a) => page.evaluate(f, a);
const shot = async (n, yaw) => { await page.waitForTimeout(250); await ev((yaw) => { const A = window.__AH; if (yaw !== undefined) { A.cam.yaw = yaw; A.camInit = false; } A.render = true; A.frame(0.001); A.frame(0.001); A.render = false; }, yaw); await page.screenshot({ path: `${SH}/${n}.png` }); };
await page.goto('http://127.0.0.1:8146/index.html?shot=1');
await page.waitForFunction(() => window.__AH?.ready, null, { timeout: 30000 });
await page.click('text=Play');
await page.waitForFunction(() => window.__AH.npcsReady && window.__AH.buildingsReady, null, { timeout: 180000 });
await ev(() => { const A = window.__AH; A.manual = true; A.render = false; A.noAmbient = true; A.game.coin = 20000; });

// ---------------------------------------------------------------- village grew, nothing removed
const bl = await ev(() => [...window.__AH.world.buildings.values()].map((b) => ({ id: b.id, name: b.name, door: !!b.door })));
const ORIG = ['grocery', 'potion', 'smith', 'chapel', 'green', 'brown', 'rune', 'orc', 'yurt'];
ok(ORIG.every((id) => bl.some((b) => b.id === id)), 'all 9 original buildings kept');
ok(bl.length >= 19, 'village grew to 19+ buildings', String(bl.length));
ok(bl.every((b) => b.door), 'every building has a door point');

// ---------------------------------------------------------------- floating / sunk audit (world bounding boxes)
const audit = await ev(() => { const A = window.__AH, out = [];
  for (const b of A.world.buildings.values()) { const g = b.group; let minY = Infinity; g.updateMatrixWorld(true); g.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld); minY = Math.min(minY, bb.min.y); } }); out.push([b.id, +minY.toFixed(2)]); }
  return out; });
const floating = audit.filter(([, y]) => y > 0.15 || y < -1.2);
ok(floating.length === 0, 'no floating or deeply sunk buildings', JSON.stringify(floating.length ? floating : audit.map((a) => a.join(':')).join(' ')));

// ---------------------------------------------------------------- collision: walk into every solid
const col = await ev(() => { const A = window.__AH, W = A.world, P = A.player, inp = A.input, res = [];
  const inside = (c, p, r) => { if (c.r !== undefined) return Math.hypot(p.x - c.x, p.z - c.z) < c.r + r - 0.06;
    const cs = Math.cos(c.rot || 0), sn = Math.sin(c.rot || 0), dx = p.x - c.x, dz = p.z - c.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
    return Math.hypot(Math.max(0, Math.abs(lx) - c.hw), Math.max(0, Math.abs(lz) - c.hd)) < r - 0.06; };
  const outside = W.colliders.filter((c) => Math.abs(c.x) < 200 && !c.off);
  const pick = []; const seen = {}; for (const c of outside) { const k = c.name || 'unnamed'; seen[k] = (seen[k] || 0) + 1; if (seen[k] <= (/(tree|lamp|fence|stump)/.test(k) ? 3 : 30)) pick.push(c); }
  for (const c of pick) {
    const ext = c.r !== undefined ? c.r : Math.max(c.hw, c.hd);
    let best = null; for (let a = 0; a < 16; a++) { const an = a / 16 * Math.PI * 2, x = c.x + Math.cos(an) * (ext + 2.5), z = c.z + Math.sin(an) * (ext + 2.5); if (W.free(x, z, P.radius + 0.1)) { best = { x, z }; break; } }
    if (!best) { res.push({ name: c.name, skipped: true }); continue; }
    P.pos.set(best.x, 0, best.z); A.actions.cancel(); A.cam.yaw = Math.atan2(-(c.x - best.x), -(c.z - best.z)) + Math.PI;
    let pen = false, minD = 1e9; inp.forward = true;
    for (let i = 0; i < 150; i++) { A.cam.yaw = Math.atan2((c.x - P.pos.x), (c.z - P.pos.z)) + Math.PI; A.frame(1 / 30); if (inside(c, P.pos, P.radius)) pen = true; minD = Math.min(minD, Math.hypot(P.pos.x - c.x, P.pos.z - c.z)); }
    inp.forward = false;
    res.push({ name: c.name, pen, approached: minD < ext + 1.5 });
  }
  return res; });
const tested = col.filter((r) => !r.skipped), pens = tested.filter((r) => r.pen), noApproach = tested.filter((r) => !r.approached);
ok(tested.length > 40 && pens.length === 0, 'walk-into tests: no penetration of any outdoor solid', `${tested.length} solids tested, ${pens.length} penetrated ${JSON.stringify(pens.map((p) => p.name))}`);
ok(noApproach.length <= Math.ceil(tested.length * 0.1), 'walk-into tests: player actually reaches the solid (approach works)', `${noApproach.length} never reached: ${[...new Set(noApproach.map((r) => r.name))].join(',')}`);
const kinds = [...new Set(tested.map((r) => r.name || 'unnamed'))];
console.log('   solid kinds tested:', kinds.join(', '));

// sliding along the fountain
const slide = await ev(() => { const A = window.__AH, P = A.player; P.pos.set(-1.5, 0, 9); A.cam.yaw = Math.atan2(-0.6, -1) + Math.PI; A.cam.yaw = Math.atan2(0.5, -1); A.input.forward = true; const x0 = P.pos.x; for (let i = 0; i < 120; i++) A.frame(1 / 30); A.input.forward = false; return { dx: +(P.pos.x - x0).toFixed(2), z: +P.pos.z.toFixed(2), d: +Math.hypot(P.pos.x, P.pos.z).toFixed(2) }; });
ok(slide.d >= 4.75 + 0.3 && Math.abs(slide.dx) > 1, 'sliding: pushing diagonally into the fountain slides around it', JSON.stringify(slide));

// ---------------------------------------------------------------- every door opens, every building enterable and usable
const doors = await ev(async () => { const A = window.__AH, P = A.player, out = [];
  for (const b of A.world.buildings.values()) {
    if (A.inside) A.exitBuilding(); A.actions.cancel();
    P.pos.copy(b.door); P.yaw = Math.atan2(-b.fwd.x, -b.fwd.z); P.root.rotation.y = P.yaw; A.frame(1 / 30);
    const cand = A.candidates(); const c0 = cand[0]; const label = c0?.label || c0?.so?.verbs?.[0]?.label || '';
    A.interact(0); for (let i = 0; i < 40 && !A.inside; i++) { A.frame(1 / 30); await new Promise((r) => setTimeout(r, 30)); }
    for (let i = 0; i < 60 && !A.inside; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 200));
    const R = A.inside; const r = { id: b.id, prompt: label, entered: !!R && R.id === b.id };
    if (R) { r.pieces = R.pieces.length; r.usable = R.smart.filter((s) => s.verbs.length).length;
      // walk to the closed door: blocked; open it; walk out -> back outside
      P.pos.copy(R.spawn); A.cam.yaw = 0; A.input.forward = false;
      A.input.back = true; for (let i = 0; i < 60; i++) A.frame(1 / 30); A.input.back = false; r.blockedByDoor = !!A.inside;
      A.interiors.setDoor(R, true); for (let i = 0; i < 20; i++) A.frame(1 / 30);
      A.input.back = true; for (let i = 0; i < 90 && A.inside; i++) A.frame(1 / 30); A.input.back = false; r.walkedOut = !A.inside;
      r.outsideNearDoor = !A.inside && P.pos.distanceTo(b.door) < 2.5;
    }
    out.push(r);
  }
  return out; });
const bad = doors.filter((d) => !d.entered || !d.usable || !d.walkedOut);
ok(bad.length === 0, `all ${doors.length} buildings: Enter prompt, interior with usable objects, walk out through the door`, JSON.stringify(bad));
ok(doors.every((d) => /Enter/.test(d.prompt)), 'facing each door shows an "Enter …" prompt', JSON.stringify(doors.filter((d) => !/Enter/.test(d.prompt)).map((d) => d.id + ':' + d.prompt)));
ok(doors.filter((d) => d.entered).every((d) => d.blockedByDoor), 'closed interior door blocks the player (door collider)', JSON.stringify(doors.filter((d) => !d.blockedByDoor).map((d) => d.id)));
console.log('   rooms:', doors.map((d) => `${d.id}(${d.pieces}p/${d.usable}u)`).join(' '));
fs.writeFileSync(SH + '/doors.json', JSON.stringify(doors, null, 1));

// ---------------------------------------------------------------- interior collision (walls + furniture)
const icol = await ev(async () => { const A = window.__AH, P = A.player; await new Promise((r) => setTimeout(r, 200)); await A.enterBuilding(A.world.buildings.get('home')); const R = A.inside, res = [];
  const inside = (c, p, r) => { const cs = Math.cos(c.rot || 0), sn = Math.sin(c.rot || 0), dx = p.x - c.x, dz = p.z - c.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs; return Math.hypot(Math.max(0, Math.abs(lx) - c.hw), Math.max(0, Math.abs(lz) - c.hd)) < r - 0.06; };
  for (const pc of R.pieces.filter((p) => p.collider)) {
    const c = pc.collider; P.pos.copy(R.spawn); A.actions.cancel(); let pen = false, minD = 1e9; A.input.forward = true;
    for (let i = 0; i < 120; i++) { A.cam.yaw = Math.atan2(c.x - P.pos.x, c.z - P.pos.z) + Math.PI; A.frame(1 / 30); if (inside(c, P.pos, P.radius)) pen = true; minD = Math.min(minD, Math.hypot(P.pos.x - c.x, P.pos.z - c.z)); }
    A.input.forward = false; res.push({ kind: pc.kind, pen, minD: +minD.toFixed(2) }); }
  // walls: push toward each wall for 4 s
  let wallEscape = false; for (const [yaw] of [[0], [Math.PI / 2], [-Math.PI / 2]]) { P.pos.copy(R.spawn); A.cam.yaw = yaw; A.input.forward = true; for (let i = 0; i < 120; i++) { A.frame(1 / 30); if (Math.abs(P.pos.x - R.origin.x) > R.w / 2 || P.pos.z - R.origin.z < -R.d / 2) wallEscape = true; } A.input.forward = false; }
  return { res, wallEscape }; });
ok(icol.res.length >= 6 && icol.res.every((r) => !r.pen), 'home interior: no walking through furniture', JSON.stringify(icol.res.filter((r) => r.pen)));
ok(!icol.wallEscape, 'home interior: walls hold');

// ---------------------------------------------------------------- USE: Boil water at the home stove, sound only while used
const boil = await ev(async () => { const A = window.__AH, P = A.player, R = A.inside, k = A.kitchen, out = {};
  const stove = R.smart.find((s) => s.canBoil); out.hasStove = !!stove; if (!stove) return out;
  out.verbs = stove.verbs.map((v) => v.label);
  P.pos.copy(stove.point).add({ x: 0.3, y: 0, z: 0.6 }); P.yaw = stove.faceYaw; P.root.rotation.y = P.yaw; A.frame(1 / 30);
  const c = A.candidates(); out.prompt = c[0]?.so?.name || c[0]?.label;
  out.voicesBefore = k.voices.size;
  const vi = stove.verbs.findIndex((v) => /Boil/.test(v.label)); A.actions.start(stove, vi);
  let walkFrames = 0; while (A.actions.cur?.phase === 'walk' && walkFrames < 300) { A.frame(1 / 30); walkFrames++; }
  out.walkFrames = walkFrames; out.voicesDuringWork = k.voices.size; out.inUse = stove.inUse;
  for (let i = 0; i < 25; i++) A.frame(1 / 30);
  out.bar = document.getElementById('actbar')?.style.display !== 'none' && !!document.getElementById('actbar');
  out.dist = +Math.hypot(P.pos.x - stove.point.x, P.pos.z - stove.point.z).toFixed(2);
  return out; });
ok(boil.hasStove && boil.verbs.some((v) => /Boil/.test(v)), 'home stove is a smart object with Cook / Boil water', JSON.stringify(boil.verbs));
ok(boil.voicesBefore === 0, 'no boil/simmer before use');
ok(boil.voicesDuringWork === 1 && boil.inUse, 'boil sound starts when the USE begins, stove locked (is_in_use)', JSON.stringify(boil));
ok(boil.dist < 0.2, 'player snapped to the interaction point');
await shot('use_boil_in_progress', 0);
const boil2 = await ev(() => { const A = window.__AH, k = A.kitchen; A.input.forward = true; A.frame(1 / 30); A.frame(1 / 30); A.input.forward = false; return { busy: A.actions.busy, voices: k.voices.size, toast: document.body.innerText.includes('Stopped') }; });
ok(!boil2.busy && boil2.voices === 0, 'moving cancels the USE and the boil sound stops', JSON.stringify(boil2));
const boil3 = await ev(() => { const A = window.__AH, R = A.inside, stove = R.smart.find((s) => s.canBoil), k = A.kitchen; const vi = stove.verbs.findIndex((v) => /Boil/.test(v.label)); const tea0 = A.game.itemCount('food:tea') ; A.actions.start(stove, vi);
  let f = 0; while (A.actions.busy && f < 2000) { A.frame(1 / 30); f++; } for (let i = 0; i < 60; i++) A.frame(1 / 30); return { done: !A.actions.busy, voices: k.voices.size, secs: +(f / 30).toFixed(1), items: Object.keys(A.game.items).filter((x) => /tea/.test(x)), locked: stove.inUse }; });
ok(boil3.done && boil3.voices === 0 && !boil3.locked, 'boil completes, sound stops, lock released', JSON.stringify(boil3));

// sit + sleep poses
const poses = await ev(() => { const A = window.__AH, R = A.inside, out = {};
  for (const [kind, verb] of [['Armchair', /Sit/], ['Bed', /Sleep|Nap/]]) { const so = R.smart.find((s) => s.piece?.kind === kind); if (!so) { out[kind] = 'missing'; continue; } const vi = so.verbs.findIndex((v) => verb.test(v.label)); A.actions.start(so, vi < 0 ? 0 : vi); let f = 0; while (A.actions.cur?.phase === 'walk' && f < 300) { A.frame(1 / 30); f++; } for (let i = 0; i < 10; i++) A.frame(1 / 30); out[kind] = { verb: so.verbs[vi]?.label, modelY: +A.player.model.position.y.toFixed(2), rotX: +A.player.model.rotation.x.toFixed(2) }; A.actions.cancel('test'); }
  return out; });
ok(poses.Armchair?.modelY !== 0 && poses.Bed?.rotX !== 0, 'Sit lowers onto the seat, Sleep lies on the bed', JSON.stringify(poses));
await ev(() => { const A = window.__AH, R = A.inside, so = R.smart.find((s) => s.piece?.kind === 'Armchair'); A.actions.start(so, 0); let f = 0; while (A.actions.cur?.phase === 'walk' && f < 300) { A.frame(1 / 30); f++; } for (let i = 0; i < 8; i++) A.frame(1 / 30); });
await shot('use_sit_in_progress', 0);
await ev(() => window.__AH.actions.cancel('test'));
await shot('interior_home_orc', 0);

// ---------------------------------------------------------------- ambient: NPC cooking never plays the boil
const amb = await ev(() => { const A = window.__AH, k = A.kitchen; A.exitBuilding(); A.player.pos.set(-6, 0, 14); const s0 = k.startedCount; for (let i = 0; i < 1800; i++) A.frame(1 / 30); return { started: k.startedCount - s0, voices: k.voices.size }; });
ok(amb.started === 0 && amb.voices === 0, '60 s next to the kitchen yard with the NPC cook working: no boil sound', JSON.stringify(amb));
const yard = await ev(() => { const A = window.__AH, so = A.world.smart.find((s) => /stove|kettle/i.test(s.key || '') && !s.room); if (!so) return { none: true }; const vi = Math.max(0, so.verbs.findIndex((v) => /Boil|Cook/.test(v.label))); A.actions.start(so, vi); let f = 0; while (A.actions.cur?.phase === 'walk' && f < 400) { A.frame(1 / 30); f++; } A.frame(1 / 30); const during = A.kitchen.voices.size; A.actions.cancel('test'); A.frame(1 / 30); return { name: so.name, during, after: A.kitchen.voices.size }; });
ok(yard.during === 1 && yard.after === 0, 'kitchen-yard stove: boil only during the player USE', JSON.stringify(yard));

// ---------------------------------------------------------------- footsteps: quieter, stride-synced, only while moving, surface-aware
const fs1 = await ev(() => { const A = window.__AH, s = A.steps, P = A.player, out = {}; A.actions.cancel(); s.state.clear();
  P.pos.set(0, 0, 30); A.cam.yaw = 0; s.walkSteps = 0; A.input.forward = true; A.input.run = false; const db = []; const orig = s._play.bind(s);
  let t = 0, times = []; s._play = (a, run, pl) => { if (pl) times.push(t); return orig(a, run, pl); };
  for (let i = 0; i < 180; i++) { A.frame(1 / 60); t += 1 / 60; } A.input.forward = false;
  out.walkSteps = s.walkSteps; out.lastDb = s.lastDb; out.clip = A.player.current?.getClip?.()?.duration;
  const iv = times.slice(1).map((x, i) => x - times[i]); out.meanInterval = iv.length ? +(iv.reduce((a, b) => a + b, 0) / iv.length).toFixed(3) : null;
  s.walkSteps = 0; for (let i = 0; i < 120; i++) A.frame(1 / 60); out.idleSteps = s.walkSteps;
  const surf = {}; for (const [n, x, z] of [['stone', 0, 9], ['grass', 30, 30]]) { P.pos.set(x, 0, z); s.state.clear(); A.input.forward = true; for (let i = 0; i < 70; i++) A.frame(1 / 60); A.input.forward = false; surf[n] = s.lastSurface; }
  out.surf = surf; out.cfgDb = A.CFG.footsteps?.playerDb ?? null; s._play = orig; return out; });
ok(fs1.walkSteps >= 3 && fs1.idleSteps === 0, 'footsteps only while moving', JSON.stringify(fs1));
ok(fs1.cfgDb <= -14, 'player footsteps 10 dB quieter than before (-16 dB)', String(fs1.cfgDb));
ok(fs1.surf.stone === 'stone' && fs1.surf.grass === 'grass', 'surface-appropriate footsteps (stone on the square, grass outside)', JSON.stringify(fs1.surf));

// ---------------------------------------------------------------- furniture: buy / short-coin toast / place / rotate / swap / sell
const fur = await ev(async () => { const A = window.__AH, F = A.furniture, g = A.game, out = {};
  await new Promise((r) => setTimeout(r, 200)); await A.enterBuilding(A.world.buildings.get('home')); const R = A.inside;
  const id = 'furniture:orc:Stool', price = F.buy(id); out.price = price; out.sell = F.sell(id);
  g.coin = 5; out.shortOk = F.purchase(id); out.toastShort = document.body.innerText.includes('Not enough Ash Coins');
  g.coin = 5000; out.buyOk = F.purchase(id); out.coinAfterBuy = g.coin; out.inPack = g.itemCount(id);
  const n0 = R.pieces.length; await F.startPlacing(id); out.placing = !!F.placing;
  F.rotate(); out.yaw = F.placing?.yaw;
  // bad spot: on top of the bed
  const bed = R.pieces.find((p) => p.kind === 'Bed'); F.placing.x = bed.x; F.placing.z = bed.z; out.badValid = F.validate();
  // good spot: search grid
  let found = false; for (let x = -3; x <= 3 && !found; x += 0.5) for (let z = -2; z <= 1 && !found; z += 0.5) { F.placing.x = x; F.placing.z = z; F.ghost.position.set(x, 0, z); if (F.validate()) found = true; }
  out.goodValid = found; await F.click(null); out.placed = R.pieces.length === n0 + 1; out.packAfter = g.itemCount(id);
  const pc = R.pieces[R.pieces.length - 1]; out.pcKind = pc.kind; out.pcCollider = !!pc.collider; out.verbs = pc.smart.verbs.map((v) => v.label);
  const c0 = g.coin; const np = await F.swap(pc); out.swapped = np?.species; out.swapCost = c0 - g.coin;
  const c1 = g.coin; F.sellPiece(np); out.sellGain = g.coin - c1; out.saved = (g.furniture.home || []).length;
  return out; });
ok(!fur.shortOk && fur.toastShort, 'buying without enough coin fails with a toast', JSON.stringify(fur));
ok(fur.buyOk && fur.coinAfterBuy === 5000 - fur.price && fur.inPack === 1, 'buy charges coin and puts the piece in the pack', `${fur.price} AC`);
ok(fur.badValid === false && fur.goodValid, 'placement validity: blocked on top of the bed, valid on open floor');
ok(fur.placed && fur.packAfter === 0 && fur.pcCollider, 'placed piece appears, is solid, leaves the pack');
ok(fur.swapped && fur.swapped !== 'Orc', 'swap style changes species', JSON.stringify({ to: fur.swapped, cost: fur.swapCost }));
ok(fur.sellGain > 0, 'sell refunds coin', String(fur.sellGain));
ok(fur.saved > 5, 'home layout saved', String(fur.saved));
const furCard = await ev(() => { const A = window.__AH; A.ui.openCard('furniture'); const t = document.body.innerText; A.ui.closeCard?.('furniture'); return t.includes('Furniture') && /AC/.test(t); });
ok(furCard, 'furniture catalog card opens with prices');
const pawn = await ev(async () => { const A = window.__AH; if (A.inside) A.exitBuilding(); await new Promise((r) => setTimeout(r, 200)); await A.enterBuilding(A.world.buildings.get('grocery')); const R = A.inside; const so = R.smart.find((s) => s.verbs.some((v) => /Furniture catalog/.test(v.label))); return { counter: !!so, verbs: so?.verbs.map((v) => v.label) }; });
ok(pawn.counter, 'shop counter NPC point sells furniture (catalog verb)', JSON.stringify(pawn));

// ---------------------------------------------------------------- tavern + screenshots
const tav = await ev(async () => { const A = window.__AH; A.exitBuilding(); await new Promise((r) => setTimeout(r, 200)); await A.enterBuilding(A.world.buildings.get('tavern')); const R = A.inside; return { pieces: R.pieces.length, editable: R.editable, verbs: [...new Set(R.smart.flatMap((s) => s.verbs.map((v) => v.label)))] }; });
ok(tav.pieces >= 8 && tav.editable && tav.verbs.some((v) => /Order/.test(v)), 'tavern furnished, editable, Order verbs', JSON.stringify(tav));
await shot('interior_tavern', 0);
for (const id of ['green', 'rune']) { await ev(async (id) => { const A = window.__AH; A.exitBuilding(); await new Promise((r) => setTimeout(r, 200)); await A.enterBuilding(A.world.buildings.get(id)); for (let i = 0; i < 10; i++) A.frame(1 / 30); }, id); await shot('interior_' + id, 0); }
await ev(() => { const A = window.__AH; A.exitBuilding(); A.player.pos.set(0, 0, 9.5); A.player.yaw = Math.PI; A.cam.yaw = 0; A.game.hour = 13; for (let i = 0; i < 20; i++) A.frame(1 / 30); });
await shot('town_fountain_prompt');

const errs = await ev(() => window.__AH.errors);
const rl = logs.filter((l) => !/GPU stall|swiftshader|ReadPixels|WebGL: too many|AudioContext was not allowed/i.test(l));
ok(errs.length === 0 && rl.filter((l) => /^(error|pageerror|requestfailed)/.test(l)).length === 0, 'zero console errors / failed requests', JSON.stringify([errs, rl]).slice(0, 800));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) console.log(failures.join('\n'));
await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
