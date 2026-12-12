// Statistika's sums, small: per day, hour, seller, place, table, dish and size.
//
// The database adds them up (stats_report, supabase/migrations/
// 20261124_stats_report.sql), so six months is a few hundred rows instead of
// every order with every line (2026-12-12). statsReportFromOrders is the same
// report worked out here, from orders, with the functions every other screen
// uses: orderTotal, itemSales, historyTotals. It is what the database's sums
// are checked against (tests-db/stats-report.test.ts, npm run check-money):
// change the math in one, change it in both.

import type { Hall, MenuItem, Order, RestaurantTable } from '@/types';
import { orderTotal } from '@/components/seller/order-format';
import { orderServiceCharge } from './service-charge';
import { businessDay, dayOfWeek, DEFAULT_TZ, tzHour, type CompanySettings } from './business-day';
import { categoriesAfterReturns, ordersInDays, sellersAfterReturns } from './statistics';
import { itemSales, type ItemSale, type ItemSales } from './item-sales';
import { courierPart, historyTotals } from './history-shifts';
import { orderPlaceKind, PLACE_WORDS, tableTitle, type PlaceKind } from './order-place';
import type { PlaceSale } from './place-sales';
import { returnTotals, type SaleReturn } from './returns';

export type StatsReport = {
  /** Paid orders in the days asked for. */
  orders: number;
  revenue: number;
  /** Xidmət haqqı inside `revenue`. */
  service: number;
  days: { day: string; rev: number; count: number }[];
  hours: { hour: number; rev: number }[];
  /** `name` is the order's seller as saved; '' when none. */
  sellers: { name: string; orders: number; rev: number }[];
  /** What orderPlaceKind looks at, so the caller decides the kind. */
  places: { table: boolean; online: boolean; courier: boolean; rev: number; count: number }[];
  tables: { id: number; name: string | null; rev: number; count: number }[];
  /** Money taken at the till: historyTotals' Nağd and Kart without the riders'. */
  till: { cash: number; card: number };
  /** Orders a rider owed for, one by one: whether that money is Nağd/Kart or
   *  Kuryer depends on when it was paid back (historyTotals paidInView). */
  courier: { id: string; debt: number; cash: number; card: number }[];
  /** One row per dish and size; `variant` '' = a line with no size. */
  items: { id: string; variant: string; name: string; qty: number; rev: number }[];
};

/** Nothing sold: what the screen shows while a range loads or fails. */
export const EMPTY_STATS_REPORT: StatsReport = {
  orders: 0, revenue: 0, service: 0, days: [], hours: [], sellers: [], places: [], tables: [],
  till: { cash: 0, card: 0 }, courier: [], items: [],
};

/** The zone the database is asked to count in: one this browser knows, or
 *  Baku, as lib/business-day falls back. The database's own list of zone names
 *  is too slow to look in on every read. */
export function statsTimezone(tz: string): string {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}

const num = (v: unknown) => Number(v ?? 0);

/** The database's answer, typed; null when it is not a report. */
export function parseStatsReport(raw: unknown): StatsReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const till = (r.till ?? {}) as Record<string, unknown>;
  return {
    orders: num(r.orders),
    revenue: num(r.revenue),
    service: num(r.service),
    days: list(r.days).map(d => ({ day: String(d.day), rev: num(d.rev), count: num(d.count) })),
    hours: list(r.hours).map(h => ({ hour: num(h.hour), rev: num(h.rev) })),
    sellers: list(r.sellers).map(s => ({ name: String(s.name ?? ''), orders: num(s.orders), rev: num(s.rev) })),
    places: list(r.places).map(p => ({ table: !!p.table, online: !!p.online, courier: !!p.courier, rev: num(p.rev), count: num(p.count) })),
    tables: list(r.tables).map(t => ({ id: num(t.id), name: t.name == null ? null : String(t.name), rev: num(t.rev), count: num(t.count) })),
    till: { cash: num(till.cash), card: num(till.card) },
    courier: list(r.courier).map(c => ({ id: String(c.id), debt: num(c.debt), cash: num(c.cash), card: num(c.card) })),
    items: list(r.items).map(i => ({ id: String(i.id), variant: String(i.variant ?? ''), name: String(i.name ?? ''), qty: num(i.qty), rev: num(i.rev) })),
  };
}

