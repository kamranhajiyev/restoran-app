// npm run screens shows the site at several sizes. The page is a developer
// tool: the live site must answer 404 for it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { screensAllowed, screensPath } from '@/lib/dev-screens';
import { SCREENS } from '@/app/dev-screens/ScreensView';

describe('dev-screens', () => {
  it('exists under npm run dev and on the dev site, never on the live site or in the exe', () => {
    expect(screensAllowed({ NODE_ENV: 'development' })).toBe(true);
    expect(screensAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'preview' })).toBe(true);
    expect(screensAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'production' })).toBe(false);
    expect(screensAllowed({ NODE_ENV: 'production' })).toBe(false);
    const page = readFileSync('app/dev-screens/page.tsx', 'utf8');
    expect(page).toContain('if (!screensAllowed(process.env)) notFound();');
  });

  it('only opens pages of this site', () => {
    expect(screensPath('/s/cafe/token')).toBe('/s/cafe/token');
    for (const bad of ['//other.com', '/\\other.com', 'https://other.com', undefined]) {
      expect(screensPath(bad)).toBe('/admin?tab=orders');
    }
  });

  it('covers a small phone, a sideways phone, a tablet and a laptop', () => {
    const widths = SCREENS.map(([, w]) => w);
    expect(Math.min(...widths)).toBeLessThanOrEqual(320);
    expect(SCREENS.some(([, w, h]) => w > h && w < 768)).toBe(true);
    expect(widths.some(w => w >= 768 && w < 1024)).toBe(true);
    expect(SCREENS.filter(([n]) => n.startsWith('Galaxy Tab A9'))).toHaveLength(2);
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(1280);
  });
});
