// Natiq, 2026-12-01: printer switched off, three orders sent, and the red
// "Sexə çıxmadı — printer cavab vermir" never showed. It waited for all five of
// the queue's tries, was only looked for when the order list changed, and a
// till with only its terminal link never looked at all. Now one failed try
// shows it, the till's own failed print shows it at once, and a printer with
// no IP never does.

import type { SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isUnprinted, retryUnprinted, unprintedOrders } from '@/lib/print-failed';

type Call = { op: 'select' | 'update'; values?: unknown; filters: [string, string, unknown][] };

function fakeDb(rows: unknown[] = []) {
  const calls: Call[] = [];
  const db = {
    from: () => {
      const call: Call = { op: 'select', filters: [] };
      const chain = {
        select: () => chain,
        update: (values: unknown) => { call.op = 'update'; call.values = values; return chain; },
        eq: (c: string, v: unknown) => { call.filters.push(['eq', c, v]); return chain; },
        neq: (c: string, v: unknown) => { call.filters.push(['neq', c, v]); return chain; },
        in: (c: string, v: unknown) => { call.filters.push(['in', c, v]); return chain; },
        or: (v: string) => { call.filters.push(['or', '', v]); return chain; },
        gte: (c: string, v: unknown) => { call.filters.push(['gte', c, v]); return chain; },
        then: (resolve: (a: unknown) => void) => { calls.push(call); resolve({ data: rows, error: null }); },
      };
      return chain;
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

describe('a kitchen ticket counts as not come out', () => {
  it('after one failed try, not only after all five', () => {
    expect(isUnprinted({ status: 'pending', attempts: 1 })).toBe(true);
    expect(isUnprinted({ status: 'printing', attempts: 2 })).toBe(true);
    expect(isUnprinted({ status: 'failed', attempts: 5 })).toBe(true);
  });

  it('never while untried, or once printed', () => {
    expect(isUnprinted({ status: 'pending', attempts: 0 })).toBe(false);
    expect(isUnprinted({ status: 'printed', attempts: 3 })).toBe(false);
  });

  it('is asked of the database with the same rule, for this restaurant only', async () => {
    const { db, calls } = fakeDb([{ order_id: 'o1' }, { order_id: 'o1' }, { order_id: 'o2' }]);
    expect(await unprintedOrders(db, 'c1')).toEqual(['o1', 'o2']);
    expect(calls[0].filters.slice(0, 3)).toEqual([
      ['eq', 'company_id', 'c1'],
      ['neq', 'status', 'printed'],
      ['or', '', 'status.eq.failed,attempts.gt.0'],
    ]);
  });

  it('reads only the last three days, not the whole print history', async () => {
    const { db, calls } = fakeDb([]);
    const before = Date.now();
    await unprintedOrders(db, 'c1');
    const since = calls[0].filters.find(f => f[0] === 'gte' && f[1] === 'created_at');
    expect(before - Date.parse(since![2] as string)).toBeGreaterThanOrEqual(3 * 24 * 60 * 60_000 - 50);
  });

  it('"Yenidən çap" gives fresh tries but leaves a ticket being printed right now alone', async () => {
    const { db, calls } = fakeDb();
    expect(await retryUnprinted(db, 'c1', 'o1')).toBeNull();
    const values = calls[0].values as Record<string, unknown>;
    expect(values).toMatchObject({ status: 'pending', attempts: 0, error: null, claimed_at: null });
    // Made "now": a till takes only tickets from the last hour, so an older
    // order's reprint printed nothing (review, 2026-12-01).
    expect(Date.now() - Date.parse(values.created_at as string)).toBeLessThan(5_000);
    expect(calls[0].filters).toContainEqual(['in', 'status', ['failed', 'pending']]);
    expect(calls[0].filters).toContainEqual(['eq', 'company_id', 'c1']);
    expect(calls[0].filters).toContainEqual(['eq', 'order_id', 'o1']);
  });
});

describe('every screen uses the one rule', () => {
  it('the seller page and both link routes go through lib/print-failed.ts', () => {
    const store = readFileSync('lib/store.ts', 'utf8');
    expect(store).toMatch(/unprintedOrders\(supabase/);
    expect(store).toMatch(/retryUnprinted\(supabase/);
    expect(store).not.toMatch(/from\('print_jobs'\)/);
    expect(readFileSync('app/api/print-failures/route.ts', 'utf8')).toMatch(/unprintedOrders\(/);
    expect(readFileSync('app/api/retry-print-jobs/route.ts', 'utf8')).toMatch(/retryUnprinted\(/);
  });

  it('a till with only its terminal link asks too, and keeps asking on a timer', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    expect(page).toMatch(/fetchFailedPrintOrders\(printLink\.link\)/);
    expect(page).toMatch(/setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) refreshPrintFailed\(\)/);
    expect(page.match(/onMissed: \(\) => markPrintMissed\(/g)).toHaveLength(2);
  });
});

// ── The till's own print ─────────────────────────────────────────────────────
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/station-ticket', () => ({ buildStationTicketRaster: async () => new Uint8Array([9]) }));

const MENU = [{ id: 'm1', name: 'Kabab', price: 5 }];
const ITEMS = [{ id: 'l1', menuItem: MENU[0], quantity: 1 }];

async function printNow(stations: object[], printerWorks: boolean) {
  vi.stubGlobal('window', {
    posNative: {
      isDesktop: true,
      till: { stations: async () => ({ stations }) },
      print: async () => { if (!printerWorks) throw new Error('timeout connecting'); },
    },
  });
  const { printKitchenNow } = await import('@/lib/desktopPrint');
  const onMissed = vi.fn();
  await printKitchenNow({
    companyId: 'c1', kind: 'new', orderNumber: 1, table: null, courier: null, waiter: null, note: null,
    items: ITEMS as never, menu: MENU as never, tableName: () => '', onMissed,
  });
  return onMissed;
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("the till's own kitchen print", () => {
  const kitchen = { id: 's1', name: 'Mətbəx', printerIp: '192.168.2.100', printerPort: 9100 };

  it('tells the waiter at once when the printer does not answer', async () => {
    expect(await printNow([kitchen], false)).toHaveBeenCalledOnce();
  });

  it('says nothing when it printed', async () => {
    expect(await printNow([kitchen], true)).not.toHaveBeenCalled();
  });

  it('says nothing for a "USB" sex on a device with no USB printer — the till with it prints', async () => {
    expect(await printNow([{ ...kitchen, printerIp: 'usb' }], false)).not.toHaveBeenCalled();
  });

  it('says nothing for a sex with no printer — a place that does not use one', async () => {
    expect(await printNow([{ ...kitchen, printerIp: null }], false)).not.toHaveBeenCalled();
  });
});
