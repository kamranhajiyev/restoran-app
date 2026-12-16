// Selling by weight (Natiq, 2026-12-16): a dish ticked "Çəki ilə satılır" has
// its price per 1 kq and its quantity is a weight. 0.350 kq × 24 ₼ = 8.40 ₼,
// and every paper and screen says "0.35 kq", never "0.35 əd" or "0.35x".

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cartCount, cartLineKey, cartLineRef, sumQty, isCartLine, lineMoney, returnRoom, scanInWeightBox, parseWeight, qtyLabel, soldLabel, soldMark, stepDown, takeOffStep, ticketQty, weighedItem,
} from '@/lib/weight';
import { buildStationTicket, itemRows, ticketRows } from '@/lib/escpos';
import { itemLines, orderShopRows } from '@/lib/printer';
import { dishesTotal } from '@/lib/service-charge';
import { mapOrderItem } from '@/lib/order-items';
import { mergeLines, takeBackOne } from '@/lib/add-again';
import { splitPieces } from '@/lib/split-bill';
import { priceGuestLines } from '@/lib/guest-order';
import { menuRowBatches } from '@/lib/set-items';
import { itemSales } from '@/lib/item-sales';
import { orderTotal } from '@/components/seller/order-format';
import { saleForReturn } from '@/lib/returns';
import { setCartLineNote } from '@/lib/item-note';
import { leftLabel } from '@/lib/low-stock';
import type { Order, OrderItem } from '@/types';

const dolma = { id: 'dolma', name: 'Dolma', price: 24, category: 'Yemək', available: true, byWeight: true };
const cola = { id: 'cola', name: 'Cola', price: 2, category: 'İçki', available: true };
const weighed = (quantity: number, id?: string): OrderItem => ({ ...(id ? { id } : {}), menuItem: dolma, quantity });
const pieces = (quantity: number, id?: string): OrderItem => ({ ...(id ? { id } : {}), menuItem: cola, quantity });
const order = (items: OrderItem[]): Order =>
  ({ id: 'o1', orderNumber: 7, tableNumber: 0, sellerName: 'Kassir', status: 'ödənilib', createdAt: '2026-12-16T10:00:00Z', items }) as Order;

describe('typing a weight', () => {
  it('reads 0,350 and 0.350 as 0.35 kq', () => {
    expect(parseWeight('0,350')).toBe(0.35);
    expect(parseWeight('0.350')).toBe(0.35);
    expect(parseWeight(' 1.25 ')).toBe(1.25);
    expect(parseWeight('2')).toBe(2);
    expect(parseWeight('.5')).toBe(0.5);
  });

  it('keeps grams, not more: the database holds three places', () => {
    expect(parseWeight('0.3456')).toBe(0.346);
  });

  it('refuses what is not a weight, so the old one stays', () => {
    for (const t of ['', '.', 'abc', '0', '0,000', '-1', '1e3', '1000', '1,2,3']) expect(parseWeight(t)).toBeNull();
  });
});

describe('the money', () => {
  it('is the price per kq times the weight', () => {
    expect(dishesTotal([weighed(0.35)])).toBe(8.4);
    expect(dishesTotal([weighed(1.25), pieces(2)])).toBe(34);
  });

  // Natiq's test copy, 2026-12-16: 2.70 ₼ × 0.350 kq showed 0.94 on the line
  // and 0.95 in Cəmi. One rounding, half up, for the line and the total.
  it('rounds each line to the qəpik half up, and the total is the lines', () => {
    expect(lineMoney(2.7, 0.35)).toBe(0.95);
    expect(lineMoney(24, 0.35)).toBe(8.4);
    expect(lineMoney(1.15, 0.3)).toBe(0.35);     // 0.345
    expect(lineMoney(1.2, 3)).toBe(3.6);          // pieces: unchanged
    expect(lineMoney(-2.7, 0.35)).toBe(-0.95);
    const lavas = { menuItem: { ...dolma, price: 2.7 }, quantity: 0.35 };
    expect(dishesTotal([lavas])).toBe(0.95);
    expect(dishesTotal([lavas, lavas])).toBe(1.9);
    expect(orderTotal(order([lavas, lavas]))).toBe(1.9);
  });

  it('gives back on a return what the line cost, to the qəpik', () => {
    const sale = saleForReturn({ id: 'o', label: '1' }, [{ menuItemId: 'l', variantId: null, name: 'Lavaş', qty: 0.35, price: 2.7 }], []);
    expect(sale.lines[0]).toMatchObject({ left: 0.35 });
    expect(lineMoney(sale.lines[0].price, sale.lines[0].left)).toBe(0.95);
  });

  // A screen that multiplies on its own rounds its own way (LESSONS: "Is this
  // number counted by the one shared function?").
  it('is worked out by lineMoney on every screen and paper, never price × quantity by hand', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const f = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(f);
        else if (/\.tsx?$/.test(e.name) && /price\s*\*\s*[\w.]*quantity|quantity\s*\*\s*[\w.]*price/.test(readFileSync(f, 'utf8'))) offenders.push(f);
      }
    };
    ['app', 'components', 'lib'].forEach(walk);
    expect(offenders).toEqual([]);
  });

  it('reads the weight off the database row, as a number', () => {
    const oi = mapOrderItem({ id: 'r1', menu_item_id: 'dolma', menu_item_name: 'Dolma', menu_item_price: 24, quantity: '0.350' as unknown as number, by_weight: true });
    expect(oi.quantity).toBe(0.35);
    expect(oi.menuItem.byWeight).toBe(true);
    expect(mapOrderItem({ id: 'r2', menu_item_id: 'cola', menu_item_name: 'Cola', menu_item_price: 2, quantity: 3 }).menuItem.byWeight).toBeUndefined();
  });
});

