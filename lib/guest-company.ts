// What a guest's page (the QR menu) reads about a restaurant.
//
// With a client of its own that never carries a login: a signed-in user sees
// only their own restaurant (20261129_private_company_details.sql), so a waiter
// signed in at one place could not open another's QR menu.

import { createClient } from '@supabase/supabase-js';
import { cleanServiceCharge, type ServiceCharge } from './service-charge';
import { READ_MS, withTimeout } from './timeout';

export const guestDb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'pos-guest' },
    global: { fetch: (input, init) => fetch(input, withTimeout(init, READ_MS)) },
  },
);

/** The columns the page needs, all of them public (supabase/checks/anon_reach.sql). */
export const GUEST_COMPANY_COLUMNS =
  'id, name, logo_url, brand_color, tables_enabled, qr_enabled, menu_only, service_charge';

export interface GuestCompany {
  id: string;
  name: string;
  logoUrl: string | null;
  brandColor: string | null;
  tablesEnabled: boolean;
  qrEnabled: boolean;
  menuOnly: boolean;
  serviceCharge: ServiceCharge;
}

/** Null when there is no such open restaurant, or it could not be read. */
export async function fetchGuestCompany(slug: string): Promise<GuestCompany | null> {
  try {
    const { data, error } = await guestDb.from('companies').select(GUEST_COMPANY_COLUMNS).eq('slug', slug).eq('active', true).single();
    if (error || !data) return null;
    return {
      id: data.id,
      name: data.name,
      logoUrl: data.logo_url ?? null,
      brandColor: data.brand_color ?? null,
      tablesEnabled: data.tables_enabled !== false,
      qrEnabled: data.qr_enabled !== false,
      menuOnly: data.menu_only === true,
      serviceCharge: cleanServiceCharge(data.service_charge),
    };
  } catch { return null; }
}
