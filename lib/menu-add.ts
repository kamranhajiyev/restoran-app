// Adding a product in admin's Məhsullar. Two ways in: the quick-add row under
// a category, and the "Məhsul əlavə et" window (top button, or + on a category).
// The window is there because the row sits under the category's last product:
// Kitabçı has hundreds in one category, and scrolling down to it every time
// was the complaint (2026-12-06). Both build the product here, so they cannot
// differ.

import type { MenuItem } from '@/types';
import { cleanBarcode } from './barcode';
import type { ItemKind } from './set-items';

export type NewItemInput = {
  name: string;
  /** As typed: "3", "3,50", "3.5". */
  price: string;
  category: string;
  /** The Hamısı / Yeməklər / Məhsullar / Setlər tab open while adding. */
  kindFilter: 'all' | ItemKind;
  isShop: boolean;
  barcode?: string;
  /** False when that part of the menu did not load: the item must not claim
   *  it has none (lib/set-items, modifier links). */
  setsLoaded: boolean;
  modifiersLoaded: boolean;
  barcodesLoaded: boolean;
  /** Whether this database has Çəki ilə satılır and Yeməyin tərkibi. A new item
   *  left undefined there was opened in Düzəlt as "not read", and a tick or a
   *  text typed on it was not saved until the page was reloaded. */
  weightLoaded?: boolean;
  ingredientsLoaded?: boolean;
};

/** The price typed, rounded to qəpik; null when it is no price. A comma is a
 *  decimal point, as people type it here. */
export function typedPrice(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (s === '' || !/^\d*\.?\d*$/.test(s)) return null;
  const n = parseFloat(s);
  return isNaN(n) || n < 0 ? null : Math.round(n * 100) / 100;
}

/** The new item, or null while the name or price is missing. It follows the
 *  open tab: under Məhsullar a product, under Setlər a set (filled in with
 *  Düzəlt), under Hamısı a yemək in a restaurant and a product in a shop. */
export function newMenuItem(input: NewItemInput, id: string = crypto.randomUUID()): MenuItem | null {
  const name = input.name.trim();
  const price = typedPrice(input.price);
  if (!name || price === null || !input.category) return null;
  const kind: ItemKind = input.kindFilter === 'all' ? (input.isShop ? 'product' : 'meal') : input.kindFilter;
  const barcode = input.barcodesLoaded ? cleanBarcode(input.barcode ?? '') : '';
  return {
    id, name, price, category: input.category, available: true, kind,
    ...(barcode ? { barcode } : {}),
    // A new item has no parts and no modifier sets. Saying so ([], not
    // undefined) lets Düzəlt show Növ and the set contents without a refresh.
    setItems: input.setsLoaded ? [] : undefined,
    modifierGroupIds: input.modifiersLoaded ? [] : undefined,
    // Not by weight and no text yet, the same way: an answer, not "not read".
    ...(input.weightLoaded ? { byWeight: false } : {}),
    ...(input.ingredientsLoaded ? { ingredients: null } : {}),
  };
}

/** Which category the window opens on: the one whose + was pressed, else the
 *  one last added to (people add several in a row), else the first. */
export function addWindowCategory(categories: { name: string }[], pressed: string | null, last: string | null): string {
  const has = (c: string | null): c is string => !!c && categories.some(x => x.name === c);
  if (has(pressed)) return pressed;
  if (has(last)) return last;
  return categories[0]?.name ?? '';
}
