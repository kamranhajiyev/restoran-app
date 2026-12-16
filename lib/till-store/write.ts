// What the till does, applied to the machine it is standing on.
//
// Phase 2 gave the till its own copy of the restaurant to read from. This is the
// other half: every write the waiter makes lands *here* first — in SQLite, in a
// transaction, with an outbox row recording that Supabase has not seen it yet —
// and the network is not involved at all. The screen updates because the
// database did, not because a request came back.
//
// That inversion is the whole point of the offline till. The old code asked "am
// I online?" before every write and took a different path for each answer, which
// meant the offline path was the one nobody tested and the one that lost an
// order. Here there is one path. lib/sync.ts drains the outbox behind it,
// on its own time, and if it never gets the chance the orders are still on the
// disk in the morning.
//
// ── Why the outbox body is a route ───────────────────────────────────────────
// Each entry's `kind` is the API route that will replay it (or a `supabase:`
// marker for the two writes that have no route). So an entry is literally the
// request that was not sent, and the replay in lib/sync.ts already knows how to
// send it. Nothing here invents a second wire format.
//
// ── Why applying locally is hand-written ─────────────────────────────────────
// Every function below mirrors what its route in app/api/ does to the row, and
// has to keep mirroring it. The alternative — waiting for the server's answer to
// know what happened — is the thing this file exists to avoid. When a route
// changes, change its twin here; the comment on each one says which.

import type { CashShift, Order, OrderItem, ShiftMovement } from '../../types';
import { refusal, type OrderAction } from '../order-rules';
import { movedToTable } from '../order-place';
import { applySplit, cleanSplitParts } from '../split-bill';
import { roundQty } from '../weight';
import { db, getMeta, setMeta, transact } from './db';
import { announce, heardMax } from './peers';
import {
  addCourierPayment, applyCourierSettlement, getOpenShift, getOrder, hasCourierPayment, putOrder, putShift,
} from './repo';

/** The two writes that never had an API route: they go straight to Supabase. */
export const ADD_ORDER = 'supabase:addOrder';
export const MARK_READY = 'supabase:markStationReady';
export const UNMARK_READY = 'supabase:unmarkStationReady';
/** A cash return's Kassa movement: record_return() already put it in the
 *  server's shift, so it goes into this machine's copy only, never the outbox. */
export const RETURN_MOVEMENT = 'local:returnMovement';

export interface WriteResult {
  ok: boolean;
  /** Why the till refused — same vocabulary the routes answer with. */
  error?: string;
}


// ── The outbox ───────────────────────────────────────────────────────────────

// Sequence numbers must climb forever, not restart when the queue drains. A
// counter in meta survives that, and survives the power cut that emptied it.
function nextSeq(): number {
  const handle = db();
  const next = Number(getMeta(handle, 'outbox_seq') ?? 0) + 1;
  setMeta(handle, 'outbox_seq', String(next));
  return next;
}

function enqueue(id: string, kind: string, body: unknown, companyId: string): void {
  db()
    .prepare(
      `insert into outbox (id, seq, kind, body, company_id, queued_at, attempts)
       values (?, ?, ?, ?, ?, ?, 0)
       on conflict(id) do nothing`,
    )
    .run(id, nextSeq(), kind, JSON.stringify(body), companyId, new Date().toISOString());
}

/** Has this exact write already been recorded? A retry, not a second write. */
function alreadyQueued(id: string): boolean {
  return db().prepare('select 1 as hit from outbox where id = ?').get(id) !== undefined;
}

export function outboxCount(): number {
  return Number(db().prepare('select count(*) as n from outbox').get()?.n ?? 0);
}

export interface OutboxEntry {
  id: string;
  seq: number;
  kind: string;
  body: unknown;
  companyId: string | null;
  queuedAt: string;
  attempts: number;
}

