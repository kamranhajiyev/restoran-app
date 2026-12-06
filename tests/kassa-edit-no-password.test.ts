// Owner's wish, 2026-12-06: correcting a shift in admin Kassa asked for the
// password first. It must open straight away, and every correction must still
// show who made it and when.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync('app/admin/page.tsx', 'utf8');
const body = (name: string) => {
  const start = page.indexOf(`function ${name}(`);
  expect(start, name).toBeGreaterThan(-1);
  const next = page.indexOf('\n  }\n', start);
  return page.slice(start, next);
};

describe('admin Kassa corrections', () => {
  it('open without a password box', () => {
    expect(page).not.toMatch(/requireKassaUnlock|kassaPwPrompt|kassaEditUnlocked/);
    for (const f of ['startMovementEdit', 'handleDeleteMovement', 'startTotalsEdit', 'saveMovementEdit', 'saveTotalsEdit']) {
      expect(body(f), f).not.toMatch(/verifyPassword/);
    }
  });

  it('still send the signed-in name with every correction', () => {
    expect(body('saveMovementEdit')).toMatch(/updateShiftMovement\([\s\S]*adminName/);
    expect(body('handleDeleteMovement')).toMatch(/deleteShiftMovement\([^)]*adminName/);
    expect(body('saveTotalsEdit')).toMatch(/correctShiftTotals\([\s\S]*adminName/);
  });

  it('still show who and when under the shift', () => {
    const trail = body('renderEditTrail');
    expect(trail).toMatch(/e\.by/);
    expect(trail).toMatch(/formatDayMonthTime\(e\.at/);
  });
});
