// "Yenidən çap" on a till with only its terminal link: puts one order's
// unprinted kitchen tickets back in the queue. Gated on the link's token and
// on the order's tickets belonging to that company; the rule is
// lib/print-failed.ts.

import { NextRequest } from 'next/server';
import { createServerClient, verifySellerToken } from '@/lib/supabase-server';
import { retryUnprinted } from '@/lib/print-failed';

export async function POST(req: NextRequest) {
  const { companyId, token, orderId } = (await req.json()) as { companyId?: string; token?: string; orderId?: string };
  if (!companyId || !orderId) return Response.json({ ok: false }, { status: 400 });
  if (!(await verifySellerToken(companyId, token ?? ''))) {
    return Response.json({ ok: false, error: 'revoked' }, { status: 403 });
  }
  const error = await retryUnprinted(createServerClient(), companyId, orderId);
  if (error) return Response.json({ ok: false, error }, { status: 500 });
  return Response.json({ ok: true });
}
