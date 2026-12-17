// A test exe or APK took the dev branch's number (0.5.4) while the newest
// release was 0.5.7, so it opened on "Yeni versiya hazırdır" and would have
// swapped itself for the real one (2026-12-16). A test build is numbered one
// above the newest release; a production build keeps package.json's number.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error plain .mjs build script, no types
import { testVersion } from '../scripts/test-version.mjs';

describe('a test build number', () => {
  it('is one above the newest release when the branch trails it', () => {
    expect(testVersion('0.5.4', 'v0.5.7')).toBe('0.5.8');
    expect(testVersion('0.5.4', 'v0.10.0')).toBe('0.10.1');
    expect(testVersion('0.9.9', 'v1.0.0')).toBe('1.0.1');
  });

  it('is one above package.json when the branch is ahead or the release is unknown', () => {
    expect(testVersion('0.5.9', 'v0.5.7')).toBe('0.5.10');
    expect(testVersion('0.5.7', 'v0.5.7')).toBe('0.5.8');
    expect(testVersion('0.5.4', null)).toBe('0.5.5');
    expect(testVersion('0.5.4', 'apk-3')).toBe('0.5.5');
  });

  it('both builds number a test build before building, and never a tag', () => {
    const desktop = readFileSync('.github/workflows/desktop.yml', 'utf8');
    const step = desktop.indexOf('node scripts/test-version.mjs');
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(desktop.indexOf('npx electron-builder'));
    expect(desktop.slice(desktop.lastIndexOf('- name:', step), step)).toContain("!startsWith(github.ref, 'refs/tags/')");

    const android = readFileSync('.github/workflows/android.yml', 'utf8');
    const astep = android.indexOf('node scripts/test-version.mjs "$SITE"');
    expect(astep).toBeGreaterThan(0);
    expect(astep).toBeLessThan(android.indexOf('./gradlew'));
    // The site is the one "Pick the database" chose: blank for a release.
    expect(android).toContain('echo "SITE=$site" >> "$GITHUB_ENV"');
  });
});
