// On a 1024px till with the side menu open, the fixed columns of the order
// table took all the width: "Sifariş" (table name and dishes) shrank to nothing
// and its heading printed over "Durum" (customer screen, 2026-11-03).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ORDER_GRID } from '@/components/seller/OrderRow';

// Width of the grid's columns: the screen minus the open side menu (w-56), the
// card's margins (mx-6) and its border.
const rowWidth = (screen: number) => screen - 224 - 48 - 2;

function px(cls: string) {
  return Number(cls.match(/(\d+)/)![1]) * (cls.includes('px') ? 1 : 4);
}

describe('the order table on a narrow screen', () => {
  function orderWidth(screen: number, prefix: '' | 'lg:') {
    const classes = ORDER_GRID.split(' ');
    const plain = classes.filter(c => !c.includes(':'));
    const cols = classes.find(c => c.startsWith(`${prefix}grid-cols-[`))!.split('[')[1].slice(0, -1).split('_');
    const fixed = cols.filter(c => /^\d+px$/.test(c)).reduce((s, c) => s + px(c), 0);
    const gap = px(plain.find(c => c.startsWith('gap-'))!) * (cols.length - 1);
    const pad = px(plain.find(c => c.startsWith('px-'))!) * 2;
    return rowWidth(screen) - fixed - gap - pad;
  }

  it('leaves "Sifariş" at least 200px on a 1024px till', () => {
    expect(orderWidth(1024, 'lg:')).toBeGreaterThanOrEqual(200);
  });

  // 768px tablet, 2026-12-19: the buttons lay on top of the order's name.
  it('leaves "Sifariş" at least 200px on an upright tablet, its buttons on a second line', () => {
    expect(orderWidth(768, '')).toBeGreaterThanOrEqual(200);
    const row = readFileSync('components/seller/OrderRow.tsx', 'utf8');
    expect(row).toContain('order-last col-start-2 col-span-2 lg:order-none lg:col-auto lg:col-start-auto');
  });

  it('header and rows use the same column rule', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    const row = readFileSync('components/seller/OrderRow.tsx', 'utf8');
    expect(page).toMatch(/\$\{ORDER_GRID\} py-2\.5/);
    expect(row).toMatch(/\$\{ORDER_GRID\} py-4/);
    expect(page + row).not.toMatch(/(?<!xl:)grid-cols-\[90px/);
  });

  // Between md and lg the side menu and the bottom menu both showed: the same
  // menu twice (2026-11-03).
  it('shows the side menu or the bottom menu, never both', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    expect(page).toMatch(/<aside className={`hidden md:block/);
    expect(page).toMatch(/<nav className="md:hidden fixed bottom-0/);
    expect(page).toContain('pb-16 md:pb-0');
  });
});
