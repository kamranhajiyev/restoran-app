// npm run screens shows the site at several sizes. The page is a developer
// tool: the live site must answer 404 for it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCREENS } from '@/app/dev-screens/ScreensView';

describe('dev-screens', () => {
  it('only exists under npm run dev', () => {
    const page = readFileSync('app/dev-screens/page.tsx', 'utf8');
    expect(page).toContain("if (process.env.NODE_ENV !== 'development') notFound();");
  });

  it('covers a small phone, a sideways phone, a tablet and a laptop', () => {
    const widths = SCREENS.map(([, w]) => w);
    expect(Math.min(...widths)).toBeLessThanOrEqual(320);
    expect(SCREENS.some(([, w, h]) => w > h && w < 768)).toBe(true);
    expect(widths.some(w => w >= 768 && w < 1024)).toBe(true);
    expect(Math.max(...widths)).toBeGreaterThanOrEqual(1280);
  });
});
