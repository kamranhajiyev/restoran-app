// Kitchen tickets, for real, on "restoran testing", through the routes a till
// uses (/api/claim-print-jobs, /api/report-print-job): an order makes one
// ticket for its station, more dishes make an "append" ticket, an unticked
// dish makes none, a dish taken off makes a cancel slip, a deleted order makes one only while it
// is open, two tills asking at
// once never both get one ticket, a printed ticket is never handed out again,
// a failed one comes back until it is given up on, and one restaurant's till
// never sees another's.
//
// Run in autotest-b, which nobody uses: a real till open on Kamran test ucun
// would collect the tickets and print them. Each run takes the last run's
// orders and tickets out first.

import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { POST as addOrder } from '@/app/api/add-order/route';
import { POST as addItems } from '@/app/api/add-order-items/route';
import { POST as updateQty } from '@/app/api/update-order-item-qty/route';
import { POST as claimJobs } from '@/app/api/claim-print-jobs/route';
import { POST as reportJob } from '@/app/api/report-print-job/route';
import { POST as printFailures } from '@/app/api/print-failures/route';
import { POST as retryJobs } from '@/app/api/retry-print-jobs/route';
import { admin, companyA, companyB, ownerB, sellerA } from './setup';

const NOTE = 'Autotest çap';
const orderId = randomUUID();
const kebabLine = randomUUID();
let tokenA = '';
let tokenB = '';
let stationId = '';
let kebabId = '';

type Route = (req: NextRequest) => Promise<Response>;
async function send(route: Route, body: object, token = tokenB, companyId = companyB.id) {
  const res = await route(new NextRequest('http://localhost/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ companyId, token, ...body }),
  }));
  return { status: res.status, body: await res.json() };
}

type Job = { id: string; kind: string; payload: { items?: { name: string; qty: number }[] } };
const claim = async (token = tokenB, companyId = companyB.id): Promise<Job[]> => {
  const res = await send(claimJobs, { limit: 10 }, token, companyId);
  return res.body.jobs ?? [];
};

async function jobsOfOrder() {
  const { data } = await admin.from('print_jobs').select('id, kind, status, attempts').eq('order_id', orderId).order('created_at');
  return data ?? [];
}

const line = (id: string, name: string, menuId: string, quantity: number, extra = {}) =>
  ({ id, menuItem: { id: menuId, name, price: 5 }, quantity, ...extra });

beforeAll(async () => {
  const { data: tokens } = await admin.from('companies').select('id, seller_token').in('id', [companyA.id, companyB.id]);
  tokenA = tokens!.find(c => c.id === companyA.id)!.seller_token;
  tokenB = tokens!.find(c => c.id === companyB.id)!.seller_token;

  const { data: st } = await admin.from('stations').select('id').eq('company_id', companyB.id).eq('name', 'Autotest mətbəx').maybeSingle();
  stationId = st?.id ?? (await ownerB.from('stations').insert({ company_id: companyB.id, name: 'Autotest mətbəx' }).select('id').single()).data!.id;
  const { data: dish } = await admin.from('menu_items').select('id').eq('company_id', companyB.id).eq('name', 'Autotest kabab').maybeSingle();
  kebabId = dish?.id ?? (await ownerB.from('menu_items').insert({
    company_id: companyB.id, name: 'Autotest kabab', price: 5, category: 'Autotest', position: 0, kind: 'product', station_id: stationId,
  }).select('id').single()).data!.id;
  if (!stationId || !kebabId) throw new Error('autotest-b station or dish missing');
  // The red warning is only for a sex with a printer (lib/print-failed.ts).
  await admin.from('stations').update({ printer_ip: 'usb' }).eq('id', stationId);

  const { data: old } = await admin.from('orders').select('id').eq('company_id', companyB.id).eq('note', NOTE);
  const oldIds = (old ?? []).map(o => o.id);
  if (oldIds.length) {
    await admin.from('print_jobs').delete().in('order_id', oldIds);
    await admin.from('order_items').delete().in('order_id', oldIds);
    await admin.from('orders').delete().in('id', oldIds);
  }
  // Nothing else of autotest-b's may be waiting, or the claims below would take it.
  await admin.from('print_jobs').delete().eq('company_id', companyB.id);
});

