// Statistika's sums, added up by the database (stats_report, 2026-12-12),
// against the same sums worked out by the app from the same orders
// (lib/stats-report statsReportFromOrders), to the qəpik. The orders are the
// test's own, "Autotest stats", on days in 2020 nobody sells on, in Kamran
// test ucun: a discount, a service charge, a removed line, sizes, a table, a
// link order, a rider's debt, one after midnight, one cancelled, one outside
// the days. Each run takes the last run's out first, and this one's after.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cutoffMinutes, businessDayStartUtc, addDays, type CompanySettings } from '@/lib/business-day';
import { mapOrderRow } from '@/lib/order-items';
import { parseStatsReport, reportDifferences, statsReportFromOrders, statsTimezone } from '@/lib/stats-report';
import { admin, anon, companyA, ownerA, ownerB, sellerA } from './setup';

const NOTE = 'Autotest stats';
const FROM = '2020-02-10', TO = '2020-02-11';
let s: CompanySettings;
let args: Record<string, unknown>;

async function cleanUp() {
  const { data } = await admin.from('orders').select('id').eq('company_id', companyA.id).eq('note', NOTE);
  const ids = (data ?? []).map(o => o.id);
  if (ids.length) {
    await admin.from('order_items').delete().in('order_id', ids);
    await admin.from('orders').delete().in('id', ids);
  }
}

beforeAll(async () => {
  await cleanUp();
  const { data: c } = await admin.from('companies').select('timezone, work_open, work_close').eq('id', companyA.id).single();
  s = { timezone: c!.timezone || 'Asia/Baku', workOpen: c!.work_open || '00:00', workClose: c!.work_close || '00:00' };
  const { data: riders } = await admin.from('couriers').select('id').eq('company_id', companyA.id).limit(1);
  const rider = riders?.[0]?.id ?? null;

  // When a business day starts, plus some minutes: the test reads the same
  // whatever hours Kamran test ucun works.
  const at = (day: string, minutes: number) => new Date(+businessDayStartUtc(day, s) + minutes * 60000).toISOString();
  let n = 0;
  const orders: { o: Record<string, unknown>; lines: [string, string, number, number, string | null, boolean?][] }[] = [
    { o: { created_at: at(FROM, 60), waiter_name: 'Autotest Elşad', table_id: 7, table_name: 'Autotest masa', cash_amount: 30 },
      lines: [['at-tea', 'Çay', 2, 3, null], ['at-kebab', 'Kabab', 10.35, 2, null], ['at-tea', 'Çay', 2, 1, null, true]] },
    { o: { created_at: at(FROM, 120), waiter_name: 'Autotest Hüseyn', discount_amount: 1.37, card_amount: 14.08 },
      lines: [['at-salad', 'Salat', 5.15, 3, null]] },
    { o: { created_at: at(FROM, 600), table_id: 7, table_name: 'Autotest masa', service_charge_percent: 7.5, cash_amount: 10, card_amount: 50 },
      lines: [['at-kebab', 'Kabab', 10.35, 2, null], ['at-coffee', 'Qəhvə', 4.5, 1, 'L']] },
    // After midnight, still the 10th's business day when the day rolls over later.
    { o: { created_at: at(FROM, 23 * 60 + 30), waiter_name: 'Autotest Hüseyn', courier_id: rider, courier_debt: 9, courier_cash: 5, courier_card: 3 },
      lines: [['at-tea', 'Çay', 2, 1, null], ['at-coffee', 'Qəhvə köhnə ad', 3, 2, 'S']] },
    { o: { created_at: at(TO, 30), online: true, courier_id: rider, courier_debt: 3, courier_cash: 3 },
      lines: [['at-coffee', 'Qəhvə', 3, 1, 'S']] },
    { o: { created_at: at(TO, 90), waiter_name: '', card_amount: 9.99 },
      lines: [['at-kebab', 'Kabab', 9.99, 1, null]] },
    { o: { created_at: at(TO, 100), status: 'ləğv edildi' }, lines: [['at-tea', 'Çay', 2, 5, null]] },
    { o: { created_at: at(addDays(TO, 1), 10), cash_amount: 2 }, lines: [['at-tea', 'Çay', 2, 1, null]] },
  ];
  for (const { o, lines } of orders) {
    const id = randomUUID();
    const row = { id, company_id: companyA.id, note: NOTE, status: 'ödənilib', waiter_name: '', order_number: 990000 + ++n, ...o };
    const ins = await admin.from('orders').insert(row);
    if (ins.error) throw new Error(`order: ${ins.error.message}`);
    const li = await admin.from('order_items').insert(lines.map(([menuId, name, price, qty, variant, removed], i) => ({
      id: randomUUID(), order_id: id, company_id: companyA.id, menu_item_id: menuId, menu_item_name: name,
      menu_item_price: price, quantity: qty, variant_id: variant,
      created_at: new Date(+new Date(String(o.created_at)) + i * 1000).toISOString(),
      removed_at: removed ? String(o.created_at) : null,
    })));
    if (li.error) throw new Error(`lines: ${li.error.message}`);
  }

  args = {
    p_company: companyA.id,
    p_from: businessDayStartUtc(FROM, s).toISOString(),
    p_to: new Date(+businessDayStartUtc(addDays(TO, 1), s) - 1).toISOString(),
    p_from_day: FROM, p_to_day: TO,
    p_tz: statsTimezone(s.timezone), p_cutoff_min: cutoffMinutes(s),
  };
});

afterAll(cleanUp);

describe('stats_report', () => {
  it('gives the app’s own numbers, to the qəpik', async () => {
    const { data, error } = await ownerA.rpc('stats_report', args);
    expect(error).toBeNull();
    const db = parseStatsReport(data)!;
    const { data: rows } = await admin.from('orders').select('*, order_items(*)')
      .eq('company_id', companyA.id).eq('note', NOTE).order('created_at', { ascending: false });
    const app = statsReportFromOrders((rows ?? []).map(mapOrderRow), s, FROM, TO);
    expect(app.orders).toBe(6);
    expect(reportDifferences(app, db)).toEqual([]);
    // The newest name of a dish, whatever the size.
    expect(db.items.filter(i => i.id === 'at-coffee').map(i => i.name)).toEqual(['Qəhvə', 'Qəhvə']);
  });

  it('a seller of the restaurant reads it too, as they read its orders', async () => {
    const { data, error } = await sellerA.rpc('stats_report', args);
    expect(error).toBeNull();
    expect(parseStatsReport(data)!.orders).toBe(6);
  });

  it('another restaurant’s login gets nothing of it', async () => {
    const { data, error } = await ownerB.rpc('stats_report', args);
    expect(error).toBeNull();
    expect(parseStatsReport(data)!.orders).toBe(0);
    expect(parseStatsReport(data)!.items).toEqual([]);
  });

  it('the public key cannot call it', async () => {
    const { error } = await anon.rpc('stats_report', args);
    expect(error).not.toBeNull();
  });
});
