// Customers, 2026-12: after an update the desktop icon was sometimes gone.
// The installer never makes a new desktop shortcut during an update, it only
// keeps the old one; an update that stops halfway (PC switched off, antivirus
// holding a file) loses it for good. So the app itself puts it back on the
// first start after an update.
//
// Only when it is missing: an existing shortcut may carry --url= / --api= for
// that machine, and is never overwritten. An install "for all users" keeps it
// on the shared desktop (C:\Users\Public\Desktop); looking only on the user's
// own made a second icon after every update (review, 2026-12-13).

import path from 'node:path';

export const SHORTCUT_NAME = 'Possiblle POS';
export const APP_ID = 'com.possiblle.pos';

export interface ShortcutDeps {
  desktopDir: string;
  /** The all-users desktop (%PUBLIC%\Desktop), when Windows names one. */
  sharedDesktopDir?: string;
  exePath: string;
  exists: (file: string) => boolean;
  write: (file: string, options: { target: string; icon: string; iconIndex: number; appUserModelId: string }) => boolean;
}

/** Returns true when it made a new shortcut. */
export function restoreDesktopShortcut(deps: ShortcutDeps): boolean {
  const file = path.join(deps.desktopDir, `${SHORTCUT_NAME}.lnk`);
  if (deps.exists(file)) return false;
  if (deps.sharedDesktopDir && deps.exists(path.join(deps.sharedDesktopDir, `${SHORTCUT_NAME}.lnk`))) return false;
  try {
    return deps.write(file, {
      target: deps.exePath,
      icon: deps.exePath,
      iconIndex: 0,
      appUserModelId: APP_ID,
    });
  } catch {
    // A locked or redirected desktop: the till must still open.
    return false;
  }
}
