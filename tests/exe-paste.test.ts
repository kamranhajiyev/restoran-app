// 2026-12-12: in the exe a right click did nothing, so the till link could only
// be pasted with Ctrl+V. The exe now has a Kəs / Kopyala / Yapışdır menu in
// every box, and the link screen a "Yapışdır" button.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { editMenuTemplate, type ClickedSpot } from '../electron/edit-menu';

const flags = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
const spot = (s: Partial<ClickedSpot>): ClickedSpot => ({ isEditable: false, selectionText: '', editFlags: flags, ...s });

describe('right click in the exe', () => {
  it('offers Yapışdır in a box', () => {
    const menu = editMenuTemplate(spot({ isEditable: true }))!;
    expect(menu.map(i => i.role).filter(Boolean)).toEqual(['cut', 'copy', 'paste', 'selectAll']);
    expect(menu.find(i => i.role === 'paste')!.label).toBe('Yapışdır');
  });

  it('offers only Kopyala over selected text', () => {
    expect(editMenuTemplate(spot({ selectionText: '45 ₼' }))!.map(i => i.role)).toEqual(['copy']);
  });

  it('shows nothing anywhere else', () => {
    expect(editMenuTemplate(spot({}))).toBeNull();
  });

  it('is wired to the window', () => {
    const main = readFileSync('electron/main.ts', 'utf8');
    expect(main).toMatch(/'context-menu'[\s\S]*editMenuTemplate/);
    expect(main).toContain("ipcMain.handle('clipboard:read'");
    expect(readFileSync('electron/preload.ts', 'utf8')).toContain("invoke('clipboard:read')");
  });
});

describe('the Yapışdır button', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('reads through the exe in the exe', async () => {
    vi.stubGlobal('window', { posNative: { readClipboard: async () => '  https://x/s/a/b \n' } });
    const { readPasted } = await import('@/lib/paste');
    expect(await readPasted()).toBe('https://x/s/a/b');
  });

  it('reads through the browser elsewhere', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { clipboard: { readText: async () => '/s/a/b' } });
    const { readPasted } = await import('@/lib/paste');
    expect(await readPasted()).toBe('/s/a/b');
  });

  it('gives null when the browser says no', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { clipboard: { readText: async () => { throw new Error('denied'); } } });
    const { readPasted } = await import('@/lib/paste');
    expect(await readPasted()).toBeNull();
  });

  it('tells a phone to long-press, not Ctrl+V', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { pasteHint } = await import('@/lib/paste');
    expect(pasteHint()).toContain('uzun basıb');
    expect(pasteHint()).not.toContain('Ctrl+V');
  });

  it('tells a computer and the exe Ctrl+V', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    let { pasteHint } = await import('@/lib/paste');
    expect(pasteHint()).toContain('Ctrl+V');
    vi.resetModules();
    vi.stubGlobal('window', { posNative: { isDesktop: true }, matchMedia: () => ({ matches: true }) });
    ({ pasteHint } = await import('@/lib/paste'));
    expect(pasteHint()).toContain('Ctrl+V');
  });

  it('the APK: tells the tablet to long-press, though it calls itself desktop', async () => {
    vi.stubGlobal('window', { PosAndroid: {}, posNative: { isDesktop: true }, matchMedia: () => ({ matches: true }) });
    const { pasteHint } = await import('@/lib/paste');
    expect(pasteHint()).toContain('uzun basıb');
  });

  it('the APK reads the clipboard through its own Java side', async () => {
    const { androidNative } = await import('@/lib/android-bridge');
    const win: Record<string, unknown> = { btoa: (s: string) => s };
    win.PosAndroid = {
      print() {}, scan() {},
      // Java answers later, through window.__posAndroid
      readClipboard(id: string) { setTimeout(() => (win.__posAndroid as (i: string, e: null, r: string) => void)(id, null, ' https://x/s/a/b ')); },
    };
    const native = androidNative(win as never);
    vi.stubGlobal('window', { posNative: native });
    const { readPasted } = await import('@/lib/paste');
    expect(await readPasted()).toBe('https://x/s/a/b');
    expect(readFileSync('android/app/src/main/java/com/possiblle/pos/PrinterBridge.java', 'utf8'))
      .toMatch(/@JavascriptInterface\s+public void readClipboard\(final String id\)/);
  });

  it('an older APK without it has no readClipboard, and falls back to the browser', async () => {
    const { androidNative } = await import('@/lib/android-bridge');
    const native = androidNative({ PosAndroid: { print() {}, scan() {} }, btoa: (s: string) => s } as never);
    expect(native.readClipboard).toBeUndefined();
  });

  it('is on the link screen', () => {
    expect(readFileSync('components/TillLink.tsx', 'utf8')).toContain('setError(pasteHint())');
    expect(readFileSync('components/TillLink.tsx', 'utf8')).toMatch(/onClick=\{paste\}/);
  });
});
