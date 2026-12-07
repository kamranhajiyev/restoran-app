// 2026-10-29: a set was one line at one sex. "Set 2" printed in the kitchen and
// the bar never heard about the Fanta inside it. Now each part goes to the sex
// that makes it, on the slip, on the sex screen and in the seller's "hazır".

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lineReady, menuIndex, prepLines, readyStationIds, sliceForStation, stationsForItem } from '@/lib/stations';
import type { MenuItem, OrderItem, Station } from '@/types';

const stations = [
  { id: 'kitchen', name: 'Mətbəx' },
  { id: 'bar', name: 'Bar' },
] as Station[];

const menu: MenuItem[] = [
  { id: 'plov', name: 'Plov', price: 10, category: 'X', stationId: 'kitchen',
    variants: [{ id: 'q', name: 'qulyaj', price: 10 }] },
  { id: 'fanta', name: 'Fanta', price: 2, category: 'X', stationId: 'bar' },
  { id: 'su', name: 'Su', price: 1, category: 'X', stationId: null },
  { id: 'set2', name: 'Set 2', price: 12, category: 'X', stationId: 'kitchen', kind: 'set',
    setItems: [{ id: 'plov', qty: 1, variantId: 'q' }, { id: 'fanta', qty: 2 }] },
  { id: 'empty', name: 'Old set', price: 5, category: 'X', stationId: 'bar', kind: 'set',
    setItems: [{ id: 'gone', qty: 1 }] },
] as MenuItem[];
const byId = menuIndex(menu);

const line = (id: string, quantity: number, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ id: `row-${id}`, menuItem: { ...byId.get(id)!, name: byId.get(id)!.name }, quantity, ...extra });

describe('a set at the sexes', () => {
  // A part is named with its size only; its set rides in inSet, so a ticket
  // prints it under the set's name instead of repeating it on every part.
  it('goes as its parts, each to its own sex, named with size, with its set beside', () => {
    const lines = prepLines(line('set2', 2, { modifiers: 'acısız' }), byId, stations);
    expect(lines.map(l => [l.stationId, l.item.menuItem.name, l.item.quantity, l.item.modifiers])).toEqual([
      ['kitchen', 'Plov · qulyaj', 2, 'acısız'],
      ['bar', 'Fanta', 4, 'acısız'],
    ]);
    expect(lines.map(l => l.item.inSet)).toEqual([
      { name: 'Set 2', qty: 2, key: 'row-set2' }, { name: 'Set 2', qty: 2, key: 'row-set2' },
    ]);
    expect(new Set(lines.map(l => l.item.id)).size).toBe(2);
  });

  // 2026-12-07: a dish with no sex went to the first sex, so its ticket failed
  // whenever that printer was off and the seller saw "Sexə çıxmadı" for it.
  it('leaves a dish as it was, and a dish with no sex goes nowhere', () => {
    expect(stationsForItem(line('fanta', 1), byId, stations)).toEqual(['bar']);
    expect(stationsForItem(line('su', 1), byId, stations)).toEqual([]);
    expect(prepLines(line('su', 1), byId, stations)).toEqual([]);
  });

  it('leaves out a set part with no sex, and keeps the rest', () => {
    const m = menuIndex([...menu, { id: 'set3', name: 'Set 3', price: 3, category: 'X', stationId: 'kitchen', kind: 'set',
      setItems: [{ id: 'su', qty: 1 }, { id: 'fanta', qty: 1 }] } as MenuItem]);
    const l = { id: 'row-set3', menuItem: m.get('set3')!, quantity: 1 } as OrderItem;
    expect(prepLines(l, m, stations).map(x => [x.stationId, x.item.menuItem.name])).toEqual([['bar', 'Fanta']]);
  });

  it('the server ticket makes no line for a dish with no sex', () => {
    const sql = readFileSync('supabase/migrations/20261123_no_sex_no_ticket.sql', 'utf8');
    const fn = sql.split('function public.prep_lines(')[1];
    expect(fn).not.toMatch(/coalesce\(pm\.station_id, \(select id from first_station\)\)/);
    expect(fn).not.toMatch(/coalesce\(\(select mi\.station_id from mi\), \(select id from first_station\)\)/);
    expect(fn).toMatch(/where own\.station_id is not null/);
    expect(sql).toMatch(/revoke execute on function public\.prep_lines\([^)]*\) from public, anon, authenticated/);
  });

  it('goes whole to its own sex when nothing inside is left', () => {
    expect(prepLines(line('empty', 1), byId, stations).map(l => [l.stationId, l.item.menuItem.name]))
      .toEqual([['bar', 'Old set']]);
  });

  it('shows each sex screen only its part', () => {
    const order = { items: [line('set2', 1)], removedItems: [], createdAt: '2026-10-29T10:00:00Z' };
    expect(sliceForStation(order, 'bar', byId, stations).items.map(i => i.menuItem.name)).toEqual(['Fanta']);
    expect(sliceForStation(order, 'kitchen', byId, stations).items.map(i => i.menuItem.name)).toEqual(['Plov · qulyaj']);
  });

  it('is ready for the seller only when every sex is', () => {
    const set = line('set2', 1);
    expect(lineReady(set, new Set(['kitchen']), byId, stations)).toBe(false);
    expect(lineReady(set, new Set(['kitchen', 'bar']), byId, stations)).toBe(true);
  });

  it('re-opens the bar when a set is added after the bar said done', () => {
    const order = { id: 'o1', items: [line('set2', 1, { createdAt: '2026-10-29T10:05:00Z' })] };
    const rows = [{ orderId: 'o1', stationId: 'bar', readyAt: '2026-10-29T10:00:00Z' }];
    expect(readyStationIds(order, rows, byId, stations).has('bar')).toBe(false);
  });
});

