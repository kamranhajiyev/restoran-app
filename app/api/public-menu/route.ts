import { NextRequest } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { refuseTillRead } from '@/lib/till-read-auth';

export async function GET(req: NextRequest) {
  const companyId = req.nextUrl.searchParams.get('companyId');
  if (!companyId) return Response.json({ items: [] }, { status: 400 });
  const refused = await refuseTillRead(req, companyId);
  if (refused) return refused;

  const db = createServerClient();
  const { data, error } = await db
    .from('menu_items')
    .select('id, name, price, category, available, qr_visible, variants, cost_price, image, station_id, position, set_items')
    .eq('company_id', companyId)
    .order('position');

  if (error) return Response.json({ items: [] }, { status: 500 });

  // Barcodes (lib/barcode), read on their own: a database without
  // 20261111_menu_barcode.sql must still hand the till its menu.
  const { data: codes } = await db.from('menu_items').select('id, barcode').eq('company_id', companyId);
  const barcodeOf = new Map((codes ?? []).map((c: { id: string; barcode: string | null }) => [c.id, c.barcode]));
  // Çəki ilə satılır (lib/weight), read on its own for the same reason:
  // 20261127_sell_by_weight.sql may not be on this database yet.
  const { data: weighed } = await db.from('menu_items').select('id').eq('company_id', companyId).eq('by_weight', true);
  const byWeight = new Set((weighed ?? []).map((w: { id: string }) => w.id));

  // Which reusable modifier sets each item offers. Scoped through the group's
  // company_id so one company can never see another's links.
  const { data: links } = await db
    .from('menu_item_modifier_groups')
    .select('menu_item_id, group_id, modifier_groups!inner(company_id)')
    .eq('modifier_groups.company_id', companyId)
    .order('position');
  const byItem = new Map<string, string[]>();
  for (const l of links ?? []) {
    const bucket = byItem.get(l.menu_item_id);
    if (bucket) bucket.push(l.group_id); else byItem.set(l.menu_item_id, [l.group_id]);
  }

  const items = (data ?? []).map((r: Record<string, unknown>) => ({
    id: r.id,
    name: r.name,
    price: Number(r.price),
    category: r.category,
    available: r.available,
    qrVisible: r.qr_visible ?? true,
    barcode: barcodeOf.get(r.id as string) ?? undefined,
    variants: r.variants ?? undefined,
    costPrice: r.cost_price ? Number(r.cost_price) : undefined,
    image: r.image ?? undefined,
    stationId: r.station_id ?? null,
    // A set's parts, so the exe and APK send each to its own sex (lib/stations prepLines).
    setItems: Array.isArray(r.set_items) && r.set_items.length > 0 ? r.set_items : undefined,
    modifierGroupIds: byItem.get(r.id as string) ?? [],
    ...(byWeight.has(r.id as string) ? { byWeight: true } : {}),
  }));

  return Response.json({ items });
}
