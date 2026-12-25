// A till that opens tells the server its version, through the real link check,
// on "restoran testing": one row per machine, the newest version kept, nothing
// for a wrong link, and no login can read the list.

import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET as sellerToken } from '@/app/api/seller-token/route';
import { admin, companyB, ownerB } from './setup';

const device = randomUUID();
let token = '';

const open = (version: string, link = token) => sellerToken(new NextRequest(
  `http://localhost/api/seller-token?slug=${companyB.slug}&token=${link}&v=${version}&os=windows&device=${device}&till=2`));
const rows = async () => (await admin.from('till_versions').select('company_id, till_number, platform, version').eq('device_id', device)).data;

beforeAll(async () => {
  token = (await admin.from('companies').select('seller_token').eq('id', companyB.id).single()).data!.seller_token;
});
afterAll(async () => { await admin.from('till_versions').delete().eq('device_id', device); });

describe('a till that opens', () => {
  it('with a wrong link leaves nothing', async () => {
    expect((await open('0.5.11', 'wrong')).status).toBe(404);
    expect(await rows()).toEqual([]);
  });

  it('is kept once, with its newest version', async () => {
    expect((await open('0.5.11')).status).toBe(200);
    expect((await open('0.5.12')).status).toBe(200);
    expect(await rows()).toEqual([{ company_id: companyB.id, till_number: 2, platform: 'windows', version: '0.5.12' }]);
  });

  it('still opens when what it says is nonsense', async () => {
    expect((await open('nonsense')).status).toBe(200);
  });

  it('is not readable by a login', async () => {
    const { data, error } = await ownerB.from('till_versions').select('*');
    expect(error !== null || !data?.length).toBe(true);
  });
});
