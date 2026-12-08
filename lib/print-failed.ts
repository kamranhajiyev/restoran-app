// Which orders have a kitchen ticket that has not come out, for the red
// "Sexə çıxmadı" warning on the seller page — USB or network printer alike.
//
// It used to be only tickets given up on after five tries — a minute or two
// with a dead printer, and then only noticed when the order list changed. A
// waiter who switched the printer off and sent three orders saw nothing at all
// (Natiq, 2026-12-01). Now one failed try is enough: the queue keeps retrying,
// and the warning goes away by itself the moment the ticket prints.
//
// One rule for every caller: the seller page under its session (lib/store.ts),
// and a till with only its terminal link (app/api/print-failures,
// app/api/retry-print-jobs, server key).

import type { SupabaseClient } from '@supabase/supabase-js';
import { isOrderOpen, type OrderStatus } from '@/types';

// A ticket nobody even tried also counts once it has waited this long: a
// "USB" sex whose printer is unplugged everywhere, or a network printer with no
// exe or phone app open to reach it, is never tried, so it never failed — and
// the kitchen never got the order. The queue normally prints within 5-15 s.
export const STUCK_AFTER_MS = 45_000;

/**
 * Not printed, and either a try at it failed or it has waited too long.
 * Only for a sex with a printer: a place that works without one is never
 * warned, however many orders it sends.
 */
export function isUnprinted(
  job: { status: string; attempts: number; created_at?: string; printer?: string | null },
  now = Date.now(),
): boolean {
  if (!job.printer?.trim()) return false;
  if (job.status === 'printed') return false;
  if (job.status === 'failed' || job.attempts > 0) return true;
  return !!job.created_at && now - Date.parse(job.created_at) >= STUCK_AFTER_MS;
}

// The same rule as a PostgREST filter: (failed or tried or waited too long)
// and not printed. The sex has a printer: an inner join on stations below.
const tried = (now: number) =>
  `status.eq.failed,attempts.gt.0,created_at.lt.${new Date(now - STUCK_AFTER_MS).toISOString()}`;

// Only tickets from the last three days: the seller page shows today's orders
// and older open ones, and without a limit every till read the restaurant's
// whole print history every few seconds, a history that only grows.
export const SHOWN_FOR_MS = 3 * 24 * 60 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ids of orders with an unprinted ticket, or null when the read failed.
 * `also`: orders this till could not print itself (see settleMissed). They are
 * named while any ticket of theirs is unprinted, however young: the queue may
 * not have tried it yet.
 */
export async function unprintedOrders(db: SupabaseClient, companyId: string, also: readonly unknown[] = []): Promise<string[] | null> {
  const now = Date.now();
  // From a request body: only ids, and a few, go into the filter.
  const asked = also.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, 50);
  const { data, error } = await db.from('print_jobs')
    .select('order_id, stations!inner(printer_ip)')
    .eq('company_id', companyId)
    .neq('status', 'printed')
    .or(asked.length ? `${tried(now)},order_id.in.(${asked.join(',')})` : tried(now))
    .not('stations.printer_ip', 'is', null)
    .neq('stations.printer_ip', '')
    .gte('created_at', new Date(now - SHOWN_FOR_MS).toISOString());
  if (error || !data) return null;
  return [...new Set(data.map(r => r.order_id as string))];
}

// When this till's own quick print fails, the queue usually prints the ticket
// a few seconds later. Warning at once showed "Sexə çıxmadı" for a ticket that
// came out (Natiq, 2026-12-07: a slow USB printer, gone 10 s later). So a miss
// here waits this long, then the server is asked about that order.
export const MISSED_GRACE_MS = 15_000;

/** Orders this till failed to print itself that have waited long enough to ask about. */
export function dueMissed(missed: ReadonlyMap<string, number>, now = Date.now()): string[] {
  return [...missed].filter(([, at]) => now - at >= MISSED_GRACE_MS).map(([id]) => id);
}

/**
 * After asking the server about `due`. An answer settles them: one still
 * unprinted is in the answer (and so in the warning), one printed is dropped.
 * No answer (offline): they are shown, a real miss must not stay silent.
 */
export function settleMissed(
  missed: ReadonlyMap<string, number>, shown: ReadonlySet<string>, due: readonly string[], answered: boolean,
): { missed: Map<string, number>; shown: Set<string> } {
  if (!answered) return { missed: new Map(missed), shown: new Set([...shown, ...due]) };
  return {
    missed: new Map([...missed].filter(([id]) => !due.includes(id))),
    shown: new Set([...shown].filter(id => !due.includes(id))),
  };
}

/**
 * Put an order's unprinted tickets back for five fresh tries. A ticket a till
 * is printing right now is left alone, or it could come out twice.
 *
 * created_at moves to now: a till takes only tickets made in the last hour
 * (lib/print-claim.ts), so "Yenidən çap" on an older order printed nothing and
 * the warning went away anyway (review, 2026-12-01).
 */
export async function retryUnprinted(db: SupabaseClient, companyId: string, orderId: string): Promise<string | null> {
  const { error } = await db.from('print_jobs')
    .update({ status: 'pending', attempts: 0, error: null, claimed_at: null, created_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('order_id', orderId)
    .in('status', ['failed', 'pending'])
    .or(tried(Date.now()));
  return error ? error.message : null;
}

/**
 * The orders the pop-up across the top of the seller page names: unprinted,
 * still open, shown on the page, and not closed with "Bağla" since this failure
 * began. A paid or cancelled order needs nothing from the kitchen any more
 * (2026-12-07: a paid order's warning came back at every start).
 * The badge in the order list stays either way; only the pop-up goes.
 */
export function printWarnings<O extends { id: string; status: OrderStatus }>(
  failed: ReadonlySet<string>, orders: readonly O[], dismissed: ReadonlySet<string>,
): O[] {
  return orders.filter(o => failed.has(o.id) && !dismissed.has(o.id) && isOrderOpen(o));
}

/** "Bağla" lasts only while the ticket stays unprinted: a new failure shows again. */
export function keepDismissed(dismissed: ReadonlySet<string>, failed: ReadonlySet<string>): Set<string> {
  return new Set([...dismissed].filter(id => failed.has(id)));
}

// "Bağla" is kept on the device, per restaurant, so closing the program does
// not bring the same warning back (2026-12-07). It holds only orders still
// unprinted (keepDismissed), so it stays a handful of ids.
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const dismissedKey = (companyId: string) => `printDismissed:${companyId}`;

export function loadDismissed(companyId: string | null | undefined, store: Storage | undefined): Set<string> {
  if (!companyId || !store) return new Set();
  try {
    const ids = JSON.parse(store.getItem(dismissedKey(companyId)) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveDismissed(companyId: string | null | undefined, store: Storage | undefined, ids: ReadonlySet<string>): void {
  if (!companyId || !store) return;
  try { store.setItem(dismissedKey(companyId), JSON.stringify([...ids])); } catch { /* full or blocked: only the pop-up returns */ }
}
