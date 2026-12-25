// A till window that went white.
//
// İXLAS CAFE, 2026-12-23: the exe's window turned white again and again and only
// closing and opening it helped. When Chromium loses the page's process (out of
// memory, an antivirus, a driver) the window stays open with nothing in it, and
// nobody is told. So the page is loaded again by itself, and what happened is
// written to crash-log.txt beside the till's database, to be sent to us.
//
// The log is times, version, memory and Chromium's own reason. Never an address:
// a page's address can carry the terminal link.

import fs from 'node:fs';
import path from 'node:path';

export const LOG_NAME = 'crash-log.txt';
const LOG_MAX_BYTES = 200_000;

const QUICK_MS = 500;
const SLOW_MS = 30_000;
const WINDOW_MS = 60_000;
const QUICK_TRIES = 3;

/**
 * How long to wait before loading the page again. At once for the first few in
 * a minute; a page that dies every time it opens is then tried slowly, so the
 * PC is not kept busy, but never given up on.
 */
export function reloadDelay(crashes: number[], now: number): number {
  return crashes.filter(t => now - t < WINDOW_MS).length <= QUICK_TRIES ? QUICK_MS : SLOW_MS;
}

/** Add a line. A log that cannot be written must never stop the till. */
export function writeLog(dir: string, line: string, now: Date = new Date()): void {
  try {
    const file = path.join(dir, LOG_NAME);
    if (fs.existsSync(file) && fs.statSync(file).size > LOG_MAX_BYTES) {
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(-LOG_MAX_BYTES / 2), 'utf8');
    }
    fs.appendFileSync(file, `${now.toISOString()} ${line}\r\n`, 'utf8');
  } catch {
    // Disk full, or the file held by another program.
  }
}

/** The parts of a BrowserWindow this needs. */
export interface CrashWindow {
  isDestroyed(): boolean;
  on(event: 'unresponsive' | 'responsive', listener: () => void): unknown;
  webContents: {
    reload(): void;
    on(event: 'render-process-gone', listener: (e: unknown, d: { reason: string; exitCode: number }) => void): unknown;
    on(event: 'did-finish-load', listener: () => void): unknown;
  };
}

export function recoverFromCrash(win: CrashWindow, log: (line: string) => void): void {
  let crashes: number[] = [];
  let waiting: ReturnType<typeof setTimeout> | undefined;

  win.webContents.on('render-process-gone', (_e, { reason, exitCode }) => {
    log(`page process gone: ${reason} (${exitCode})`);
    // The window being closed, not a crash.
    if (reason === 'clean-exit' || win.isDestroyed()) return;

    const now = Date.now();
    crashes = [...crashes.filter(t => now - t < WINDOW_MS), now];
    if (waiting) clearTimeout(waiting);
    waiting = setTimeout(() => {
      waiting = undefined;
      if (win.isDestroyed()) return;
      log('loading the page again');
      win.webContents.reload();
    }, reloadDelay(crashes, now));
  });

  // A load with no "gone" line before it is somebody pressing Ctrl+R: the window
  // was white while its page was alive, which points at the graphics driver.
  win.webContents.on('did-finish-load', () => {
    // Ctrl+R during the wait already brought the page back; a second load would
    // throw away what the waiter has started since.
    if (waiting) { clearTimeout(waiting); waiting = undefined; }
    log('page loaded');
  });

  // Only written down. A busy page usually comes back, and reloading it would
  // lose the cart the waiter is filling.
  win.on('unresponsive', () => log('page not answering'));
  win.on('responsive', () => log('page answering again'));
}
