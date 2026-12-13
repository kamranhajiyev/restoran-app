// MY WAY, 2026-12-13: a waiter tapped the red table 8 on "Yeni sifariş" to add
// a Satsebeli. It made a second order (№224) beside the open №223, the kitchen
// got the dish twice, and №224 was cancelled.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tableTap } from '@/lib/table-tap';
import type { Order, OrderStatus } from '@/types';

const order = (id: string, table: number, status: OrderStatus = 'gözləyir'): Order => ({
  id, orderNumber: 1, tableNumber: table, items: [], status, createdAt: '2026-12-13T14:02:00Z',
});

describe('tapping a table on the map', () => {
  it('a free table starts a new order', () => {
    expect(tableTap(8, [order('a', 5)])).toEqual({ kind: 'new' });
  });

  it('a table whose orders are all closed is free', () => {
    expect(tableTap(8, [order('a', 8, 'ödənilib'), order('b', 8, 'ləğv edildi')])).toEqual({ kind: 'new' });
  });

  it('a busy table opens its open order for adding, never a second order', () => {
    const open = order('223', 8);
    expect(tableTap(8, [order('222', 10), open, order('213', 8, 'ödənilib')])).toEqual({ kind: 'append', order: open });
  });

  it('a table with two open bills (Hesabı böl) lets the waiter pick', () => {
    const a = order('a', 8), b = order('b', 8, 'hazırdır');
    expect(tableTap(8, [a, b])).toEqual({ kind: 'pick', orders: [a, b] });
  });

  it('the seller map goes through tableTap, not straight to a new order', () => {
    const src = readFileSync('app/seller/page.tsx', 'utf8');
    expect(src).toContain('onClick={() => tapTable(t.id)}');
    expect(src).not.toContain("onClick={() => startNewOrder('masa', t.id)}");
  });

  it('a busy table asks before throwing away unsaved removals, as a new order does', () => {
    const src = readFileSync('app/seller/page.tsx', 'utf8');
    const fn = src.slice(src.indexOf('async function tapTable('), src.indexOf('function startAppend('));
    expect(fn).toMatch(/confirmDiscardRemovals\(\)/);
    expect(fn.indexOf('confirmDiscardRemovals()')).toBeLessThan(fn.indexOf('startAppend('));
  });
});
