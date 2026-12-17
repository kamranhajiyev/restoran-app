import { Order, OrderItem, SelectedModifier } from '@/types';

// One `order_items` row as it comes back from PostgREST.
export interface OrderItemRow {
  id: string;
  menu_item_id: string;
  menu_item_name: string;
  menu_item_price: number;
  quantity: number;
  modifiers?: string | null;
  modifiers_detail?: SelectedModifier[] | null;
  variant_id?: string | null;
  created_at?: string | null;
  removed_at?: string | null;
  removed_by?: string | null;
  menu_price?: number | string | null;
  // Absent on a database without 20261127_sell_by_weight.sql: read as pieces.
  by_weight?: boolean | null;
}

export function mapOrderItem(oi: OrderItemRow): OrderItem {
  return {
    id: oi.id,
    menuItem: {
      id: oi.menu_item_id,
      name: oi.menu_item_name,
      price: Number(oi.menu_item_price),
      category: '',
      available: true,
      ...(oi.by_weight ? { byWeight: true } : {}),
    },
    // numeric(10,3): a weight such as 0.350 kq; Number() also reads it if it
    // ever comes back as text.
    quantity: Number(oi.quantity),
    modifiers: oi.modifiers ?? undefined,
    modifiersDetail: oi.modifiers_detail ?? undefined,
    variantId: oi.variant_id ?? undefined,
    menuPrice: oi.menu_price != null ? Number(oi.menu_price) : undefined,
    createdAt: oi.created_at ?? undefined,
    removedAt: oi.removed_at ?? undefined,
    removedBy: oi.removed_by ?? undefined,
  };
}

// Removed rows are kept OUT of `items`. Every total, the Analiz report, the Excel
// export and the customer receipt read `items` — a removed dish leaking in there
// would over-count revenue and over-charge the guest. Both read paths (lib/store
// fetchOrders and /api/public-orders) go through this one function so they cannot
// drift apart.
export function splitOrderItems(rows: OrderItemRow[] | null | undefined): {
  items: OrderItem[];
  removedItems: OrderItem[];
} {
  const items: OrderItem[] = [];
  const removedItems: OrderItem[] = [];
  for (const row of rows ?? []) {
    (row.removed_at ? removedItems : items).push(mapOrderItem(row));
  }
  return { items, removedItems };
}

// One `orders` row (with its `order_items`) as every screen reads it. lib/store
// and scripts/check-money both map through here, so a check reads the orders
// the way the admin page does.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapOrderRow(o: any): Order {
  return {
    id: o.id,
    orderNumber: o.order_number ?? 0,
    tillNumber: o.till_number ?? undefined,
    tableNumber: o.table_id ?? 0,
    tableName: o.table_name ?? undefined,
    orderType: o.order_type ?? undefined,
    orderTypeName: o.order_type_name ?? undefined,
    serviceChargePercent: o.service_charge_percent ? Number(o.service_charge_percent) : undefined,
    sellerName: o.waiter_name,
    staffId: o.staff_id ?? undefined,
    courierId: o.courier_id ?? undefined,
    courierDebt: o.courier_debt ? Number(o.courier_debt) : undefined,
    courierCash: o.courier_cash ? Number(o.courier_cash) : undefined,
    courierCard: o.courier_card ? Number(o.courier_card) : undefined,
    online: o.online ? true : undefined,
    status: o.status as Order['status'],
    note: o.note ?? undefined,
    createdAt: o.created_at,
    cashAmount: o.cash_amount ? Number(o.cash_amount) : undefined,
    cardAmount: o.card_amount ? Number(o.card_amount) : undefined,
    changeAmount: o.change_amount ? Number(o.change_amount) : undefined,
    discountAmount: o.discount_amount ? Number(o.discount_amount) : undefined,
    discountType: (o.discount_type as '%' | '₼') ?? undefined,
    paidAt: o.paid_at ?? undefined,
    cancelledAt: o.cancelled_at ?? undefined,
    cancelledBy: o.cancelled_by ?? undefined,
    cancelReason: o.cancel_reason ?? undefined,
    billPrintedAt: o.bill_printed_at ?? undefined,
    ...splitOrderItems(o.order_items),
  };
}

// ── Auditing a receipt ───────────────────────────────────────────────────────

// Three things worth a second look on a closed receipt: a line taken off after the
// order was placed, a discount, and a free close. Each is legitimate on its own —
// together on one admin list they are what an owner audits, because the classic
// theft is print the order, serve the food, delete the line, keep the cash.
export function orderSuspicion(o: Pick<Order, 'removedItems' | 'discountAmount' | 'status'>) {
  return {
    hasRemovals: (o.removedItems?.length ?? 0) > 0,
    discounted:  (o.discountAmount ?? 0) > 0,
    freeClosed:  o.status === 'ləğv edildi',
  };
}

export function isSuspiciousOrder(o: Pick<Order, 'removedItems' | 'discountAmount' | 'status'>): boolean {
  const s = orderSuspicion(o);
  return s.hasRemovals || s.discounted || s.freeClosed;
}

// When the order was closed — paid or cancelled. Undefined while it is still open.
// An order can only take one of those two exits, so the order of the fallback
// never decides anything.
export function orderClosedAt(o: Pick<Order, 'paidAt' | 'cancelledAt'>): string | undefined {
  return o.paidAt ?? o.cancelledAt;
}

// ── Rendering the order as a history ─────────────────────────────────────────

export interface ItemBatch {
  at: string;            // when this batch was added
  isFirst: boolean;      // the original order; later batches are "Əlavə"
  items: OrderItem[];    // active and removed, in one list
}

// Every row inserted by one statement shares a single now(), so a batch *is* one
// press of "Sifariş ver" or "Əlavə et". Removed rows are folded back in at their
// own timestamp: a fully-removed item stays in the batch it was ordered in, while
// a partial removal's ghost row appears at the moment it was taken away.
export function itemBatches(order: Pick<Order, 'items' | 'removedItems' | 'createdAt'>): ItemBatch[] {
  const all = [...order.items, ...(order.removedItems ?? [])];
  if (all.length === 0) return [];

  const byTime = new Map<string, OrderItem[]>();
  for (const item of all) {
    // No createdAt (a cart item, or a row predating the migration) belongs to the
    // original order rather than floating into a batch of its own.
    const key = item.createdAt ?? order.createdAt;
    const bucket = byTime.get(key);
    if (bucket) bucket.push(item); else byTime.set(key, [item]);
  }

  return [...byTime.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([at, items], i) => ({ at, isFirst: i === 0, items }));
}
