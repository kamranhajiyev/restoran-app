'use client';

import { itemBatches } from '@/lib/order-items';
import { Order, OrderItem } from '@/types';
import { formatTime } from '@/lib/dates';
import { isByWeight, lineMoney, qtyLabel } from '@/lib/weight';

// The order's item list read as a history rather than a snapshot: what was ordered
// first, what was added later and when, and what was taken off — struck through and
// still there, rather than silently gone.
//
// Removed lines carry no price, because they cost the guest nothing. They live in
// order.removedItems and never in order.items, so no total can count them.
//
// `isItemReady` marks the lines whose sex has finished them. Optional: the admin
// panel shows this same history for closed orders, where readiness is long past
// being interesting.
//
// `showMenuPrice` (admin only) strikes the menu price through beside a line its
// order type re-priced, so the owner sees what the type added or took off.
export default function OrderItemHistory({ order, tz, isItemReady, showMenuPrice }: {
  order: Order;
  tz: string;
  isItemReady?: (item: OrderItem) => boolean;
  showMenuPrice?: boolean;
}) {
  const batches = itemBatches(order);

  const time = (iso: string) =>
    formatTime(iso, tz);

  return (
    <div className="space-y-1">
      {batches.map((batch, b) => (
        <div key={batch.at}>
          {/* Only later batches get a divider — the first one *is* the order. A
              partial removal's ghost row lands in a batch of its own, and labelling
              that "Əlavə" says the opposite of what happened — on the very view an
              owner audits removals from. */}
          {!batch.isFirst && (
            <div className="flex items-center gap-2 pt-2 pb-1">
              <span className="h-px flex-1 bg-stone-200" />
              <span className={`text-[11px] font-semibold uppercase tracking-wide ${
                batch.items.every(oi => oi.removedAt) ? 'text-red-400' : 'text-stone-400'
              }`}>
                {batch.items.every(oi => oi.removedAt) ? 'Silindi' : 'Əlavə'} · {time(batch.at)}
              </span>
              <span className="h-px flex-1 bg-stone-200" />
            </div>
          )}

          {batch.items.map((oi, i) => (
            oi.removedAt ? (
              <div key={oi.id ?? `${b}-${i}`} className="flex justify-between text-sm py-0.5 text-stone-400">
                <span className="flex-1 line-through">
                  {oi.menuItem.name}
                  {oi.modifiers && <span className="text-xs ml-1">({oi.modifiers})</span>}
                </span>
                <span className="mx-4 line-through">{qtyLabel(oi.quantity, isByWeight(oi))}</span>
                <span className="text-[11px] whitespace-nowrap self-center">
                  {time(oi.removedAt)}{oi.removedBy ? ` · ${oi.removedBy}` : ''}
                </span>
              </div>
            ) : (
              // Green = this line's sex says it's done and it's sitting on the counter.
              <div
                key={oi.id ?? `${b}-${i}`}
                className={`flex justify-between text-sm py-0.5 ${isItemReady?.(oi) ? 'text-green-700 font-medium' : 'text-stone-700'}`}
              >
                <span className="flex-1">
                  {isItemReady?.(oi) && <span className="mr-1">✓</span>}
                  {oi.menuItem.name}
                  {oi.modifiers && <span className="text-xs text-primary-600 ml-1">({oi.modifiers})</span>}
                </span>
                <span className={`mx-4 ${isItemReady?.(oi) ? 'text-green-600' : 'text-stone-500'}`}>{qtyLabel(oi.quantity, isByWeight(oi))}</span>
                <span className="font-medium">
                  {showMenuPrice && oi.menuPrice != null && oi.menuPrice !== oi.menuItem.price && (
                    <span className="text-xs text-stone-400 line-through mr-1">{(oi.menuPrice * oi.quantity).toFixed(2)}</span>
                  )}
                  {lineMoney(oi.menuItem.price, oi.quantity).toFixed(2)} ₼
                </span>
              </div>
            )
          ))}
        </div>
      ))}
    </div>
  );
}
