// Xan İzqara 2 / Test Dükan Pr (2026-12-06): on a 375px phone the admin top
// bar (menu, name, məkan, terminal, user, logout) came out ~40px wider than the
// screen. The whole page slid sideways and the order totals were cut off.
// The name has to be the part that gives way.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const admin = readFileSync('app/admin/page.tsx', 'utf8');
const header = admin.slice(admin.indexOf('<header className="sticky top-0'), admin.indexOf('</header>'));

describe('the admin top bar fits a phone', () => {
  it('the phone name block shrinks, with no fixed width', () => {
    expect(header).toContain('<div className="flex items-center gap-2 md:hidden min-w-7 flex-1">');
    expect(header).toMatch(/<span className="min-w-0 [^"]*truncate">\{companyName\}<\/span>/);
    expect(header).not.toMatch(/max-w-\[\d+px\][^"]*">\{companyName\}/);
  });

  it('the spacer does not compete with the name on a phone', () => {
    expect(header).toContain('<div className="hidden md:block flex-1" />');
    expect(header).not.toContain('<div className="flex-1" />');
  });

  it('the orders filter bar fits too: date box shrinks, no spacer on a phone', () => {
    const ui = readFileSync('components/panel-ui.tsx', 'utf8');
    expect(ui).toContain('h-9 max-w-full inline-flex');
    expect(ui.match(/min-w-0 w-\[112px\]/g)?.length).toBe(2);
    expect(admin).not.toMatch(/<div className="flex-1" \/>/);
  });

  it('Menyu, Statistika and Tənzimləmələr button rows wrap or scroll on a phone', () => {
    // Menyu: count + tool buttons, the Məhsullar/Sexlər/Modifikatorlar switch, the kind chips.
    expect(admin).toContain('<div className="flex flex-wrap items-center justify-between gap-2 mb-5">');
    expect(admin).toContain('<div className={`flex flex-wrap items-center gap-2 mb-5 ${isShop');
    expect(admin).toMatch(/<div className="flex flex-wrap items-center gap-2 mb-3">\s*\{\(\[\['all', 'Hamısı'\]/);
    // Statistika: the six period buttons + dates may not push past the screen.
    expect(admin).toMatch(/<div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">\s*\{\(\(\) => \{\s*const presets/);
    // Tənzimləmələr: four tabs scroll inside their strip.
    expect(admin).toMatch(/\{tab === 'settings' && \(\s*<div className="[^"]*max-w-full overflow-x-auto/);
  });

  it('side menu scrolls when the screen is short (phone turned sideways)', () => {
    // 740x360: the menu is taller than the screen; without a scroll the bottom items are cut.
    expect(admin).toMatch(/fixed inset-y-0 left-0 z-\[70\] w-64 md:hidden[^"]*overflow-y-auto/);
    expect(admin).toMatch(/<aside className=\{`hidden md:block[^`]*h-\[calc\(100vh-4rem\)\] overflow-y-auto/);
  });

  it('padding and gaps are tighter below sm', () => {
    expect(header).toMatch(/flex items-center gap-2 sm:gap-3 px-3 sm:px-4/);
  });
});
