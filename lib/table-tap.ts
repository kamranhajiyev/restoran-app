// What tapping a table on the "Yeni sifariş" map does.
//
// A red (busy) table used to start a brand-new order, so a waiter adding a
// Satsebeli to table 8 made a second bill beside the open one and the kitchen
// got the dish twice (MY WAY, 2026-12-13: №224 next to №223, then cancelled).
// A busy table now opens its order for adding, as Düzəliş does. A table with
// several open bills (Hesabı böl) has no single right answer, so the waiter
// picks the bill on Sifarişlər.

import { isOrderOpen, type Order } from '@/types';

export type TableTap =
  | { kind: 'new' }
  | { kind: 'append'; order: Order }
  | { kind: 'pick'; orders: Order[] };

export function tableTap(tableId: number, orders: Order[]): TableTap {
  const open = orders.filter(o => o.tableNumber === tableId && isOrderOpen(o));
  if (open.length === 0) return { kind: 'new' };
  if (open.length === 1) return { kind: 'append', order: open[0] };
  return { kind: 'pick', orders: open };
}
