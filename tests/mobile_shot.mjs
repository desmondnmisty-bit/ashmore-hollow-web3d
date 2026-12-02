import { serve } from '../tools/serve.mjs'; import { launch } from './chrome.mjs';
const srv = await serve(8151, 'release'); const { browser, page, logs } = await launch({ width: 844, height: 390 });
await page.goto('http://127.0.0.1:8151/index.html?touch=1&shot=1'); await page.waitForFunction(() => window.__AH?.ready);
await page.click('text=Play'); await page.waitForFunction(() => window.__AH.npcsReady && window.__AH.buildingsReady, null, { timeout: 90000 });
await page.waitForTimeout(1500);
// drive the on-screen stick with real pointer events
const box = await page.evaluate(() => { const r = document.querySelector('div[style*="touch-action"]').getBoundingClientRect(); return { x: r.x, y: r.y }; });
const z0 = await page.evaluate(() => window.__AH.player.pos.z);
await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 5, { steps: 4 }); await page.waitForTimeout(1500); 
const z1 = await page.evaluate(() => window.__AH.player.pos.z); await page.mouse.up();
console.log('touch stick moved player z', z0.toFixed(2), '->', z1.toFixed(2));
await page.screenshot({ path: '/workspace/ah_web_port_shots/11_mobile_landscape.png' });
console.log(logs); await browser.close(); srv.close();