/** Oldest first — the order Supabase must see them in. */
export function outboxAll(): OutboxEntry[] {
  return db()
    .prepare('select * from outbox order by seq')
    .all()
    .map(r => ({
      id: String(r.id),
      seq: Number(r.seq),
      kind: String(r.kind),
      body: JSON.parse(String(r.body)),
      companyId: r.company_id === null || r.company_id === undefined ? null : String(r.company_id),
      queuedAt: String(r.queued_at),
      attempts: Number(r.attempts),
    }));
}

export function outboxDrop(id: string): void {
  db().prepare('delete from outbox where id = ?').run(id);
}

export function outboxAttempted(id: string): void {
  db().prepare('update outbox set attempts = attempts + 1 where id = ?').run(id);
}

// ── Applying one write ───────────────────────────────────────────────────────

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

// Every route in app/api/ scopes its update by company_id as well as by order id,
// so a forged request cannot reach another restaurant's bill. One machine only
// ever holds one restaurant, but the check costs nothing and its absence would be
// the kind of thing that stops being true the day two do.
function belongsTo(orderId: string, companyId: string): boolean {
  const row = db().prepare('select company_id from orders where id = ?').get(orderId);
  return String(row?.company_id ?? '') === companyId;
}

/**
 * The order this write is about, if `action` is allowed on it. The rule is
 * lib/order-rules.ts — the one the site's routes and lib/store.ts use too.
 */
function openOrder(orderId: string, companyId: string, action: OrderAction = 'edit'): Order | { error: string } {
  const order = getOrder(orderId);
  if (!order || !belongsTo(orderId, companyId)) return { error: 'not_found' };
  const refused = refusal(action, order);
  if (refused) return { error: refused };
  return order;
}

// Mirrors lib/store.ts addOrder and the insert the seller screen makes.
//
// The ids are the interesting part. Supabase would mint its own for each
// order_items row, and until a sync brought them back the till would be holding
// lines it cannot name — so "remove one Cola" from an order taken during an
// outage would have nothing to remove. So the till names them, here, once, and
// the replay carries those names to the server. Local row and remote row are the
// same row, exactly as the order's own id already is.
function applyAddOrder(body: Record<string, unknown>, companyId: string): WriteResult {
  const order = body as unknown as Order;
  if (!order?.id || !Array.isArray(order.items)) return { ok: false, error: 'bad_order' };

  const stamped: Order = {
    ...order,
    // This machine numbers its own orders, and the number it picks is final: the
    // replay carries it to Supabase and the counter there is moved past it
    // rather than over it. It has to work that way, because the number is
    // printed on the guest's receipt and on the kitchen slip the moment the
    // order is taken — minutes or hours before Supabase hears about it. A server
    // that renumbered the order afterwards would leave the paper in the
    // restaurant disagreeing with the report at the end of the night, with no
    // way to tell which bill was which.
    orderNumber: order.orderNumber || nextOrderNumber(companyId),
    // Which counter numbered it. Only meaningful because the line above picked
    // the number locally: a second till, offline at the same time, will pick the
    // same one, and this is what keeps the two receipts apart.
    tillNumber: order.tillNumber ?? thisTillNumber(),
    items: order.items.map(withId(order.createdAt)),
  };

  putOrder(companyId, stamped);
  enqueue(`order:${stamped.id}`, ADD_ORDER, stamped, companyId);
  // Tell the other tills straight away, not at the next tick.
  announce();
  return { ok: true };
}

function withId(createdAt: string) {
  return (oi: OrderItem): OrderItem => ({
    ...oi,
    id: oi.id ?? crypto.randomUUID(),
    createdAt: oi.createdAt ?? createdAt,
  });
}

/**
 * Which till this machine is, from the terminal link it was set up with.
 *
 * Read here rather than passed in from the page, so there is one answer per
 * machine and no way for a renderer to claim to be a different counter. A
 * machine signed in with an account has no link and is till 1 — the same
 * assumption it has always made by having no number at all.
 */
function thisTillNumber(): number {
  try {
    const raw = getMeta(db(), 'terminal_link');
    if (!raw) return 1;
    const n = Math.trunc(Number((JSON.parse(raw) as { tillNumber?: unknown }).tillNumber));
    return Number.isFinite(n) && n >= 1 && n <= 9 ? n : 1;
  } catch {
    return 1;
  }
}

