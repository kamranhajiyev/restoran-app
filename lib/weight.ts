// Relative imports only: the exe's offline store (lib/till-store) uses this file.
import type { OrderItem } from '../types';

// Selling by weight (Natiq, 2026-12-16). A dish ticked "Çəki ilə satılır" has
// its price per 1 kq, and a line's quantity is the weight: 0.350 kq × 24 ₼ =
// 8.40 ₼. Every screen and paper that shows or changes such a quantity goes
// through here, so "0.35 kq" reads the same on the till, the admin page, the
// receipt and the kitchen ticket.
//
//   − / +   move by 1 kq, like a piece; − on less than 1 kq takes the line off.
//   typing  the number on the line is a box: 0,350 or 0.350.

/** Grams are the smallest step: the database keeps three places (numeric(10,3)). */
export const roundQty = (n: number): number => Math.round(n * 1000) / 1000;

/** The largest weight one line takes. */
export const MAX_WEIGHT = 999.999;

export const isByWeight = (oi: Pick<OrderItem, 'menuItem'>): boolean => !!oi.menuItem.byWeight;

/** What the cashier typed, as kq: "0,350" and "0.350" are both 0.35. Null when
 *  it is not a weight a line can hold (empty, zero, negative, too big). */
export function parseWeight(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d*\.?\d*$/.test(t) || t === '' || t === '.') return null;
  const n = roundQty(Number(t));
  if (!Number.isFinite(n) || n <= 0 || n > MAX_WEIGHT) return null;
  return n;
}

/** "0.35" — a weight without the zeros a scale would print. */
export const weightText = (q: number): string => String(roundQty(q));

/** "0.35 kq" for a weight, "2 əd" for pieces. */
export function qtyLabel(qty: number, byWeight?: boolean): string {
  return byWeight ? `${weightText(qty)} kq` : `${roundQty(qty)} əd`;
}

/** A kitchen ticket's quantity: "2x" for pieces, "0.35 kq" for a weight. */
export function ticketQty(qty: number, kg?: boolean | null): string {
  return kg ? `${weightText(qty)} kq` : `${roundQty(qty)}x`;
}

/** The line after one "−": 1 kq (or one piece) less, or 0 = off the cart. */
export function stepDown(qty: number): number {
  return qty <= 1 ? 0 : roundQty(qty - 1);
}

/** How much one "−" on a line already sent stages for removal: one piece, or
 *  1 kq, but never more than what is left on it (0.35 kq takes off 0.35). */
export function takeOffStep(left: number): number {
  return left <= 0 ? 0 : roundQty(Math.min(1, left));
}

/** Lines' quantities added up to the gram: 0.1 + 0.2 kq is 0.3, not
 *  0.30000000000000004, so "all ready" can match the line's 0.3. */
export function sumQty(rows: { quantity: number }[]): number {
  return roundQty(rows.reduce((s, r) => s + r.quantity, 0));
}

/** How many things are in the cart, for the badge and the button: a weighed
 *  line is one thing whatever it weighs, so 0.35 kq of Dolma is "1", not "0.35". */
export function cartCount(items: OrderItem[]): number {
  return items.reduce((s, oi) => s + (isByWeight(oi) ? 1 : oi.quantity), 0);
}

/** Which cart line a weight box belongs to: the same product, options and price
 *  the till already treats as one line. */
export const cartLineKey = (id: string, mods?: string, price?: number): string =>
  `${id}|${mods ?? ''}|${price ?? ''}`;

/** Whether a dish in a sales list is sold by weight: read off today's menu,
 *  because the database's sums (stats_report) carry no tick. */
export function weighedItem(menu: { id: string; byWeight?: boolean }[], id: string): boolean {
  return !!menu.find(m => m.id === id)?.byWeight;
}

/** How much of a dish sold, on a screen: "2.75 kq" or "3 ədəd". */
export function soldLabel(qty: number, byWeight?: boolean): string {
  return byWeight ? `${weightText(qty)} kq` : `${roundQty(qty)} ədəd`;
}

/** The same on paper, before the name: "2.75 kq Dolma" or "3 x Cola". */
export function soldMark(qty: number, byWeight?: boolean): string {
  return byWeight ? `${weightText(qty)} kq` : `${roundQty(qty)} x`;
}

/** One line's money, to the qəpik, half up: 2.70 ₼ × 0.350 kq = 0.945 → 0.95.
 *  A weight makes half-qəpiks common, so the line on screen, the line on paper
 *  and the total all round here, the same way; summing unrounded lines showed
 *  "0.94" on the line and "0.95" in Cəmi. Worked in whole qəpiks and grams, so
 *  0.945 is not read as 0.94499… by floating point. */
export function lineMoney(price: number, qty: number): number {
  const sign = price * qty < 0 ? -1 : 1;
  const thousandths = Math.abs(Math.round(price * 100) * Math.round(qty * 1000));   // qəpik × gram
  return (sign * Math.round(thousandths / 1000)) / 100;
}

/** Which cart line a tap, a "−" or a typed weight is for. A weighed dish tapped
 *  again is a second plate with its own weight, so it is a new line: it carries
 *  an id from the moment it is added, and only that id finds it. Every other
 *  line is found by product, options and price, as before. */
export function isCartLine(ci: OrderItem, itemId: string, mods?: string, price?: number, lineId?: string): boolean {
  if (lineId) return ci.id === lineId;
  return !ci.id && ci.menuItem.id === itemId
    && (ci.modifiers ?? '') === (mods ?? '')
    && (price === undefined || ci.menuItem.price === price);
}

/** A cart line's own name for the weight box that opens by itself. */
export const cartLineRef = (ci: OrderItem): string =>
  ci.id ?? cartLineKey(ci.menuItem.id, ci.modifiers, ci.menuItem.price);

/** Returning with a receipt: the most `line` may weigh, what the receipt has
 *  left less what the cart's other lines of the same product and size take. */
export function returnRoom(left: number, cart: OrderItem[], line: OrderItem): number {
  const others = cart
    .filter(c => c !== line && c.menuItem.id === line.menuItem.id && (c.variantId ?? null) === (line.variantId ?? null));
  return Math.max(0, roundQty(left - sumQty(others)));
}

/** A barcode read into an open weight box. After a weighed product is scanned
 *  its box has the cursor, so the next scan types there: digits or letters, no
 *  decimal point, and too big to be a weight (≥ 1000 kq). Null for anything a
 *  cashier could mean as a weight, which stays a weight. */
export function scanInWeightBox(text: string): string | null {
  const t = text.trim();
  return parseWeight(t) === null && /^[0-9A-Za-z-]{4,}$/.test(t) ? t : null;
}
