// Statistika and Analiz call the money from sales "Satış", not "Gəlir":
// Gəlir is a Maliyyə word (money coming into an account), and the two were
// mixed up. The count column is "Miqdar" (it was "Ədəd" until weighed dishes,
// 2026-12-17: kq are not pieces) so the table has only one "Satış".
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const admin = readFileSync('app/admin/page.tsx', 'utf8');
const excel = readFileSync('lib/excel.ts', 'utf8');

describe('Statistika and Analiz say Satış, not Gəlir', () => {
  it('the admin page has no Gəlir label outside Maliyyə', () => {
    expect(admin).not.toMatch(/'Gəlir'|>\s*Gəlir\s*</);
    expect(admin).toContain("{th('rev', 'Satış', true)}");
    expect(admin).toContain("{th('qty', 'Miqdar', true)}");
    expect(admin).toContain("[['rev','Satış']");
  });

  it('the Analiz Excel file says Satış (₼) and Miqdar', () => {
    expect(excel).not.toContain('Gəlir');
    expect(excel).toContain("'Satış (₼)'");
    expect(excel).toContain("'Miqdar'");
  });
});
