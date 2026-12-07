// Which orders have a kitchen ticket that did not come out, for a till with
// only its terminal link: print_jobs is behind RLS, and such a till has no
// session, so it never saw the red "Sexə çıxmadı" warning. Gated on the link's
// token; the rule is lib/print-failed.ts.

import { NextRequest } from 'next/server';
import { createServerClient, verifySellerToken } from '@/lib/supabase-server';
import { unprintedOrders } from '@/lib/print-failed';

export async function POST(req: NextRequest) {
  const { companyId, token, also } = (await req.json()) as { companyId?: string; token?: string; also?: unknown };
  if (!companyId) return Response.json({ ok: false }, { status: 400 });
  if (!(await verifySellerToken(companyId, token ?? ''))) {
    return Response.json({ ok: false, error: 'revoked' }, { status: 403 });
  }
  // `also` is checked in unprintedOrders: ids only, and only this company's.
  const orderIds = await unprintedOrders(createServerClient(), companyId, Array.isArray(also) ? also : []);
  if (!orderIds) return Response.json({ ok: false }, { status: 500 });
  return Response.json({ ok: true, orderIds });
}
