// npm run screens [path]: opens Chrome on a page that shows this site at
// several phone, tablet and laptop sizes side by side (app/dev-screens).
// Needs `npm run dev` running. Example: npm run screens -- /seller
import { spawn } from 'node:child_process';

const path = process.argv[2] ?? '/admin?tab=orders';
const url = `http://localhost:3000/dev-screens?path=${encodeURIComponent(path)}`;

try {
  await fetch('http://localhost:3000/dev-screens', { signal: AbortSignal.timeout(20000) });
} catch {
  console.log('The site is not running. Start it first with: npm run dev');
  process.exit(1);
}

spawn('open', ['-a', 'Google Chrome', url], { stdio: 'inherit' });
console.log(`Opened ${url}`);
