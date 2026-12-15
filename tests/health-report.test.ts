// 2026-10-08: the nightly health check only messaged Telegram, for two
// restaurants. Now every restaurant is checked at 05:00 Baku and each night is
// saved for the superadmin page, which only the superadmin may read or run.

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byCompany, problemLine, shownProblems } from '@/lib/health-report';

const sql = readFileSync('supabase/migrations/20261012_health_reports.sql', 'utf8');

describe('the nightly report', () => {
  it('runs every night at 05:00 Baku for every restaurant', () => {
    expect(sql).toMatch(/cron\.schedule\('nightly-health-report', '0 1 \* \* \*'/);
    expect(sql).toMatch(/public\.health_check\(null\)/);
  });

  it('is for the superadmin only', () => {
    expect(sql).toMatch(/health_reports enable row level security/);
    expect(sql).toMatch(/revoke all on public\.health_reports from anon, authenticated/);
    expect(sql).toMatch(/for select\s+to authenticated using \(is_superadmin\(\)\)/);
    expect(sql).toMatch(/if auth\.uid\(\) is not null and not public\.is_superadmin\(\) then/);
    expect(sql).toMatch(/revoke all on function public\.save_health_report\(\) from public, anon/);
  });

  it('names every problem the database can report in words', () => {
    const check = readFileSync('supabase/migrations/20261004_nightly_health_check.sql', 'utf8');
    const names = [...(check + sql).matchAll(/select c\.name, '([^']+)'/g)].map(m => m[1]);
    expect(names).toEqual(expect.arrayContaining([
      'stuck payment', 'unfinished write', 'open > 3h', 'no items',
      'shift open > 24h', 'tickets not printed', 'expires soon', 'no orders today',
    ]));
    for (const problem of names) {
      const line = problemLine({ company: 'X', problem, order_number: 5, at: '2026-10-08T00:00:00Z', count: 3 });
      expect(line, problem).not.toContain(problem);
    }
  });

  it('runs the restaurant checks in the report but not in the Telegram message', () => {
    expect(sql).toMatch(/from public\.health_check_restaurants\(\)/);
    expect(sql).toMatch(/revoke all on function public\.health_check_restaurants\(\) from public, anon, authenticated/);
    expect(readFileSync('supabase/migrations/20261004_nightly_health_check.sql', 'utf8')).not.toContain('health_check_restaurants');
  });

  it('lists each restaurant once, its orders oldest first', () => {
    const groups = byCompany([
      { company: 'Latte Art', problem: 'no items', order_number: 12, at: '2026-10-08T20:00:00Z' },
      { company: 'İXLAS', problem: 'stuck payment', order_number: 7, at: '2026-10-08T10:00:00Z' },
      { company: 'Latte Art', problem: 'open > 3h', order_number: 9, at: '2026-10-08T18:00:00Z' },
    ]);
    expect(groups.map(g => g.company)).toEqual(['İXLAS', 'Latte Art'].sort((a, b) => a.localeCompare(b)));
    const latte = groups.find(g => g.company === 'Latte Art')!;
    expect(latte.lines).toEqual(['№9 3 saatdan çoxdur açıqdır', '№12 içində məhsul yoxdur']);
  });
});

// 2026-11-18: "Son 24 saatda sifariş yoxdur" said 24 even after 3 days, and the
// 3-hour open order was noise (long table visits are normal).
describe('the report since 20261116', () => {
  const hours = readFileSync('supabase/migrations/20261116_health_report_hours.sql', 'utf8');

  it('says the real hours since the last order', () => {
    const p = { company: 'X', problem: 'no orders today', order_number: null, at: '2026-11-16T00:00:00Z' };
    expect(problemLine({ ...p, count: 56 })).toBe('Son 56 saatda sifariş yoxdur — kassa işləyirmi?');
    expect(problemLine(p)).toBe('Son 24 saatda sifariş yoxdur — kassa işləyirmi?');
    expect(hours).toMatch(/'no orders today', null, l\.last_at,\s+floor\(extract\(epoch from now\(\) - l\.last_at\) \/ 3600\)/);
  });

  it('no longer shows an order open for 3 hours, old nights included', () => {
    expect(hours).toMatch(/where problem <> 'open > 3h'/);
    expect(shownProblems([
      { company: 'A', problem: 'open > 3h', order_number: 9, at: '2026-11-16T00:00:00Z' },
      { company: 'A', problem: 'no items', order_number: 12, at: '2026-11-16T00:00:00Z' },
    ]).map(p => p.problem)).toEqual(['no items']);
  });

  // 2026-12-12: Şaurma, last order 23 Nov, had no line on 9 Dec — the check
  // skipped restaurants whose last order was over 8 days old.
  it('warns about no orders however long ago the last one was', () => {
    const latest = readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()
      .map(f => readFileSync(`supabase/migrations/${f}`, 'utf8'))
      .filter(sql => sql.includes('function public.health_check_restaurants()')).pop()!;
    const noOrders = latest.slice(latest.indexOf("'no orders today'"));
    expect(noOrders).toMatch(/l\.last_at <= now\(\) - interval '24 hours'/);
    expect(noOrders).not.toMatch(/interval '\d+ days'/);
  });

  // 2026-12-01 (Natiq): Hesabat does not need the shift or kitchen-ticket warnings.
  it('no longer shows a long shift or unprinted kitchen tickets', () => {
    expect(shownProblems([
      { company: 'A', problem: 'shift open > 24h', order_number: null, at: '2026-11-30T00:00:00Z' },
      { company: 'A', problem: 'tickets not printed', order_number: null, at: '2026-11-30T00:00:00Z', count: 3 },
      { company: 'A', problem: 'stuck payment', order_number: 7, at: '2026-11-30T00:00:00Z' },
    ]).map(p => p.problem)).toEqual(['stuck payment']);
  });

  it('stays closed to everyone but the superadmin', () => {
    expect(hours).toMatch(/revoke all on function public\.health_check_restaurants\(\) from public, anon, authenticated/);
    expect(hours).toMatch(/if auth\.uid\(\) is not null and not public\.is_superadmin\(\) then/);
    expect(hours).toMatch(/revoke all on function public\.save_health_report\(\) from public, anon/);
  });
});
