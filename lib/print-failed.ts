// Which orders have a kitchen ticket that has not come out, for the red
// "Sexə çıxmadı" warning on the seller page.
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

/** Not printed, and at least one try at it failed. */
export function isUnprinted(job: { status: string; attempts: number }): boolean {
  if (job.status === 'printed') return false;
  return job.status === 'failed' || job.attempts > 0;
}

// The same rule as a PostgREST filter: (failed or tried) and not printed.
const TRIED = 'status.eq.failed,attempts.gt.0';

/** Ids of orders with an unprinted ticket, or null when the read failed. */
export async function unprintedOrders(db: SupabaseClient, companyId: string): Promise<string[] | null> {
  const { data, error } = await db.from('print_jobs')
    .select('order_id')
    .eq('company_id', companyId)
    .neq('status', 'printed')
    .or(TRIED);
  if (error || !data) return null;
  return [...new Set(data.map(r => r.order_id as string))];
}

/**
 * Put an order's unprinted tickets back for five fresh tries. A ticket a till
 * is printing right now is left alone, or it could come out twice.
 */
export async function retryUnprinted(db: SupabaseClient, companyId: string, orderId: string): Promise<string | null> {
  const { error } = await db.from('print_jobs')
    .update({ status: 'pending', attempts: 0, error: null, claimed_at: null })
    .eq('company_id', companyId)
    .eq('order_id', orderId)
    .in('status', ['failed', 'pending'])
    .or(TRIED);
  return error ? error.message : null;
}
