// "Menyu ölçüsü" on the seller page: how big the category buttons and the meal
// cards are. Kept on the device, not the restaurant: a small tablet and a wide
// till in the same room need different sizes.

export type MenuSize = 'kicik' | 'orta' | 'boyuk';

export const MENU_SIZES: { id: MenuSize; label: string }[] = [
  { id: 'kicik', label: 'Kiçik' },
  { id: 'orta', label: 'Orta' },
  { id: 'boyuk', label: 'Böyük' },
];

// Closest to how the menu looked before there was a choice, so no till changes by itself:
// its text is the size it always was, only the cards are bigger than Orta.
export const DEFAULT_MENU_SIZE: MenuSize = 'boyuk';
const KEY = 'pos.menuSize';

export function loadMenuSize(): MenuSize {
  try {
    const saved = localStorage.getItem(KEY);
    return MENU_SIZES.find(s => s.id === saved)?.id ?? DEFAULT_MENU_SIZE;
  } catch { return DEFAULT_MENU_SIZE; }
}

export function saveMenuSize(size: MenuSize): void {
  try { localStorage.setItem(KEY, size); } catch { /* private mode */ }
}

/** Narrowest a card may get, in px. As many fit in a row as the width allows. */
export const CARD_MIN: Record<MenuSize, number> = { kicik: 150, orta: 132, boyuk: 190 };

// The widest share of a row one card may ask for: two fit on a phone, three from
// sm up, as before there were sizes. Without it an upright iPad or a 1024px till
// with the side menu open showed two big cards instead of three (2026-12-20).
// In rem, like the gap it makes room for: the page's rem is 17px, and 8px was 1px short.
export const MENU_SHARE_CLASS = '[--menu-share:calc(50%-0.55rem)] sm:[--menu-share:calc(33.33%-0.55rem)]';

/** Goes on the same element as MENU_SHARE_CLASS. */
export function menuColumns(size: MenuSize): string {
  return `repeat(auto-fill, minmax(min(${CARD_MIN[size]}px, var(--menu-share, calc(50% - 0.55rem))), 1fr))`;
}

/** Small buttons go in two rows, so more categories show without the arrows. */
export function categoryRows(size: MenuSize, categories: number): 1 | 2 {
  return size === 'kicik' && categories > 6 ? 2 : 1;
}

/** Stands where a meal has no photo. */
export function firstLetter(name: string): string {
  return ([...name.trim()][0] ?? '').toLocaleUpperCase('az');
}

// `body` is tall enough for a two-line name, so one-line names keep the same height.
export const MENU_SIZE_CLASSES: Record<MenuSize, {
  category: string; count: string; grid: string; body: string; name: string; price: string; card: string; picture: string; letter: string; badge: string;
}> = {
  kicik: {
    category: 'text-xs px-2.5 py-1.5 gap-1', count: 'text-[10px] px-1 py-0', grid: 'gap-2 p-2',
    body: 'py-1.5 pr-1', name: 'text-xs', price: 'text-xs',
    card: 'items-center gap-2 p-1.5 min-h-[4.25rem]', picture: 'w-12 h-12 rounded-xl', letter: 'text-lg', badge: 'top-1 left-1',
  },
  orta: {
    category: 'text-sm px-3 py-1.5 gap-1.5', count: 'text-xs px-1.5 py-0.5', grid: 'gap-2.5 p-3',
    body: 'p-2.5 min-h-20 w-full flex-none', name: 'text-sm', price: 'text-sm',
    card: 'flex-col', picture: 'w-full aspect-[4/3] [@media(max-height:480px)]:max-h-20', letter: 'text-3xl', badge: 'top-2 right-2',
  },
  boyuk: {
    category: 'text-sm px-3 py-1.5 gap-1.5', count: 'text-xs px-1.5 py-0.5', grid: 'gap-3 p-3',
    body: 'p-2.5 min-h-20 w-full flex-none', name: 'text-sm', price: 'text-sm',
    card: 'flex-col', picture: 'w-full aspect-[4/3] [@media(max-height:480px)]:max-h-20', letter: 'text-4xl', badge: 'top-2 right-2',
  },
};