export function highestOrderNumber(companyId: string): number {
  const row = db()
    .prepare('select coalesce(max(order_number), 0) as n from orders where company_id = ?')
    .get(companyId);
  return Number(row?.n ?? 0);
}

// Above what this machine holds and what the other tills on the Wi-Fi have said
// they gave out (till-peers.ts), so two tills do not print the same number.
export function nextOrderNumber(companyId: string): number {
  return Math.max(highestOrderNumber(companyId), heardMax(companyId)) + 1;
}

// Mirrors app/api/add-order-items/route.ts.
function applyAddItems(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const items = Array.isArray(body.items) ? (body.items as OrderItem[]) : null;
  const note = typeof body.note === 'string' ? body.note : undefined;
  // Note-only is allowed, as in the route.
  if (!orderId || !items || (items.length === 0 && note === undefined)) return { ok: false, error: 'bad_request' };

  const found = openOrder(orderId, companyId);
  if ('error' in found) return { ok: false, error: found.error };

  const now = new Date().toISOString();
  const added = items.map(withId(now));

  putOrder(companyId, {
    ...found,
    items: [...found.items, ...added],
    // undefined leaves the note alone; '' clears it, as the route does.
    note: note === undefined ? found.note : note || undefined,
  });

  // The ids travel with the body so the server's rows carry them too.
  enqueue(id, '/api/add-order-items', { ...body, items: added, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/update-order-item-qty/route.ts, ghost row and all.
//
// A partial decrement is two changes, not one: the line drops to its new
// quantity, and a *separate* already-removed line carrying the difference is
// added. That ghost is what the order card strikes through and what the
// kitchen's "cancel 1 Cola" slip is printed from, so a local apply that only
// changed the number would lose the paper trail the waiter is judged on.
function applyItemQty(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const orderItemId = str(body.orderItemId);
  const quantity = num(body.quantity, -1);
  if (!orderId || !orderItemId || quantity < 0) return { ok: false, error: 'bad_request' };

  const found = openOrder(orderId, companyId);
  if ('error' in found) return { ok: false, error: found.error };

  const line = found.items.find(x => x.id === orderItemId);
  if (!line) return { ok: false, error: 'not_found' };

  const now = new Date().toISOString();
  const by = str(body.removedBy) ?? 'Satıcı';
  const removedItems = found.removedItems ?? [];

  if (quantity <= 0) {
    putOrder(companyId, {
      ...found,
      items: found.items.filter(x => x.id !== orderItemId),
      removedItems: [...removedItems, { ...line, removedAt: now, removedBy: by }],
    });
  } else {
    const taken = roundQty(line.quantity - quantity);
    putOrder(companyId, {
      ...found,
      items: found.items.map(x => (x.id === orderItemId ? { ...x, quantity } : x)),
      removedItems:
        taken > 0
          ? [...removedItems, { ...line, id: crypto.randomUUID(), quantity: taken, createdAt: now, removedAt: now, removedBy: by }]
          : removedItems,
    });
  }

  enqueue(id, '/api/update-order-item-qty', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/remove-order-item/route.ts — the whole line, soft-deleted.
function applyRemoveItem(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  return applyItemQty(id, { ...body, quantity: 0 }, companyId);
}

// Mirrors app/api/remove-order-items/route.ts — several lines in one go.
//
// The same thing applyItemQty does, for every line in the batch, written as one
// order and one outbox entry. One entry is the point: the server turns one
// request into one LƏĞV slip per station, where a request per line printed a
// slip per line. Ghost rows take the id the page chose, so the struck-through
// line on screen is the very row the server inserts.
function applyRemoveItems(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const lines = Array.isArray(body.lines)
    ? (body.lines as { orderItemId?: unknown; quantity?: unknown; ghostId?: unknown }[])
    : null;
  if (!orderId || !lines?.length) return { ok: false, error: 'bad_request' };

  const found = openOrder(orderId, companyId);
  if ('error' in found) return { ok: false, error: found.error };

  const now = new Date().toISOString();
  const by = str(body.removedBy) ?? 'Satıcı';
  let items = found.items;
  const removedItems = [...(found.removedItems ?? [])];

  for (const l of lines) {
    const itemId = str(l.orderItemId);
    const quantity = num(l.quantity, -1);
    if (!itemId || quantity < 0) return { ok: false, error: 'bad_request' };
    const line = items.find(x => x.id === itemId);
    if (!line) continue;                    // the server skips it too

    if (quantity <= 0) {
      items = items.filter(x => x.id !== itemId);
      removedItems.push({ ...line, removedAt: now, removedBy: by });
    } else if (quantity < line.quantity) {
      items = items.map(x => (x.id === itemId ? { ...x, quantity } : x));
      removedItems.push({
        ...line, id: str(l.ghostId) ?? crypto.randomUUID(), quantity: roundQty(line.quantity - quantity),
        createdAt: now, removedAt: now, removedBy: by,
      });
    }
  }

  putOrder(companyId, { ...found, items, removedItems });
  enqueue(id, '/api/remove-order-items', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/update-order-status/route.ts.
//
// The route's `.neq('status','ödənilib')` guard is what stops a second tap
// charging the guest twice; the same guard has to live here, because here is
// where the tap now lands.
function applyStatus(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const status = str(body.status) as Order['status'] | undefined;
  if (!orderId || !status) return { ok: false, error: 'bad_request' };

  // Paid and cancelled refuse it — see BLOCKED_BY.status in lib/order-rules.ts.
  const order = openOrder(orderId, companyId, 'status');
  if ('error' in order) return { ok: false, error: order.error };

  const hasAmounts =
    body.cashAmount !== undefined || body.cardAmount !== undefined || body.changeAmount !== undefined;

  const next: Order = {
    ...order,
    status,
    ...(hasAmounts
      ? {
          cashAmount: num(body.cashAmount),
          cardAmount: num(body.cardAmount),
          changeAmount: num(body.changeAmount),
          discountAmount: num(body.discountAmount) || undefined,
          discountType: (str(body.discountType) as '%' | '₼') ?? '₼',
          // Without this a delivery closed on debt reads locally as paid with
          // nothing owed, and the Kuryerlər screen understates the balance
          // until the next pull — during an outage, indefinitely.
          courierDebt: num(body.courierDebt) || undefined,
        }
      : {}),
    ...(status === 'ödənilib' ? { paidAt: new Date().toISOString() } : {}),
  };

  putOrder(companyId, next);
  enqueue(id, '/api/update-order-status', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/cancel-order/route.ts.
function applyCancel(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const reason = str(body.reason);
  const by = str(body.by);
  if (!orderId || !reason || !by) return { ok: false, error: 'bad_request' };

  const found = openOrder(orderId, companyId, 'cancel');
  if ('error' in found) return { ok: false, error: found.error };

  putOrder(companyId, {
    ...found,
    status: 'ləğv edildi',
    cancelledAt: new Date().toISOString(),
    cancelledBy: by,
    cancelReason: reason,
  });
  enqueue(id, '/api/cancel-order', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/move-table/route.ts. The table must be one of this
// restaurant's own — the route proves that against the database and so does
// this, because the till's copy of the room is the same room.
function applyMove(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const tableId = num(body.tableId, -1);
  if (!orderId || tableId < 0) return { ok: false, error: 'bad_request' };

  const table = db()
    .prepare('select 1 as hit from tables where id = ? and company_id = ?')
    .get(tableId, companyId);
  if (!table) return { ok: false, error: 'table' };

  const found = openOrder(orderId, companyId, 'move');
  if ('error' in found) return { ok: false, error: found.error };

  putOrder(companyId, movedToTable(found, tableId));
  enqueue(id, '/api/move-table', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/split-order/route.ts and split_order() (20261107_split_order.sql):
// "Hesabı böl". The rules are lib/split-bill applySplit, the same ones the tests
// hold the database function to. Each new bill takes this machine's next number
// here, as applyAddOrder does, and the replay carries it so the server keeps it.
function applySplitOrder(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const parts = cleanSplitParts(body.parts);
  if (!orderId || !parts) return { ok: false, error: 'bad_request' };

  const found = openOrder(orderId, companyId);
  if ('error' in found) return { ok: false, error: found.error };

  const till = thisTillNumber();
  let next = nextOrderNumber(companyId);
  const numbered = parts.map(p => (p.orderNumber ? p : { ...p, orderNumber: next++, tillNumber: till }));

  const split = applySplit(found, numbered);
  if (!split) return { ok: false, error: 'bad_request' };

  putOrder(companyId, split.original);
  for (const o of split.created) putOrder(companyId, o);
  enqueue(id, '/api/split-order', { ...body, parts: numbered, companyId }, companyId);
  announce();
  return { ok: true };
}

// Mirrors app/api/bill-printed/route.ts.
function applyBillPrinted(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const at = str(body.at);
  if (!orderId || !at || Number.isNaN(Date.parse(at))) return { ok: false, error: 'bad_request' };

  const found = openOrder(orderId, companyId, 'edit');
  if ('error' in found) return { ok: false, error: found.error };

  putOrder(companyId, { ...found, billPrintedAt: at });
  enqueue(id, '/api/bill-printed', { ...body, companyId }, companyId);
  return { ok: true };
}

// The same write as applyMove, on the other column that says where an order is
// going. Open orders only — a paid courier order already carries its debt.
function applyChangeCourier(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const courierId = str(body.courierId);
  if (!orderId || !courierId) return { ok: false, error: 'bad_request' };

  const courier = db()
    .prepare('select 1 as hit from couriers where id = ? and company_id = ?')
    .get(courierId, companyId);
  if (!courier) return { ok: false, error: 'courier' };

  // Refuses a takeaway ('not_courier') as well as a closed order — see
  // canTakeCourier in lib/order-rules.ts.
  const found = openOrder(orderId, companyId, 'courier');
  if ('error' in found) return { ok: false, error: found.error };

  putOrder(companyId, { ...found, courierId });
  enqueue(id, '/api/change-courier', { ...body, companyId }, companyId);
  return { ok: true };
}

// ── The drawer ───────────────────────────────────────────────────────────────

// Mirrors app/api/open-shift/route.ts, which already honours an id and a time
// chosen by the till precisely so this can happen with no line at all.
function applyOpenShift(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const shiftId = str(body.shiftId);
  const openedBy = str(body.openedBy);
  if (!shiftId || !openedBy) return { ok: false, error: 'bad_request' };

  const already = getOpenShift(companyId);
  if (already && already.id !== shiftId) return { ok: false, error: 'already_open' };

  putShift(companyId, {
    id: shiftId,
    openedAt: str(body.openedAt) ?? new Date().toISOString(),
    openedBy,
    openingCash: num(body.openingCash),
    movements: [],
    edits: [],
  });
  enqueue(id, '/api/open-shift', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/add-shift-movement/route.ts. append_shift_movement appends
// unconditionally on the server, so the id in the outbox key is the only thing
// standing between a replay and the drawer being short at close.
function applyMovement(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const shiftId = str(body.shiftId);
  const movement = body.movement as ShiftMovement | undefined;
  if (!shiftId || !movement) return { ok: false, error: 'bad_request' };

  const shift = getOpenShift(companyId);
  if (!shift || shift.id !== shiftId) return { ok: false, error: 'not_found' };
  if (movement.id && shift.movements.some(m => m.id === movement.id)) return { ok: true };

  putShift(companyId, { ...shift, movements: [...shift.movements, movement] });
  enqueue(id, '/api/add-shift-movement', { ...body, companyId }, companyId);
  return { ok: true };
}

// A cash return (lib/returns): the server added this movement when it saved the
// return, with the return's id. Sending it again would book the cash out twice,
// so it is not queued; leaving it out left the drawer count short at closing.
function applyReturnMovement(body: Record<string, unknown>, companyId: string): WriteResult {
  const movement = body.movement as ShiftMovement | undefined;
  if (!movement?.id) return { ok: false, error: 'bad_request' };
  const shift = getOpenShift(companyId);
  if (!shift) return { ok: true };
  if (shift.movements.some(m => m.id === movement.id)) return { ok: true };
  putShift(companyId, { ...shift, movements: [...shift.movements, movement] });
  return { ok: true };
}

// Mirrors app/api/add-courier-payment/route.ts.
//
// Two things happen at once and both have to survive an outage: the courier's
// balance drops, and the cash lands in the drawer. The payment row is what the
// Kuryerlər screen reads back; the shift movement is what makes the drawer add
// up at close. The payment id guards both — it is the outbox key, the movement
// id and the local row's primary key, so a replay finds all three already there.
function applyCourierPayment(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const paymentId = str(body.paymentId);
  const courierId = str(body.courierId);
  const amount = num(body.amount);
  if (!paymentId || !courierId || !amount || amount <= 0) return { ok: false, error: 'bad_request' };
  if (hasCourierPayment(paymentId)) return { ok: true };

  const createdAt = new Date().toISOString();
  const by = str(body.by) ?? '';
  const shiftId = str(body.shiftId);
  const method: 'nağd' | 'kart' = body.method === 'kart' ? 'kart' : 'nağd';

  // The kassa module may be off, in which case there is no drawer to book into
  // and the payment stands on its own — the same rule the RPC applies. A card
  // settlement books nothing either: the guest tapped the rider's terminal and
  // no note ever reached this drawer.
  if (shiftId && method === 'nağd') {
    const shift = getOpenShift(companyId);
    if (!shift || shift.id !== shiftId) return { ok: false, error: 'not_found' };
    if (!shift.movements.some(m => m.id === paymentId)) {
      putShift(companyId, {
        ...shift,
        movements: [...shift.movements, {
          id: paymentId, at: createdAt, amount, reason: 'Kuryer ödənişi', by,
        }],
      });
    }
  }

  addCourierPayment(companyId, { id: paymentId, courierId, amount, createdAt, createdBy: by, shiftId, method });
  const orderIds = Array.isArray(body.orderIds)
    ? body.orderIds.filter((x): x is string => typeof x === 'string')
    : [];
  if (orderIds.length) applyCourierSettlement(companyId, orderIds, amount, method);
  enqueue(id, '/api/add-courier-payment', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/return-courier-order/route.ts — the food came back.
//
// applyCancel refuses a closed order, and rightly so everywhere else. A courier
// order carrying debt is the one exception, and the conditions here are the same
// ones cancel_courier_order enforces on the server.
function applyCourierReturn(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const orderId = str(body.orderId);
  const reason = str(body.reason);
  const by = str(body.by);
  if (!orderId || !reason || !by) return { ok: false, error: 'bad_request' };

  const order = getOrder(orderId);
  if (!order || !belongsTo(orderId, companyId)) return { ok: false, error: 'not_found' };
  if (order.status === 'ləğv edildi') return { ok: true };
  if (order.status !== 'ödənilib' || !order.courierId || !(order.courierDebt ?? 0)) {
    return { ok: false, error: 'not_courier_order' };
  }

  putOrder(companyId, {
    ...order,
    status: 'ləğv edildi',
    cancelledAt: new Date().toISOString(),
    cancelledBy: by,
    cancelReason: reason,
  });
  enqueue(id, '/api/return-courier-order', { ...body, companyId }, companyId);
  return { ok: true };
}

// Mirrors app/api/close-shift/route.ts.
//
// The seller screen refuses to close a shift while the line is down or the
// outbox is not empty, and it is right to: the expected-cash figure is built
// from sales the server has not been told about yet. This still applies the
// close locally first, so the till's own record matches what was sent.
function applyCloseShift(id: string, body: Record<string, unknown>, companyId: string): WriteResult {
  const shiftId = str(body.shiftId);
  const closedBy = str(body.closedBy);
  if (!shiftId || !closedBy) return { ok: false, error: 'bad_request' };

  const shift = getOpenShift(companyId);
  if (!shift || shift.id !== shiftId) return { ok: false, error: 'not_found' };

  const closed: CashShift = {
    ...shift,
    closedAt: new Date().toISOString(),
    closedBy,
    expectedCash: num(body.expectedCash),
    countedCash: num(body.countedCash),
    cardSales: body.cardSales === undefined ? undefined : num(body.cardSales),
    countedCard: body.countedCard === undefined ? undefined : num(body.countedCard),
  };
  putShift(companyId, closed);
  enqueue(id, '/api/close-shift', { ...body, companyId }, companyId);
  return { ok: true };
}

// ── Which sexes have finished ────────────────────────────────────────────────

function applyReady(id: string, body: Record<string, unknown>, companyId: string, on: boolean): WriteResult {
  const orderId = str(body.orderId);
  const stationId = str(body.stationId);
  if (!orderId || !stationId) return { ok: false, error: 'bad_request' };

  const handle = db();
  if (on) {
    handle
      .prepare(
        `insert into station_ready (order_id, station_id, company_id, ready_at, ready_by)
         values (?, ?, ?, ?, ?)
         on conflict(order_id, station_id) do update set
           ready_at = excluded.ready_at, ready_by = excluded.ready_by`,
      )
      .run(orderId, stationId, companyId, new Date().toISOString(), str(body.readyBy) ?? null);
  } else {
    handle.prepare('delete from station_ready where order_id = ? and station_id = ?').run(orderId, stationId);
  }

  enqueue(id, on ? MARK_READY : UNMARK_READY, { ...body, companyId }, companyId);
  return { ok: true };
}

// ── The one entry point ──────────────────────────────────────────────────────

/**
 * Apply one till write to this machine, and record it for Supabase.
 *
 * `id` is the idempotency key the renderer already generates for the queued
 * path — stable for a given logical write — so calling this twice with the same
 * key is a retry and does nothing the second time. The whole thing runs in one
 * transaction: an order that is on the screen is an order in the outbox, or
 * neither, never one without the other.
 */
export function applyWrite(
  id: string,
  kind: string,
  body: Record<string, unknown>,
  companyId: string,
): WriteResult {
  return transact(() => {
    if (alreadyQueued(id)) return { ok: true };

    switch (kind) {
      case ADD_ORDER:                       return applyAddOrder(body, companyId);
      case '/api/add-order-items':          return applyAddItems(id, body, companyId);
      case '/api/update-order-item-qty':    return applyItemQty(id, body, companyId);
      case '/api/remove-order-item':        return applyRemoveItem(id, body, companyId);
      case '/api/remove-order-items':       return applyRemoveItems(id, body, companyId);
      case '/api/update-order-status':      return applyStatus(id, body, companyId);
      case '/api/cancel-order':             return applyCancel(id, body, companyId);
      case '/api/move-table':               return applyMove(id, body, companyId);
      case '/api/split-order':              return applySplitOrder(id, body, companyId);
      case '/api/bill-printed':             return applyBillPrinted(id, body, companyId);
      case '/api/change-courier':           return applyChangeCourier(id, body, companyId);
      case '/api/open-shift':               return applyOpenShift(id, body, companyId);
      case '/api/add-shift-movement':       return applyMovement(id, body, companyId);
      case '/api/add-courier-payment':      return applyCourierPayment(id, body, companyId);
      case '/api/return-courier-order':     return applyCourierReturn(id, body, companyId);
      case '/api/close-shift':              return applyCloseShift(id, body, companyId);
      case MARK_READY:                      return applyReady(id, body, companyId, true);
      case UNMARK_READY:                    return applyReady(id, body, companyId, false);
      case RETURN_MOVEMENT:                 return applyReturnMovement(body, companyId);
      // Anything else is a write this file has not been taught. Refusing is the
      // only honest answer: silently queuing it would leave the screen showing
      // a change the machine never made.
      default:                              return { ok: false, error: `unsupported:${kind}` };
    }
  });
}
