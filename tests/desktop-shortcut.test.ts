// Customers, 2026-12: after an exe update the desktop icon was sometimes gone.
// The app now puts it back after an update, but never touches one that exists.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { restoreDesktopShortcut } from '../electron/desktop-shortcut';

const desk = path.join('C:', 'Users', 'kassa', 'Desktop');
const lnk = path.join(desk, 'Possiblle POS.lnk');
const exe = 'C:\\Users\\kassa\\AppData\\Local\\Programs\\possiblle-pos\\Possiblle POS.exe';

describe('desktop shortcut after an update', () => {
  it('makes the shortcut again when the update lost it', () => {
    const write = vi.fn(() => true);
    const made = restoreDesktopShortcut({ desktopDir: desk, exePath: exe, exists: () => false, write });
    expect(made).toBe(true);
    expect(write).toHaveBeenCalledWith(lnk, expect.objectContaining({ target: exe, appUserModelId: 'com.possiblle.pos' }));
  });

  it('never overwrites a shortcut that is there (it may carry --url=)', () => {
    const write = vi.fn(() => true);
    const made = restoreDesktopShortcut({ desktopDir: desk, exePath: exe, exists: f => f === lnk, write });
    expect(made).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });

  it('an install for all users keeps its icon on the shared desktop: no second icon', () => {
    const shared = path.join('C:', 'Users', 'Public', 'Desktop');
    const write = vi.fn(() => true);
    const made = restoreDesktopShortcut({
      desktopDir: desk, sharedDesktopDir: shared, exePath: exe,
      exists: f => f === path.join(shared, 'Possiblle POS.lnk'), write,
    });
    expect(made).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });

  it('the updater tells it where the shared desktop is', () => {
    expect(readFileSync('electron/updater.ts', 'utf8')).toMatch(/sharedDesktopDir: process\.env\.PUBLIC/);
  });

  it('a desktop it cannot write to does not stop the till', () => {
    const write = vi.fn(() => { throw new Error('EPERM'); });
    expect(restoreDesktopShortcut({ desktopDir: desk, exePath: exe, exists: () => false, write })).toBe(false);
  });

  it('uses the same name as the installer', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.build.productName).toBe('Possiblle POS');
    expect(pkg.build.appId).toBe('com.possiblle.pos');
  });

  it('the updater runs it on the first start after an update', () => {
    const src = readFileSync('electron/updater.ts', 'utf8');
    expect(src).toMatch(/if \(pending\?\.attempted\) \{\s*restoreDesktopShortcut\(/);
  });
});
