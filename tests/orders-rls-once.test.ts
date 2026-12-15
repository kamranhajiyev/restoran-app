// Testing, 2026-12-15: six months of İXLAS CAFE in Statistika ran out of the
// 8 s database limit ("Statistika yüklənmədi"). The rules on orders and
// order_items called get_my_company_id() once per row: 5.2 s. Asked once
// per read, "(select get_my_company_id())", the same read is 0.8 s.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261126_orders_rls_once.sql', 'utf8')
  .replace(/--.*$/gm, '');

const policy = (name: string) => {
  const start = sql.indexOf(`alter policy ${name} `);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf(';', start));
};

describe('orders and order lines ask "whose company?" once per read', () => {
  const names = ['orders_select', 'orders_insert', 'orders_update', 'orders_delete', 'order_items_select', 'order_items_insert'];

  it('wraps every company and superadmin check in (select ...)', () => {
    for (const name of names) {
      const p = policy(name);
      // Every call of these functions is the inside of a "(select ...)".
      const calls = p.match(/(get_my_company_id|get_my_owner_company_id|is_superadmin)\(\)/g) ?? [];
      const wrapped = p.match(/\(select public\.(get_my_company_id|get_my_owner_company_id|is_superadmin)\(\)\)/g) ?? [];
      expect(calls.length, name).toBeGreaterThan(0);
      expect(wrapped.length, name).toBe(calls.length);
    }
  });

  it('keeps who may do what: own company or superadmin, delete only for the owner', () => {
    for (const name of names) expect(policy(name), name).toMatch(/is_superadmin/);
    expect(policy('orders_delete')).toMatch(/get_my_owner_company_id/);
    for (const name of names.filter(n => n !== 'orders_delete')) expect(policy(name), name).toMatch(/get_my_company_id/);
    expect(policy('order_items_select')).toMatch(/orders\.id = order_items\.order_id/);
  });
});
