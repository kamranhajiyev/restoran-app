// A test exe or APK is numbered one above the newest real release.
//
// The tills update themselves from the newest published release
// (electron/updater.ts, android/…/Updater.java) when its number is higher than
// their own. A test build took package.json's number, which on the dev branch
// trails main's, so a fresh test exe opened on "Yeni versiya hazırdır" and
// would have swapped itself for the real one, without the change under test
// (2026-12-16). Numbered latest + 1, it finds nothing newer until the next
// real release, and the next test build is numbered above that one again.
//
// Production builds (blank site or the production site) keep package.json's
// number: a release's tag must match it (desktop.yml).
//
// Used by .github/workflows/desktop.yml and android.yml, before the build:
//   node scripts/test-version.mjs "<site>"
// with GITHUB_TOKEN set. Rewrites package.json's version
// in the build's own checkout only; nothing is committed.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isProductionSite } from './pick-database.mjs';

/** Where the tills look for updates: the same repo as in both updaters. */
export const RELEASES_REPO = 'kamranhajiyev/possiblle-releases';

const parse = v => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? '').trim());
  return m ? m.slice(1).map(Number) : null;
};

/** One patch above the higher of package.json's number and the latest release. */
export function testVersion(current, latestTag) {
  const a = parse(current);
  if (!a) throw new Error(`package.json version "${current}" is not x.y.z`);
  const b = parse(latestTag);
  const top = b && (b[0] - a[0] || b[1] - a[1] || b[2] - a[2]) > 0 ? b : a;
  return `${top[0]}.${top[1]}.${top[2] + 1}`;
}

async function latestRelease() {
  const res = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, {
    headers: {
      Accept: 'application/vnd.github+json',
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
  });
  if (!res.ok) return null;
  return (await res.json()).tag_name ?? null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = process.argv[2] ?? '';
  if (isProductionSite(site)) {
    console.log('production build: version stays as package.json says');
  } else {
    const file = new URL('../package.json', import.meta.url);
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    const latest = await latestRelease();
    if (!latest) console.log('::warning::latest release not read; numbering above package.json');
    const was = pkg.version;
    pkg.version = testVersion(was, latest);
    writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
    console.log(`test build: ${pkg.version} (latest release ${latest ?? '?'}, package.json says ${was})`);
  }
}
