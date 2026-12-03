// Quick visual pass: town overview (ref 1/5 angle), fountain close (ref 4 angle), interiors. node tests/parity_smoke.mjs
import { serve } from '../tools/serve.mjs';
import { launch } from './chrome.mjs';
import fs from 'node:fs';
const SH = process.env.SHOTS || '/workspace/ah_web_parity/shots'; fs.mkdirSync(SH, { recursive: true });
const srv = await serve(8144, process.env.AH_DIR || undefined);
const { browser, page, logs } = await launch({ width: 1024, height: 576 });
await page.goto('http://127.0.0.1:8144/index.html?shot=1');
await page.waitForFunction(() => window.__AH?.ready, null, { timeout: 30000 });
await page.click('text=Play');
await page.waitForFunction(() => window.__AH.npcsReady && window.__AH.buildingsReady, null, { timeout: 120000 });
page.setDefaultTimeout(120000);
await page.waitForTimeout(1500);
const ev = (f, a) => page.evaluate(f, a);
await ev(() => { const A = window.__AH; A.manual = true; A.noAmbient = true; });
const shot = async (n, hour = 13) => { await ev((h) => { const A = window.__AH; A.game.hour = h; for (let i = 0; i < 3; i++) A.frame(0.016); }, hour); await page.screenshot({ path: `${SH}/${n}.png` }); };
const V = (x, y, z) => ({ x, y, z });
await ev(() => { const A = window.__AH; A.player.pos.set(0, 0, 18); });
await ev(() => { const A = window.__AH, T = A.scene.children[0].position.constructor; A.camOverride = { pos: new T(0, 34, 46), look: new T(0, 0, -2) }; });
await shot('town_overview_day', 13); await shot('town_overview_night', 21.5);
await ev(() => { const A = window.__AH, T = A.scene.children[0].position.constructor; A.camOverride = { pos: new T(3, 4.2, 15), look: new T(0, 3.2, 0) }; });
await shot('fountain_close_dusk', 19.2); await shot('fountain_close_day', 12);
await ev(() => { window.__AH.camOverride = null; });
const ids = JSON.parse(process.env.ROOMS || '["home","green","rune","tavern"]');
for (const id of ids) {
  await ev(async (id) => { const A = window.__AH; if (A.inside) A.exitBuilding(); await A.enterBuilding(A.world.buildings.get(id)); for (let i = 0; i < 30; i++) A.frame(0.03); }, id);
  await page.waitForTimeout(900);
  await shot('interior_' + id, 13);
}
console.log(JSON.stringify(await ev(() => { const A = window.__AH; return { buildings: [...A.world.buildings.keys()], rooms: [...A.interiors.rooms.values()].map((r) => [r.id, r.pieces.length, r.smart.length]), errors: A.errors }; })));
console.log('logs', logs.filter((l) => !/GPU stall|swiftshader|ReadPixels/i.test(l)));
await browser.close(); srv.close();
