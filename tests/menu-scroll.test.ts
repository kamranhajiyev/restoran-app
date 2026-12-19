// Orman Fish, 2026-12-19: with 73 dishes the whole seller page grew and scrolled,
// so search, categories and "Sifariş ver" went off the top. Only the meals scroll.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_MIN, categoryRows, loadMenuSize, MENU_SIZES, menuColumns, saveMenuSize } from '@/lib/menu-size';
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
    expect(page).toContain('aspect-[4/3] [@media(max-height:480px)]:max-h-20');
    expect(page).toContain('grid-rows-2 [@media(max-height:480px)]:grid-rows-1');
  });

  it('the cart bar starts beside the side menu on a tablet, not under it', () => {
    expect(page).toMatch(/fixed bottom-16 md:bottom-0 [^`]*\$\{collapsed \? 'md:left-14' : 'md:left-56'\}/);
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

  it('works when the browser refuses storage', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
    expect(() => saveMenuSize('kicik')).not.toThrow();
    expect(loadMenuSize()).toBe('boyuk');
  });

  it('smaller means more cards in a row, and two rows of categories', () => {
    expect(CARD_MIN.kicik).toBeLessThan(CARD_MIN.orta);
    expect(CARD_MIN.orta).toBeLessThan(CARD_MIN.boyuk);
    expect(menuColumns('kicik')).toContain('104px');
    expect(categoryRows('kicik', 12)).toBe(2);
    expect(categoryRows('kicik', 4)).toBe(1);
    expect(categoryRows('orta', 12)).toBe(1);
  });
});
