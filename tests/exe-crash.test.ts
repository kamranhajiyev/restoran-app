import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOG_NAME, recoverFromCrash, reloadDelay, writeLog, type CrashWindow } from '../electron/crash-recovery';

// İXLAS CAFE, 2026-12-23: the exe's window went white and stayed white.

function fakeWindow() {
  const on: Record<string, (...a: unknown[]) => void> = {};
  const listen = (name: string, fn: (...a: never[]) => void) => { on[name] = fn as (...a: unknown[]) => void; };
  const state = { destroyed: false };
  const reload = vi.fn();
  const win = { isDestroyed: () => state.destroyed, on: listen, webContents: { reload, on: listen } } as unknown as CrashWindow;
  return { win, reload, state, fire: (name: string, ...a: unknown[]) => on[name](...a) };
}

describe('a page that died is loaded again', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each(['crashed', 'oom', 'killed'])('%s: reloads and writes the reason', reason => {
    const w = fakeWindow();
    const lines: string[] = [];
    recoverFromCrash(w.win, l => lines.push(l));
    w.fire('render-process-gone', {}, { reason, exitCode: 5 });
    vi.advanceTimersByTime(1_000);
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(lines[0]).toBe(`page process gone: ${reason} (5)`);
  });

  it('leaves a closed window alone', () => {
    const w = fakeWindow();
    recoverFromCrash(w.win, () => {});
    w.fire('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
    w.fire('render-process-gone', {}, { reason: 'crashed', exitCode: 5 });
    w.state.destroyed = true;
    vi.advanceTimersByTime(60_000);
    expect(w.reload).not.toHaveBeenCalled();
  });

  it('does not reload over a page that Ctrl+R already brought back', () => {
    const w = fakeWindow();
    recoverFromCrash(w.win, () => {});
    w.fire('render-process-gone', {}, { reason: 'crashed', exitCode: 5 });
    w.fire('did-finish-load');
    vi.advanceTimersByTime(60_000);
    expect(w.reload).not.toHaveBeenCalled();
  });

  it('never reloads a page that is only busy: its cart would be lost', () => {
    const w = fakeWindow();
    recoverFromCrash(w.win, () => {});
    w.fire('unresponsive');
    vi.advanceTimersByTime(600_000);
    expect(w.reload).not.toHaveBeenCalled();
  });

  it('slows down after three crashes in a minute, and is quick again later', () => {
    const now = 1_000_000;
    expect(reloadDelay([now], now)).toBeLessThan(1_000);
    expect(reloadDelay([now - 3, now - 2, now - 1, now], now)).toBe(30_000);
    expect(reloadDelay([now - 90_000, now - 80_000, now - 70_000, now], now)).toBeLessThan(1_000);
  });
});

describe('crash-log.txt', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-crash-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('adds lines and does not grow for ever', () => {
    writeLog(dir, 'one');
    writeLog(dir, 'two');
    const file = path.join(dir, LOG_NAME);
    expect(fs.readFileSync(file, 'utf8')).toMatch(/ one\r\n.* two\r\n$/);
    fs.writeFileSync(file, 'x'.repeat(300_000));
    writeLog(dir, 'last');
    expect(fs.statSync(file).size).toBeLessThan(150_000);
    expect(fs.readFileSync(file, 'utf8')).toMatch(/ last\r\n$/);
  });

  it('a folder it cannot write to does not stop the till', () => {
    expect(() => writeLog(path.join(dir, 'missing'), 'x')).not.toThrow();
  });
});

it('the exe window uses it', () => {
  const main = fs.readFileSync(path.join(__dirname, '../electron/main.ts'), 'utf8');
  expect(main).toContain('recoverFromCrash(win, logCrash)');
});
