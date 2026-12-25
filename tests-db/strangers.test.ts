// The public key, for real, on "restoran testing": it is in every browser, so
// it is anyone. It must read and change nothing of a restaurant's, run none of
// the till's or the admin's functions, and still show the QR menu. Then
// supabase/checks/anon_reach.sql, run on the database itself, must come back
// empty (AGENTS.md: the public key gets nothing).

import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { GUEST_COMPANY_COLUMNS } from '@/lib/guest-company';
import { TESTING_REF } from '@/lib/testing-db';
import { admin, anon, companyA, companyB, ownerA, ownerB } from './setup';

// Every table the app reads or writes.
const TABLES = [
  'orders', 'order_items', 'profiles', 'cash_shifts', 'restaurant_tables', 'couriers', 'menu_items',
  'courier_payments', 'trash_items', 'stations', 'print_jobs', 'halls', 'stock_items', 'recipe_lines',
  'modifier_groups', 'suppliers', 'stock_movements', 'order_station_ready', 'modifier_options',
  'menu_item_modifier_groups', 'finance_accounts', 'categories', 'applied_mutations', 'warehouses',
  'supplier_payments', 'stock_receipts', 'push_subscriptions', 'finance_transactions', 'finance_closings',
  'staff', 'login_events', 'finance_sources', 'view_as_events', 'stock_transfers', 'stock_balances',
  'health_reports', 'staff_pin_state', 'company_order_counters',
  // Mağaza modu, Qaytarma (20261113_returns.sql).
  'returns', 'return_lines',
  'till_versions',
];

const nobody = '00000000-0000-0000-0000-000000000000';

describe('a stranger with the public key', () => {
  it("reads nothing from any of a restaurant's tables", async () => {
    // All at once: one after another took over the 20 s limit on a slow line.
    const reads = await Promise.all(TABLES.map(async t => ((await anon.from(t).select('*').limit(1)).data?.length ? t : null)));
    expect(reads.filter(Boolean)).toEqual([]);
  });

  it("never reads a till's secret link", async () => {
    const { data, error } = await anon.from('companies').select('seller_token').eq('id', companyA.id);
    expect(error !== null || !data?.length).toBe(true);
  });

  it("never reads a restaurant's owner, phone, address or subscription dates", async () => {
    const PRIVATE = ['owner_name', 'phone', 'address', 'created_at', 'expires_at', 'trashed_at'];
    const read = await Promise.all(PRIVATE.map(async c => ((await anon.from('companies').select(c).limit(1)).error ? null : c)));
    expect(read.filter(Boolean)).toEqual([]);
  });

  it('adds nothing to any table', async () => {
    const added: string[] = [];
    for (const t of TABLES) {
      const { error } = await anon.from(t).insert({ company_id: companyA.id });
      if (!error) added.push(t);
    }
    expect(added).toEqual([]);
  });

  it("changes and deletes none of a restaurant's rows", async () => {
    // Counted before and after: other tests leave a deleted order on purpose.
    const snapshot = async () => {
      const company = await admin.from('companies').select('name').eq('id', companyA.id).single();
      const dishes = await admin.from('menu_items').select('id', { count: 'exact', head: true }).eq('company_id', companyA.id);
      const deleted = await admin.from('orders').select('id', { count: 'exact', head: true })
        .eq('company_id', companyA.id).eq('status', 'silinib');
      return { name: company.data!.name, dishes: dishes.count, deleted: deleted.count };
    };
    const before = await snapshot();
    await anon.from('companies').update({ name: 'hacked' }).eq('id', companyA.id);
    await anon.from('menu_items').delete().eq('company_id', companyA.id);
    await anon.from('orders').update({ status: 'silinib' }).eq('company_id', companyA.id);
    expect(await snapshot()).toEqual(before);
  });

  it("runs none of the till's or the admin's functions", async () => {
    const calls: [string, Record<string, unknown>][] = [
      ['claim_print_jobs', { p_limit: 1 }],
      ['append_shift_movement', { shift_id: nobody, movement: {} }],
      ['remove_order_items', { p_order_id: 'x', p_lines: [], p_by: 'x', p_company: companyA.id }],
      ['verify_staff_pin_for_company', { p_company_id: companyA.id, p_pin: '1234', p_device_id: 'x' }],
      ['verify_staff_card_in', { p_company_id: companyA.id, p_card: '1', p_device_id: 'x' }],
      ['create_staff', { p_name: 'x', p_pin: '1234', p_role: 'seller' }],
      ['set_staff_pin', { p_id: nobody, p_pin: '1234' }],
      ['delete_staff', { p_id: nobody }],
      ['correct_shift_totals', { shift_id: nobody, new_counted_cash: 0, new_counted_card: 0, by_name: 'x' }],
    ];
    const ran: string[] = [];
    for (const [fn, args] of calls) {
      const { error } = await anon.rpc(fn, args);
      if (!error || !/permission denied/i.test(error.message)) ran.push(`${fn}: ${error?.message ?? 'ran'}`);
    }
    expect(ran).toEqual([]);
  });

  it('still sees the QR menu', async () => {
    expect((await anon.rpc('get_public_menu_items', { p_company_id: companyA.id })).error).toBeNull();
    expect((await anon.rpc('get_public_categories', { p_company_id: companyA.id })).error).toBeNull();
    const company = await anon.from('companies').select(GUEST_COMPANY_COLUMNS).eq('slug', companyA.slug).single();
    expect(company.error).toBeNull();
    expect(company.data).toMatchObject({ id: companyA.id });
  });
});

describe('a login', () => {
  it('with no restaurant sees no restaurants', async () => {
    // Sign-up is open to anyone; this is what it gives them.
    const email = `autotest-stranger-${randomUUID()}@restoran.internal`;
    const password = randomUUID();
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(made.error).toBeNull();
    try {
      const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } });
      expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
      const { data, error } = await client.from('companies').select('id, owner_name, phone');
      expect(error).toBeNull();
      expect(data).toEqual([]);
    } finally {
      await admin.auth.admin.deleteUser(made.data.user!.id);
    }
  });

  it("sees its own restaurant's details, and no other owner's", async () => {
    const COLS = 'id, name, owner_name, phone, address, expires_at, active, trashed_at';
    for (const [owner, own, other] of [[ownerA, companyA, companyB], [ownerB, companyB, companyA]] as const) {
      const { data, error } = await owner.from('companies').select(COLS);
      expect(error).toBeNull();
      const ids = data!.map(c => c.id);
      expect(ids).toContain(own.id);
      expect(ids).not.toContain(other.id);
    }
  });
});

describe('the database check', () => {
  const token = process.env.SUPABASE_ACCESS_TOKEN;

  it.skipIf(!token)('finds no door open to the public key (anon_reach.sql is empty)', async () => {
    const res = await fetch(`https://api.supabase.com/v1/projects/${TESTING_REF}/database/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: readFileSync('supabase/checks/anon_reach.sql', 'utf8') }),
    });
    expect(res.status).toBeLessThan(300);
    expect(await res.json()).toEqual([]);
  });
});
