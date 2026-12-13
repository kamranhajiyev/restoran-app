// Statistika reads a small report the database adds up (stats_report,
// 2026-12-12) instead of every order. Each number the screen shows from the
// report must be the number the old order-by-order functions give for the
// same orders: the same orders through statsReportFromOrders, then through
// the report functions, against lib/statistics, lib/item-sales,
// lib/place-sales and lib/history-shifts directly. tests-db/stats-report.test.ts
// and npm run check-money then hold the database to statsReportFromOrders.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MenuItem, Order } from '@/types';
import type { CompanySettings } from '@/lib/business-day';
import { orderTotal } from '@/components/seller/order-format';
import {
  categoryReport, costMap, revenueByHour, revenueByWeekday, sellerStats, statsSummary, netRevenue, ordersInDays,
} from '@/lib/statistics';
import { itemSales } from '@/lib/item-sales';
import { placeSales, tableSales } from '@/lib/place-sales';
import { historyTotals } from '@/lib/history-shifts';
import type { SaleReturn } from '@/lib/returns';
import {
  parseStatsReport, reportByHour, reportByWeekday, reportCategories, reportDifferences, reportItemSales, reportPay,
  reportPlaces, reportRevenueInDays, reportSellers, reportSummary, reportTables, statsReportFromOrders, statsTimezone,
} from '@/lib/stats-report';

const BAKU: CompanySettings = { timezone: 'Asia/Baku', workOpen: '08:00', workClose: '02:00' };

const item = (id: string, price: number, category: string, extra: Partial<MenuItem> = {}): MenuItem =>
  ({ id, name: id, price, category, available: true, ...extra });
const tea = item('tea', 2, 'İçki', { costPrice: 0.5 });
const kebab = item('kebab', 10.35, 'Yemək', { costPrice: 4 });
const salad = item('salad', 5.15, 'Yemək');
const coffee = item('coffee', 3, 'İçki', { variants: [{ id: 'S', name: 'S', price: 3, costPrice: 1 }, { id: 'L', name: 'L', price: 4.5, costPrice: 2 }] });
const menu = [tea, kebab, salad, coffee];
const costs = costMap(menu);

let n = 0;
// An order line keeps no category (lib/order-items), as in the database.
const line = (m: MenuItem, quantity: number, variantId?: string, price = m.price) =>
  ({ menuItem: { id: m.id, name: m.name, price, category: '', available: true }, quantity, variantId });
const order = (createdAt: string, items: ReturnType<typeof line>[], extra: Partial<Order> = {}): Order => ({
  id: `o${++n}`, orderNumber: n, tableNumber: 0, status: 'ödənilib', createdAt, items, ...extra,
} as Order);

// Baku is UTC+4 and the day rolls over at 02:00.
const orders: Order[] = [
  order('2026-10-31T06:30:00Z', [line(tea, 2), line(kebab, 1)], { sellerName: 'Elşad', tableNumber: 3, tableName: 'Terras 3', cashAmount: 20 }),
  order('2026-10-31T06:45:00Z', [line(salad, 3)], { sellerName: 'Hüseyn', discountAmount: 1.37, cardAmount: 14.08 }),
  order('2026-10-31T15:10:00Z', [line(kebab, 2), line(coffee, 1, 'L', 4.5)], { serviceChargePercent: 7.5, tableNumber: 5, cashAmount: 10, cardAmount: 50 }),
  order('2026-10-31T21:30:00Z', [line(tea, 1), line(coffee, 2, 'S', 3)], { sellerName: 'Hüseyn', courierId: 'k1', courierDebt: 8, courierCash: 5, courierCard: 3 }),
  order('2026-11-01T09:00:00Z', [line(coffee, 1)], { online: true, courierId: 'k1', courierDebt: 3, courierCash: 3 }),
  order('2026-11-01T10:00:00Z', [line(kebab, 1, undefined, 9.99)], { sellerName: '', courierDebt: 9.99, courierCard: 9.99, courierId: 'k2' }),
  order('2026-11-03T12:00:00Z', [line(salad, 1), line(tea, 4)], { sellerName: 'Elşad', tableNumber: 3, tableName: 'Terras 3', discountAmount: 2, cashAmount: 5, cardAmount: 50 }),
  order('2026-11-03T12:30:00Z', [line(tea, 1)], { status: 'ləğv edildi' }),
  order('2026-11-04T12:00:00Z', [line(tea, 1)], { cashAmount: 2 }),   // outside the days asked for
];
const from = '2026-10-31', to = '2026-11-03';
const paid = ordersInDays(orders.filter(o => o.status === 'ödənilib'), BAKU, from, to);
const back = (x: Partial<SaleReturn>): SaleReturn => ({ id: 'r', orderId: null, total: 2, pay: 'cash', sellerName: 'Kassir', approvedBy: null,
  createdAt: '2026-11-01T10:00:00Z', lines: [{ menuItemId: 'tea', variantId: null, name: 'tea', qty: 1, price: 2 }], ...x });
