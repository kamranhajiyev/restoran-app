// Which version every restaurant's tills run.
//
//   npm run till-versions               production
//   npm run till-versions -- --testing  "restoran testing" instead
//
// Only ever reads (lib/read-only-sql). A till reports itself when it opens
// (lib/till-version.ts), from 0.5.11 on: a restaurant with no line has not
// updated yet, or sells in the browser. Needs SUPABASE_ACCESS_TOKEN_PROD.

import { readOnlySql } from '../lib/read-only-sql';

const TESTING = process.argv.includes('--testing');
const PROJECT = TESTING ? 'bmqilobhdbipnpkyzomb' : 'laxeqbztathmxfbkkthb';
const tokenName = TESTING ? 'SUPABASE_ACCESS_TOKEN' : 'SUPABASE_ACCESS_TOKEN_PROD';

type Row = { name: string; till_number: number | null; platform: string | null; version: string | null; seen: string | null };

async function main() {
  const token = process.env[tokenName];
  if (!token) throw new Error(`${tokenName} missing from .env.local`);
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: readOnlySql(`
      select c.name, v.till_number, v.platform, v.version,
             to_char(v.seen_at at time zone 'Asia/Baku', 'DD.MM.YYYY HH24:MI') as seen
      from companies c left join till_versions v on v.company_id = c.id
      where c.active and c.trashed_at is null
      order by c.name, v.till_number, v.seen_at desc`) }),
  });
  const rows = await res.json() as Row[];
  if (!Array.isArray(rows)) throw new Error(JSON.stringify(rows));
  console.table(rows.map(r => ({
    Restaurant: r.name, Till: r.till_number ?? '-', System: r.platform ?? '-', Version: r.version ?? 'not reported', 'Last opened': r.seen ?? '-',
  })));
}

main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; });
