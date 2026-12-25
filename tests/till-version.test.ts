// After v0.5.10 nobody could say which restaurants had updated (2026-12-25).
// The exe and APK now send their version with the link check, and that must
// never be able to stop a till.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/till-write', () => ({ apiBase: async () => 'https://x.test' }));

import { checkLink } from '@/lib/terminal-link';
import { readVersion, saveVersion, versionQuery } from '@/lib/till-version';

const DEVICE = '3f0c1a52-6f0e-4a7e-9c55-0d5f3c1b2a10';
const till = { version: '0.5.11', platform: 'windows' as const, deviceId: DEVICE, tillNumber: 2 };

function browser(userAgent: string, storage: Partial<Storage> = {}) {
  const kept = new Map<string, string>();
  vi.stubGlobal('navigator', { userAgent });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), ...storage,
  });
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('a till says its version', () => {
  it('the exe and the APK, and the server reads back the same', () => {
    browser('Windows NT 10.0');
    const read = readVersion(new URLSearchParams(versionQuery(2, '0.5.11')));
    expect(read).toMatchObject({ version: '0.5.11', platform: 'windows', tillNumber: 2 });
    browser('Linux; Android 13');
    expect(readVersion(new URLSearchParams(versionQuery(1, '0.5.11')))?.platform).toBe('android');
  });

  it('is the same machine every time it opens', () => {
    browser('Windows NT 10.0');
    expect(versionQuery(1, '0.5.11')).toBe(versionQuery(1, '0.5.11'));
  });

  it('goes out with the link check', async () => {
    browser('Windows NT 10.0');
    vi.stubEnv('NEXT_PUBLIC_TILL_VERSION', '0.5.11');
    const asked = vi.fn(async (url: string) => new Response(JSON.stringify({ companyId: 'c', url })));
    vi.stubGlobal('fetch', asked);
    expect((await checkLink('s', 't', 3)).status).toBe('ok');
    expect(readVersion(new URL(asked.mock.calls[0][0]).searchParams)).toMatchObject({ version: '0.5.11', tillNumber: 3 });
  });

  it('is baked in from package.json by the exe and APK build', () => {
    expect(readFileSync('scripts/build-desktop.mjs', 'utf8')).toMatch(/env\.NEXT_PUBLIC_TILL_VERSION = JSON\.parse\(.*package\.json/);
  });
});

describe('it never stops a till', () => {
  it('a browser till sends nothing', () => {
    browser('Windows NT 10.0');
    expect(versionQuery(1, undefined)).toBe('');
  });

  it('the link is still checked when the storage is closed', async () => {
    browser('Windows NT 10.0', { getItem: () => { throw new Error('denied'); } });
    vi.stubEnv('NEXT_PUBLIC_TILL_VERSION', '0.5.11');
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ companyId: 'c' })));
    expect((await checkLink('s', 't')).status).toBe('ok');
  });

  it('nonsense is not kept', () => {
    const q = (o: object) => readVersion(new URLSearchParams({ v: '0.5.11', os: 'windows', device: DEVICE, till: '1', ...o }));
    expect(q({})).not.toBeNull();
    for (const bad of [{ v: '<b>' }, { v: '' }, { os: 'mac' }, { device: 'x' }, { till: '0' }, { till: 'a' }]) expect(q(bad)).toBeNull();
  });

  it('a database that refuses or breaks is only written down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = (abortSignal: () => unknown) => ({ from: () => ({ upsert: () => ({ abortSignal }) }) }) as never;
    await expect(saveVersion(db(async () => ({ error: { message: 'no table' } })), 'c', till)).resolves.toBeUndefined();
    await expect(saveVersion(db(() => { throw new Error('down'); }), 'c', till)).resolves.toBeUndefined();
  });
});
