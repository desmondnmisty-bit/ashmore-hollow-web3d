// Loads the live GitHub Pages build, checks errors, audio under the subpath, and the new features. node tests/live_check.mjs
import { launch } from './chrome.mjs';
const URL_ = process.env.URL || 'https://desmondnmisty-bit.github.io/ashmore-hollow-web3d/';
const { browser, page, logs } = await launch({ width: 1024, height: 576 });
page.setDefaultTimeout(240000);
const audio = []; page.on('response', (r) => { if (/\.(ogg|mp3|wav|m4a)(\?|$)/.test(r.url())) audio.push([r.status(), r.url()]); });
await page.goto(URL_ + '?v=' + Date.now());
await page.waitForFunction(() => window.__AH?.ready);
await page.click('text=Play');
await page.waitForFunction(() => window.__AH.npcsReady && window.__AH.buildingsReady);
const r = await page.evaluate(async () => { const A = window.__AH; A.manual = true; const out = { buildings: A.world.buildings.size, fountain: !!A.world.colliders.find((c) => c.name === 'fountain') };
  await A.enterBuilding(A.world.buildings.get('home')); await new Promise((r) => setTimeout(r, 400)); for (let i = 0; i < 5; i++) A.frame(1 / 30);
  out.home = A.inside?.pieces.length; out.errors = A.errors; return out; });
await page.waitForTimeout(500); await page.screenshot({ path: '/workspace/ah_web_parity/shots/live_home.png' });
const bad = audio.filter(([s, u]) => s >= 400 || !u.includes('/ashmore-hollow-web3d/'));
console.log(JSON.stringify({ ...r, audioFiles: audio.length, audioBad: bad, sample: audio.slice(0, 2), logs: logs.filter((l) => !/GPU stall|swiftshader|ReadPixels/i.test(l)) }, null, 1));
await browser.close();