describe('− and + on the till', () => {
  it('move 1 kq; under 1 kq the line comes off', () => {
    expect(stepDown(0.35)).toBe(0);
    expect(stepDown(1)).toBe(0);
    expect(stepDown(1.35)).toBe(0.35);
    expect(stepDown(3)).toBe(2);
  });

  it('take off a sent weighed line at most what it has', () => {
    expect(takeOffStep(0.35)).toBe(0.35);
    expect(takeOffStep(2.5)).toBe(1);
    expect(takeOffStep(0)).toBe(0);
  });

  it('give back a staged 1.35 kq without float dust', () => {
    expect(takeBackOne({ a: 1.35 }, 'a')).toEqual({ a: 0.35 });
    expect(takeBackOne({ a: 0.35 }, 'a')).toEqual({});
  });

  it('count a weighed line as one thing on the badge', () => {
    expect(cartCount([weighed(0.35), pieces(2)])).toBe(3);
  });

  it('name a cart line the same way the till matches it', () => {
    expect(cartLineKey('dolma', undefined, 24)).toBe(cartLineKey('dolma', '', 24));
    expect(cartLineKey('dolma', 'acılı', 24)).not.toBe(cartLineKey('dolma', undefined, 24));
  });

  it('keep a weighed dish added again on its own line, to type its own weight', () => {
    const { lines, extra } = mergeLines([weighed(0.35, 'r1')], [weighed(1)], {});
    expect(lines[0].added).toEqual([]);
    expect(lines[0].newSizes).toEqual([weighed(1)]);
    expect(extra).toEqual([]);
    // Pieces still fold into "+1" as before.
    expect(mergeLines([pieces(1, 'r2')], [pieces(1)], {}).lines[0].added).toHaveLength(1);
  });
});

describe('on screens and paper', () => {
  it('says kq for a weight and əd for pieces', () => {
    expect(qtyLabel(0.35, true)).toBe('0.35 kq');
    expect(qtyLabel(2, true)).toBe('2 kq');
    expect(qtyLabel(2)).toBe('2 əd');
    expect(soldLabel(0.35 + 0.42, true)).toBe('0.77 kq');
    expect(soldLabel(3)).toBe('3 ədəd');
    expect(soldMark(1.5, true)).toBe('1.5 kq');
    expect(soldMark(3)).toBe('3 x');
  });

  it('prints the receipt line as 0.35 kq at the price per kq', () => {
    const rows = orderShopRows(order([weighed(0.35, 'a'), pieces(2, 'b')]));
    expect(rows[0]).toMatchObject({ qty: 0.35, price: 24, kg: true });
    expect(rows[1].kg).toBeUndefined();
    const text = itemLines(order([weighed(0.35, 'a')])).map(l => l.text).join('\n');
    expect(text).toContain('0.35 kq');
    expect(text).toContain('8.40');
    expect(text).not.toContain('0.35 əd');
  });

  it('adds two weighings of one dish on the receipt to the gram', () => {
    expect(orderShopRows(order([weighed(0.35, 'a'), weighed(0.42, 'b')]))[0].qty).toBe(0.77);
  });

  it('prints the kitchen ticket as "0.35 kq Dolma", not "0.35x"', () => {
    expect(ticketQty(0.35, true)).toBe('0.35 kq');
    expect(ticketQty(2)).toBe('2x');
    expect(ticketRows([{ name: 'Dolma', qty: 0.35, kg: true }])[0]).toMatchObject({ kind: 'dish', kg: true });
    // The name never runs into a weight wider than the gutter.
    expect(itemRows('0.35 kq', 'Dolma')[0]).toBe('0.35 kq Dolma');
    expect(itemRows('2x', 'Cola')[0]).toBe('2x  Cola');
    const text = new TextDecoder('latin1').decode(buildStationTicket({
      kind: 'new', station: 'Mətbəx', orderNumber: 1, table: 2, waiter: null, at: '2026-12-16T10:00:00Z',
      items: [{ name: 'Dolma', qty: 0.35, kg: true }, { name: 'Cola', qty: 2 }],
    }));
    expect(text).toContain('0.35 kq Dolma');
    expect(text).toContain('2x  Cola');
    expect(text).not.toContain('0.35x');
  });

  it('reads the tick for a sales list off the menu', () => {
    expect(weighedItem([dolma, cola], 'dolma')).toBe(true);
    expect(weighedItem([dolma, cola], 'cola')).toBe(false);
    expect(weighedItem([], 'gone')).toBe(false);
  });

  it('adds a day of weighings to the gram in Statistika', () => {
    const r = itemSales([order([weighed(0.35, 'a'), weighed(0.42, 'b')]), order([weighed(0.1, 'c'), weighed(0.2, 'd')])]);
    expect(r.items[0].qty).toBe(1.07);
  });
});