describe('kitchen tickets', () => {
  it("make one ticket for the station; a dish unticked for the kitchen makes none", async () => {
    const order = {
      id: orderId, orderNumber: 0, tableNumber: 0, status: 'gözləyir', note: NOTE,
      createdAt: new Date().toISOString(), sellerName: 'autotest',
      items: [
        line(kebabLine, 'Autotest kabab', kebabId, 2),
        line(randomUUID(), 'Autotest kabab', kebabId, 1, { noPrint: true }),
      ],
    };
    expect((await send(addOrder, { order })).body).toEqual({ ok: true });
    const jobs = await jobsOfOrder();
    expect(jobs.map(j => `${j.kind} ${j.status}`)).toEqual(['new pending']);
  });

  it("are never handed to another restaurant's till", async () => {
    expect((await send(claimJobs, { limit: 10 }, tokenA, companyB.id)).status).toBe(403);
    const theirs = await claim(tokenA, companyA.id);
    const ours = (await jobsOfOrder()).map(j => j.id);
    expect(theirs.filter(j => ours.includes(j.id))).toEqual([]);
    expect((await jobsOfOrder())[0].status).toBe('pending');
  });

  it('go to one till only when two ask at the same moment', async () => {
    const [a, b] = await Promise.all([claim(), claim()]);
    const ids = [...a, ...b].map(j => j.id);
    expect(ids).toHaveLength(1);
    const [job] = [...a, ...b];
    expect(job.kind).toBe('new');
    // A plain dish: no set (20261109_set_block_tickets.sql gives every line the keys).
    expect(job.payload.items).toEqual([expect.objectContaining({ name: 'Autotest kabab', qty: 2, modifiers: null, set: null, setQty: null })]);
  });

  it('are not handed out again once printed', async () => {
    const [job] = await jobsOfOrder();
    expect((await send(reportJob, { id: job.id, outcome: { result: 'printed' } })).body.ok).toBe(true);
    expect(await claim()).toEqual([]);
    expect((await jobsOfOrder())[0].status).toBe('printed');
  });

  it('cannot be reported by another restaurant\'s till', async () => {
    const [job] = await jobsOfOrder();
    expect((await send(reportJob, { id: job.id, outcome: { result: 'release' } }, tokenA, companyB.id)).status).toBe(403);
    await send(reportJob, { id: job.id, outcome: { result: 'release' } }, tokenA, companyA.id);
    expect((await jobsOfOrder())[0].status).toBe('printed');
  });

  it("make an append ticket for dishes added later", async () => {
    expect((await send(addItems, { orderId, items: [line(randomUUID(), 'Autotest kabab', kebabId, 1)] })).body.ok).toBe(true);
    const jobs = await claim();
    expect(jobs.map(j => `${j.kind} ${j.payload.items?.map(i => i.qty).join()}`)).toEqual(['append 1']);
    await send(reportJob, { id: jobs[0].id, outcome: { result: 'printed' } });
  });

  it('make a cancel slip when a dish is taken off', async () => {
    expect((await send(updateQty, { orderId, orderItemId: kebabLine, quantity: 1 })).body.ok).toBe(true);
    const jobs = await claim();
    expect(jobs.map(j => j.kind)).toEqual(['cancel']);
    await send(reportJob, { id: jobs[0].id, outcome: { result: 'printed' } });
  });

  it('come back after a failed print, and stop once given up on', async () => {
    expect((await send(addItems, { orderId, items: [line(randomUUID(), 'Autotest kabab', kebabId, 3)] })).body.ok).toBe(true);
    const [job] = await claim();
    await send(reportJob, { id: job.id, outcome: { result: 'failed', attempts: 1, error: 'printer off', giveUp: false } });
    const again = await claim();
    expect(again.map(j => j.id)).toEqual([job.id]);
    await send(reportJob, { id: job.id, outcome: { result: 'failed', attempts: 5, error: 'printer off', giveUp: true } });
    expect(await claim()).toEqual([]);
    const { data } = await admin.from('print_jobs').select('status, attempts, error').eq('id', job.id).single();
    expect(data).toEqual({ status: 'failed', attempts: 5, error: 'printer off' });
  });

  it('show on a till with only its link after one failed try, and come back with "Yenidən çap"', async () => {
    const failures = async (token = tokenB, companyId = companyB.id) => send(printFailures, {}, token, companyId);
    expect((await failures()).body.orderIds).toContain(orderId);
    // Another restaurant's link sees nothing of ours, and cannot requeue it.
    expect((await failures(tokenA, companyB.id)).status).toBe(403);
    expect((await failures(tokenA, companyA.id)).body.orderIds ?? []).not.toContain(orderId);
    expect((await send(retryJobs, { orderId }, tokenA, companyB.id)).status).toBe(403);

    expect((await send(retryJobs, { orderId })).body).toEqual({ ok: true });
    expect((await failures()).body.orderIds).not.toContain(orderId);
    const [job] = await claim();
    await send(reportJob, { id: job.id, outcome: { result: 'failed', attempts: 1, error: 'printer off', giveUp: false } });
    expect((await failures()).body.orderIds).toContain(orderId);
    const [again] = await claim();
    await send(reportJob, { id: again.id, outcome: { result: 'printed' } });
    expect((await failures()).body.orderIds).not.toContain(orderId);
  });

  // 2026-12-06: a USB sex unplugged everywhere, or a LAN printer with no exe
  // open, never tries the ticket, so it never "failed" and nobody was warned.
  it('show a ticket nobody could even try after 45 s, but never for a sex without a printer', async () => {
    const failures = async () => (await send(printFailures, {})).body.orderIds as string[];
    expect((await send(addItems, { orderId, items: [line(randomUUID(), 'Autotest kabab', kebabId, 1)] })).body.ok).toBe(true);
    const job = (await jobsOfOrder()).find(j => j.status === 'pending' && j.attempts === 0)!;
    expect(job).toBeDefined();
    expect(await failures()).not.toContain(orderId);

    const minuteAgo = new Date(Date.now() - 60_000).toISOString();
    await admin.from('print_jobs').update({ created_at: minuteAgo }).eq('id', job.id);
    expect(await failures()).toContain(orderId);

    await admin.from('stations').update({ printer_ip: null }).eq('id', stationId);
    try {
      expect(await failures()).not.toContain(orderId);
    } finally {
      await admin.from('stations').update({ printer_ip: 'usb' }).eq('id', stationId);
    }
    const [taken] = await claim();
    expect(taken?.id).toBe(job.id);
    await send(reportJob, { id: taken.id, outcome: { result: 'printed' } });
    expect(await failures()).not.toContain(orderId);
  });

  it('"Yenidən çap" prints a ticket over an hour old, which a till no longer takes by itself', async () => {
    expect((await send(addItems, { orderId, items: [line(randomUUID(), 'Autotest kabab', kebabId, 1)] })).body.ok).toBe(true);
    const [job] = await claim();
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    await admin.from('print_jobs').update({ status: 'failed', attempts: 5, claimed_at: null, created_at: twoHoursAgo }).eq('id', job.id);
    expect(await claim()).toEqual([]);
    expect((await send(retryJobs, { orderId })).body).toEqual({ ok: true });
    const [back] = await claim();
    expect(back?.id).toBe(job.id);
    await send(reportJob, { id: back.id, outcome: { result: 'printed' } });
  });

  it('make no cancel slip when a paid order is deleted, even after a restore', async () => {
    const cancels = async () => (await jobsOfOrder()).filter(j => j.kind === 'cancel').length;
    const before = await cancels();
    expect((await admin.from('orders').update({ status: 'ödənilib' }).eq('id', orderId)).error).toBeNull();
    for (let i = 0; i < 2; i++) {
      expect((await ownerB.rpc('delete_order', { p_order_id: orderId, p_by: 'autotest' })).error).toBeNull();
      const { data } = await admin.from('orders').select('status').eq('id', orderId).single();
      expect(data!.status).toBe('silinib');
      expect(await cancels()).toBe(before);
      expect((await ownerB.from('orders').update({ status: 'ödənilib' }).eq('id', orderId)).error).toBeNull();
    }
  });

  it('make a cancel slip when an open order is deleted', async () => {
    const openId = randomUUID();
    const order = {
      id: openId, orderNumber: 0, tableNumber: 0, status: 'gözləyir', note: NOTE,
      createdAt: new Date().toISOString(), sellerName: 'autotest',
      items: [line(randomUUID(), 'Autotest kabab', kebabId, 1)],
    };
    expect((await send(addOrder, { order })).body).toEqual({ ok: true });
    expect((await ownerB.rpc('delete_order', { p_order_id: openId, p_by: 'autotest' })).error).toBeNull();
    const { data } = await admin.from('print_jobs').select('kind').eq('order_id', openId).order('created_at');
    expect((data ?? []).map(j => j.kind)).toEqual(['new', 'cancel']);
    await admin.from('print_jobs').delete().eq('order_id', openId);
  });

  it('are made and changed by the owner only, not by the seller or a till', async () => {
    expect((await sellerA.from('stations').insert({ company_id: companyA.id, name: 'Autotest satıcı' })).error).not.toBeNull();
    const { data } = await sellerA.from('print_jobs').select('id').eq('order_id', orderId);
    expect(data ?? []).toEqual([]);
  });
});
