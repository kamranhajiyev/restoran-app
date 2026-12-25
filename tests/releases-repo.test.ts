// The tills download updates without a login, so they must look in the public
// repo that holds only installers. Pointed at the code's repo, they stop
// updating the day it is made private (2026-12-25).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELEASES_REPO } from '../scripts/test-version.mjs';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('updates come from the public releases repo', () => {
  it('is not the repo with the code', () => {
    expect(RELEASES_REPO).toBe('kamranhajiyev/possiblle-releases');
  });

  it.each(['electron/updater.ts', 'android/app/src/direct/java/com/possiblle/pos/Updater.java'])(
    '%s looks there',
    file => {
      expect(/REPO = ['"]([^'"]+)['"]/.exec(read(file))?.[1]).toBe(RELEASES_REPO);
    },
  );

  // Every draft made in the code's repo has a twin where the tills look.
  it.each([
    ['.github/workflows/desktop.yml', 1],
    ['.github/workflows/android.yml', 2],
  ])('%s puts each release there too', (file, twins) => {
    const steps = read(file).split(/\n(?= {6}- )/).filter(s => s.includes('softprops/action-gh-release'));
    const there = steps.filter(s => s.includes(`repository: ${RELEASES_REPO}`));
    expect(there).toHaveLength(twins);
    expect(steps).toHaveLength(twins * 2);
    for (const s of there) {
      expect(s).toContain('token: ${{ secrets.RELEASES_TOKEN }}');
      expect(s).toContain('tag_name:');
      expect(s).toContain('draft: true');
    }
  });
});
