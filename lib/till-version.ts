// Which version a till runs, told to the server with the link check it already
// makes at every start (lib/terminal-link.ts → /api/seller-token). Only the exe
// and the APK have a version of their own: scripts/build-desktop.mjs bakes it
// into their copy of the page. A browser till is always the newest.
//
// Nothing here may ever stop a till: a value that cannot be read is left out,
// and the server answers the link the same with or without it.

import type { SupabaseClient } from '@supabase/supabase-js';

export interface TillVersion {
  version: string;
  platform: 'windows' | 'android';
  deviceId: string;
  tillNumber: number;
}

const DEVICE_KEY = 'pos_device_id';
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** "&v=…" to add to the link check, or "" when this is not an exe or APK. */
export function versionQuery(tillNumber: number, version = process.env.NEXT_PUBLIC_TILL_VERSION): string {
  if (!version) return '';
  try {
    // Two tills left on number 1 are still two machines.
    let device = localStorage.getItem(DEVICE_KEY);
    if (!device || !UUID.test(device)) {
      device = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, device);
    }
    const os = /Android/i.test(navigator.userAgent) ? 'android' : 'windows';
    return `&${new URLSearchParams({ v: version, os, device, till: String(tillNumber) })}`;
  } catch {
    return '';
  }
}

/** What a link check said about its till; null for a browser, an older till, or nonsense. */
export function readVersion(params: URLSearchParams): TillVersion | null {
  const version = params.get('v') ?? '';
  const platform = params.get('os');
  const deviceId = params.get('device') ?? '';
  const tillNumber = Number(params.get('till'));
  if (!VERSION.test(version) || !UUID.test(deviceId)) return null;
  if (platform !== 'windows' && platform !== 'android') return null;
  if (!Number.isInteger(tillNumber) || tillNumber < 1 || tillNumber > 9) return null;
  return { version, platform, deviceId, tillNumber };
}

/** Keep it. Never throws and never holds the till's answer for long. */
export async function saveVersion(db: SupabaseClient, companyId: string, t: TillVersion): Promise<void> {
  try {
    const { error } = await db.from('till_versions').upsert({
      company_id: companyId, device_id: t.deviceId, till_number: t.tillNumber,
      platform: t.platform, version: t.version, seen_at: new Date().toISOString(),
    }).abortSignal(AbortSignal.timeout(2_000));
    if (error) console.error('till version not saved:', error.message);
  } catch (err) {
    console.error('till version not saved:', err);
  }
}
