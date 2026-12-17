// Owner, 2026-12-06: to add a product you had to scroll to the bottom of its
// category, to the quick-add row. Kitabçı has hundreds of products in one
// category. Now a "Məhsul əlavə et" button on top and a + on every category
// open one window; it and the row build the product the same way.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addWindowCategory, newMenuItem, typedPrice } from '@/lib/menu-add';

const base = { name: 'Kitab', price: '12', category: 'Kitablar', kindFilter: 'all' as const, isShop: true, setsLoaded: true, modifiersLoaded: true, barcodesLoaded: true };
const admin = readFileSync('app/admin/page.tsx', 'utf8');

describe('the new item', () => {
  it('is built from what was typed', () => {
    expect(newMenuItem({ ...base, name: '  Kitab ', price: '3,456', barcode: ' 978 123 ' }, 'x')).toEqual({
      id: 'x', name: 'Kitab', price: 3.46, category: 'Kitablar', available: true, kind: 'product',
      barcode: '978123', setItems: [], modifierGroupIds: [],
    });
  });

  it('is nothing without a name, a price or a category', () => {
    expect(newMenuItem({ ...base, name: ' ' })).toBeNull();
    expect(newMenuItem({ ...base, price: '' })).toBeNull();
    expect(newMenuItem({ ...base, price: 'abc' })).toBeNull();
    expect(newMenuItem({ ...base, price: '-1' })).toBeNull();
    expect(newMenuItem({ ...base, category: '' })).toBeNull();
    expect(newMenuItem({ ...base, price: '0' })?.price).toBe(0);
  });

  it('follows the open tab: a yemək in a restaurant, a product in a shop', () => {
    expect(newMenuItem({ ...base, isShop: false })?.kind).toBe('meal');
    expect(newMenuItem({ ...base, isShop: true })?.kind).toBe('product');
    expect(newMenuItem({ ...base, isShop: false, kindFilter: 'set' })?.kind).toBe('set');
  });

  it('keeps no barcode a database cannot hold', () => {
    expect(newMenuItem({ ...base, barcode: '123', barcodesLoaded: false })).not.toHaveProperty('barcode');
  });

  it('does not claim parts that did not load', () => {
    const item = newMenuItem({ ...base, setsLoaded: false, modifiersLoaded: false });
    expect(item?.setItems).toBeUndefined();
    expect(item?.modifierGroupIds).toBeUndefined();
  });
});

describe('typed price', () => {
  it('takes a comma as a point and rounds to qəpik', () => {
    expect(typedPrice('2,5')).toBe(2.5);
    expect(typedPrice('1.005')).toBe(1);
    expect(typedPrice('1.2.3')).toBeNull();
  });
});

describe('which category the window opens on', () => {
  const cats = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  it('the one whose + was pressed, else the last used, else the first', () => {
    expect(addWindowCategory(cats, 'C', 'B')).toBe('C');
    expect(addWindowCategory(cats, null, 'B')).toBe('B');
    expect(addWindowCategory(cats, null, 'gone')).toBe('A');
    expect(addWindowCategory([], null, null)).toBe('');
  });
});

describe('admin', () => {
  it('has the add window on top and on every category', () => {
    expect(admin).toContain('onClick={() => openAddWindow(null)}');
    expect(admin).toContain('onClick={() => openAddWindow(cat)}');
  });

  it('builds new items only through lib/menu-add', () => {
    expect(admin).not.toMatch(/id: crypto\.randomUUID\(\), name, price/);
    expect(admin.match(/newMenuItem\(/g)?.length).toBe(2);
  });

  it('refuses a barcode another product has', () => {
    expect(admin).toMatch(/if \(!addWin \|\| addWinBarcodeOwner\) return;/);
  });
});

// 2026-12-17: a dish added here, then opened in Düzəlt and ticked "Çəki ilə
// satılır", was not saved: the new dish said nothing about weight, which reads
// as "not read", and saveMenu leaves a not-read field alone. Yeməyin tərkibi
// typed the same way was lost too.
describe('a new item, opened in Düzəlt straight away', () => {
  it('says it is not by weight and has no text, so a tick or a text saves', () => {
    const item = newMenuItem({ ...base, weightLoaded: true, ingredientsLoaded: true }, 'x')!;
    expect(item.byWeight).toBe(false);
    expect(item.ingredients).toBeNull();
  });

  it('says nothing where the database has no such column', () => {
    const item = newMenuItem({ ...base, weightLoaded: false, ingredientsLoaded: false }, 'x')!;
    expect('byWeight' in item).toBe(false);
    expect('ingredients' in item).toBe(false);
  });

  it('both ways of adding pass what the database has', () => {
    const calls = admin.match(/newMenuItem\(\{[^}]*\}\)/g) ?? [];
    expect(calls.length).toBe(2);
    for (const c of calls) expect(c).toMatch(/weightLoaded, ingredientsLoaded/);
  });
});
