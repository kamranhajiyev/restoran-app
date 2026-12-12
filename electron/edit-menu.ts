// Right click in the exe.
//
// Electron shows no menu on a right click, so in the exe a box could only be
// pasted into with Ctrl+V — and a manager setting up a till would right-click
// the link box, see nothing, and be stuck (2026-12-12). A browser gives this
// menu for free; this gives the exe the same one, in Azerbaijani.
//
// Only in a box, or over selected text: everywhere else a right click stays
// what it was, nothing.

import type { MenuItemConstructorOptions } from 'electron';

/** What Electron tells us about the spot that was right-clicked. */
export interface ClickedSpot {
  isEditable: boolean;
  selectionText: string;
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
}

/** The menu for that spot, or null for no menu at all. */
export function editMenuTemplate(spot: ClickedSpot): MenuItemConstructorOptions[] | null {
  const f = spot.editFlags;
  if (spot.isEditable) {
    return [
      { role: 'cut', label: 'Kəs', enabled: f.canCut },
      { role: 'copy', label: 'Kopyala', enabled: f.canCopy },
      { role: 'paste', label: 'Yapışdır', enabled: f.canPaste },
      { type: 'separator' },
      { role: 'selectAll', label: 'Hamısını seç', enabled: f.canSelectAll },
    ];
  }
  if (spot.selectionText.trim()) {
    return [{ role: 'copy', label: 'Kopyala', enabled: f.canCopy }];
  }
  return null;
}
