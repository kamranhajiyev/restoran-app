// Builds the menu extension into out-extension/ (load it in Chrome:
// chrome://extensions → Developer mode → Load unpacked → that folder).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'out-extension');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);

await build({
  entryPoints: [path.join(root, 'extension/popup.ts')],
  outfile: path.join(out, 'popup.js'),
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome110',
  alias: { '@': root },
  logLevel: 'warning',
});
for (const f of ['manifest.json', 'popup.html']) fs.copyFileSync(path.join(root, 'extension', f), path.join(out, f));
console.log(`✓ Extension built → ${out}`);
