import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The exe window shows the page title. A shop's exe said "Restoran idarəetmə
// sistemi" (2026-12-01): the default title must suit restaurants and shops.
describe('default page title', () => {
  const layout = readFileSync(join(__dirname, '..', 'app', 'layout.tsx'), 'utf8');
  const def = layout.match(/default:\s*'([^']+)'/)?.[1] ?? '';

  it('names neither a restaurant nor a shop', () => {
    expect(def).toBe('Possiblle — Kassa və idarəetmə sistemi');
    expect(def).not.toMatch(/restoran|mağaza/i);
  });

  it('the till, admin and login pages do not set their own title', () => {
    for (const f of ['app/seller/layout.tsx', 'app/admin/layout.tsx', 'app/login/page.tsx']) {
      const src = readFileSync(join(__dirname, '..', f), 'utf8');
      expect(src, f).not.toMatch(/\btitle:/);
    }
  });
});
