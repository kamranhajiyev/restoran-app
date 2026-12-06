'use client';

// The red pop-up across the top of the seller page when a kitchen/bar ticket
// did not come out, on whatever screen the waiter is on. The badge inside the
// order list was easy to miss from the menu screen. Which orders: lib/print-failed.ts.

import { AlertTriangle, X } from 'lucide-react';
import { orderLabel } from '@/lib/order-label';
import type { Order } from '@/types';

export function PrintMissedBanner({ orders, onReprint, onClose }: {
  orders: Pick<Order, 'id' | 'orderNumber' | 'tillNumber'>[];
  /** Every order named here. */
  onReprint: () => void;
  onClose: () => void;
}) {
  if (orders.length === 0) return null;
  const numbers = orders.map(o => `№${orderLabel(o)}`).join(', ');
  return (
    <div role="alert" className="fixed top-16 inset-x-3 mx-auto max-w-[34rem] z-[70] flex items-start gap-3 rounded-xl bg-red-600 text-white shadow-2xl px-4 py-3">
      <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold">Sexə çıxmadı — printer cavab vermir</p>
        <p className="text-xs text-red-100 mt-0.5 break-words">
          Sifariş {numbers}. Printerin işə düşdüyünü və qoşulduğunu yoxlayın.
        </p>
      </div>
      <button
        onClick={onReprint}
        className="shrink-0 text-xs font-semibold bg-white text-red-700 hover:bg-red-50 px-2.5 py-1.5 rounded-md transition-colors"
      >
        Yenidən çap
      </button>
      <button onClick={onClose} aria-label="Bağla" className="shrink-0 p-1 -m-1 rounded-md hover:bg-red-700 transition-colors">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