function sumBy<K>(rows: Order[], key: (o: Order) => K, keyOf: (k: K) => string) {
  const m = new Map<string, { key: K; rev: number; count: number }>();
  for (const o of rows) {
    const k = key(o);
    const id = keyOf(k);
    const s = m.get(id) ?? { key: k, rev: 0, count: 0 };
    s.rev += orderTotal(o);
    s.count += 1;
    m.set(id, s);
  }
  return [...m.values()];
}

/** The report from orders, the way every other screen counts them. */
export function statsReportFromOrders(orders: Order[], s: CompanySettings, fromDay: string, toDay: string): StatsReport {
  const paid = ordersInDays(orders.filter(o => o.status === 'ödənilib'), s, fromDay, toDay);
  const tz = statsTimezone(s.timezone);
  const till = historyTotals(paid, orderTotal, new Set());
  return {
    orders: paid.length,
    revenue: paid.reduce((t, o) => t + orderTotal(o), 0),
    service: paid.reduce((t, o) => t + orderServiceCharge(o), 0),
    days: sumBy(paid, o => businessDay(o.createdAt, s), k => k)
      .map(x => ({ day: x.key, rev: x.rev, count: x.count }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    hours: sumBy(paid, o => tzHour(o.createdAt, tz), String)
      .map(x => ({ hour: x.key, rev: x.rev }))
      .sort((a, b) => a.hour - b.hour),
    sellers: sumBy(paid, o => o.sellerName ?? '', k => k)
      .map(x => ({ name: x.key, orders: x.count, rev: x.rev })),
    places: sumBy(paid, o => ({ table: !!o.tableNumber, online: !!o.online, courier: !!o.courierId }), JSON.stringify)
      .map(x => ({ ...x.key, rev: x.rev, count: x.count })),
    tables: sumBy(paid.filter(o => !!o.tableNumber), o => ({ id: o.tableNumber, name: o.tableName ?? null }), JSON.stringify)
      .map(x => ({ ...x.key, rev: x.rev, count: x.count })),
    till: { cash: till.nagd, card: till.kart },
    courier: paid.flatMap(o => {
      const debt = Math.min(o.courierDebt ?? 0, orderTotal(o));
      return debt > 0 ? [{ id: o.id, debt, cash: o.courierCash ?? 0, card: o.courierCard ?? 0 }] : [];
    }),
    items: itemSales(paid).items.flatMap(i => Object.entries(i.sizes)
      .map(([variant, z]) => ({ id: i.id, variant, name: i.name, qty: z.qty, rev: z.rev }))),
  };
}

const off = (a: number, b: number) => Math.abs(a - b) >= 0.005;
const money = (n: number) => n.toFixed(2);

/** Where two reports differ by a qəpik or more, in words; [] when they agree. */
export function reportDifferences(app: StatsReport, db: StatsReport): string[] {
  const out: string[] = [];
  const nums = (what: string, a: number, b: number, fmt = money) => {
    if (off(a, b)) out.push(`${what}: app ${fmt(a)}, database ${fmt(b)}`);
  };
  nums('orders', app.orders, db.orders, String);
  nums('revenue', app.revenue, db.revenue);
  nums('service', app.service, db.service);
  nums('till cash', app.till.cash, db.till.cash);
  nums('till card', app.till.card, db.till.card);

  // Lists: matched by their key, so the order the rows come in does not matter.
  function rows<T>(what: string, a: T[], b: T[], key: (r: T) => string, fields: (keyof T)[]) {
    const bm = new Map(b.map(r => [key(r), r]));
    const seen = new Set<string>();
    for (const r of a) {
      const k = key(r);
      seen.add(k);
      const other = bm.get(k);
      if (!other) { out.push(`${what} ${k}: only in the app`); continue; }
      for (const f of fields) {
        const x = r[f], y = other[f];
        if (typeof x === 'number' && typeof y === 'number') nums(`${what} ${k} ${String(f)}`, x, y);
        else if (x !== y) out.push(`${what} ${k} ${String(f)}: app ${String(x)}, database ${String(y)}`);
      }
    }
    for (const r of b) if (!seen.has(key(r))) out.push(`${what} ${key(r)}: only in the database`);
  }
  rows('day', app.days, db.days, d => d.day, ['rev', 'count']);
  rows('hour', app.hours, db.hours, h => String(h.hour), ['rev']);
  rows('seller', app.sellers, db.sellers, s => JSON.stringify(s.name), ['orders', 'rev']);
  rows('place', app.places, db.places, p => `${p.table}/${p.online}/${p.courier}`, ['rev', 'count']);
  rows('table', app.tables, db.tables, t => `${t.id}/${JSON.stringify(t.name)}`, ['rev', 'count']);
  rows('courier order', app.courier, db.courier, c => c.id, ['debt', 'cash', 'card']);
  rows('item', app.items, db.items, i => `${i.id}/${i.variant}`, ['name', 'qty', 'rev']);
  return out;
}

// ── The screen's numbers from the report ─────────────────────────────────────
// Each one gives what its namesake in lib/statistics, lib/item-sales and
// lib/place-sales gives for the same orders (tests/stats-report.test.ts).

/** Gəlir, Xərc, Mənfəət, margin and the average order (statsSummary). */
export function reportSummary(r: StatsReport, costs: Record<string, number>) {
  const cost = r.items.reduce((t, i) => t + (costs[i.id] ?? 0) * i.qty, 0);
  const profit = r.revenue - cost;
  return {
    revenue: r.revenue,
    cost,
    profit,
    marginPct: r.revenue > 0 ? (profit / r.revenue) * 100 : 0,
    avg: r.orders > 0 ? r.revenue / r.orders : 0,
  };
}

/** Income from `from` to `to` (business days, both included), less the
 *  returns made on those days (netRevenue). */
export function reportRevenueInDays(r: StatsReport, s: CompanySettings, from: string, to: string, returns: SaleReturn[] = []): number {
  const sold = r.days.reduce((t, d) => t + (d.day >= from && d.day <= to ? d.rev : 0), 0);
  return sold - returnTotals(ordersInDays(returns, s, from, to)).total;
}

/** Income in each hour 0–23 of the restaurant's clock (revenueByHour). */
export function reportByHour(r: StatsReport, tz: string, returns: SaleReturn[] = []): number[] {
  return Array.from({ length: 24 }, (_, h) =>
    r.hours.reduce((t, x) => t + (x.hour === h ? x.rev : 0), 0)
    - returnTotals(returns.filter(x => tzHour(x.createdAt, tz) === h)).total);
}

/** Income on each weekday, Monday first (revenueByWeekday). */
export function reportByWeekday(r: StatsReport, s: CompanySettings, returns: SaleReturn[] = []): number[] {
  return Array.from({ length: 7 }, (_, i) => {
    const jsDay = i === 6 ? 0 : i + 1;
    return r.days.reduce((t, d) => t + (dayOfWeek(d.day) === jsDay ? d.rev : 0), 0)
      - returnTotals(returns.filter(x => dayOfWeek(businessDay(x.createdAt, s)) === jsDay)).total;
  });
}

/** Orders and income per seller, best first (sellerStats). `sold`: the paid
 *  orders in view that the returns name, so a return comes off its seller. */
export function reportSellers(r: StatsReport, returns: SaleReturn[] = [], sold: Pick<Order, 'id' | 'sellerName'>[] = []) {
  const map: Record<string, { orders: number; rev: number }> = {};
  for (const x of r.sellers) {
    const name = x.name || 'Naməlum';
    if (!map[name]) map[name] = { orders: 0, rev: 0 };
    map[name].orders += x.orders;
    map[name].rev += x.rev;
  }
  return sellersAfterReturns(map, sold, returns);
}

/** Income, cost and profit per category, most profit first (categoryReport). */
export function reportCategories(r: StatsReport, menu: MenuItem[], costs: Record<string, number>, returns: SaleReturn[] = []) {
  const map: Record<string, { rev: number; cost: number }> = {};
  for (const i of r.items) {
    const cat = menu.find(m => m.id === i.id)?.category || 'Digər';
    if (!map[cat]) map[cat] = { rev: 0, cost: 0 };
    map[cat].rev += i.rev;
    map[cat].cost += (costs[i.id] ?? 0) * i.qty;
  }
  return categoriesAfterReturns(map, menu, costs, returns);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Each dish and its sizes, most sold first (itemSales). */
export function reportItemSales(r: StatsReport): ItemSales {
  const map = new Map<string, ItemSale>();
  for (const i of r.items) {
    let s = map.get(i.id);
    // An order line keeps no category; itemSales calls it Digər too.
    if (!s) map.set(i.id, s = { id: i.id, name: i.name, category: 'Digər', qty: 0, rev: 0, sizes: {} });
    s.qty += i.qty;
    s.rev += i.rev;
    const z = (s.sizes[i.variant] ??= { qty: 0, rev: 0 });
    z.qty += i.qty;
    z.rev += i.rev;
  }
  const items = [...map.values()].sort((a, b) => b.qty - a.qty || b.rev - a.rev || a.name.localeCompare(b.name));
  return { items, service: r2(r.service), total: r2(r.revenue) };
}

const PLACE_ROWS: { kind: PlaceKind; label: string }[] = [
  { kind: 'masa', label: 'Masa' },
  { kind: 'takeaway', label: PLACE_WORDS.takeaway },
  { kind: 'delivery', label: PLACE_WORDS.delivery },
  { kind: 'online', label: 'Onlayn' },
];

/** Satış tipləri (placeSales): the kind is orderPlaceKind's, from the same
 *  three facts about each order. */
export function reportPlaces(r: StatsReport, deliveryOn: boolean, shop = false): PlaceSale[] {
  const sums = new Map<PlaceKind, { rev: number; count: number }>();
  for (const p of r.places) {
    const k = orderPlaceKind({ tableNumber: p.table ? 1 : 0, online: p.online || undefined, courierId: p.courier ? 'x' : undefined }, { deliveryOn });
    const x = sums.get(k) ?? { rev: 0, count: 0 };
    x.rev += p.rev;
    x.count += p.count;
    sums.set(k, x);
  }
  return PLACE_ROWS.flatMap(row => {
    const x = sums.get(row.kind);
    const label = shop && row.kind === 'takeaway' ? PLACE_WORDS.shop : row.label;
    return x ? [{ ...row, label, ...x }] : [];
  });
}

/** The Masa row opened up, by the table's name (tableSales). */
export function reportTables(r: StatsReport, tables: Pick<RestaurantTable, 'id' | 'name' | 'hallId'>[], halls?: Pick<Hall, 'id' | 'name'>[]) {
  const sums = new Map<string, { rev: number; count: number }>();
  for (const t of r.tables) {
    const name = tableTitle(tables, t.id, t.name ?? undefined, halls);
    const x = sums.get(name) ?? { rev: 0, count: 0 };
    x.rev += t.rev;
    x.count += t.count;
    sums.set(name, x);
  }
  return [...sums].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.rev - a.rev);
}

/** Ödəniş üsulları before returns (historyTotals): the till's money, and each
 *  rider's as Nağd/Kart once paid back inside the view, Kuryer until then. */
export function reportPay(r: StatsReport, paidInView?: ReadonlySet<string>): { nagd: number; kart: number; kuryer: number; cemi: number } {
  const acc = { nagd: r.till.cash, kart: r.till.card, kuryer: 0, cemi: r.revenue };
  for (const c of r.courier) {
    const x = courierPart(c.debt, c.cash, c.card, !paidInView || paidInView.has(c.id));
    acc.nagd += x.nagd;
    acc.kart += x.kart;
    acc.kuryer += x.kuryer;
  }
  return acc;
}
