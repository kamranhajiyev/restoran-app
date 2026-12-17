// Selling by weight, for real, on "restoran testing" (Natiq, 2026-12-16): a
// dish ticked "Çəki ilə satılır" is sold as 0.350 kq through the till's own
// routes. The weight is kept to the gram, the kitchen ticket says it is kq,
// "−" and "Hesabı böl" keep the tick on the rows they make, and a fraction on
// a dish sold by the piece is refused by the database itself. Run in
// autotest-b, so no real till prints; its orders are removed.

import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as addOrder } from '@/app/api/add-order/route';
import { POST as removeItems } from '@/app/api/remove-order-items/route';
import { POST as splitOrder } from '@/app/api/split-order/route';
import { admin, companyB } from './setup';

const NOTE = 'Autotest kq';
const orderId = randomUUID();
const guest2 = randomUUID();
const dolmaLine = randomUUID();
const colaLine = randomUUID();
const ghostId = randomUUID();
let token = '';
let dolma = '';
let cola = '';

async function post(handler: (r: NextRequest) => Promise<Response>, body: object) {
  const res = await handler(new NextRequest('http://localhost/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ companyId: companyB.id, token, ...body }),
  }));
  return { status: res.status, body: await res.json() };
}

async function ensure(table: string, name: string, extra: Record<string, unknown> = {}) {
  const { data } = await admin.from(table).select('id').eq('company_id', companyB.id).eq('name', name).maybeSingle();
  if (data) {
    if (Object.keys(extra).length) await admin.from(table).update(extra).eq('id', data.id);
    return data.id as string;
  }
  const made = await admin.from(table).insert({ company_id: companyB.id, name, ...extra }).select('id').single();
  if (made.error) throw new Error(`${name}: ${made.error.message}`);
  return made.data.id as string;
}

const rows = async (id: string) =>
  ((await admin.from('order_items').select('id, menu_item_name, quantity, by_weight, removed_at')
    .eq('order_id', id).order('menu_item_name').order('removed_at', { nullsFirst: true })).data ?? [])
    .map(r => ({ ...r, quantity: Number(r.quantity) }));

async function cleanUp() {
  const { data } = await admin.from('orders').select('id').eq('company_id', companyB.id).eq('note', NOTE);
  const ids = [...(data ?? []).map(o => o.id), guest2];
  await admin.from('print_jobs').delete().in('order_id', ids);
  await admin.from('order_items').delete().in('order_id', ids);
  await admin.from('orders').delete().in('id', ids);
}

beforeAll(async () => {
  await cleanUp();
  const { data: company } = await admin.from('companies').select('seller_token').eq('id', companyB.id).single();
  token = company!.seller_token;
  const stationId = await ensure('stations', 'Autotest mətbəx');
  dolma = await ensure('menu_items', 'Autotest kq dolma', { price: 24, category: 'Autotest', position: 0, kind: 'meal', station_id: stationId, by_weight: true });
  cola = await ensure('menu_items', 'Autotest kq cola', { price: 2, category: 'Autotest', position: 0, kind: 'product', station_id: stationId });
});

afterAll(cleanUp);

describe('a dish sold by weight', () => {
  it('is sold as 0.350 kq through the till\'s route, to the gram', async () => {
    const r = await post(addOrder, { order: {
      id: orderId, orderNumber: 0, tableNumber: 0, status: 'gözləyir', note: NOTE,
      createdAt: new Date().toISOString(), sellerName: 'autotest',
      items: [
        { id: dolmaLine, menuItem: { id: dolma, name: 'Autotest kq dolma', price: 24, byWeight: true }, quantity: 0.35 },
        { id: colaLine, menuItem: { id: cola, name: 'Autotest kq cola', price: 2 }, quantity: 2 },
      ],
    } });
    expect(r.body).toEqual({ ok: true });
    expect(await rows(orderId)).toEqual([
      expect.objectContaining({ menu_item_name: 'Autotest kq cola', quantity: 2, by_weight: false }),
      expect.objectContaining({ menu_item_name: 'Autotest kq dolma', quantity: 0.35, by_weight: true }),
    ]);
  });

  it('prints on the kitchen ticket as kq, and pieces as before', async () => {
    const { data } = await admin.from('print_jobs').select('payload').eq('order_id', orderId).eq('kind', 'new');
    const items = (data ?? []).flatMap(j => (j.payload as { items: { name: string; qty: number; kg?: boolean }[] }).items);
    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Autotest kq dolma', qty: 0.35, kg: true }),
      expect.objectContaining({ name: 'Autotest kq cola', qty: 2, kg: false }),
    ]));
  });

  it('cannot hold a fraction on a dish sold by the piece', async () => {
    // The service key passes every login rule but not a check constraint:
    // this is the database itself saying no, whoever writes.
    const { error } = await admin.from('order_items').update({ quantity: 1.5 }).eq('id', colaLine);
    expect(error?.message).toMatch(/order_items_whole_unless_weight/);
    expect((await rows(orderId)).find(r => r.id === colaLine)!.quantity).toBe(2);
  });

  it('comes down by grams on "−", and the taken part stays weighed', async () => {
    const r = await post(removeItems, { orderId, lines: [{ orderItemId: dolmaLine, quantity: 0.2, ghostId }] });
    expect(r.body.ok).toBe(true);
    const dolmaRows = (await rows(orderId)).filter(x => x.menu_item_name === 'Autotest kq dolma');
    expect(dolmaRows).toEqual([
      expect.objectContaining({ id: dolmaLine, quantity: 0.2, by_weight: true, removed_at: null }),
      expect.objectContaining({ id: ghostId, quantity: 0.15, by_weight: true }),
    ]);
    // The cancel slip names the 0.15 kq taken off.
    const { data } = await admin.from('print_jobs').select('payload').eq('order_id', orderId).eq('kind', 'cancel');
    expect((data ?? []).flatMap(j => (j.payload as { items: unknown[] }).items))
      .toEqual([expect.objectContaining({ name: 'Autotest kq dolma', qty: 0.15, kg: true })]);
  });

  it('moves whole to another guest\'s bill on "Hesabı böl", still weighed', async () => {
    const r = await post(splitOrder, { orderId, parts: [{ orderId: guest2, lines: [{ id: dolmaLine, quantity: 0.2, newId: randomUUID() }] }] });
    expect(r.body.ok).toBe(true);
    expect(await rows(guest2)).toEqual([expect.objectContaining({ id: dolmaLine, quantity: 0.2, by_weight: true })]);
  });
});