describe('a split bill', () => {
  it('never cuts a weighed line, even a whole 2 kq', () => {
    expect(splitPieces([weighed(2), pieces(2)]).map(p => p.quantity)).toEqual([2, 1, 1]);
  });
});

describe('the QR menu', () => {
  it('saves a guest\'s weighed dish as weighed, in whole kq', () => {
    const menu = [{ id: 'd', name: 'Dolma', price: 24, available: true, qr_visible: true, variants: null, by_weight: true }];
    const lines = priceGuestLines([{ menuItemId: 'd', quantity: 2 }], menu);
    expect(lines).toEqual([expect.objectContaining({ quantity: 2, by_weight: true, menu_item_price: 24 })]);
    expect(priceGuestLines([{ menuItemId: 'd', quantity: 0.5 }], menu)).toEqual({ error: 'bad_quantity' });
  });
});

describe('the menu save', () => {
  it('never sends rows with and without the tick in one upsert', () => {
    const batches = menuRowBatches([{ id: 'a', by_weight: true }, { id: 'b' }, { id: 'c', by_weight: false }]);
    expect(batches).toHaveLength(2);
    expect(batches.find(b => b.some(r => r.id === 'b'))).toEqual([{ id: 'b' }]);
  });
});

describe('the database', () => {
  const sql = readFileSync('supabase/migrations/20261127_sell_by_weight.sql', 'utf8');

  it('holds grams and refuses a fraction on a dish not sold by weight', () => {
    expect(sql).toMatch(/alter column quantity type numeric\(10,3\)/);
    expect(sql).toMatch(/check \(by_weight or quantity = trunc\(quantity\)\)/);
  });

  // A later migration that copies an older body back would read 0.35 as a
  // whole number and refuse it, or lose the tick on a ghost or a split line.
  it('reads quantities as numeric in the newest body of every function that takes them', () => {
    const files = readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort();
    for (const fn of ['remove_order_items', 'split_order', 'prep_lines']) {
      const newest = files.filter(f => new RegExp(`create (or replace )?function public\\.${fn}\\(`).test(readFileSync(`supabase/migrations/${f}`, 'utf8'))).pop()!;
      const body = readFileSync(`supabase/migrations/${newest}`, 'utf8');
      expect(newest >= '20261127', `${fn} newest in ${newest}`).toBe(true);
      expect(body).not.toMatch(/quantity int\b|qty int\b|p_qty integer/);
    }
    expect(sql.match(/no_print, by_weight,/g)).toHaveLength(2);
    expect(sql.match(/cur\.by_weight/g)).toHaveLength(2);
  });

  it('carries the tick onto every ticket line', () => {
    expect(sql).toMatch(/''modifiers'', pl\.modifiers, ''kg'', pl\.kg'/);
    expect(sql).toMatch(/'modifiers', pl\.modifiers, 'kg', pl\.kg,/);
  });

  it('writes the tick with every line the till sends', () => {
    for (const f of ['app/api/add-order/route.ts', 'app/api/add-order-items/route.ts']) {
      expect(readFileSync(f, 'utf8'), f).toMatch(/by_weight: !!oi\.menuItem\.byWeight/);
    }
    expect(readFileSync('lib/store.ts', 'utf8').match(/by_weight: !!oi\.menuItem\.byWeight/g)).toHaveLength(2);
    // A ghost row from "−" keeps the tick, or the database refuses its fraction.
    for (const f of ['lib/store.ts', 'app/api/update-order-item-qty/route.ts']) {
      expect(readFileSync(f, 'utf8'), f).toMatch(/by_weight: row\.by_weight/);
    }
    expect(readFileSync('lib/desktopPrint.ts', 'utf8')).toMatch(/kg: true/);
    expect(readFileSync('app/api/public-menu/route.ts', 'utf8')).toMatch(/byWeight: true/);
  });
});

describe('a second plate of a weighed dish', () => {
  it('is its own line, found only by its id', () => {
    const a = weighed(0.35, 'plate-a'), b = weighed(0.4, 'plate-b');
    expect(isCartLine(a, 'dolma', undefined, 24, 'plate-a')).toBe(true);
    expect(isCartLine(b, 'dolma', undefined, 24, 'plate-a')).toBe(false);
    // Without an id a tap finds pieces lines only, never a named plate.
    expect(isCartLine(a, 'dolma', undefined, 24)).toBe(false);
    expect(isCartLine(pieces(2), 'cola', undefined, 2)).toBe(true);
    expect(cartLineRef(a)).toBe('plate-a');
    expect(cartLineRef(pieces(2))).toBe(cartLineKey('cola', undefined, 2));
  });

  it('the till adds a new line on the second tap instead of 1 kq on the first', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    const fn = page.slice(page.indexOf('function addToCart('), page.indexOf('function setCartLineQty'));
    expect(fn).toMatch(/if \(item\.byWeight\) \{[\s\S]*crypto\.randomUUID\(\)[\s\S]*\[\.\.\.prev, \{ id,[\s\S]*return;/);
  });

  it('a note on one plate never folds it into the other', () => {
    const a = weighed(0.35, 'plate-a'), b = { ...weighed(0.4, 'plate-b'), modifiers: 'Şərh: az duz' };
    const out = setCartLineNote([a, b], a, 'az duz');
    expect(out.map(l => [l.id, l.quantity, l.modifiers])).toEqual([['plate-a', 0.35, 'Şərh: az duz'], ['plate-b', 0.4, 'Şərh: az duz']]);
  });
});

describe('returning a weight off a receipt', () => {
  it('never more than the receipt has left, less the other lines in the cart', () => {
    const a = weighed(0.2), b = weighed(0.1);
    expect(returnRoom(0.35, [a, b], a)).toBe(0.25);
    expect(returnRoom(0.35, [a], a)).toBe(0.35);
    expect(returnRoom(0.35, [a, weighed(0.5)], a)).toBe(0);
  });

  it('the till checks a typed weight against it', () => {
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    const fn = page.slice(page.indexOf('function setCartLineQty'), page.indexOf('function addCartLineAgain'));
    expect(fn).toMatch(/returnMode && returnSale[\s\S]*returnRoom\([\s\S]*qty > room[\s\S]*return;/);
  });
});

// 2026-12-17: Excel and two returns lists still read a weight as pieces.
describe('weights in Excel and the returns lists', () => {
  const src = (f: string) => readFileSync(f, 'utf8');
  it('the orders sheet writes "Çipura 0.35 kq", the Analiz sheet a unit column', () => {
    const x = src('lib/excel.ts');
    expect(x).toMatch(/isByWeight\(i\) \? `\$\{i\.menuItem\.name\} \$\{weightText\(i\.quantity\)\} kq`/);
    expect(x).toContain("'Vahid': r.kg ? 'kq' : 'ədəd'");
    expect(x).not.toContain("'Cəmi (ədəd)'");
  });
  it('Analiz marks weighed rows, and both returns lists say kq', () => {
    const admin = src('app/admin/page.tsx');
    expect(admin).toMatch(/row\.kg = true; sizes\.forEach\(z => \{ z\.kg = true; \}\)/);
    expect(admin).toContain('r.kg ? qtyLabel(r.qty, true) : r.qty');
    expect(admin).toContain("weighedItem(menu, l.menuItemId ?? '') ? qtyLabel(l.qty, true) : `×${l.qty}`");
    expect(src('app/seller/page.tsx')).toContain("weighedItem(menu, l.menuItemId ?? '') ? qtyLabel(l.left, true) : `×${l.left}`");
  });
  it('a weighed Məhsul gets its stock row in kq (20261128)', () => {
    const sql = src('supabase/migrations/20261128_weighed_product_stock_kq.sql');
    expect(sql).toContain("u := case when bw then 'kq' else 'ədəd' end;");
    expect(sql).not.toMatch(/values \(cid, v?nm, 'ədəd', 'product'\)/);
    expect(sql).toMatch(/update of name, variants, kind, by_weight on public\.menu_items/);
  });
});

// 2026-12-17: the till's order card, admin's removed list and the low-stock tag.
describe('weights on the order card and the stock tag', () => {
  it('the low-stock tag says kq for a weighed product', () => {
    expect(leftLabel(2.5, true)).toBe('2.5 kq qalıb');
    expect(leftLabel(3)).toBe('3 qalıb');
    expect(leftLabel(0, true)).toBe('Bitib');
    expect(readFileSync('app/seller/page.tsx', 'utf8')).toContain('leftLabel(own, item.byWeight)');
  });
  it('the order card and the admin removed list say "0.35 kq"', () => {
    expect(readFileSync('components/seller/OrderRow.tsx', 'utf8')).toContain("isByWeight(oi) ? ` ${qtyLabel(quantity, true)}` : quantity > 1 ? ` ×${quantity}` : ''");
    expect(readFileSync('app/admin/page.tsx', 'utf8')).toContain("isByWeight(oi) ? qtyLabel(oi.quantity, true) : `×${oi.quantity}`");
  });
});

// 2026-12-17: in a shop, a scanned weighed product opens its weight box with the
// cursor in it; the next scan typed its barcode there and was lost.
describe('a scan that lands in an open weight box', () => {
  it('is a barcode when it cannot be a weight', () => {
    expect(scanInWeightBox('4760001234567')).toBe('4760001234567');
    expect(scanInWeightBox('ABC123')).toBe('ABC123');
    expect(scanInWeightBox('0,350')).toBeNull();
    expect(scanInWeightBox('350')).toBeNull();      // a weight, if a big one
    expect(scanInWeightBox('999')).toBeNull();
    expect(scanInWeightBox('12')).toBeNull();
    expect(scanInWeightBox('')).toBeNull();
  });
  it('the box hands it to the till as a scan, on every cart', () => {
    const cart = readFileSync('components/seller/CartItems.tsx', 'utf8');
    expect(cart).toMatch(/scanInWeightBox\(draft\)[\s\S]*if \(code\) onScan\?\.\(code\)/);
    expect(cart.match(/onScan=\{onScan\}/g)?.length).toBe(2);
    const page = readFileSync('app/seller/page.tsx', 'utf8');
    expect(page.match(/onScan=\{code => scannedRef\.current\(code\)\}/g)?.length).toBe(4);
  });
});

// 2026-12-17: weights added in floats gave 0.1 + 0.2 = 0.30000000000000004, so
// two weighed plates never showed the green "all ready", and the Düzəliş line
// could read "+1.0799999999999998" with no kq.
describe('weights added up stay to the gram', () => {
  it('sumQty rounds the sum', () => {
    expect(sumQty([{ quantity: 0.1 }, { quantity: 0.2 }])).toBe(0.3);
    expect(sumQty([{ quantity: 2.03 }, { quantity: -0.95 }])).toBe(1.08);
    expect(sumQty([])).toBe(0);
  });
  it('the ready mark and the Düzəliş line use it and say kq', () => {
    const merged = readFileSync('components/OrderItemsMerged.tsx', 'utf8');
    expect(merged).toContain('sumQty(line.rows.filter(r => isItemReady(r)))');
    expect(merged).toContain('qtyLabel(line.quantity, true)');
    const cart = readFileSync('components/seller/CartItems.tsx', 'utf8');
    expect(cart).toContain('const left = roundQty(line.quantity - line.off);');
    expect(cart).toContain('const more = sumQty(line.added);');
    expect(cart).toContain('isByWeight(oi) ? qtyLabel(more, true) : more');
  });
  it('no screen adds quantities on its own', () => {
    const offenders: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = `${d}/${e.name}`;
      if (e.isDirectory()) walk(f);
      else if (/\.tsx?$/.test(e.name) && f !== 'lib/weight.ts' && !f.includes('[slug]')
        && /reduce\(\(\w+, \w+\) => \w+ \+ \w+\.quantity, 0\)/.test(readFileSync(f, 'utf8'))) offenders.push(f);
    } };
    for (const d of ['app', 'components', 'lib']) walk(d);
    expect(offenders).toEqual([]);
  });
});

// 2026-12-17: the cost box of a weighed dish did not say "1 kq", so a plate's
// cost could be typed where the profit sums take it as the cost of 1 kq.
describe('the cost of a weighed dish', () => {
  it('is asked per 1 kq', () => {
    expect(readFileSync('app/admin/page.tsx', 'utf8')).toContain("'Maya dəyəri (₼ / 1 kq)'");
  });
});