const returns = [back({ orderId: 'o1' }), back({ id: 'r2', orderId: null, createdAt: '2026-11-03T13:00:00Z' })];

const r = statsReportFromOrders(orders, BAKU, from, to);

describe('the report gives the old numbers', () => {
  it('counts only the paid orders of the days asked for', () => {
    expect(r.orders).toBe(7);
    expect(r.revenue).toBeCloseTo(paid.reduce((t, o) => t + orderTotal(o), 0), 9);
  });

  it('Gəlir, Xərc, Mənfəət, margin, average', () => {
    const a = reportSummary(r, costs), b = statsSummary(paid, costs);
    for (const k of Object.keys(b) as (keyof typeof b)[]) expect(a[k]).toBeCloseTo(b[k], 9);
  });

  it('the chart: days, hours, weekdays, with returns taken off', () => {
    for (const [f, t] of [[from, to], ['2026-11-01', '2026-11-01'], ['2026-11-02', '2026-11-02']]) {
      expect(reportRevenueInDays(r, BAKU, f, t, returns))
        .toBeCloseTo(netRevenue(ordersInDays(paid, BAKU, f, t), ordersInDays(returns, BAKU, f, t)), 9);
    }
    reportByHour(r, BAKU.timezone, returns).forEach((v, h) => expect(v).toBeCloseTo(revenueByHour(paid, BAKU.timezone, returns)[h], 9));
    reportByWeekday(r, BAKU, returns).forEach((v, d) => expect(v).toBeCloseTo(revenueByWeekday(paid, BAKU, returns)[d], 9));
  });

  it('sellers, with a return off the seller who sold it', () => {
    const sold = paid.filter(o => returns.some(x => x.orderId === o.id));
    expect(reportSellers(r, returns, sold)).toEqual(sellerStats(paid, returns).map(s => ({ ...s, rev: expect.closeTo(s.rev, 9) })));
  });

  it('categories', () => {
    expect(reportCategories(r, menu, costs, returns)).toEqual(categoryReport(paid, menu, costs, returns)
      .map(c => ({ ...c, rev: expect.closeTo(c.rev, 9), cost: expect.closeTo(c.cost, 9), profit: expect.closeTo(c.profit, 9) })));
  });

  it('dishes and their sizes', () => {
    const a = reportItemSales(r), b = itemSales(paid);
    expect(a.items.map(i => [i.id, i.name, i.category, i.qty])).toEqual(b.items.map(i => [i.id, i.name, i.category, i.qty]));
    a.items.forEach((x, i) => {
      expect(x.rev).toBeCloseTo(b.items[i].rev, 9);
      expect(Object.keys(x.sizes).sort()).toEqual(Object.keys(b.items[i].sizes).sort());
    });
    expect([a.service, a.total]).toEqual([b.service, b.total]);
  });

  it('Satış tipləri and tables', () => {
    for (const on of [true, false]) for (const shop of [true, false]) {
      expect(reportPlaces(r, on, shop)).toEqual(placeSales(paid, on, orderTotal, shop).map(p => ({ ...p, rev: expect.closeTo(p.rev, 9) })));
    }
    const tables = [{ id: 3, name: '3' }, { id: 5, name: '5' }];
    expect(reportTables(r, tables)).toEqual(tableSales(paid, tables, orderTotal).map(t => ({ ...t, rev: expect.closeTo(t.rev, 9) })));
  });

  it('Ödəniş üsulları, whichever riders paid back', () => {
    for (const inView of [undefined, new Set<string>(), new Set(['o4']), new Set(['o4', 'o5', 'o6'])]) {
      const a = reportPay(r, inView), b = historyTotals(paid, orderTotal, inView);
      for (const k of ['nagd', 'kart', 'kuryer', 'cemi'] as const) expect(a[k]).toBeCloseTo(b[k], 9);
    }
  });
});

