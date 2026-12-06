// Xan İzqara 2 (2026-12-06): on the owner's phone the admin order list had no
// time at all. The Vaxt column is desktop-only (hidden md:block) and nothing
// showed the time below 768px — not in the row, not in the opened order.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const admin = readFileSync('app/admin/page.tsx', 'utf8');

describe('admin lists show the time on phones too', () => {
  it('every desktop-only time column has a phone-only time beside it', () => {
    // A Vaxt cell: a "hidden md:block" span whose first content is a time.
    const desktopOnly = admin.match(/className="hidden md:block[^"]*"[^>]*>\s*(<span[^>]*>)?\{formatTime\(/g) ?? [];
    const phoneOnly = admin.match(/className="md:hidden[^"]*">\{formatTime\(/g) ?? [];
    expect(desktopOnly.length).toBeGreaterThan(0);
    expect(phoneOnly.length).toBeGreaterThanOrEqual(desktopOnly.length);
  });

  it('the order row puts the time before the number on phones', () => {
    expect(admin).toContain('<span className="md:hidden">{formatTime(order.createdAt, bizSettings.timezone)} · </span>');
  });

  it('only the time is added on phones: no Açıldı / Bağlandı line', () => {
    expect(admin).not.toContain('Açıldı:');
  });

  it('the status column holds only the status pill', () => {
    // A phone-only line once landed inside this cell and broke every row.
    const cell = admin.slice(admin.indexOf('{isShop && paidHow(order)'), admin.indexOf('<span className="text-right tabular-nums">', admin.indexOf('{isShop && paidHow(order)')));
    expect(cell).not.toContain('<p ');
  });
});