describe('every screen splits the same way', () => {
  it('the seller and the till printing read the shared rule, not the set\'s own sex', () => {
    const seller = readFileSync('app/seller/page.tsx', 'utf8');
    expect(seller).not.toMatch(/stationForItem\(/);
    expect(seller).toMatch(/lineReady\(item, ready, menuById, stations\)/);
    const print = readFileSync('lib/desktopPrint.ts', 'utf8');
    expect(print).not.toMatch(/resolveStationId\(/);
    expect(print).toMatch(/prepLines\(oi, menuById, stations\)/);
    expect(print).toMatch(/printedStationIds: done/);
  });

  it('the exe and APK get what is inside each set, or they would print it whole', () => {
    const route = readFileSync('app/api/public-menu/route.ts', 'utf8');
    expect(route).toMatch(/\.select\('[^']*\bset_items\b/);
    expect(route).toMatch(/setItems:/);
  });

  it('every saved line keeps all the sexes it printed at', () => {
    for (const f of ['app/api/add-order/route.ts', 'app/api/add-order-items/route.ts', 'lib/store.ts']) {
      const src = readFileSync(f, 'utf8');
      expect(src.match(/printed_station_id:/g)?.length, f).toBe(src.match(/printed_station_ids:/g)?.length);
    }
  });

  it('every server ticket reads prep_lines', () => {
    const sql = readFileSync('supabase/migrations/20261101_set_parts_to_stations.sql', 'utf8');
    for (const fn of ['insert', 'ghost', 'removed', 'delete', 'order_cancel', 'table_move']) {
      const body = sql.split(`function public.enqueue_print_jobs_${fn}()`)[1].split('end $function$')[0];
      expect(body, fn).toMatch(/prep_lines\(/);
      expect(body, fn).not.toMatch(/mi\.station_id/);
    }
    const remove = sql.split('function public.remove_order_items(')[1];
    expect(remove).toMatch(/prep_lines\(/);
    expect(sql).toMatch(/st\.id = any\(coalesce\(n\.printed_station_ids/);
    expect(sql).toMatch(/revoke execute on function public\.prep_lines\([^)]*\) from public, anon, authenticated/);
  });
});

// Test Restoran, 2026-10-29: Set 1 held a Dolma deleted since. The menu list
// left it out, so nobody saw it, and the kitchen never heard of the Dolma.
describe('a set holding a deleted item', () => {
  it('shows it, in red, so the owner can fix it', async () => {
    const { setLine, setNeedsFix } = await import('@/lib/set-items');
    const parts = [{ id: 'fanta', qty: 1 }, { id: 'gone', qty: 1 }];
    expect(setLine(parts, menu)).toBe('Fanta × 1 · Silinmiş məhsul × 1');
    expect(setNeedsFix(parts, menu)).toBe(true);
    expect(setNeedsFix([{ id: 'fanta', qty: 1 }], menu)).toBe(false);
    expect(setNeedsFix([{ id: 'plov', qty: 1 }], menu)).toBe(true);   // size not picked
    const admin = readFileSync('app/admin/page.tsx', 'utf8');
    expect(admin).toMatch(/setNeedsFix\(item\.setItems, menu\) \? 'text-red-600/);
  });

  it('cannot be saved', () => {
    const admin = readFileSync('app/admin/page.tsx', 'utf8');
    const submit = admin.slice(admin.indexOf('e.preventDefault();\n    // A deleted part'));
    expect(submit.slice(0, 400)).toMatch(/form\.setItems\.some\(p => !menu\.some\(m => m\.id === p\.id\)\)\) \{\s*setDialog\([^;]*\);\s*return;/);
  });
});

// Natiq, Test Restoran, 2026-10-29: a set made after the sex screen loaded its
// menu showed at no sex; the screen only learns the menu over realtime.
describe('a dish the sex screen does not know yet', () => {
  it('is found, so the screen reloads its menu', async () => {
    const { unknownMenuIds } = await import('@/lib/stations');
    const orders = [{ items: [line('fanta', 1), { menuItem: { id: 'new-set', name: 'Set 3' } as MenuItem, quantity: 1 }] }];
    expect(unknownMenuIds(orders, byId)).toEqual(['new-set']);
    expect(unknownMenuIds([{ items: [line('set2', 1)] }], byId)).toEqual([]);
  });

  it('makes the sex screen ask for the menu again', () => {
    const page = readFileSync('app/station/page.tsx', 'utf8');
    expect(page).toMatch(/unknownMenuIds\(orders, menuById\)/);
    expect(page).toMatch(/fetchMenuOrNull\(\)\.then\(m => \{\s*if \(m\) setMenu\(m\);/);
  });
});
