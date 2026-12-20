// Orman Fish, 2026-12-19: with 73 dishes the whole seller page grew and scrolled,
// so search, categories and "Sifariş ver" went off the top. Only the meals scroll.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_MIN, categoryRows, firstLetter, loadMenuSize, MENU_SHARE_CLASS, MENU_SIZE_CLASSES, MENU_SIZES, menuColumns, saveMenuSize } from '@/lib/menu-size';
import { pullMayStart } from '@/lib/pull-refresh';

const page = readFileSync('app/seller/page.tsx', 'utf8');

describe('the menu screen keeps its controls in view', () => {
  it('is as tall as the screen, and the row under the header may shrink to fit', () => {
    expect(page).toMatch(/view === 'menu' \? 'h-screen [^']*flex flex-col overflow-hidden/);
    expect(page).toContain("view === 'menu' ? 'flex-1 min-h-0' : 'min-h-[calc(100vh-3.5rem)]'");
  });

  it('the meals scroll by themselves and go back to the top on a new category', () => {
    expect(page).toMatch(/ref=\{menuGridRef\}\s*className=\{`flex-1 min-h-0 overflow-y-auto/);
    expect(page).toMatch(/menuGridRef\.current\?\.scrollTo\(\{ top: 0 \}\); \}, \[activeCategory, menuSearch\]/);
  });

  it('a long menu scrolls instead of squashing its cards', () => {
    // The cards hide their overflow, so plain auto rows may shrink below them.
    expect(page).toMatch(/ref=\{menuGridRef\}\s*className=\{`[^`]*\bauto-rows-max\b/);
  });

  it('a phone held sideways keeps room for the meals', () => {
    // 568x320, 2026-12-19: header, two category rows and the cart bar covered every meal.
    expect(page).toMatch(/<header className=\{`[^`]*view === 'menu' \? '\[@media\(max-height:480px\)\]:hidden'/);
    expect(page).toContain('lg:hidden [@media(max-height:480px)]:hidden fixed bottom-16');
    expect(MENU_SIZE_CLASSES.boyuk.picture).toContain('[@media(max-height:480px)]:max-h-20');
    expect(page).toContain('grid-rows-2 [@media(max-height:480px)]:grid-rows-1');
  });

  it('the cart bar starts beside the side menu on a tablet, not under it', () => {
    expect(page).toMatch(/fixed bottom-16 md:bottom-0 [^`]*\$\{collapsed \? 'md:left-14' : 'md:left-56'\}/);
  });

  it("a shop's delivery switch has its own row, so the cart icon stays on a phone", () => {
    // 390px, 2026-12-19: with the size button in the row the cart ended at 392-536px.
    expect(page).toMatch(/flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">\s*\{!\(isShop/);
    expect(page).toContain('order-last w-full xl:order-none xl:w-auto');
  });

  it('photos load with the category, not on scroll: the internet may be gone by then', () => {
    const grid = page.slice(page.indexOf('ref={menuGridRef}'), page.indexOf('Desktop cart sidebar'));
    expect(grid).toContain('<img src={tillImage(item.image)}');
    expect(grid).not.toContain('loading="lazy"');
  });

  it('the last meals clear the cart bar whenever the bar shows', () => {
    expect(page).toContain('{(cartCount > 0 || appendOrder) && (');
    expect(page).toContain("paddingBottom: cartCount > 0 || appendOrder ? '5.5rem'");
  });

  it('scrolling back up a list is not a pull to refresh', () => {
    const root = { scrollTop: 0, parentElement: null };
    expect(pullMayStart({ scrollTop: 0, parentElement: { scrollTop: 300, parentElement: root } })).toBe(false);
    expect(pullMayStart({ scrollTop: 0, parentElement: root })).toBe(true);
    expect(page).toContain('pullMayStart(e.target as Element)');
  });
});

describe('Menyu ölçüsü', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is remembered on the device, and anything unknown is Böyük, the size from before', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    expect(loadMenuSize()).toBe('boyuk');
    for (const { id } of MENU_SIZES) { saveMenuSize(id); expect(loadMenuSize()).toBe(id); }
    for (const k of kept.keys()) kept.set(k, 'nonsense');
    expect(loadMenuSize()).toBe('boyuk');
  });

  it('cards in one size are all built the same, photo or not', () => {
    // 73 meals, 3 photos: each photo left its row tall with empty white cards.
    // The picture box is drawn for every meal; only what is inside it differs.
    expect(page).toMatch(/\$\{sizeCls\.picture\}`\}>\s*\{item\.image\s*\?[\s\S]*?\{firstLetter\(item\.name\)\}/);
    expect(firstLetter(' içki')).toBe('İ');
    expect(firstLetter('şorba')).toBe('Ş');
    expect(firstLetter('')).toBe('');
  });

  it('Böyük changes nothing by itself: the old text size, and three in a row from 640px', () => {
    // 2026-12-20: an upright iPad with the side menu open went from three to two.
    const { category, count, name, price } = MENU_SIZE_CLASSES.boyuk;
    expect([category, name, price].every(c => /\btext-sm\b/.test(c))).toBe(true);
    expect(count).toContain('text-xs');
    // Three shares and the two gaps between them (gap-3 = 0.75rem) must fit in the row.
    const share = MENU_SHARE_CLASS.match(/sm:\[--menu-share:calc\(33\.33%-([\d.]+)rem\)\]/);
    expect(MENU_SIZE_CLASSES.boyuk.grid).toContain('gap-3');
    expect(3 * Number(share?.[1])).toBeGreaterThanOrEqual(2 * 0.75);
    expect(menuColumns('boyuk')).toContain('min(190px, var(--menu-share');
    expect(page).toMatch(/ref=\{menuGridRef\}\s*className=\{`[^`]*\$\{MENU_SHARE_CLASS\}/);
  });

  it('works when the browser refuses storage', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
    expect(() => saveMenuSize('kicik')).not.toThrow();
    expect(loadMenuSize()).toBe('boyuk');
  });

  it('smaller means more meals on the screen, and two rows of categories', () => {
    // Kiçik is a low card with the photo beside the name, so it is wider but far shorter.
    expect(MENU_SIZE_CLASSES.kicik.picture).toContain('h-12');
    expect(CARD_MIN.orta).toBeLessThan(CARD_MIN.boyuk);
    expect(menuColumns('kicik')).toContain('150px');
    expect(categoryRows('kicik', 12)).toBe(2);
    expect(categoryRows('kicik', 4)).toBe(1);
    expect(categoryRows('orta', 12)).toBe(1);
  });
});
