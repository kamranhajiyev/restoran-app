// The QR menu needs a restaurant's name and logo, and the same row used to give
// anyone the owner's name, phone and end date (production check, 2026-12-25).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const MIGRATION = '20261129_private_company_details.sql';
const PRIVATE = ['owner_name', 'phone', 'address', 'created_at', 'expires_at', 'trashed_at', 'seller_token'];

const sql = read(`supabase/migrations/${MIGRATION}`).replace(/--.*$/gm, '');
const check = read('supabase/checks/anon_reach.sql');
const publicColumns = [...(/public_company_columns\(name\) as \(values([\s\S]*?)\n\)/.exec(check)?.[1] ?? '').matchAll(/'(\w+)'/g)].map(m => m[1]);

/** Private columns of companies that `text` grants to anon. */
function reopened(text: string): string[] {
  return text.replace(/--.*$/gm, '').split(';')
    .filter(s => /\bgrant\b[\s\S]*\bon\s+(table\s+)?(public\.)?companies\b[\s\S]*\bto\b[\s\S]*\b(anon|public)\b/i.test(s))
    .flatMap(s => {
      const cols = /select\s*\(([\s\S]*?)\)/i.exec(s)?.[1];
      return cols ? PRIVATE.filter(c => new RegExp(`\\b${c}\\b`).test(cols)) : PRIVATE;
    });
}

describe("a restaurant's private details", () => {
  it('are taken from the public key', () => {
    const revoked = /revoke select \(([^)]*)\)\s+on public\.companies from anon/.exec(sql)?.[1] ?? '';
    // seller_token was closed before, by 20261008_hide_seller_token.sql.
    for (const c of PRIVATE.filter(c => c !== 'seller_token')) expect(revoked).toContain(c);
  });

  it('are not on the list the database check allows', () => {
    expect(publicColumns).toContain('slug');
    expect(publicColumns.filter(c => PRIVATE.includes(c))).toEqual([]);
  });

  it('are not given back by a later migration', () => {
    const later = readdirSync(new URL('../supabase/migrations', import.meta.url)).filter(f => f.endsWith('.sql') && f > MIGRATION);
    expect(later.flatMap(f => reopened(read(`supabase/migrations/${f}`)).map(c => `${f}: ${c}`))).toEqual([]);
    expect(reopened('grant select (name, phone) on public.companies to anon;')).toEqual(['phone']);
    expect(reopened('grant select on public.companies to anon, authenticated;')).toEqual(PRIVATE);
    expect(reopened('grant select (phone) on public.companies to authenticated;')).toEqual([]);
  });

  it('are shown to a login only for its own restaurants', () => {
    const own = /create policy companies_select_own[\s\S]*?;/.exec(sql)?.[0] ?? '';
    expect(own).toContain('to authenticated');
    expect(own).toContain('get_my_group_company_ids()');
    expect(own).not.toMatch(/active\s*=\s*true/);
    expect(sql).toMatch(/create policy companies_select_guest[\s\S]*?to anon using \(active = true\)/);
  });
});

describe('the QR menu', () => {
  const guest = read('lib/guest-company.ts');
  const page = read('app/[slug]/menu/page.tsx');

  it('asks only for public columns', () => {
    const cols = /GUEST_COMPANY_COLUMNS =\s*'([^']+)'/.exec(guest)![1].split(',').map(c => c.trim());
    expect(cols.filter(c => !publicColumns.includes(c))).toEqual([]);
  });

  it('never reads as whoever is signed in on the device', () => {
    expect(guest).toContain('persistSession: false');
    expect(page).toContain("from '@/lib/guest-company'");
    expect(page).not.toMatch(/from '@\/lib\/(supabase|store)'/);
  });
});