describe('the database answer', () => {
  it('is read back to the same report', () => {
    expect(parseStatsReport(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(parseStatsReport(null)).toBeNull();
  });

  it('a qəpik off anywhere is a difference', () => {
    expect(reportDifferences(r, r)).toEqual([]);
    const db = parseStatsReport(JSON.parse(JSON.stringify(r)))!;
    db.items[0].rev += 0.01;
    db.days.pop();
    db.till.card += 0.004; // under half a qəpik: the same money
    expect(reportDifferences(r, db)).toEqual([
      'day 2026-11-03: only in the app',
      expect.stringMatching(/^item tea\/ rev: app/),
    ]);
  });

  it('a zone the browser does not know is counted in Baku, as the app does', () => {
    expect(statsTimezone('Europe/Istanbul')).toBe('Europe/Istanbul');
    expect(statsTimezone('Mars/Olympus')).toBe('Asia/Baku');
  });
});

describe('the screen reads the report', () => {
  const admin = readFileSync('app/admin/page.tsx', 'utf8');
  it('Statistika no longer downloads every order of the range', () => {
    expect(admin).toMatch(/fetchStatsReportOrNull\(/);
    expect(admin).not.toMatch(/statsOrders/);
  });
  it('an order change does not cancel a running read, so a busy evening still gets numbers', () => {
    const effect = admin.slice(admin.indexOf('statsWantKey.current = key;'), admin.indexOf('// The sales a shop'));
    expect(effect).toMatch(/statsInFlight\.current\.has\(key\)\) return/);
    expect(effect).not.toMatch(/cancelled/);
  });
  it('waiting for a running read still hides the numbers of the range shown before', () => {
    // A, then B (cached), then A again while A loads: B's numbers stood under A's dates.
    const effect = admin.slice(admin.indexOf('statsWantKey.current = key;'), admin.indexOf('// The sales a shop'));
    const loading = effect.indexOf('if (statsShownKey.current !== key) setDataLoading(true)');
    expect(loading).toBeGreaterThan(-1);
    expect(loading).toBeLessThan(effect.indexOf('statsInFlight.current.has(key)) return'));
  });
  it('the sales a shop returns name are looked up in batches, not one long URL', () => {
    expect(admin).toMatch(/ids\.slice\(i, i \+ 100\)/);
    expect(admin).not.toMatch(/fetchOrdersOrNull\(\{ ids \}\)/);
  });
  it('check-money skips Stat sums where the database has no stats_report yet', () => {
    const cm = readFileSync('scripts/check-money.ts', 'utf8');
    const at = cm.indexOf('to_regprocedure');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(cm.indexOf('select stats_report('));
  });
  it('the database counts the way lib does', () => {
    const sql = readFileSync('supabase/migrations/20261124_stats_report.sql', 'utf8');
    expect(sql).toMatch(/security invoker/);
    expect(sql).toMatch(/revoke all on function public\.stats_report\([^)]*\) from public, anon/);
    expect(sql).toMatch(/removed_at is null/);
  });
});
