// Natiq, 2026-12-01: printer switched off, three orders sent, and the red
// "Sexə çıxmadı — printer cavab vermir" never showed. It waited for all five of
// the queue's tries, was only looked for when the order list changed, and a
// till with only its terminal link never looked at all. Now one failed try
// shows it, the till's own failed print shows it at once, and a printer with
// no IP never does.

import type { SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MISSED_GRACE_MS, STUCK_AFTER_MS, dueMissed, isUnprinted, keepDismissed, loadDismissed, printWarnings, retryUnprinted, saveDismissed, settleMissed, unprintedOrders } from '@/lib/print-failed';

type Call = { op: 'select' | 'update'; columns?: string; values?: unknown; filters: [string, string, unknown][] };

function fakeDb(rows: unknown[] = []) {
  const calls: Call[] = [];
  const db = {
    from: () => {
      const call: Call = { op: 'select', filters: [] };
      const chain = {
        select: (c: string) => { call.columns = c; return chain; },
        not: (c: string, op: string, v: unknown) => { call.filters.push(['not', c, [op, v]]); return chain; },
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
  const lan = '192.168.1.50';

  it('after one failed try, not only after all five', () => {
    expect(isUnprinted({ status: 'pending', attempts: 1, printer: lan })).toBe(true);
    expect(isUnprinted({ status: 'printing', attempts: 2, printer: lan })).toBe(true);
    expect(isUnprinted({ status: 'failed', attempts: 5, printer: 'usb' })).toBe(true);
  });

  it('never while freshly sent, or once printed', () => {
    const now = Date.now();
    const justNow = new Date(now - 5_000).toISOString();
    expect(isUnprinted({ status: 'pending', attempts: 0, created_at: justNow, printer: lan }, now)).toBe(false);
    expect(isUnprinted({ status: 'printed', attempts: 3, printer: lan })).toBe(false);
  });

  // Kamran, 2026-12-06: a "USB" sex with its printer unplugged, or a network
  // printer with no exe open, is never tried — so it never "failed" and never
  // warned, while the kitchen got nothing.
  it('also when nobody could even try it for a while, USB or network alike', () => {
    const now = Date.now();
    const old = new Date(now - STUCK_AFTER_MS - 1_000).toISOString();
    expect(isUnprinted({ status: 'pending', attempts: 0, created_at: old, printer: 'usb' }, now)).toBe(true);
    expect(isUnprinted({ status: 'pending', attempts: 0, created_at: old, printer: lan }, now)).toBe(true);
  });

  it('never for a sex with no printer — a place without printers is not warned on every order', () => {
    const now = Date.now();
    const old = new Date(now - 60 * 60_000).toISOString();
    for (const printer of [null, undefined, '', '  ']) {
      expect(isUnprinted({ status: 'pending', attempts: 0, created_at: old, printer }, now)).toBe(false);
      expect(isUnprinted({ status: 'failed', attempts: 5, created_at: old, printer }, now)).toBe(false);
    }
  });

  it('is asked of the database with the same rule, for this restaurant only', async () => {
    const { db, calls } = fakeDb([{ order_id: 'o1' }, { order_id: 'o1' }, { order_id: 'o2' }]);
    const before = Date.now();
    expect(await unprintedOrders(db, 'c1')).toEqual(['o1', 'o2']);
    expect(calls[0].filters.slice(0, 2)).toEqual([
      ['eq', 'company_id', 'c1'],
      ['neq', 'status', 'printed'],
    ]);
    const or = calls[0].filters.find(f => f[0] === 'or')![2] as string;
    expect(or).toMatch(/^status\.eq\.failed,attempts\.gt\.0,created_at\.lt\.(.+)$/);
    const cut = Date.parse(or.split('created_at.lt.')[1]);
    expect(before - cut).toBeGreaterThanOrEqual(STUCK_AFTER_MS - 50);
    expect(before - cut).toBeLessThan(STUCK_AFTER_MS + 5_000);
  });

  it('also names the orders this till could not print, however young, and takes only ids', async () => {
    const { db, calls } = fakeDb([]);
    const id = '11111111-2222-3333-4444-555555555555';
    await unprintedOrders(db, 'c1', [id, 'x),status.eq.printed', 7]);
    const or = calls[0].filters.find(f => f[0] === 'or')![2] as string;
    expect(or).toMatch(new RegExp(`,order_id\\.in\\.\\(${id}\\)$`));
    expect(or).not.toMatch(/status\.eq\.printed/);
  });

  it('only for a sex that has a printer', async () => {
    const { db, calls } = fakeDb([]);
    await unprintedOrders(db, 'c1');
    expect(calls[0].columns).toMatch(/stations!inner\(printer_ip\)/);
    expect(calls[0].filters).toContainEqual(['not', 'stations.printer_ip', ['is', null]]);
    expect(calls[0].filters).toContainEqual(['neq', 'stations.printer_ip', '']);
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

describe('the pop-up across the top of the seller page', () => {
  const orders = [{ id: 'o1', status: 'gözləyir' }, { id: 'o2', status: 'gözləyir' }, { id: 'o3', status: 'gözləyir' }] as const;

  it('names every unprinted order shown on the page, not ones closed with "Bağla"', () => {
    expect(printWarnings(new Set(['o1', 'o3', 'gone']), orders, new Set(['o3']))).toEqual([{ id: 'o1', status: 'gözləyir' }]);
  });

  // 2026-12-07: after "Bağla", the warning came back at every start of the
  // program, even for an order already paid.
  // Natiq, 2026-12-07: the till's own try at a slow USB printer failed, the
  // warning came at once, and the queue printed the ticket a moment later.
  it('a miss at this till waits, then shows only if the server says it is still unprinted', () => {
    const now = Date.now();
    const missed = new Map([['young', now - 2_000], ['old', now - MISSED_GRACE_MS]]);
    expect(dueMissed(missed, now)).toEqual(['old']);
    // The server answered: "old" is settled either way (printed: gone; not: in its answer).
    const answered = settleMissed(missed, new Set(), ['old'], true);
    expect([...answered.missed.keys()]).toEqual(['young']);
    expect([...answered.shown]).toEqual([]);
    // No answer (offline): a real miss is shown from here.
    expect([...settleMissed(missed, new Set(), ['old'], false).shown]).toEqual(['old']);
  });

  it('the page does not show a miss at once, and asks the server after the wait', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    expect(page).toMatch(/new Set\(\[\.\.\.serverFailed, \.\.\.missedShown\]\)/);
    expect(page).toMatch(/setTimeout\(\(\) => refreshRef\.current\(\), MISSED_GRACE_MS/);
    expect(page).toMatch(/settleMissed\(missedHere\.current, prev, due, ids !== null\)/);
    expect(readFileSync('app/api/print-failures/route.ts', 'utf8')).toMatch(/unprintedOrders\(createServerClient\(\), companyId, Array\.isArray\(also\) \? also : \[\]\)/);
  });

  it('leaves out a paid or cancelled order', () => {
    const closed = [{ id: 'p', status: 'ödənilib' }, { id: 'c', status: 'ləğv edildi' }, { id: 'o', status: 'gözləyir' }] as const;
    expect(printWarnings(new Set(['p', 'c', 'o']), closed, new Set()).map(o => o.id)).toEqual(['o']);
  });

  it('"Bağla" survives closing and opening the program, per restaurant', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveDismissed('c1', store, new Set(['o1']));
    expect([...loadDismissed('c1', store)]).toEqual(['o1']);
    expect([...loadDismissed('c2', store)]).toEqual([]);
    mem.set('printDismissed:c1', 'not json');
    expect([...loadDismissed('c1', store)]).toEqual([]);
  });

  it('the page keeps saved "Bağla" until the server has answered, then saves it', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    expect(page).toMatch(/loadDismissed\(printCompanyId/);
    expect(page).toMatch(/if \(!printChecked\) return;\s*setPrintDismissed\(prev => \{ const next = keepDismissed/);
    expect(page).toMatch(/if \(printChecked\) saveDismissed\(printCompanyId, window\.localStorage, printDismissed\)/);
    expect(page).toMatch(/setServerFailed\(new Set\(ids\)\);\s*setPrintChecked\(true\)/);
  });

  it('"Bağla" lasts only while the ticket stays unprinted, so the next failure shows again', () => {
    expect([...keepDismissed(new Set(['o1', 'o2']), new Set(['o2']))]).toEqual(['o2']);
  });

  it('is on the seller page, outside the order list', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    expect(page).toMatch(/printWarnings\(printFailed, orders, printDismissed\)/);
    expect(page).toMatch(/<PrintMissedBanner\s+orders=\{printWarned\}/);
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
    expect(page).toMatch(/fetchFailedPrintOrders\(printLink\.link, due\)/);
    expect(page).toMatch(/setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) refreshPrintFailed\(\)/);
    expect(page.match(/onMissed: \(\) => markPrintMissed\(/g)).toHaveLength(2);
  });
});

// ── The till's own print ─────────────────────────────────────────────────────
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/station-ticket', () => ({ buildStationTicketRaster: async () => new Uint8Array([9]) }));

const MENU = [{ id: 'm1', name: 'Kabab', price: 5, stationId: 's1' }];
const ITEMS = [{ id: 'l1', menuItem: MENU[0], quantity: 1 }];

async function printNow(stations: object[], printerWorks: boolean, menu: object[] = MENU) {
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
    items: ITEMS as never, menu: menu as never, tableName: () => '', onMissed,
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

  // 2026-12-07: a dish with no sex went to the first sex, and "Sexə çıxmadı"
  // showed for it whenever that printer was off.
  it('says nothing for a dish with no sex, even with the first sex\'s printer off', async () => {
    expect(await printNow([kitchen], false, [{ ...MENU[0], stationId: null }])).not.toHaveBeenCalled();
  });
});
