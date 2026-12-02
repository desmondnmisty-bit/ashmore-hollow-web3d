// Produces release/: minified single-file bundle (three.js included) + data/models/audio. `node tools/build.mjs`
import { build } from 'esbuild'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), pub = path.join(root, 'public'), out = path.join(root, 'release');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'src'), { recursive: true });
await build({ entryPoints: [path.join(pub, 'src/main.js')], outfile: path.join(out, 'src/app.js'), bundle: true, minify: true, format: 'esm', target: 'es2022', sourcemap: false, legalComments: 'none',
  alias: { three: path.join(pub, 'vendor/three.module.js'), 'three/addons': path.join(pub, 'vendor/addons') } });
for (const d of ['data', 'models', 'audio']) fs.cpSync(path.join(pub, d), path.join(out, d), { recursive: true });
let html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
html = html.replace(/<script type="importmap">.*?<\/script>\n?/s, '').replace('./src/main.js', './src/app.js');
fs.writeFileSync(path.join(out, 'index.html'), html);
const size = (p) => { let t = 0; const w = (q) => { for (const e of fs.readdirSync(q, { withFileTypes: true })) { const f = path.join(q, e.name); e.isDirectory() ? w(f) : (t += fs.statSync(f).size); } }; w(p); return t; };
const mb = (n) => (n / 1048576).toFixed(2) + ' MB';
console.log('release/', mb(size(out)), '| app.js', mb(fs.statSync(path.join(out, 'src/app.js')).size), '| models', mb(size(path.join(out, 'models'))), '| audio', mb(size(path.join(out, 'audio'))), '| data', mb(size(path.join(out, 'data'))));
