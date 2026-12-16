import { guardQuery, refusal } from './order-rules';
import { CashShift, Category, Courier, CourierLedger, CourierPayMethod, CourierPayment, Hall, MenuItem, MenuItemVariant, ModifierGroup, ModifierOption, Order, OrderItem, ReceiptLine, ReceiptLineDetail, RecipeIngredient, RestaurantTable, ShiftEdit, ShiftMovement, Staff, StaffRole, Station, StockBalance, StockItem, StockMovement, StockReceipt, StockTransfer, Supplier, SupplierLedger, SupplierPayment, TrashItem, TransferLine, TransferLineDetail, Warehouse, WriteoffEntry } from '@/types';
import { CompanySettings, cutoffMinutes, DEFAULT_SETTINGS, DEFAULT_TZ } from './business-day';
import { parseStatsReport, statsTimezone, type StatsReport } from './stats-report';
import { mapOrderRow, splitOrderItems } from './order-items';
import { courierBalances, courierPending, sumCollections, type Collections, type ShiftSales } from './courier-pending';
import { shiftSales } from './shift-sales';
import { readAll } from './read-all';
import { receiptDebts, supplierLedger, supplierPaid } from './supplier-debt';
import { courierDeleteBlock } from './couriers';
import { printedStationColumn, printedStationsColumn } from './stations';
import { menuRowBatches } from './set-items';
import { cleanRecipe } from './recipes';
import type { LeftStock } from './kind-change';
import type { StockTrashResult } from './stock-trash';
import { loginEventFromRow, type LoginEvent } from './login-events';
import { supabase } from './supabase';
import { ADD_ORDER, localWrite, RETURN_MOVEMENT, tillPost, type LocalWrite } from './till-write';
import { retryUnprinted, unprintedOrders } from './print-failed';
import type { TillSettings } from './desktopPrint';
import { cleanRules, type TillRules } from './till-rules';
import { cleanOrderTypes, menuPriceColumn, orderTypeColumns, type OrderType } from './order-types';
import { cleanServiceCharge, serviceChargeColumn, type ServiceCharge } from './service-charge';
import { shownProblems, type HealthProblem, type HealthReport } from './health-report';
import type { SplitRequestPart } from './split-bill';
import type { AccountEdit, AccountKind, FinanceAccount, FinanceClosing, FinanceEntry, FinanceSource, FinanceTransaction, SourceKind, TransactionEdit } from './finance';
import { expenseBetween, financeEntries } from './finance';
import { cleanKind, newCompanyRow, type CompanyKind } from './company-kind';
import { cleanBarcode } from './barcode';
import { cleanIngredients } from './ingredients';
import { roundQty } from './weight';
import { lowForTill, lowStock, type StockLimit } from './low-stock';
import { findSale, returnMovement, returnRpcArgs, returnTotals, rowToReturn, type ReturnReply, type ReturnRequest, type SaleLookup, type SaleReturn } from './returns';
import { orderLabel } from './order-label';

async function authHeaders(): Promise<HeadersInit> {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
  };
}

let _companyId: string | null = null;

// Where an uploaded photo goes: under its company's folder, the only place the
// storage policies let that company's signed-in users write or delete
// (20261008_menu_images_per_company.sql). Null without a company.
export function imagePath(kind: 'menu' | 'logo' | 'modifier', fileName: string): string | null {
  if (!_companyId) return null;
  const ext = (fileName.split('.').pop() ?? 'jpg').replace(/[^\w]/g, '').slice(0, 8) || 'jpg';
  const sub = kind === 'menu' ? '' : kind === 'logo' ? 'logos/' : 'modifiers/';
  return `${_companyId}/${sub}${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
}

export function setCompanyContext(id: string | null) {
  _companyId = id;
}

// ─── The desktop till's local copy ────────────────────────────────────────────
//
// Inside the Windows app these reads are answered by SQLite on the machine
// instead of by Supabase, so the till keeps working with the cable unplugged
// and a reload during an outage comes back with the room still on it.
//
// Done here rather than in app/seller/page.tsx because the till reaches its data
// two ways — a signed-in waiter goes through these functions, a terminal link
// goes through /api/public-* — and a fix in only one of them leaves whichever
// half the restaurant actually uses still talking to the network.
//
// `server: true` is how lib/till-sync.ts asks for the real thing: it is the code
// that FILLS the local copy, and would otherwise read back what it just wrote.
// An explicit argument rather than a module flag, because a flag set around an
// await would also divert whatever the page happened to request meanwhile.

export interface ReadOpts {
  /** Skip the local copy and ask Supabase. Only the sync has any business here. */
  server?: boolean;
  /**
   * Insert the order under the number it already carries instead of letting the
   * server's counter pick one.
   *
   * Only the desktop till's replay may ask for this, and only because that till
   * numbered the order on its own machine and printed the number on a receipt
   * hours ago. A browser's queued order carries an optimistic guess instead —
   * for that one the server's counter is still the authority.
   */
  keepOrderNumber?: boolean;
}

function localTill(opts?: ReadOpts) {
  if (opts?.server) return null;
  if (typeof window === 'undefined') return null;
  return window.posNative?.till ?? null;
}

/** The local copy's answer, or null when there is no local copy to ask. */
async function fromLocal<T>(
  opts: ReadOpts | undefined,
  read: (till: NonNullable<NonNullable<Window['posNative']>['till']>, companyId: string) => Promise<T>,
): Promise<T | null> {
  const till = localTill(opts);
  if (!till || !_companyId) return null;
  try {
    return await read(till, _companyId);
  } catch {
    // The database is on the same disk as the app; a failure here is not an
    // outage to ride out, it is a broken install. Fall through to the network
    // so the till still works while somebody looks at it.
    return null;
  }
}

// The same inversion for writes. A signed-in waiter on the desktop till reaches
// these functions directly, so without this the terminal-link half of the app
// would be offline-capable and the logged-in half would not — the harder failure
// to spot, because it only shows up on the machine the restaurant actually uses.
//
// Returns null when there is no local database, which sends the caller down the
// Supabase path it has always taken. See lib/till-write.ts for the vocabulary of
// `kind`, and electron/till-write.ts for what each one does to the row.
async function toLocal(
  opts: ReadOpts | undefined,
  id: string,
  kind: string,
  body: Record<string, unknown>,
): Promise<LocalWrite | null> {
  if (opts?.server) return null;
  return localWrite(id, kind, body, _companyId);
}

function isValidUUID(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

// ─── Menu ─────────────────────────────────────────────────────────────────────

// Guards against the "failed fetch → empty screen → save wipes real data" chain:
// saves are refused until the corresponding fetch has succeeded at least once.
let _menuLoaded = false;
let _categoriesLoaded = false;

export async function fetchMenuOrNull(opts?: ReadOpts): Promise<MenuItem[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.menu(companyId)) as { items: MenuItem[] }).items);
  if (local) return local;

  try {
    const { data, error } = await supabase.from('menu_items').select('*').order('position');
    if (error || !data) return null;
    _menuLoaded = true;

    // Which reusable modifier sets each item offers. A failed link read must not
    // look like "no item has any set" — that would make the next saveMenu prune
    // every link. On error we leave modifierGroupIds undefined, which saveMenu
    // reads as "don't touch this item's links".
    const { data: links, error: linkError } = await supabase
      .from('menu_item_modifier_groups')
      .select('menu_item_id, group_id')
      .order('position');
    const byItem = new Map<string, string[]>();
    if (!linkError && links) {
      for (const l of links) {
        const bucket = byItem.get(l.menu_item_id);
        if (bucket) bucket.push(l.group_id); else byItem.set(l.menu_item_id, [l.group_id]);
      }
    }

    return data.map(r => ({
      id: r.id,
      name: r.name,
      price: Number(r.price),
      category: r.category,
      available: r.available,
      qrVisible: r.qr_visible ?? true,
      // Undefined on a database without the column: saveMenu then leaves it out.
      barcode: r.barcode === undefined ? undefined : (r.barcode ?? null),
      ingredients: r.ingredients === undefined ? undefined : (r.ingredients ?? null),
      variants: r.variants ?? undefined,
      costPrice: r.cost_price ? Number(r.cost_price) : undefined,
      image: r.image ?? undefined,
      stationId: r.station_id ?? null,
      kind: r.kind ?? 'product',
      modifierGroupIds: linkError ? undefined : (byItem.get(r.id) ?? []),
      setItems: r.set_items === undefined ? undefined : (r.set_items ?? []),
      // Undefined on a database without the column (20261127): saveMenu leaves it out.
      byWeight: r.by_weight === undefined ? undefined : !!r.by_weight,
    }));
  } catch {
    return null;
  }
}

/** fetchMenuOrNull, with a failed read as an empty list — for screens that
 *  only show it. A screen that keeps what it has on a failure uses the OrNull. */
export async function fetchMenu(opts?: ReadOpts): Promise<MenuItem[]> {
  const menu = await fetchMenuOrNull(opts);
  if (menu) return menu;
  // A screen holding this [] must not be able to save it: saveMenu deletes
  // every dish missing from the list it is given, so one edit after a failed
  // read wiped the whole menu (code review, 2026-10-08).
  _menuLoaded = false;
  return [];
}

// Returns an error message (for the UI to show) or null on success — a failed
// save must never pass silently.
// Upsert-then-prune, NOT delete-then-insert: if the write fails, the existing
// rows are untouched. The old order (delete first) wiped the whole menu every
// time the insert was rejected (constraint conflict, RLS, network).
export async function saveMenu(menu: MenuItem[]): Promise<string | null> {
  if (!_companyId || !_menuLoaded) { console.error('[saveMenu] refused: no company context or menu never loaded'); return 'Menyu hələ yüklənməyib'; }
  try {
    // Dedupe by id — stale UI state can hold the same item twice (e.g. a double
    // trash-restore); one duplicate id would reject the entire write.
    const seen = new Set<string>();
    const rows: Record<string, unknown>[] = [];
    // Only for items that actually carried a list — undefined means "the caller
    // doesn't know about this item's sets", and its links are left alone.
    const linkRows: { menu_item_id: string; group_id: string; position: number }[] = [];
    const relinkedItemIds: string[] = [];
    for (const m of menu) {
      const id = isValidUUID(m.id) ? m.id : crypto.randomUUID();
      if (seen.has(id)) continue;
      seen.add(id);
      if (m.modifierGroupIds) {
        relinkedItemIds.push(id);
        m.modifierGroupIds.forEach((gid, i) => linkRows.push({ menu_item_id: id, group_id: gid, position: i }));
      }
      rows.push({
        id,
        name: m.name,
        price: m.price,
        category: m.category,
        available: m.available,
        qr_visible: m.qrVisible ?? true,
        variants: m.variants ?? null,
        cost_price: m.costPrice ?? null,
        image: m.image ?? null,
        station_id: m.stationId ?? null,
        kind: m.kind ?? 'product',
        position: rows.length,
        company_id: _companyId,
        // Absent = this screen never loaded the set's contents: the key is left
        // out and menuRowBatches keeps the row away from those that have it.
        ...(m.setItems ? { set_items: m.setItems.length > 0 ? m.setItems : null } : {}),
        // The same for the barcode (lib/barcode): undefined = not loaded or not
        // given (an import without the column), so the database keeps its own.
        ...(m.barcode !== undefined ? { barcode: cleanBarcode(m.barcode) || null } : {}),
        // Yeməyin tərkibi, the same way: undefined = not loaded, the database keeps its own.
        ...(m.ingredients !== undefined ? { ingredients: cleanIngredients(m.ingredients) } : {}),
        // Çəki ilə satılır (lib/weight), the same way. A set is sold by the piece.
        ...(m.byWeight !== undefined ? { by_weight: m.byWeight && (m.kind ?? 'product') !== 'set' } : {}),
      });
    }
    for (const batch of menuRowBatches(rows)) {
      const { error } = await supabase.from('menu_items').upsert(batch, { onConflict: 'id' });
      if (error) { console.error('[saveMenu upsert]', error); return error.message; }
    }
    let del = supabase.from('menu_items').delete().eq('company_id', _companyId);
    if (rows.length > 0) del = del.not('id', 'in', `(${rows.map(r => `"${r.id}"`).join(',')})`);
    const { error: delError } = await del;
    if (delError) { console.error('[saveMenu prune]', delError); return delError.message; }

    // Replace the modifier-set links of the items we were given a list for. Items
    // deleted above took their links with them (FK cascade), so nothing is orphaned.
    if (relinkedItemIds.length > 0) {
      // A link to a set deleted since (a dish back from the trash, a stale
      // screen) would fail the whole insert after the delete below has already
      // run, and every dish would lose its sets. Drop such links first.
      const { data: groups, error: groupsError } = await supabase
        .from('modifier_groups').select('id').eq('company_id', _companyId);
      if (groupsError || !groups) { console.error('[saveMenu groups]', groupsError); return groupsError?.message ?? 'Modifikatorlar oxunmadı'; }
      const liveGroups = new Set(groups.map(g => g.id));
      const liveLinks = linkRows.filter(l => liveGroups.has(l.group_id));
      const { error: unlinkError } = await supabase
        .from('menu_item_modifier_groups').delete().in('menu_item_id', relinkedItemIds);
      if (unlinkError) { console.error('[saveMenu unlink]', unlinkError); return unlinkError.message; }
      if (liveLinks.length > 0) {
        const { error: linkError } = await supabase.from('menu_item_modifier_groups').insert(liveLinks);
        if (linkError) { console.error('[saveMenu link]', linkError); return linkError.message; }
      }
    }
    return null;
  } catch (e) {
    console.error('[saveMenu]', e);
    return 'Şəbəkə xətası — menyu yadda saxlanmadı';
  }
}

export async function setMenuItemAvailable(id: string, available: boolean): Promise<void> {
  await supabase.from('menu_items').update({ available }).eq('id', id).eq('company_id', _companyId);
}

// ─── Modifikatorlar ───────────────────────────────────────────────────────────

// Same "failed fetch must not wipe data" guard as the menu: a save is refused
// until a fetch has succeeded at least once.
let _modifiersLoaded = false;

export async function fetchModifierGroupsOrNull(opts?: ReadOpts): Promise<ModifierGroup[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.modifiers(companyId)) as { groups: ModifierGroup[] }).groups);
  if (local) return local;

  try {
    const [{ data: groups, error: gError }, { data: options, error: oError }] = await Promise.all([
      supabase.from('modifier_groups').select('*').order('position'),
      supabase.from('modifier_options').select('*').order('position'),
    ]);
    if (gError || !groups || oError || !options) return null;
    _modifiersLoaded = true;

    const byGroup = new Map<string, ModifierOption[]>();
    for (const o of options) {
      const opt: ModifierOption = {
        id: o.id,
        name: o.name,
        price: Number(o.price),
        image: o.image ?? undefined,
        position: o.position,
      };
      const bucket = byGroup.get(o.group_id);
      if (bucket) bucket.push(opt); else byGroup.set(o.group_id, [opt]);
    }

    return groups.map(g => ({
      id: g.id,
      name: g.name,
      minSelect: g.min_select,
      maxSelect: g.max_select ?? null,
      position: g.position,
      options: byGroup.get(g.id) ?? [],
    }));
  } catch {
    return null;
  }
}

/** fetchModifierGroupsOrNull, with a failed read as an empty list — for screens that
 *  only show it. A screen that keeps what it has on a failure uses the OrNull. */
export async function fetchModifierGroups(opts?: ReadOpts): Promise<ModifierGroup[]> {
  return (await fetchModifierGroupsOrNull(opts)) ?? [];
}

// Upsert-then-prune, mirroring saveMenu: a rejected write leaves the existing sets
// intact instead of emptying them. Returns an error message for the UI, or null.
export async function saveModifierGroups(groups: ModifierGroup[]): Promise<string | null> {
  if (!_companyId || !_modifiersLoaded) {
    console.error('[saveModifierGroups] refused: no company context or sets never loaded');
    return 'Modifikatorlar hələ yüklənməyib';
  }
  try {
    const groupRows = groups.map((g, i) => ({
      id: isValidUUID(g.id) ? g.id : crypto.randomUUID(),
      company_id: _companyId,
      name: g.name,
      min_select: g.minSelect,
      max_select: g.maxSelect,
      position: i,
    }));

    if (groupRows.length > 0) {
      const { error } = await supabase.from('modifier_groups').upsert(groupRows, { onConflict: 'id' });
      if (error) { console.error('[saveModifierGroups upsert]', error); return error.message; }
    }
    let delGroups = supabase.from('modifier_groups').delete().eq('company_id', _companyId);
    if (groupRows.length > 0) delGroups = delGroups.not('id', 'in', `(${groupRows.map(r => `"${r.id}"`).join(',')})`);
    const { error: delError } = await delGroups;
    if (delError) { console.error('[saveModifierGroups prune]', delError); return delError.message; }

    // Options are written against the ids the groups just got, so a brand-new set
    // and its options land in the same save.
    const optionRows = groups.flatMap((g, gi) =>
      g.options.map((o, i) => ({
        id: isValidUUID(o.id) ? o.id : crypto.randomUUID(),
        group_id: groupRows[gi].id,
        name: o.name,
        price: o.price,
        image: o.image ?? null,
        position: i,
      })));

    if (optionRows.length > 0) {
      const { error } = await supabase.from('modifier_options').upsert(optionRows, { onConflict: 'id' });
      if (error) { console.error('[saveModifierGroups options]', error); return error.message; }
    }
    // Prune only within the surviving groups — a deleted group already took its
    // options with it via the FK cascade.
    if (groupRows.length > 0) {
      let delOptions = supabase.from('modifier_options')
        .delete().in('group_id', groupRows.map(r => r.id));
      if (optionRows.length > 0) delOptions = delOptions.not('id', 'in', `(${optionRows.map(r => `"${r.id}"`).join(',')})`);
      const { error } = await delOptions;
      if (error) { console.error('[saveModifierGroups options prune]', error); return error.message; }
    }
    return null;
  } catch (e) {
    console.error('[saveModifierGroups]', e);
    return 'Şəbəkə xətası — modifikatorlar yadda saxlanmadı';
  }
}

// ─── Categories ───────────────────────────────────────────────────────────────

// No placeholder fallback: a company with no categories sees an empty list and
// creates its own. The old default list ("Çay", "Snack", …) looked like real
// data and got persisted by the next save, polluting the company's categories.
export async function fetchCategoriesOrNull(opts?: ReadOpts): Promise<Category[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.categories(companyId)) as { categories: Category[] }).categories);
  if (local) return local;

  try {
    const { data, error } = await supabase.from('categories').select('name, available, qr_visible').order('position');
    if (error || !data) return null;
    _categoriesLoaded = true;
    return data.map((r: { name: string; available: boolean; qr_visible: boolean | null }) =>
      ({ name: r.name, available: r.available, qrVisible: r.qr_visible ?? true }));
  } catch {
    return null;
  }
}

/** fetchCategoriesOrNull, with a failed read as an empty list — for screens that
 *  only show it. A screen that keeps what it has on a failure uses the OrNull. */
export async function fetchCategories(opts?: ReadOpts): Promise<Category[]> {
  const cats = await fetchCategoriesOrNull(opts);
  if (cats) return cats;
  // Same as fetchMenu: an empty list from a failed read must not be saved.
  _categoriesLoaded = false;
  return [];
}

// Returns an error message (for the UI to show) or null on success.
// Same upsert-then-prune pattern as saveMenu — a failed write must not wipe.
export async function saveCategories(categories: Category[]): Promise<string | null> {
  if (!_companyId || !_categoriesLoaded) { console.error('[saveCategories] refused: no company context or categories never loaded'); return 'Kateqoriyalar hələ yüklənməyib'; }
  try {
    const seen = new Set<string>();
    const rows: { name: string; available: boolean; qr_visible: boolean; position: number; company_id: string }[] = [];
    for (const c of categories) {
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      rows.push({ name: c.name, available: c.available, qr_visible: c.qrVisible ?? true, position: rows.length, company_id: _companyId });
    }
    if (rows.length > 0) {
      const { error } = await supabase.from('categories').upsert(rows, { onConflict: 'company_id,name' });
      if (error) { console.error('[saveCategories upsert]', error); return error.message; }
    }
    let del = supabase.from('categories').delete().eq('company_id', _companyId);
    if (rows.length > 0) del = del.not('name', 'in', `(${rows.map(r => `"${r.name.replace(/"/g, '\\"')}"`).join(',')})`);
    const { error: delError } = await del;
    if (delError) { console.error('[saveCategories prune]', delError); return delError.message; }
    return null;
  } catch (e) {
    console.error('[saveCategories]', e);
    return 'Şəbəkə xətası — kateqoriyalar yadda saxlanmadı';
  }
}

// ─── Stations (sexlər) ────────────────────────────────────────────────────────

let _stationsLoaded = false;

export async function fetchStations(opts?: ReadOpts): Promise<Station[]> {
  return (await fetchStationsOrNull(opts)) ?? [];
}

/** The stations, or null when the read failed. */
export async function fetchStationsOrNull(opts?: ReadOpts): Promise<Station[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.stations(companyId)) as { stations: Station[] }).stations);
  if (local) return local;

  try {
    // position, then created_at — the same order the print_jobs triggers use to pick
    // the fallback "first station". position defaults to 0, so without the tiebreak
    // two stations could rank differently here than they do in the DB, and the prep
    // screen would show food the ticket sent somewhere else.
    const { data, error } = await supabase
      .from('stations')
      .select('id, name, printer_ip, printer_port')
      .order('position')
      .order('created_at');
    if (error || !data) return null;
    _stationsLoaded = true;
    _stationIpsSeen = new Map(data.map(r => [r.id as string, (r.printer_ip as string | null) ?? null]));
    return data.map(r => ({
      id: r.id,
      name: r.name,
      printerIp: r.printer_ip ?? null,
      printerPort: r.printer_port ?? 9100,
    }));
  } catch {
    return null;
  }
}

// The printer IPs as admin last read them. A till can set a station's IP
// (/api/update-station-printer) while admin is open; saving admin's whole list
// wrote its old IP back over it, and the kitchen tickets stopped coming out.
// Only an IP admin itself changed is written.
let _stationIpsSeen = new Map<string, string | null>();

// Same upsert-then-prune contract as saveMenu: a failed write leaves the
// existing rows alone. Pruning a station nulls its items' station_id (FK is
// ON DELETE SET NULL) — the items themselves are never touched.
export async function saveStations(stations: Station[]): Promise<string | null> {
  if (!_companyId || !_stationsLoaded) { console.error('[saveStations] refused: no company context or stations never loaded'); return 'Sexlər hələ yüklənməyib'; }
  try {
    const seen = new Set<string>();
    const rows: Record<string, unknown>[] = [];
    // Two upserts, each with the same columns in every row: a row without
    // printer_ip in a mixed batch would be written as null.
    const withIp: Record<string, unknown>[] = [];
    const withoutIp: Record<string, unknown>[] = [];
    for (const s of stations) {
      const name = s.name.trim();
      if (!name || seen.has(name)) continue;   // the (company_id, name) unique index would reject the whole write
      seen.add(name);
      const id = isValidUUID(s.id) ? s.id : crypto.randomUUID();
      const ip = s.printerIp?.trim() || null;
      const row = { id, name, printer_port: s.printerPort ?? 9100, position: rows.length, company_id: _companyId };
      rows.push(row);
      if (!_stationIpsSeen.has(id) || _stationIpsSeen.get(id) !== ip) withIp.push({ ...row, printer_ip: ip });
      else withoutIp.push(row);
    }
    for (const batch of [withIp, withoutIp]) {
      if (batch.length === 0) continue;
      const { error } = await supabase.from('stations').upsert(batch, { onConflict: 'id' });
      if (error) { console.error('[saveStations upsert]', error); return error.message; }
    }
    for (const r of withIp) _stationIpsSeen.set(r.id as string, r.printer_ip as string | null);
    let del = supabase.from('stations').delete().eq('company_id', _companyId);
    if (rows.length > 0) del = del.not('id', 'in', `(${rows.map(r => `"${r.id}"`).join(',')})`);
    const { error: delError } = await del;
    if (delError) { console.error('[saveStations prune]', delError); return delError.message; }
    return null;
  } catch (e) {
    console.error('[saveStations]', e);
    return 'Şəbəkə xətası — sexlər yadda saxlanmadı';
  }
}

// Bulk-assign items to a station straight from the Sexlər view, without
// round-tripping the whole menu through saveMenu.
export async function assignItemsToStation(itemIds: string[], stationId: string | null): Promise<string | null> {
  if (!_companyId) return 'Şirkət tapılmadı';
  if (itemIds.length === 0) return null;
  const { error } = await supabase
    .from('menu_items')
    .update({ station_id: stationId })
    .in('id', itemIds)
    .eq('company_id', _companyId);
  if (error) { console.error('[assignItemsToStation]', error); return error.message; }
  return null;
}

// ─── Print jobs (sex printerləri) ─────────────────────────────────────────────

// Orders whose kitchen/bar ticket never came out. A ticket that vanishes in
// silence is worse than having no printer at all, so the seller screen shows it.
/** A till with only its terminal link asks through these routes; see lib/print-failed.ts. */
export type PrintLink = { companyId: string; token: string };

// Orders with a kitchen ticket that has not come out (lib/print-failed.ts).
// null when it could not be asked, so the caller keeps what it last knew
// instead of wiping the warnings on a dropped connection.
export async function fetchFailedPrintOrders(link?: PrintLink, also: string[] = []): Promise<string[] | null> {
  try {
    if (link) {
      const res = await tillPost<{ ok: boolean; orderIds?: string[] }>('/api/print-failures', { ...link, also });
      return res.ok ? res.orderIds ?? [] : null;
    }
    if (!_companyId) return null;
    return await unprintedOrders(supabase, _companyId, also);
  } catch {
    return null;
  }
}

// Re-queue an order's unprinted tickets — paper jam, printer was off, someone
// binned the slip. The payload is untouched, so it reprints what was ordered
// *then*, not what the order looks like now.
export async function retryPrintJobs(orderId: string, link?: PrintLink): Promise<string | null> {
  if (link) {
    const res = await tillPost<{ ok: boolean; error?: string }>('/api/retry-print-jobs', { ...link, orderId });
    return res.ok ? null : res.error ?? 'Şəbəkə xətası';
  }
  if (!_companyId) return 'Şirkət tapılmadı';
  const error = await retryUnprinted(supabase, _companyId, orderId);
  if (error) { console.error('[retryPrintJobs]', error); return error; }
  return null;
}

// ─── Trash ────────────────────────────────────────────────────────────────────

export async function fetchTrash(): Promise<TrashItem[]> {
  try {
    if (_companyId) {
      await supabase.from('trash_items').delete().eq('company_id', _companyId)
        .lt('deleted_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());
    }
    const { data, error } = await supabase.from('trash_items').select('*').order('deleted_at', { ascending: false });
    if (error || !data) return [];
    return data.map(r => ({ id: r.id, type: r.type, data: r.data, deletedAt: r.deleted_at }));
  } catch { return []; }
}

export async function moveToTrash(type: string, item: Record<string, unknown>): Promise<string | null> {
  try {
    const { error } = await supabase.from('trash_items').insert({ type, data: item, company_id: _companyId });
    if (error) { console.error('[moveToTrash]', error); return error.message; }
    return null;
  } catch (e) {
    console.error('[moveToTrash]', e);
    return 'Şəbəkə xətası — zibil qutusuna köçürülmədi';
  }
}

// What a deleted dish needs to come back whole. Deleting a menu item deletes its
// recipe (FK cascade), so the recipe rides along in the trash row; without it a
// restored dish sells without ever taking stock.
export interface TrashedRecipeLine { stock_item_id: string; qty: number; variant_id: string | null }

export async function trashMenuItems(items: MenuItem[]): Promise<string | null> {
  if (items.length === 0) return null;
  if (!_companyId) return 'Şirkət konteksti yoxdur';
  try {
    const { data: lines, error: readErr } = await supabase.from('recipe_lines')
      .select('menu_item_id, stock_item_id, qty, variant_id')
      .eq('company_id', _companyId)
      .in('menu_item_id', items.map(m => m.id));
    if (readErr || !lines) { console.error('[trashMenuItems]', readErr); return readErr?.message ?? 'Resept oxunmadı'; }
    const rows = items.map(m => ({
      type: 'menu',
      company_id: _companyId,
      data: {
        ...m,
        _recipe: lines.filter(l => l.menu_item_id === m.id)
          .map(l => ({ stock_item_id: l.stock_item_id, qty: Number(l.qty), variant_id: l.variant_id ?? null })),
      },
    }));
    const { error } = await supabase.from('trash_items').insert(rows);
    if (error) { console.error('[trashMenuItems]', error); return error.message; }
    return null;
  } catch (e) {
    console.error('[trashMenuItems]', e);
    return 'Şəbəkə xətası — zibil qutusuna köçürülmədi';
  }
}

/** The dish as the menu stores it, and the recipe it had when deleted. */
export function trashedMenuItem(data: Record<string, unknown>): { item: MenuItem; recipe: TrashedRecipeLine[] } {
  const { _recipe, ...item } = data;
  return { item: item as unknown as MenuItem, recipe: Array.isArray(_recipe) ? _recipe as TrashedRecipeLine[] : [] };
}

// Puts a restored dish's recipe back. Ingredients deleted since are skipped
// (their count is returned) rather than failing the restore.
export async function restoreRecipe(menuItemId: string, recipe: TrashedRecipeLine[]): Promise<{ error: string | null; skipped: number }> {
  if (recipe.length === 0) return { error: null, skipped: 0 };
  if (!_companyId) return { error: 'Şirkət konteksti yoxdur', skipped: 0 };
  try {
    const { data: alive, error: readErr } = await supabase.from('stock_items')
      .select('id, type, trashed_at').in('id', recipe.map(l => l.stock_item_id));
    if (readErr || !alive) return { error: readErr?.message ?? 'Anbar oxunmadı', skipped: 0 };
    // An inqrediyent in the Zibil qutusu is gone from Anbar, so it is skipped
    // like a deleted one. A Məhsul's own row is trashed with its dish and comes
    // back with it.
    const ids = new Set(alive.filter(s => !(s.trashed_at && s.type !== 'product')).map(s => s.id));
    const rows = recipe.filter(l => ids.has(l.stock_item_id)).map(l => ({
      company_id: _companyId, menu_item_id: menuItemId, stock_item_id: l.stock_item_id, qty: l.qty, variant_id: l.variant_id,
    }));
    if (rows.length > 0) {
      // Pressed twice: the first restore already put them back.
      const { error } = await supabase.from('recipe_lines').upsert(rows, { onConflict: 'menu_item_id,stock_item_id', ignoreDuplicates: true });
      if (error) { console.error('[restoreRecipe]', error); return { error: error.message, skipped: 0 }; }
    }
    return { error: null, skipped: recipe.length - rows.length };
  } catch (e) {
    console.error('[restoreRecipe]', e);
    return { error: 'Şəbəkə xətası — resept bərpa olunmadı', skipped: 0 };
  }
}

export async function restoreFromTrash(id: string): Promise<string | null> {
  try {
    const { error } = await supabase.from('trash_items').delete().eq('id', id);
    if (error) { console.error('[restoreFromTrash]', error); return error.message; }
    return null;
  } catch (e) {
    console.error('[restoreFromTrash]', e);
    return 'Şəbəkə xətası';
  }
}

// Storage paths of the photos that can go with these trash items. Called only
// after their rows are deleted: a photo removed first, with the row delete then
// failing, would come back as a dish with a broken picture. A photo a live dish
// still shows (a duplicate shares its original's) stays.
export function trashPhotoPaths(items: TrashItem[], menu: MenuItem[]): string[] {
  const marker = '/menu-images/';
  const inUse = new Set(menu.map(m => m.image).filter(Boolean));
  return items
    .map(t => (t.data as Record<string, unknown>).image as string | undefined)
    .filter((img): img is string => !!img && img.includes(marker) && !inUse.has(img))
    .map(img => img.slice(img.indexOf(marker) + marker.length));
}

export async function permanentlyDeleteFromTrash(id: string): Promise<string | null> {
  try {
    const { error } = await supabase.from('trash_items').delete().eq('id', id);
    if (error) { console.error('[permanentlyDeleteFromTrash]', error); return error.message; }
    return null;
  } catch (e) {
    console.error('[permanentlyDeleteFromTrash]', e);
    return 'Şəbəkə xətası — silinmədi';
  }
}

export async function emptyTrash(): Promise<string | null> {
  if (!_companyId) return 'Şirkət konteksti yoxdur';
  try {
    const { error } = await supabase.from('trash_items').delete().eq('company_id', _companyId);
    if (error) { console.error('[emptyTrash]', error); return error.message; }
    return null;
  } catch (e) {
    console.error('[emptyTrash]', e);
    return 'Şəbəkə xətası — zibil qutusu boşaldılmadı';
  }
}

// ─── Orders ───────────────────────────────────────────────────────────────────

export async function fetchOrdersCount(): Promise<number> {
  try {
    let q = supabase.from('orders').select('id', { count: 'exact', head: true });
    if (_companyId) q = q.eq('company_id', _companyId);
    const { count } = await q;
    return count ?? 0;
  } catch { return 0; }
}

// `ids`: only these orders — what a realtime change named (lib/order-patch).
type OrderQuery = { from?: string; to?: string; limit?: number; offset?: number; ids?: string[] } & ReadOpts;

/**
 * The orders, or null when the read did not get an answer.
 *
 * A dropped request and a restaurant with nothing open are the same empty array
 * once an error is swallowed, and the screens that replace their whole list with
 * what comes back cannot tell the two apart: one failed poll blanks Sifarişlər,
 * every occupied table with it, and the next poll puts them all back. It reads
 * as data coming and going, and a reload always "fixes" it because the database
 * was right the whole time.
 *
 * So the failure keeps its own value. Anything painting a live list reads
 * through here and leaves the screen alone when the answer is null — the rows
 * already up are the better answer, and another read is on its way.
 */
export async function fetchOrdersOrNull(opts?: OrderQuery): Promise<Order[] | null> {
  try {
    return await readOrders(opts);
  } catch {
    return null;
  }
}

/** The same read, with a failure flattened to an empty list. */
export async function fetchOrders(opts?: OrderQuery): Promise<Order[]> {
  return (await fetchOrdersOrNull(opts)) ?? [];
}

async function readOrders(opts?: OrderQuery): Promise<Order[]> {
  // Nothing asked for is an answer, not a read of everything.
  if (opts?.ids && opts.ids.length === 0) return [];
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.orders(companyId, {
      from: opts?.from, to: opts?.to, limit: opts?.limit, offset: opts?.offset,
    })) as { orders: Order[] }).orders);
  if (local) return opts?.ids ? local.filter(o => opts.ids!.includes(o.id)) : local;

  {
    const PAGE = 1000;
    const offset = opts?.offset ?? 0;
    const all: Awaited<ReturnType<typeof runPage>> = [];
    async function runPage(start: number, end: number) {
      // Order the nested rows too: nothing sorted them before, so the item list
      // relied on incidental insert order — and the batch dividers need them in
      // the sequence they were actually added.
      let q = supabase.from('orders').select('*, order_items(*)')
        .order('created_at', { ascending: false })
        .order('created_at', { referencedTable: 'order_items', ascending: true })
        .range(start, end);
      // RLS alone keeps other restaurants out, but checks it row by row over the
      // whole table: 4 s on average, and 68 reads hit the statement timeout on
      // 2026-10-07. Naming the company lets the index do the work.
      if (_companyId) q = q.eq('company_id', _companyId);
      if (opts?.from) q = q.gte('created_at', opts.from);
      if (opts?.to) q = q.lte('created_at', opts.to);
      if (opts?.ids) q = q.in('id', opts.ids);
      const { data, error } = await q;
      if (error || !data) throw error ?? new Error('fetchOrders: no data');
      return data;
    }
    for (let start = offset; ; start += PAGE) {
      const end = opts?.limit ? Math.min(start + PAGE, offset + opts.limit) - 1 : start + PAGE - 1;
      const page = await runPage(start, end);
      all.push(...page);
      if (page.length < end - start + 1 || (opts?.limit && all.length >= opts.limit)) break;
    }
    return all.map(mapOrderRow);
  }
}

/**
 * Statistika's sums for these business days, added up by the database
 * (stats_report, lib/stats-report). Null when the read got no answer, which is
 * not a range with no sales.
 */
export async function fetchStatsReportOrNull(q: {
  from: string; to: string; fromDay: string; toDay: string; settings: CompanySettings;
}): Promise<StatsReport | null> {
  if (!_companyId) return null;
  try {
    const { data, error } = await supabase.rpc('stats_report', {
      p_company: _companyId,
      p_from: q.from,
      p_to: q.to,
      p_from_day: q.fromDay,
      p_to_day: q.toDay,
      p_tz: statsTimezone(q.settings.timezone),
      p_cutoff_min: cutoffMinutes(q.settings),
    });
    if (error) { console.error('[fetchStatsReport]', error); return null; }
    return parseStatsReport(data);
  } catch (e) {
    console.error('[fetchStatsReport]', e);
    return null;
  }
}

// ─── Per-sex readiness ────────────────────────────────────────────────────────
// orders.status ('hazırdır') describes the whole order, but an order spans several
// sexes. These rows are the only place that can say "the bar is done and the
// kitchen isn't".

export type StationReady = { orderId: string; stationId: string; readyAt: string; readyBy: string | null };

// Null is a failed read, not "nothing is ready". The distinction is the whole
// point: an empty list retires every card the cooks have finished, so a screen
// that flattens a network blip to [] puts the whole night's work back on the
// board and takes it off again on the next poll. Same reasoning, and the same
// shape, as fetchOrdersOrNull above.
export async function fetchStationReadyOrNull(orderIds?: string[], opts?: ReadOpts): Promise<StationReady[] | null> {
  const local = await fromLocal(opts, async (till, companyId) => {
    const { ready } = (await till.stationReady(companyId)) as { ready: StationReady[] };
    return orderIds ? ready.filter(r => orderIds.includes(r.orderId)) : ready;
  });
  if (local) return local;

  try {
    let q = supabase.from('order_station_ready').select('order_id, station_id, ready_at, ready_by');
    if (orderIds) {
      // Genuinely nothing to ask about, which is an answer rather than a failure.
      if (orderIds.length === 0) return [];
      q = q.in('order_id', orderIds);
    }
    const { data, error } = await q;
    if (error || !data) return null;
    return data.map(r => ({
      orderId: r.order_id,
      stationId: r.station_id,
      readyAt: r.ready_at,
      readyBy: r.ready_by ?? null,
    }));
  } catch {
    return null;
  }
}

/** The same read, with a failure flattened to an empty list. */
export async function fetchStationReady(orderIds?: string[], opts?: ReadOpts): Promise<StationReady[]> {
  return (await fetchStationReadyOrNull(orderIds, opts)) ?? [];
}

// Upsert, not insert: two cooks at the same sex tapping "Hazırdır" on the same order
// is a race the primary key would otherwise turn into an error on the second tap.
//
// The conflict UPDATES ready_at rather than ignoring it. A sex re-clears after the
// waiter adds work (readyStationIds compares ready_at against the new line's
// created_at), so tapping "Hazırdır" again MUST push ready_at past that line — an
// ignored write would leave it stuck at the first tap and the card would never
// clear. Two near-simultaneous taps resolve fine: last write wins, sub-second apart.
export async function markStationReady(orderId: string, stationId: string, readyBy: string): Promise<string | null> {
  if (!_companyId) return 'Şirkət tapılmadı';
  try {
    const { error } = await supabase
      .from('order_station_ready')
      .upsert(
        { order_id: orderId, station_id: stationId, company_id: _companyId, ready_by: readyBy, ready_at: new Date().toISOString() },
        { onConflict: 'order_id,station_id' },
      );
    if (error) { console.error('[markStationReady]', error); return error.message; }
    return null;
  } catch (e) {
    console.error('[markStationReady]', e);
    return 'Şəbəkə xətası — hazır qeyd edilmədi';
  }
}

// Undo, for the tap that was meant for the card underneath.
export async function unmarkStationReady(orderId: string, stationId: string): Promise<string | null> {
  try {
    const { error } = await supabase
      .from('order_station_ready')
      .delete()
      .eq('order_id', orderId)
      .eq('station_id', stationId);
    if (error) { console.error('[unmarkStationReady]', error); return error.message; }
    return null;
  } catch {
    return 'Şəbəkə xətası';
  }
}

export async function addOrder(order: Order, opts?: ReadOpts): Promise<string | null> {
  // `server: true` is how the replay in lib/sync.ts asks for the real insert —
  // without it a queued order would be "sent" straight back into the machine it
  // came from and never reach Supabase at all.
  const local = await toLocal(opts, `order:${order.id}`, ADD_ORDER, order as unknown as Record<string, unknown>);
  if (local) return local.ok ? null : local.error ?? 'failed';

  try {
    const { error: orderError } = await supabase.from('orders').insert({
      id: order.id,
      // Absent on every other path, where the assign_order_number trigger fills
      // it in. Supplied, the trigger keeps it and moves the counter past it.
      ...(opts?.keepOrderNumber && order.orderNumber ? { order_number: order.orderNumber } : {}),
      // Travels with the number it qualifies, and only then: an order the server
      // numbered belongs to no till and must stay null, or the report would
      // start labelling web-till orders as coming from a counter.
      ...(opts?.keepOrderNumber && order.tillNumber ? { till_number: order.tillNumber } : {}),
      table_id: order.tableNumber === 0 ? null : order.tableNumber,
      waiter_name: order.sellerName,
      staff_id: order.staffId ?? null,
      courier_id: order.courierId ?? null,
      online: order.online ?? false,
      status: order.status,
      note: order.note ?? null,
      created_at: order.createdAt,
      company_id: _companyId,
      ...orderTypeColumns(order),
      ...serviceChargeColumn(order),
    });
    if (orderError) { console.error('[addOrder orders]', orderError); return orderError.message; }
    if (order.items.length === 0) return null;
    const rows = order.items.map(oi => ({
      // An order taken on the desktop till named its own lines before Supabase
      // ever heard of them, and the till has been referring to them by those
      // names since — "remove one Cola" carries the id it minted. Letting the
      // server generate its own here would orphan every one of those edits.
      ...(oi.id ? { id: oi.id } : {}),
      order_id: order.id,
      menu_item_id: String(oi.menuItem.id),
      menu_item_name: String(oi.menuItem.name),
      // Already includes every selected modifier's price — this snapshot is what
      // every total in the app reads.
      menu_item_price: Number(oi.menuItem.price),
      quantity: Number(oi.quantity),
      by_weight: !!oi.menuItem.byWeight,   // lib/weight: a fraction needs it
      modifiers: oi.modifiers ?? null,
      modifiers_detail: oi.modifiersDetail ?? null,
      variant_id: oi.variantId ?? null,
      // Unticked "Mətbəxə çap et": the print triggers skip the line.
      no_print: oi.noPrint ?? false,
      printed_station_id: printedStationColumn(oi.printedStationId),
      printed_station_ids: printedStationsColumn(oi.printedStationIds),
      ...menuPriceColumn(oi),
    }));
    const { error: itemsError } = await supabase.from('order_items').insert(rows);
    if (itemsError) { console.error('[addOrder items]', itemsError); return itemsError.message; }
    return null;
  } catch (e) {
    console.error('[addOrder]', e);
    return e instanceof Error ? e.message : 'Bilinməyən xəta';
  }
}

export async function addItemsToOrder(
  orderId: string,
  items: OrderItem[],
  note?: string | null,
  // Set when the note is the whole edit: the kitchen gets a QEYD slip. See
  // 20261003_note_ticket.sql.
  noteTicket?: { printed: string[] },
): Promise<string | null> {
  // A fresh key per append: the same dish added twice to one order is two
  // legitimate writes, not a retry of one.
  const local = await toLocal(undefined, `append:${crypto.randomUUID()}`, '/api/add-order-items', {
    orderId, items, note: note ?? undefined, noteTicket,
  });
  if (local) return local.ok ? null : local.error ?? 'failed';

  try {
    // Refuse to append to an order that's already closed (paid/cancelled/deleted) —
    // matches the public API route and the conditional pay/cancel flows.
    const { data: ord, error: ordError } = await supabase
      .from('orders').select('status').eq('id', orderId).eq('company_id', _companyId).single();
    if (ordError || !ord) { console.error('[addItemsToOrder order]', ordError); return ordError?.message ?? 'closed'; }
    if (refusal('edit', ord)) return 'closed';

    if (items.length > 0) {
      const rows = items.map(oi => ({
        ...(oi.id ? { id: oi.id } : {}),   // see addOrder: the till names its own lines
        order_id: orderId,
        menu_item_id: String(oi.menuItem.id),
        menu_item_name: String(oi.menuItem.name),
        menu_item_price: Number(oi.menuItem.price),
        quantity: Number(oi.quantity),
        by_weight: !!oi.menuItem.byWeight,   // lib/weight: a fraction needs it
        modifiers: oi.modifiers ?? null,
        modifiers_detail: oi.modifiersDetail ?? null,
        variant_id: oi.variantId ?? null,
        no_print: oi.noPrint ?? false,
        printed_station_id: printedStationColumn(oi.printedStationId),
        printed_station_ids: printedStationsColumn(oi.printedStationIds),
        ...menuPriceColumn(oi),
      }));
      const { error } = await supabase.from('order_items').insert(rows);
      if (error) { console.error('[addItemsToOrder]', error); return error.message; }
    }
    if (note !== undefined) {
      const { error: noteError } = await supabase.from('orders').update({ note: note || null }).eq('id', orderId).eq('company_id', _companyId);
      if (noteError) { console.error('[addItemsToOrder note]', noteError); return noteError.message; }
    }
    if (noteTicket && items.length === 0) {
      const { error: ticketError } = await supabase.rpc('enqueue_note_ticket', {
        p_order_id: orderId, p_printed: noteTicket.printed,
      });
      if (ticketError) { console.error('[addItemsToOrder noteTicket]', ticketError); return ticketError.message; }
    }
    return null;
  } catch (e) {
    console.error('[addItemsToOrder]', e);
    return e instanceof Error ? e.message : 'Bilinməyən xəta';
  }
}

export async function updateOrderStatus(
  orderId: string,
  status: Order['status'],
  cashAmount?: number,
  cardAmount?: number,
  changeAmount?: number,
  discountAmount?: number,
  discountType?: '%' | '₼',
  // Set only when a courier order closes on the "kuryer yığacaq" path: nothing
  // is tendered, and this is what the rider owes for it.
  courierDebt?: number,
): Promise<boolean> {
  // One key per order for a payment, one per target status otherwise: a payment
  // must be applied exactly once however many times it is retried, while
  // "gözləyir → hazırlanır → hazırdır" is three distinct steps.
  const local = await toLocal(
    undefined,
    status === 'ödənilib' ? `pay:${orderId}` : `status:${orderId}:${status}`,
    '/api/update-order-status',
    { orderId, status, cashAmount, cardAmount, changeAmount, discountAmount, discountType, courierDebt, paidAt: new Date().toISOString() },
  );
  if (local) return local.ok;

  const updates: Record<string, unknown> = { status };
  // Plain status changes must not touch payment data
  const hasAmounts = cashAmount !== undefined || cardAmount !== undefined || changeAmount !== undefined;
  if (hasAmounts) {
    updates.cash_amount = cashAmount ?? 0;
    updates.card_amount = cardAmount ?? 0;
    updates.change_amount = changeAmount ?? 0;
    updates.discount_amount = discountAmount ?? 0;
    updates.discount_type = discountType ?? '₼';
    // Written on the same statement as the amounts it replaces, so an order can
    // never be both paid in cash and owed by a courier.
    updates.courier_debt = courierDebt ?? 0;
  }
  if (status === 'ödənilib') updates.paid_at = new Date().toISOString();
  // An order can only be paid once, and a closed one can't be revived —
  // concurrent conflicting updates become no-ops. Rule: lib/order-rules.ts.
  const { data, error } = await guardQuery(
    supabase.from('orders').update(updates).eq('id', orderId).eq('company_id', _companyId),
    'status',
  ).select('id');
  if (error) { console.error('[updateOrderStatus]', error.message); return false; }
  return (data?.length ?? 0) > 0;
}

// A party moves, or the order was rung up on the wrong table. Only the table
// changes — the order number, the items and the kitchen's place in the queue all
// stay put. A closed order can't move: its table is history at that point.
// The stations that already hold a ticket get a notice slip from the
// orders_enqueue_table_move trigger.
export async function moveOrderTable(orderId: string, tableId: number): Promise<boolean> {
  // The target is in the key: moving a party twice during an outage is two
  // separate writes, and both must land in the order they were made.
  const local = await toLocal(undefined, `move:${orderId}:${tableId}`, '/api/move-table', { orderId, tableId });
  if (local) return local.ok;

  const { data, error } = await guardQuery(
    supabase.from('orders').update({ table_id: tableId }).eq('id', orderId).eq('company_id', _companyId),
    'move',
  ).select('id');
  if (error) { console.error('[moveOrderTable]', error.message); return false; }
  return (data?.length ?? 0) > 0;
}

// "Hesab" was printed: from now on the after-bill rules apply (lib/till-rules).
// The time is in the key, so printing the bill again is a new write.
export async function markBillPrinted(orderId: string, at: string): Promise<boolean> {
  const local = await toLocal(undefined, `bill:${orderId}:${at}`, '/api/bill-printed', { orderId, at });
  if (local) return local.ok;

  const { data, error } = await guardQuery(
    supabase.from('orders').update({ bill_printed_at: at }).eq('id', orderId).eq('company_id', _companyId),
    'edit',
  ).select('id');
  if (error) { console.error('[markBillPrinted]', error.message); return false; }
  return (data?.length ?? 0) > 0;
}

// A different rider takes the order. Which one it will be is rarely known when
// the order is rung up, so the courier picked at the till is a first guess.
//
// Open orders only: after payment the total is already on a courier's balance as
// debt, and moving it is a transfer between two books rather than this write.
export async function changeOrderCourier(orderId: string, courierId: string): Promise<boolean> {
  // The courier is in the key: reassigning twice during an outage is two separate
  // writes, and both must land in the order they were made.
  const local = await toLocal(undefined, `courier:${orderId}:${courierId}`, '/api/change-courier', { orderId, courierId });
  if (local) return local.ok;

  // A takeaway is refused as well as a closed order — see canTakeCourier.
  const { data, error } = await guardQuery(
    supabase.from('orders').update({ courier_id: courierId }).eq('id', orderId).eq('company_id', _companyId),
    'courier',
  ).select('id');
  if (error) { console.error('[changeOrderCourier]', error.message); return false; }
  return (data?.length ?? 0) > 0;
}

// Only unpaid orders can be cancelled — a paid order is final, mistakes after
// payment are for the owner to sort out manually.
export async function cancelOrder(orderId: string, reason: string, by: string): Promise<boolean> {
  const local = await toLocal(undefined, `cancel:${orderId}`, '/api/cancel-order', { orderId, reason, by });
  if (local) return local.ok;

  const cancelQ = supabase.from('orders')
    .update({
      status: 'ləğv edildi',
      cancelled_at: new Date().toISOString(),
      cancelled_by: by,
      cancel_reason: reason,
    })
    .eq('id', orderId)
    .eq('company_id', _companyId);
  const { data, error } = await guardQuery(cancelQ, 'cancel').select('id');
  if (error) { console.error('[cancelOrder]', error.message); return false; }
  return (data?.length ?? 0) > 0;
}

// Through an RPC rather than a plain status update: a courier order the rider
// has already paid for must hand that payment back too, or the courier ends up
// owed money and the drawer keeps cash nobody owes it. Returns how much was
// handed back (0 for every other order), or null on failure.
// 'has_returns': goods of this sale came back (Qaytarma), so it stays — the
// database refuses (20261118_return_money.sql).
export async function deleteOrder(orderId: string, by: string): Promise<number | 'has_returns' | null> {
  const { data, error } = await supabase.rpc('delete_order', { p_order_id: orderId, p_by: by });
  if (error && /has_returns/.test(error.message)) return 'has_returns';
  if (error) { console.error('[deleteOrder]', error.message); return null; }
  return Number(data ?? 0);
}

export async function restoreOrder(orderId: string, status: 'ödənilib' | 'ləğv edildi'): Promise<boolean> {
  const { error } = await supabase.from('orders').update({ status }).eq('id', orderId);
  if (error) { console.error('[restoreOrder]', error.message); return false; }
  return true;
}

// Remove a whole line from an open order (authed seller). A soft delete, not a
// delete: the row stays so the order card can show it struck through, and so the
// kitchen's LEGV slip has something to print. Every total filters it out via
// splitOrderItems, and apply_stock_on_payment() skips it, so the guest is never
// charged and the warehouse never drains for a dish that wasn't made.
export async function removeOrderItem(orderItemId: string, removedBy: string, orderId?: string): Promise<boolean> {
  // orderId is optional only because Supabase does not need it — the row id is
  // enough there. The till's copy stores an order whole, so locally it is the
  // only way to find the line at all; a caller that omits it on the desktop gets
  // the network path, which is the honest failure rather than a silent no-op.
  const local = orderId
    ? await toLocal(undefined, `remove:${orderItemId}`, '/api/remove-order-item', { orderItemId, orderId, removedBy })
    : null;
  if (local) return local.ok;

  const { error } = await supabase.from('order_items')
    .update({ removed_at: new Date().toISOString(), removed_by: removedBy })
    .eq('id', orderItemId)
    .is('removed_at', null);            // never re-stamp an already-removed line
  if (error) { console.error('[removeOrderItem]', error.message); return false; }
  return true;
}

// Change a line's quantity on an open order (authed seller).
//
// A partial decrement (Cola 2 → 1) records what was *taken away*: the line drops to
// its new quantity and a ghost row carrying the difference is inserted, already
// removed. That ghost is what the card strikes through and what the kitchen's
// "cancel 1 Cola" slip is built from.
export async function setOrderItemQuantity(orderItemId: string, quantity: number, removedBy: string, orderId?: string): Promise<boolean> {
  if (quantity <= 0) return removeOrderItem(orderItemId, removedBy, orderId);

  // Keyed by the quantity it lands on, so two taps of "−" are two distinct
  // steps while a retry of either stays one.
  const local = orderId
    ? await toLocal(undefined, `qty:${orderItemId}:${quantity}`, '/api/update-order-item-qty', {
        orderItemId, orderId, quantity, removedBy,
      })
    : null;
  if (local) return local.ok;

  const { data: row, error: readError } = await supabase
    .from('order_items')
    .select('order_id, menu_item_id, menu_item_name, menu_item_price, modifiers, modifiers_detail, variant_id, quantity, no_print, by_weight')
    .eq('id', orderItemId)
    .single();
  if (readError || !row) { console.error('[setOrderItemQuantity read]', readError?.message); return false; }

  const removedQty = roundQty(Number(row.quantity) - quantity);
  if (removedQty <= 0) {   // an increase, or no change — nothing was taken away
    const { error } = await supabase.from('order_items').update({ quantity }).eq('id', orderItemId);
    if (error) { console.error('[setOrderItemQuantity]', error.message); return false; }
    return true;
  }

  const { error } = await supabase.from('order_items').update({ quantity }).eq('id', orderItemId);
  if (error) { console.error('[setOrderItemQuantity]', error.message); return false; }

  const { error: ghostError } = await supabase.from('order_items').insert({
    order_id: row.order_id,
    menu_item_id: row.menu_item_id,
    menu_item_name: row.menu_item_name,
    menu_item_price: row.menu_item_price,
    modifiers: row.modifiers,
    modifiers_detail: row.modifiers_detail,
    variant_id: row.variant_id,
    // A line the kitchen never got must not come back as a cancel slip.
    no_print: row.no_print,
    // A weighed line's ghost holds a fraction too (lib/weight).
    by_weight: row.by_weight,
    quantity: removedQty,
    removed_at: new Date().toISOString(),
    removed_by: removedBy,
  });
  // The quantity already dropped, so the guest is charged correctly either way —
  // only the audit trail and the kitchen's cancel slip are lost. Don't fail the
  // whole action over it.
  if (ghostError) console.error('[setOrderItemQuantity ghost]', ghostError.message);
  return true;
}

export interface RemovalLine {
  orderItemId: string;
  /** What the line drops to; 0 removes it whole. */
  quantity: number;
  /** Id for the struck-through ghost of a partial removal, so the screen and the server agree on it. */
  ghostId?: string;
}

// Take several lines (or units of them) off an open order in one go (authed seller).
//
// One call, one transaction, one LƏĞV slip per station. Sending a call per line printed a slip
// per line — Fanta, Cola and Su taken off together came out as three tickets at the bar.
// `key` makes a retry of the same batch one write.
export async function removeOrderItems(orderId: string, lines: RemovalLine[], removedBy: string, key: string): Promise<boolean> {
  const local = await toLocal(undefined, key, '/api/remove-order-items', { orderId, lines, removedBy });
  if (local) return local.ok;

  const { error } = await supabase.rpc('remove_order_items', {
    p_order_id: orderId,
    p_lines: lines.map(l => ({ id: l.orderItemId, quantity: l.quantity, ghostId: l.ghostId ?? null })),
    p_by: removedBy,
  });
  if (error) { console.error('[removeOrderItems]', error.message); return false; }
  return true;
}

// "Hesabı böl" (authed seller, or the exe's own copy): guests 2, 3, … become new
// orders on the same table, in one transaction that prints nothing at the
// kitchen. The work is split_order() (20261107_split_order.sql). `key` makes a
// retry of the same split one write.
export async function splitOrder(orderId: string, parts: SplitRequestPart[], key: string): Promise<string | null> {
  const local = await toLocal(undefined, key, '/api/split-order', { orderId, parts });
  if (local) return local.ok ? null : local.error ?? 'failed';

  const { error } = await supabase.rpc('split_order', { p_order_id: orderId, p_parts: parts });
  if (error) { console.error('[splitOrder]', error.message); return error.message; }
  return null;
}

export async function editOrderPayment(orderId: string, cashAmount: number, cardAmount: number): Promise<boolean> {
  // A courier delivery closes with nothing tendered and the whole total sitting
  // as that courier's debt. Writing cash/card onto it here would book the same
  // money twice: once in the day's takings, once again when the courier hands it
  // over. The way to correct such an order is "Qaytarıldı", not this edit.
  const { data: row } = await supabase.from('orders')
    .select('courier_debt').eq('id', orderId).maybeSingle();
  if ((row?.courier_debt ?? 0) > 0) {
    console.error('[editOrderPayment] refused: order has courier debt');
    return false;
  }

  const { error } = await supabase.from('orders')
    .update({ cash_amount: cashAmount, card_amount: cardAmount, change_amount: 0 })
    .eq('id', orderId);
  if (error) { console.error('[editOrderPayment]', error.message); return false; }
  return true;
}

// ─── Staff (Poster-style PIN sellers) ────────────────────────────────────────
// Staff are not auth users: the terminal stays logged in and people identify
// themselves with a 4-digit PIN. All writes go through owner-only RPCs; the
// PIN is verified server-side (hashed, company-wide lockout on brute force).

/**
 * The staff list and the till rules, read together so the rules cost the till
 * no request of their own. Null = the staff read failed. `rules` undefined =
 * the rules could not be read: keep what the screen has (fetchTillRules).
 */
export async function fetchStaffAndRulesOrNull(opts?: ReadOpts): Promise<{ staff: Staff[]; rules: TillRules | null | undefined } | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.staff(companyId)) as { staff: Staff[] }).staff);
  // The exe and the APK keep the rules with their settings: a disk read.
  if (local) return { staff: local, rules: await fetchTillRules() };

  try {
    type Extras = { approvers: { id: string; approve_hash: string | null; card_hash?: string | null }[]; rules: unknown };
    const [{ data, error }, extras] = await Promise.all([
      supabase.from('staff').select('id, name, active, role, created_at').order('created_at'),
      // Managers' approval and card hashes (for a PIN or card checked offline) and the rules.
      // A failure loses only these, not the list.
      supabase.rpc('till_staff_extras').then(r => (r.error ? null : r.data as Extras | null), () => null),
    ]);
    if (error || !data) return null;
    const hashes = new Map((extras?.approvers ?? []).map(a => [a.id, a]));
    return {
      staff: data.map(s => ({
        id: s.id, name: s.name, active: s.active, createdAt: s.created_at,
        role: (s.role as StaffRole) ?? 'seller',
        approveHash: hashes.get(s.id)?.approve_hash ?? undefined,
        cardHash: hashes.get(s.id)?.card_hash ?? undefined,
      })),
      rules: extras ? cleanRules(extras.rules) : undefined,
    };
  } catch { return null; }
}

export async function fetchStaffOrNull(opts?: ReadOpts): Promise<Staff[] | null> {
  return (await fetchStaffAndRulesOrNull(opts))?.staff ?? null;
}

/** fetchStaffOrNull, with a failed read as an empty list — for screens that
 *  only show it. A screen that keeps what it has on a failure uses the OrNull. */
export async function fetchStaff(opts?: ReadOpts): Promise<Staff[]> {
  return (await fetchStaffOrNull(opts)) ?? [];
}

// RPC errors carry machine codes (bad_pin, pin_taken, …); the UI translates them
function staffError(error: { message: string } | null): string | null {
  return error ? error.message : null;
}

/**
 * A card (a manager's) is saved right after, on the new row. `id` is set
 * whenever the person was made, even when their card was then refused, so
 * the form can go on editing them rather than make them twice.
 */
export async function createStaff(name: string, pin: string, role: StaffRole = 'seller', card?: string): Promise<{ error: string | null; id: string | null }> {
  const { data, error } = await supabase.rpc('create_staff', { p_name: name, p_pin: pin, p_role: role });
  const id = error || !data ? null : (data as string);
  if (!id || !card) return { error: staffError(error), id };
  return { error: await setStaffCard(id, card), id };
}

/** No role = leave it as it is. */
export async function updateStaff(id: string, name: string, active: boolean, role?: StaffRole): Promise<string | null> {
  const { error } = await supabase.rpc('update_staff', { p_id: id, p_name: name, p_active: active, p_role: role ?? null });
  return staffError(error);
}

// ─── Till rules (who needs a manager's PIN for what) ─────────────────────────
// Read like the other owner's switches: the till's own copy first (exe, APK),
// then the companies row. A terminal link with no session asks
// /api/public-settings instead (app/seller/page.tsx).

/**
 * Null = the owner set no rules (everything free). Undefined = the read
 * failed: keep what the screen has, never take a failure for "free".
 */
export async function fetchTillRules(): Promise<TillRules | null | undefined> {
  // {} when the till's copy has none, so a till with a copy never falls through
  // to a companies read it has no session for.
  const local = await fromSettings(s => s.tillRules ?? {});
  if (local !== null) return cleanRules(local);
  try {
    if (!_companyId) return undefined;
    const { data, error } = await supabase.from('companies').select('till_rules').eq('id', _companyId).single();
    if (error || !data) return undefined;
    return cleanRules(data.till_rules);
  } catch { return undefined; }
}

export async function saveTillRules(rules: TillRules): Promise<string | null> {
  const { error } = await supabase.rpc('set_till_rules', { p_rules: rules });
  return error ? error.message : null;
}

// ─── Sifariş növləri (lib/order-types) ──────────────────────────────────────
// Read like the till rules: the till's own copy first (exe, APK), then the
// companies row. A terminal link with no session gets them from
// /api/public-settings.

/** Undefined = the read failed: keep what the screen has. */
export async function fetchOrderTypes(): Promise<OrderType[] | undefined> {
  return (await fetchSaleSettings())?.types;
}

export async function saveOrderTypes(types: OrderType[]): Promise<string | null> {
  const { error } = await supabase.rpc('set_order_types', { p_types: types });
  return error ? error.message : null;
}

// ─── Xidmət haqqı (lib/service-charge) ──────────────────────────────────────

/**
 * The order types and the Xidmət haqqı in one read: the exe and the APK from
 * their own copy (so it holds offline), everyone else from the companies row.
 * Undefined when it could not be read, so a screen never saves over the real one.
 */
export async function fetchSaleSettings(): Promise<{ types: OrderType[]; serviceCharge: ServiceCharge } | undefined> {
  const local = await fromSettings(s => s);
  if (local !== null) return { types: cleanOrderTypes(local.orderTypes ?? []), serviceCharge: cleanServiceCharge(local.serviceCharge) };
  try {
    if (!_companyId) return undefined;
    const { data, error } = await supabase.from('companies').select('order_types, service_charge').eq('id', _companyId).single();
    if (error || !data) return undefined;
    return { types: cleanOrderTypes(data.order_types), serviceCharge: cleanServiceCharge(data.service_charge) };
  } catch { return undefined; }
}

/** The Xidmət haqqı alone, for the QR menu: the guest's anon key may read this
 *  column of companies but not order_types. Off when it cannot be read. */
export async function fetchGuestServiceCharge(): Promise<ServiceCharge> {
  try {
    if (!_companyId) return cleanServiceCharge(null);
    const { data, error } = await supabase.from('companies').select('service_charge').eq('id', _companyId).single();
    return cleanServiceCharge(error ? null : data?.service_charge);
  } catch { return cleanServiceCharge(null); }
}

export async function saveServiceCharge(sc: ServiceCharge): Promise<string | null> {
  const { error } = await supabase.rpc('set_service_charge', { p_charge: sc });
  return error ? error.message : null;
}

export async function setStaffPin(id: string, pin: string): Promise<string | null> {
  const { error } = await supabase.rpc('set_staff_pin', { p_id: id, p_pin: pin });
  return staffError(error);
}

/** A manager's approval card (lib/card-reader cardNumber); null clears it. */
export async function setStaffCard(id: string, card: string | null): Promise<string | null> {
  const { error } = await supabase.rpc('set_staff_card', { p_id: id, p_card: card ?? '' });
  return staffError(error);
}

export async function deleteStaff(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_staff', { p_id: id });
  return staffError(error);
}

export type PinResult =
  | { ok: true; id: string; name: string; role?: StaffRole }
  | { ok: false; error: 'wrong'; attemptsLeft: number }
  | { ok: false; error: 'locked'; lockedUntil: string }
  | { ok: false; error: 'no_company' | 'network' };

// A stable per-terminal id so PIN lockout is scoped to this device, not the
// whole company. Persists in localStorage; a cleared browser gets a fresh one.
export function getDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let id = localStorage.getItem('deviceId');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('deviceId', id); }
    return id;
  } catch { return ''; }
}

export async function verifyStaffPin(pin: string, deviceId: string): Promise<PinResult> {
  try {
    const { data, error } = await supabase.rpc('verify_staff_pin', { p_pin: pin, p_device_id: deviceId });
    if (error || !data) return { ok: false, error: 'network' };
    if (data.ok) return { ok: true, id: data.id, name: data.name, role: data.role ?? undefined };
    if (data.error === 'locked') return { ok: false, error: 'locked', lockedUntil: data.locked_until };
    if (data.error === 'wrong') return { ok: false, error: 'wrong', attemptsLeft: data.attempts_left ?? 0 };
    return { ok: false, error: 'no_company' };
  } catch { return { ok: false, error: 'network' }; }
}

/** A tapped card, checked by the server like a PIN (same lockout). */
export async function verifyStaffCard(card: string, deviceId: string): Promise<PinResult> {
  try {
    const { data, error } = await supabase.rpc('verify_staff_card', { p_card: card, p_device_id: deviceId });
    if (error || !data) return { ok: false, error: 'network' };
    if (data.ok) return { ok: true, id: data.id, name: data.name, role: data.role ?? undefined };
    if (data.error === 'locked') return { ok: false, error: 'locked', lockedUntil: data.locked_until };
    if (data.error === 'wrong') return { ok: false, error: 'wrong', attemptsLeft: data.attempts_left ?? 0 };
    return { ok: false, error: 'no_company' };
  } catch { return { ok: false, error: 'network' }; }
}

// ─── Anbar (warehouse / inventory) ────────────────────────────────────────────
// Catalog tables (warehouses/suppliers/stock_items) are CRUD'd directly under
// RLS. Stock changes (receipt/write-off/recount) go through SECURITY DEFINER
// RPCs so the ledger and cached balances stay atomic — same pattern as staff.

export async function fetchWarehouses(): Promise<Warehouse[]> {
  try {
    const { data, error } = await supabase.from('warehouses')
      .select('id, name, active, created_at').order('created_at');
    if (error || !data) return [];
    return data.map(w => ({ id: w.id, name: w.name, active: w.active, createdAt: w.created_at }));
  } catch { return []; }
}

export async function createWarehouse(name: string): Promise<string | null> {
  const { error } = await supabase.from('warehouses').insert({ name, company_id: _companyId });
  if (error) { console.error('[createWarehouse]', error); return error.message; }
  return null;
}

export async function updateWarehouse(id: string, name: string, active: boolean): Promise<string | null> {
  const { error } = await supabase.from('warehouses').update({ name, active }).eq('id', id);
  if (error) { console.error('[updateWarehouse]', error); return error.message; }
  return null;
}

// Goes through an RPC because a bare DELETE let six foreign keys decide the answer, and
// stock_balances keeps a qty = 0 row per item forever — so an emptied warehouse was
// undeletable. The RPC clears those cached rows and refuses only for real history.
// Returns a code ('sales_warehouse', 'has_history:57', 'has_stock', …) for the caller
// to phrase; see supabase/migrations/20260731_delete_warehouse.sql.
export async function deleteWarehouse(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_warehouse', { p_id: id });
  if (error) { console.error('[deleteWarehouse]', error); return error.message; }
  return null;
}

export async function fetchSuppliers(): Promise<Supplier[]> {
  try {
    const { data, error } = await supabase.from('suppliers')
      .select('id, name, address, phone, note, active, created_at').order('created_at');
    if (error || !data) return [];
    return data.map(s => ({
      id: s.id, name: s.name, address: s.address ?? undefined, phone: s.phone ?? undefined,
      note: s.note ?? undefined, active: s.active, createdAt: s.created_at,
    }));
  } catch { return []; }
}

export async function createSupplier(name: string, address: string, phone: string, note: string): Promise<string | null> {
  const { error } = await supabase.from('suppliers').insert({
    name, address: address || null, phone: phone || null, note: note || null, company_id: _companyId,
  });
  if (error) { console.error('[createSupplier]', error); return error.message; }
  return null;
}

export async function updateSupplier(id: string, name: string, address: string, phone: string, note: string, active: boolean): Promise<string | null> {
  const { error } = await supabase.from('suppliers')
    .update({ name, address: address || null, phone: phone || null, note: note || null, active }).eq('id', id);
  if (error) { console.error('[updateSupplier]', error); return error.message; }
  return null;
}

export async function deleteSupplier(id: string): Promise<string | null> {
  const { error } = await supabase.from('suppliers').delete().eq('id', id);
  if (error) { console.error('[deleteSupplier]', error); return error.message; }
  return null;
}

// The number the server gave an order (the assign_order_number trigger). The
// browser till only guesses it until the next read; a shop's receipt barcode
// must carry the real one. Null when it cannot be read.
export async function fetchOrderNumber(orderId: string): Promise<number | null> {
  try {
    const { data, error } = await supabase.from('orders').select('order_number').eq('id', orderId).maybeSingle();
    if (error || !data?.order_number) return null;
    return Number(data.order_number);
  } catch { return null; }
}

// A dead line is an answer too: the till must not be left waiting.
async function rpcReturn(request: ReturnRequest): Promise<{ data: unknown; error: { message: string } | null }> {
  try { return await supabase.rpc('record_return', returnRpcArgs(request)); }
  catch (e) { return { data: null, error: { message: e instanceof Error ? e.message : 'network' } }; }
}

// Qaytarma (lib/returns). Signed-in tills call the database function straight;
// a link till goes through /api/add-return. Online only — never queued.
export async function recordReturn(request: ReturnRequest): Promise<ReturnReply> {
  const { data, error } = await rpcReturn(request);
  if (error) { console.error('[recordReturn]', error.message); return { ok: false, error: error.message }; }
  const reply = data as ReturnReply;
  return reply.ok ? reply : { ok: false, error: reply.error ?? 'not_approved' };
}

// A cash return's Kassa movement, put into the exe's or APK's own copy of the
// open shift. The server already added it (record_return), so this one is
// never sent again: without it the till's drawer count was short by every
// cash return at closing. Same id as the server's: added once, whatever
// happens. Nothing to do in a browser till, which reads the server's shift.
export async function noteReturnInLocalShift(id: string, total: number, receipt: string | null, by: string): Promise<void> {
  await localWrite(`return-movement:${id}`, RETURN_MOVEMENT, { movement: returnMovement(id, total, receipt, by) }, _companyId);
}

/** Qaytarma with a receipt, signed in: the paid sale with that number, any
 *  day, and what of it can still come back (lib/returns findSale). */
export async function fetchSaleForReturn(raw: string): Promise<SaleLookup> {
  if (!_companyId) return { state: 'failed' };
  try { return await findSale(supabase, _companyId, raw); } catch { return { state: 'failed' }; }
}

/** The returns made between two times. Null when the read failed (the screen
 *  keeps what it has); [] on a database that has no returns table yet. */
export async function fetchReturnsOrNull(from: string, to?: string): Promise<SaleReturn[] | null> {
  try {
    let missing = false;
    // Every row, not the first 1000 (lib/read-all).
    const data = await readAll<Record<string, unknown>>(async (a, b) => {
      let q = supabase.from('returns')
        .select('id, order_id, total, pay, seller_name, approved_by, created_at, return_lines(menu_item_id, variant_id, name, qty, price)')
        .gte('created_at', from);
      if (to) q = q.lt('created_at', to);
      const res = await q.order('created_at', { ascending: false }).order('id').range(a, b);
      if (res.error && /does not exist|schema cache/.test(res.error.message)) missing = true;
      return res;
    });
    if (missing) return [];
    return data ? data.map(rowToReturn) : null;
  } catch { return null; }
}

/** The receipt number of each sale the returns came from, by sale id, for the
 *  admin's Qaytarmalar list. Null when the read failed: a list without its
 *  numbers would read as returns made without a receipt. */
export async function fetchSaleLabelsOrNull(orderIds: string[]): Promise<Record<string, string> | null> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  const labels: Record<string, string> = {};
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase.from('orders')
        .select('id, order_number, till_number')
        .in('id', ids.slice(i, i + 200));
      if (error || !data) return null;
      for (const o of data) labels[o.id] = orderLabel({ orderNumber: o.order_number ?? 0, tillNumber: o.till_number ?? undefined });
    }
    return labels;
  } catch { return null; }
}

// Whether this database has menu_items.barcode (20261111_menu_barcode.sql).
// Asked of the database, not read off the menu: a new shop's empty menu shows
// no columns, and its first product's barcode must still be saved.
export async function menuHasBarcode(): Promise<boolean> {
  try {
    const { error } = await supabase.from('menu_items').select('barcode').limit(1);
    return !error;
  } catch { return false; }
}

/** Whether menu_items has Çəki ilə satılır (20261127_sell_by_weight.sql), the
 *  same way: asked of the database, so the switch is offered only where it saves. */
export async function menuHasByWeight(): Promise<boolean> {
  try {
    const { error } = await supabase.from('menu_items').select('by_weight').limit(1);
    return !error;
  } catch { return false; }
}

/** Whether menu_items has Yeməyin tərkibi (20261115_menu_ingredients.sql) —
 *  asked of the database, not read off the dishes: a new restaurant has none. */
export async function menuHasIngredients(): Promise<boolean> {
  try {
    const { error } = await supabase.from('menu_items').select('ingredients').limit(1);
    return !error;
  } catch { return false; }
}

// Bazarlıq takes a scan (SHOP-MODE.md): which Anbar item each barcode fills.
// A Məhsul's own stock row is linked through recipe_lines — per size when it
// has sizes. Empty on any failure: the form then just says "not found".
export async function fetchBarcodeStock(): Promise<Record<string, string>> {
  if (!_companyId) return {};
  try {
    const [{ data: items, error: e1 }, { data: lines, error: e2 }] = await Promise.all([
      supabase.from('menu_items').select('*').eq('company_id', _companyId).eq('kind', 'product'),
      supabase.from('recipe_lines').select('menu_item_id, stock_item_id, variant_id').eq('company_id', _companyId),
    ]);
    if (e1 || e2 || !items || !lines) return {};
    const out: Record<string, string> = {};
    for (const it of items as { id: string; barcode?: string | null; variants?: MenuItemVariant[] | null }[]) {
      const mine = lines.filter(l => l.menu_item_id === it.id);
      if (it.variants?.length) {
        for (const v of it.variants) {
          const line = mine.find(l => l.variant_id === v.id);
          if (line && cleanBarcode(v.barcode)) out[cleanBarcode(v.barcode)] = line.stock_item_id;
        }
      } else {
        const line = mine.find(l => !l.variant_id);
        if (line && cleanBarcode(it.barcode)) out[cleanBarcode(it.barcode)] = line.stock_item_id;
      }
    }
    return out;
  } catch { return {}; }
}

export async function fetchStockItems(): Promise<StockItem[]> {
  try {
    const { data, error } = await supabase.from('stock_items')
      .select('id, name, unit, type, created_at')
      .is('trashed_at', null)   // hide products whose menu item was deleted
      .order('name');
    if (error || !data) return [];
    return data.map(s => ({ id: s.id, name: s.name, unit: s.unit, type: s.type ?? 'ingredient', createdAt: s.created_at }));
  } catch { return []; }
}

// Az qalan mal (lib/low-stock). Read on their own: a database without
// 20261112_stock_min_qty.sql answers with no limits, and Anbar works as before.
export async function fetchStockLimits(): Promise<StockLimit[]> {
  try {
    const { data, error } = await supabase.from('stock_items').select('id, min_qty').not('min_qty', 'is', null);
    if (error || !data) return [];
    return data.map(r => ({ stockItemId: r.id, minQty: Number(r.min_qty) }));
  } catch { return []; }
}

/** The owner's limit; null takes it off. */
export async function setStockLimit(stockItemId: string, minQty: number | null): Promise<string | null> {
  const { error } = await supabase.from('stock_items').update({ min_qty: minQty }).eq('id', stockItemId);
  if (error) { console.error('[setStockLimit]', error); return error.message; }
  return null;
}

/** What a signed-in till shows on its cards ("3 qalıb"). Null when any read
 *  failed: the till keeps what it showed. */
export async function fetchLowStockForTill(): Promise<Record<string, number> | null> {
  if (!_companyId) return null;
  try {
    const limits = await fetchStockLimits();
    if (limits.length === 0) return {};
    const [{ data: bal, error: e1 }, { data: links, error: e2 }] = await Promise.all([
      supabase.from('stock_balances').select('stock_item_id, qty').eq('company_id', _companyId),
      supabase.from('recipe_lines').select('menu_item_id, variant_id, stock_item_id').eq('company_id', _companyId),
    ]);
    if (e1 || e2 || !bal || !links) return null;
    const low = lowStock(limits, bal.map(b => ({ stockItemId: b.stock_item_id, qty: Number(b.qty) })));
    return lowForTill(low, links.map(l => ({ menuItemId: l.menu_item_id, variantId: l.variant_id ?? null, stockItemId: l.stock_item_id })));
  } catch { return null; }
}

export async function createStockItem(name: string, unit: string, type: 'product' | 'ingredient' = 'ingredient'): Promise<string | null> {
  const { error } = await supabase.from('stock_items').insert({ name, unit, type, company_id: _companyId });
  if (error) { console.error('[createStockItem]', error); return error.message; }
  return null;
}

export async function updateStockItem(id: string, name: string, unit: string, type?: 'product' | 'ingredient'): Promise<string | null> {
  const patch: Record<string, unknown> = { name, unit };
  if (type) patch.type = type;
  const { error } = await supabase.from('stock_items').update(patch).eq('id', id);
  if (error) { console.error('[updateStockItem]', error); return error.message; }
  return null;
}

/** Anbar's delete. The database decides (20261027_stock_item_trash.sql): a
 *  never-used row is deleted, a used one goes to the Zibil qutusu with its
 *  history, one in a recipe is refused, and one with stock waits for `confirm`. */
export async function trashStockItem(id: string, confirm = false): Promise<StockTrashResult> {
  const { data, error } = await supabase.rpc('trash_stock_item', { p_stock_item_id: id, p_confirm: confirm });
  if (error || !data) { console.error('[trashStockItem]', error); return { result: 'error', message: error?.message ?? 'Cavab gəlmədi' }; }
  return data as StockTrashResult;
}

/** Back from the Zibil qutusu into Anbar, with the balance it had. */
export async function restoreStockItem(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('restore_stock_item', { p_stock_item_id: id });
  if (error) { console.error('[restoreStockItem]', error); return error.message; }
  return null;
}

// Qalıqlar: current balances joined with item name/unit. Optionally one warehouse.
export async function fetchBalances(warehouseId?: string): Promise<StockBalance[]> {
  try {
    // !inner + trashed_at filter drops balances of hidden (deleted-menu) products from Qalıqlar.
    let q = supabase.from('stock_balances')
      .select('warehouse_id, stock_item_id, qty, stock_items!inner(name, unit)')
      .is('stock_items.trashed_at', null);
    if (warehouseId) q = q.eq('warehouse_id', warehouseId);
    const { data, error } = await q;
    if (error || !data) return [];
    return data.map((b: Record<string, unknown>) => {
      const si = (b.stock_items ?? {}) as { name?: string; unit?: string };
      return {
        warehouseId: b.warehouse_id as string,
        stockItemId: b.stock_item_id as string,
        name: si.name ?? '',
        unit: si.unit ?? '',
        qty: Number(b.qty ?? 0),
      };
    });
  } catch { return []; }
}

export async function fetchReceipts(): Promise<StockReceipt[]> {
  try {
    const { data, error } = await supabase.from('stock_receipts')
      .select('id, warehouse_id, supplier_id, total, paid_amount, note, created_by, created_at, voided_at, voided_by')
      .order('created_at', { ascending: false }).limit(200);
    if (error || !data) return [];
    return data.map(r => ({
      id: r.id, warehouseId: r.warehouse_id, supplierId: r.supplier_id ?? undefined,
      total: Number(r.total), paidAmount: Number(r.paid_amount ?? 0),
      note: r.note ?? undefined, createdBy: r.created_by ?? undefined, createdAt: r.created_at,
      voidedAt: r.voided_at ?? undefined, voidedBy: r.voided_by ?? undefined,
    }));
  } catch { return []; }
}

export async function fetchMovements(stockItemId: string): Promise<StockMovement[]> {
  try {
    const { data, error } = await supabase.from('stock_movements')
      .select('id, warehouse_id, stock_item_id, qty, reason, unit_cost, receipt_id, created_by, created_at')
      .eq('stock_item_id', stockItemId).order('created_at', { ascending: false }).limit(200);
    if (error || !data) return [];
    return data.map(m => ({
      id: m.id, warehouseId: m.warehouse_id, stockItemId: m.stock_item_id, qty: Number(m.qty),
      reason: m.reason as StockMovement['reason'], unitCost: m.unit_cost !== null ? Number(m.unit_cost) : undefined,
      receiptId: m.receipt_id ?? undefined, createdBy: m.created_by ?? undefined, createdAt: m.created_at,
    }));
  } catch { return []; }
}

// `id` is chosen when the screen opens: a Save pressed again after a lost reply
// sends the same one, and the database records it once.
export async function recordReceipt(warehouseId: string, supplierId: string | null, lines: ReceiptLine[], note: string, paidAmount = 0, id?: string): Promise<string | null> {
  const { error } = await supabase.rpc('record_receipt', {
    p_id: id ?? null,
    p_warehouse_id: warehouseId,
    p_supplier_id: supplierId,
    p_lines: lines.map(l => ({ stock_item_id: l.stockItemId, qty: l.qty, unit_cost: l.unitCost ?? null })),
    p_note: note || null,
    p_paid_amount: paidAmount || 0,
  });
  if (error) { console.error('[recordReceipt]', error); return error.message; }
  return null;
}

// Edit a purchase in place: reverses old lines and reinserts the new ones (same row id).
export async function updateReceipt(receiptId: string, warehouseId: string, supplierId: string | null, lines: ReceiptLine[], note: string, paidAmount = 0): Promise<string | null> {
  const { error } = await supabase.rpc('update_receipt', {
    p_receipt_id: receiptId,
    p_warehouse_id: warehouseId,
    p_supplier_id: supplierId,
    p_lines: lines.map(l => ({ stock_item_id: l.stockItemId, qty: l.qty, unit_cost: l.unitCost ?? null })),
    p_note: note || null,
    p_paid_amount: paidAmount || 0,
  });
  if (error) { console.error('[updateReceipt]', error); return error.message; }
  return null;
}

// Soft-delete a purchase: reverses its stock, keeps the row (shown red). Idempotent.
export async function voidReceipt(receiptId: string): Promise<string | null> {
  const { error } = await supabase.rpc('void_receipt', { p_receipt_id: receiptId });
  if (error) { console.error('[voidReceipt]', error); return error.message; }
  return null;
}

// The lines of one existing purchase, reconstructed from its stock_movements.
export async function fetchReceiptLines(receiptId: string): Promise<ReceiptLineDetail[]> {
  try {
    const { data, error } = await supabase.from('stock_movements')
      .select('stock_item_id, qty, unit_cost, stock_items(name, unit)')
      .eq('receipt_id', receiptId).eq('reason', 'receipt');
    if (error || !data) return [];
    return data.map((m: Record<string, unknown>) => {
      const si = (m.stock_items ?? {}) as { name?: string; unit?: string };
      return {
        stockItemId: m.stock_item_id as string,
        name: si.name ?? '',
        unit: si.unit ?? '',
        qty: Number(m.qty ?? 0),
        unitCost: m.unit_cost !== null && m.unit_cost !== undefined ? Number(m.unit_cost) : undefined,
      };
    });
  } catch { return []; }
}

// ─── Anbarlar arası transfer ────────────────────────────────────────────────────

export async function fetchTransfers(): Promise<StockTransfer[]> {
  try {
    const { data, error } = await supabase.from('stock_transfers')
      .select('id, from_warehouse_id, to_warehouse_id, note, created_by, created_at, voided_at, voided_by')
      .order('created_at', { ascending: false }).limit(200);
    if (error || !data) return [];
    return data.map(t => ({
      id: t.id, fromWarehouseId: t.from_warehouse_id, toWarehouseId: t.to_warehouse_id,
      note: t.note ?? undefined, createdBy: t.created_by ?? undefined, createdAt: t.created_at,
      voidedAt: t.voided_at ?? undefined, voidedBy: t.voided_by ?? undefined,
    }));
  } catch { return []; }
}

// The lines of one transfer, read off the outgoing leg (the incoming leg mirrors it).
export async function fetchTransferLines(transferId: string): Promise<TransferLineDetail[]> {
  try {
    const { data, error } = await supabase.from('stock_movements')
      .select('stock_item_id, qty, stock_items(name, unit)')
      .eq('transfer_id', transferId).eq('reason', 'transfer_out');
    if (error || !data) return [];
    return data.map((m: Record<string, unknown>) => {
      const si = (m.stock_items ?? {}) as { name?: string; unit?: string };
      return {
        stockItemId: m.stock_item_id as string,
        name: si.name ?? '',
        unit: si.unit ?? '',
        qty: Math.abs(Number(m.qty ?? 0)),
      };
    });
  } catch { return []; }
}

// Translate the RPC's raise codes into messages the user can act on.
function transferError(msg: string): string {
  const insufficient = msg.match(/insufficient_stock:(.*)/);
  if (insufficient) return `«${insufficient[1].trim()}» — mənbə anbarda bu qədər qalıq yoxdur.`;
  if (msg.includes('same_warehouse')) return 'Mənbə və hədəf anbar eyni ola bilməz.';
  return msg;
}

export async function recordTransfer(fromId: string, toId: string, lines: TransferLine[], note: string, id?: string): Promise<string | null> {
  const { error } = await supabase.rpc('record_transfer', {
    p_id: id ?? null,
    p_from: fromId,
    p_to: toId,
    p_lines: lines.map(l => ({ stock_item_id: l.stockItemId, qty: l.qty })),
    p_note: note || null,
  });
  if (error) { console.error('[recordTransfer]', error); return transferError(error.message); }
  return null;
}

// Soft-delete a transfer: reverses both legs, keeps the row (shown red). Idempotent.
export async function voidTransfer(transferId: string): Promise<string | null> {
  const { error } = await supabase.rpc('void_transfer', { p_transfer_id: transferId });
  if (error) { console.error('[voidTransfer]', error); return transferError(error.message); }
  return null;
}

// The Silinmələr log: every write-off, newest first, with item + warehouse names.
export async function fetchWriteoffs(): Promise<WriteoffEntry[]> {
  try {
    const { data, error } = await supabase.from('stock_movements')
      .select('id, warehouse_id, stock_item_id, qty, note, created_by, created_at, stock_items(name, unit), warehouses(name)')
      .eq('reason', 'writeoff').order('created_at', { ascending: false }).limit(300);
    if (error || !data) return [];
    return data.map((m: Record<string, unknown>) => {
      const si = (m.stock_items ?? {}) as { name?: string; unit?: string };
      const wh = (m.warehouses ?? {}) as { name?: string };
      return {
        id: m.id as string,
        warehouseId: m.warehouse_id as string,
        warehouseName: wh.name ?? '—',
        stockItemId: m.stock_item_id as string,
        name: si.name ?? '',
        unit: si.unit ?? '',
        qty: Math.abs(Number(m.qty ?? 0)),
        reason: (m.note as string | null) ?? undefined,
        createdBy: (m.created_by as string | null) ?? undefined,
        createdAt: m.created_at as string,
      };
    });
  } catch { return []; }
}

// Standalone supplier payment (pay-later against accumulated debt).
export async function addSupplierPayment(supplierId: string, amount: number, note: string): Promise<string | null> {
  const { error } = await supabase.rpc('add_supplier_payment', {
    p_supplier_id: supplierId, p_amount: amount, p_note: note || null,
  });
  if (error) { console.error('[addSupplierPayment]', error); return error.message; }
  return null;
}

// What is still owed on each receipt, for the Bazarlıqlar view: the Ödəniş-box
// payments clear a supplier's receipts oldest first (lib/supplier-debt), so it
// needs every receipt, not the 200 the list shows — past 200 the payments
// would have been spread over the wrong ones. Null when a read failed.
export async function fetchReceiptDebts(): Promise<Record<string, number> | null> {
  try {
    const [receipts, payments] = await Promise.all([
      readAll(async (a, b) => supabase.from('stock_receipts')
        .select('id, supplier_id, total, paid_amount, created_at, voided_at').order('id').range(a, b)),
      readAll(async (a, b) => supabase.from('supplier_payments').select('supplier_id, amount').order('id').range(a, b)),
    ]);
    if (!receipts || !payments) return null;
    return receiptDebts(receipts.map(r => ({
      id: r.id, supplierId: r.supplier_id ?? undefined, total: Number(r.total), paidAmount: Number(r.paid_amount ?? 0),
      createdAt: r.created_at, voidedAt: r.voided_at ?? undefined,
    })), supplierPaid(payments));
  } catch { return null; }
}

// Full dated log of standalone supplier payments (Ödənişlər view). Newest first.
export async function fetchSupplierPaymentLog(): Promise<SupplierPayment[]> {
  try {
    const { data, error } = await supabase.from('supplier_payments')
      .select('id, supplier_id, amount, note, created_by, created_at, suppliers(name)')
      .order('created_at', { ascending: false }).limit(300);
    if (error || !data) return [];
    return data.map((p: Record<string, unknown>) => {
      const s = (p.suppliers ?? {}) as { name?: string };
      return {
        id: p.id as string,
        supplierId: (p.supplier_id as string) ?? '',
        supplierName: s.name ?? '—',
        amount: Number(p.amount ?? 0),
        note: (p.note as string) ?? null,
        createdBy: (p.created_by as string) ?? null,
        createdAt: p.created_at as string,
      };
    });
  } catch { return []; }
}

// Per-supplier money summary: total purchased (non-voided), paid, and outstanding debt.
export async function fetchSupplierLedger(): Promise<Record<string, SupplierLedger> | null> {
  try {
    const [receipts, payments] = await Promise.all([
      readAll(async (a, b) => supabase.from('stock_receipts').select('supplier_id, total, paid_amount, voided_at').order('id').range(a, b)),
      readAll(async (a, b) => supabase.from('supplier_payments').select('supplier_id, amount').order('id').range(a, b)),
    ]);
    // Half the rows would be a wrong debt on screen; null keeps what is there.
    if (!receipts || !payments) return null;
    return supplierLedger(receipts, payments);
  } catch { return null; }
}

// ─── Kuryerlər ────────────────────────────────────────────────────────────────
//
// A courier's balance is derived, never stored: what they owe on closed orders
// minus what they have handed over. Every query below therefore carries
// status = 'ödənilib' — see supabase/migrations/20260905_couriers.sql for why
// that predicate is load-bearing, and what breaks if one of them loses it.

/** Orders that count toward a courier's debt. The one definition, so a new
 *  caller cannot quietly disagree with the existing ones. */
const COURIER_DEBT_STATUS = 'ödənilib';

export async function fetchCouriers(opts?: ReadOpts): Promise<Courier[]> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.couriers(companyId)) as { couriers: Courier[] }).couriers);
  if (local) return local;

  try {
    const { data, error } = await supabase.from('couriers')
      .select('id, name, phone, active, staff_id, created_at, deleted_at').order('created_at');
    if (error || !data) return [];
    return data.map(c => ({
      id: c.id, name: c.name, phone: c.phone ?? undefined, active: c.active,
      staffId: c.staff_id ?? undefined, createdAt: c.created_at,
      deletedAt: c.deleted_at ?? undefined,
    }));
  } catch { return []; }
}

export async function createCourier(name: string, phone: string): Promise<string | null> {
  const { error } = await supabase.from('couriers')
    .insert({ name, phone: phone || null, company_id: _companyId });
  if (error) { console.error('[createCourier]', error); return error.message; }
  return null;
}

export async function updateCourier(id: string, name: string, phone: string, active: boolean): Promise<string | null> {
  const { error } = await supabase.from('couriers')
    .update({ name, phone: phone || null, active }).eq('id', id);
  if (error) { console.error('[updateCourier]', error); return error.message; }
  return null;
}

// A courier with no history is removed. One who has carried anything cannot be —
// orders.courier_id is `on delete restrict` on purpose — so it is marked deleted
// instead: gone from every list, its name kept for reports and old orders. Not
// while it still holds money, or the debt would leave the screen with it.
export async function deleteCourier(id: string): Promise<string | null> {
  const { error } = await supabase.from('couriers').delete().eq('id', id);
  if (!error) return null;
  if (error.code !== '23503') { console.error('[deleteCourier]', error); return error.message; }
  const { data: owed, error: owedErr } = await supabase.rpc('courier_outstanding', { p_courier_id: id });
  if (owedErr) { console.error('[deleteCourier]', owedErr); return owedErr.message; }
  const block = courierDeleteBlock(Number(owed ?? 0));
  if (block) return block;
  const { error: upErr } = await supabase.from('couriers')
    .update({ deleted_at: new Date().toISOString(), active: false }).eq('id', id);
  if (upErr) { console.error('[deleteCourier]', upErr); return upErr.message; }
  return null;
}

// Per-courier money summary. `from`/`to` scope `delivered`, `paid` and `orders`
// — `to` is exclusive, so callers pass the start of the day after the last one
// they want. `outstanding` is always the all-time balance, because that is what
// a seller standing in front of the courier needs to know regardless of the
// range on screen.
export async function fetchCourierLedger(range?: { from: string; to: string }): Promise<Record<string, CourierLedger> | null> {
  const out: Record<string, CourierLedger> = {};
  const ensure = (id: string) => (out[id] ??= { delivered: 0, paid: 0, outstanding: 0, orders: 0 });
  try {
    const ordersQ = () => {
      const q = supabase.from('orders')
        .select('courier_id, courier_debt, paid_at')
        .not('courier_id', 'is', null)
        .eq('status', COURIER_DEBT_STATUS);
      return range ? q.gte('paid_at', range.from).lt('paid_at', range.to) : q;
    };
    const paymentsQ = () => {
      const q = supabase.from('courier_payments').select('courier_id, amount, created_at');
      return range ? q.gte('created_at', range.from).lt('created_at', range.to) : q;
    };
    const [orders, payments, allTime] = await Promise.all([
      readAll(async (a, b) => ordersQ().order('id').range(a, b)),
      readAll(async (a, b) => paymentsQ().order('id').range(a, b)),
      range ? fetchCourierOutstanding() : Promise.resolve(null),
    ]);
    // Half a ledger would be wrong numbers on screen; null keeps what is there.
    if (!orders || !payments || (range && !allTime)) return null;

    for (const o of orders) {
      if (!o.courier_id) continue;
      const l = ensure(o.courier_id);
      l.orders += 1;
      l.delivered += Number(o.courier_debt ?? 0);
    }
    for (const p of payments) {
      if (!p.courier_id) continue;
      ensure(p.courier_id).paid += Number(p.amount ?? 0);
    }

    if (allTime) {
      // Couriers with a standing balance but no activity in the range still
      // belong in the report — that is exactly who the owner is looking for.
      for (const id of Object.keys(allTime)) ensure(id);
      for (const id of Object.keys(out)) out[id].outstanding = allTime[id] ?? 0;
    } else {
      // No range: the two reads above already span everything.
      const balance = courierBalances(orders, payments);
      for (const id of Object.keys(out)) out[id].outstanding = balance[id] ?? 0;
    }
    return out;
  } catch { return null; }
}

// All-time balance per courier — what the seller screen shows. Negative means
// the restaurant owes the courier (they paid, then the order came back).
// Null when either read failed: deliveries without the payments, or payments
// without the deliveries, would show every rider's debt wrong.
export async function fetchCourierOutstanding(): Promise<Record<string, number> | null> {
  try {
    const [orders, payments] = await Promise.all([
      readAll(async (a, b) => supabase.from('orders').select('courier_id, courier_debt')
        .not('courier_id', 'is', null).eq('status', COURIER_DEBT_STATUS).order('id').range(a, b)),
      readAll(async (a, b) => supabase.from('courier_payments').select('courier_id, amount').order('id').range(a, b)),
    ]);
    if (!orders || !payments) return null;
    return courierBalances(orders, payments);
  } catch { return null; }
}

// Couriers with their balance already attached — the shape the seller screen
// works in, and what /api/public-couriers returns on the terminal path. Kept as
// one function so an authed till and a token till cannot drift apart. Null
// when the money could not be read, so the till keeps the list it has.
export async function fetchCouriersWithBalance(opts?: ReadOpts): Promise<Courier[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.couriers(companyId)) as { couriers: Courier[] }).couriers);
  if (local) return local;

  const [list, balance, pendingRows] = await Promise.all([
    fetchCouriers(opts),
    fetchCourierOutstanding(),
    readAll(async (a, b) => supabase.from('orders').select('id, order_number, created_at, courier_id, courier_debt, courier_cash, courier_card')
      .not('courier_id', 'is', null).eq('status', COURIER_DEBT_STATUS).order('id').range(a, b))
      .catch(() => null),
  ]);
  if (!balance || !pendingRows) return null;
  const pending = courierPending(pendingRows);
  return list.map(c => ({ ...c, outstanding: balance[c.id] ?? 0, pending: pending[c.id] ?? [] }));
}

// Full dated log of courier handovers (Ödənişlər view). Newest first.
export async function fetchCourierPaymentLog(): Promise<CourierPayment[]> {
  try {
    const { data, error } = await supabase.from('courier_payments')
      .select('id, courier_id, amount, method, note, created_by, shift_id, created_at, order_ids, couriers(name)')
      .order('created_at', { ascending: false }).limit(300);
    if (error || !data) return [];
    return data.map((p: Record<string, unknown>) => {
      const c = (p.couriers ?? {}) as { name?: string };
      return {
        id: p.id as string,
        courierId: (p.courier_id as string) ?? '',
        courierName: c.name ?? '—',
        amount: Number(p.amount ?? 0),
        method: p.method === 'kart' ? 'kart' : 'nağd',
        note: (p.note as string) ?? null,
        createdBy: (p.created_by as string) ?? null,
        shiftId: (p.shift_id as string) ?? null,
        createdAt: p.created_at as string,
        linked: Array.isArray(p.order_ids) && p.order_ids.length > 0,
      };
    });
  } catch { return []; }
}

// What couriers handed over inside a window, split the way the money actually
// arrived. `to` is exclusive.
//
// This is the number the history screen adds to its Nağd/Kart tiles. A courier
// order closes with cash=0 and card=0 — the whole total sits as debt — so
// without this the day's takings read short by everything still out on a bike,
// which is precisely what a restaurant not running kassa shifts needs to see.
//
// Attributed by when the money arrived, not when the order was placed: a rider
// settling on Tuesday for Sunday's delivery puts that cash in Tuesday's drawer.
// Server first, unlike every other till read here, and the local database only
// when that fails. The till's courier_payments table holds the settlements THIS
// machine took and no others — enough to keep a seller honest through an outage,
// but it would quietly hide a second till's collections if it were preferred
// while the line is up.
export async function fetchCourierCollections(
  from: string,
  to: string,
  opts?: ReadOpts,
): Promise<Collections> {
  return (await fetchCourierCollectionsOrNull(from, to, opts)) ?? { nagd: 0, kart: 0 };
}

// Null when neither the server nor this machine could answer. Admin keeps the
// numbers on screen then; a blip used to show couriers at 0 ₼.
export async function fetchCourierCollectionsOrNull(
  from: string,
  to: string,
  opts?: ReadOpts,
): Promise<Collections | null> {
  try {
    const { data, error } = await supabase.from('courier_payments')
      .select('amount, method, order_ids').gte('created_at', from).lt('created_at', to);
    if (error) throw error;
    return sumCollections(data ?? []);
  } catch {
    return fromLocal(opts, (till, companyId) =>
      till.courierCollections(companyId, from, to) as Promise<{ nagd: number; kart: number }>);
  }
}

// Money taken off a courier. `paymentId` is minted by the caller so a retry —
// the offline outbox resending, a double-tap — returns the first payment instead
// of taking the money twice. Passing `shiftId` books it into the drawer in the
// same transaction, but only for 'nağd': a card settlement never entered this
// till, so counting it would leave the drawer short at close.
export async function addCourierPayment(
  courierId: string,
  amount: number,
  createdBy: string,
  staffId: string | null,
  shiftId: string | null,
  note: string,
  paymentId: string,
  method: CourierPayMethod = 'nağd',
  orderIds?: string[],
): Promise<string | null> {
  const { error } = await supabase.rpc('add_courier_payment', {
    p_courier_id: courierId, p_amount: amount, p_created_by: createdBy || null,
    p_staff_id: staffId, p_shift_id: shiftId, p_note: note || null, p_id: paymentId,
    p_method: method,
    // Only sent when there is a list, so this still works against a database
    // that has not had 20261002_courier_order_settlement.sql applied.
    ...(orderIds?.length ? { p_order_ids: orderIds } : {}),
  });
  if (error) { console.error('[addCourierPayment]', error); return error.message; }
  return null;
}

// Correcting a settlement that was recorded wrong. Owner-only, and both go
// through an RPC rather than a table write: courier_payments has no write policy,
// and the drawer movement has to move with the row or the shift stops balancing.
// See supabase/migrations/20260910_courier_payment_edit.sql.
//
// No offline path. A till never corrects history — this is the admin panel, which
// needs the server anyway to show the log it is correcting.
export async function setCourierPaymentMethod(
  paymentId: string,
  method: CourierPayMethod,
  by: string,
): Promise<string | null> {
  const { error } = await supabase.rpc('set_courier_payment_method', {
    p_id: paymentId, p_method: method, p_by: by || null,
  });
  if (error) { console.error('[setCourierPaymentMethod]', error); return error.message; }
  return null;
}

// How one courier order's money came back — the cash/card split of what the
// rider already handed over. The total cannot change here, only the split; the
// RPC moves the payments and the drawer to match. See
// supabase/migrations/20261003_courier_order_split_edit.sql.
export async function editCourierOrderSplit(
  orderId: string,
  cash: number,
  card: number,
  by: string,
): Promise<string | null> {
  const { error } = await supabase.rpc('set_courier_order_split', {
    p_order_id: orderId, p_cash: cash, p_card: card, p_by: by || null,
  });
  if (error) { console.error('[editCourierOrderSplit]', error); return error.message; }
  return null;
}

// The debt comes back on its own — it is derived from the payment rows, so
// removing one restores it. Nothing to write here beyond the delete.
export async function deleteCourierPayment(paymentId: string, by: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_courier_payment', {
    p_id: paymentId, p_by: by || null,
  });
  if (error) { console.error('[deleteCourierPayment]', error); return error.message; }
  return null;
}

export async function recordWriteoff(warehouseId: string, stockItemId: string, qty: number, reason: string, id?: string): Promise<string | null> {
  const { error } = await supabase.rpc('record_writeoff', {
    p_warehouse_id: warehouseId, p_stock_item_id: stockItemId, p_qty: qty, p_reason: reason || null, p_id: id ?? null,
  });
  if (error) { console.error('[recordWriteoff]', error); return transferError(error.message); }
  return null;
}

/** A paid sale whose stock could not be taken off (orders.stock_error). */
export interface StockFailure {
  id: string;
  orderNumber: number;
  paidAt: string | null;
  error: string;
}

/** Sales whose stock did not move, or null when the read failed. */
export async function fetchStockFailures(): Promise<StockFailure[] | null> {
  if (!_companyId) return null;
  const { data, error } = await supabase
    .from('orders')
    .select('id, order_number, paid_at, stock_error')
    .eq('company_id', _companyId)
    .not('stock_error', 'is', null)
    .order('paid_at', { ascending: false })
    .limit(100);
  if (error || !data) return null;
  return data.map(r => ({
    id: r.id,
    orderNumber: r.order_number ?? 0,
    paidAt: r.paid_at ?? null,
    error: String(r.stock_error),
  }));
}

/** Try taking one sale's stock off again. Null on success, else why not. */
export async function retryOrderStock(orderId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('retry_order_stock', { p_order_id: orderId });
  if (error) { console.error('[retryOrderStock]', error); return error.message; }
  return typeof data === 'string' && data ? data : null;
}

export async function recordCount(warehouseId: string, stockItemId: string, countedQty: number): Promise<string | null> {
  const { error } = await supabase.rpc('record_count', {
    p_warehouse_id: warehouseId, p_stock_item_id: stockItemId, p_counted_qty: countedQty,
  });
  if (error) { console.error('[recordCount]', error); return error.message; }
  return null;
}

// ─── Anbar Phase 2: recipes + sales warehouse ─────────────────────────────────
// A menu item "has a recipe" when it has >=1 recipe_lines row. Selling a paid
// order deducts each ingredient × quantity from the company's sales warehouse
// (handled by a DB trigger, not here).

/** What the menu form needs to show one dish's recipe: its lines and the
 *  warehouse items to choose from. Null when either read failed, so the form
 *  shows "not loaded" and saves nothing over a recipe it never saw. */
export async function fetchRecipeForm(menuItemId: string | null): Promise<{ items: StockItem[]; lines: RecipeIngredient[] } | null> {
  try {
    const { data: items, error: itemsError } = await supabase.from('stock_items')
      .select('id, name, unit, type, created_at').is('trashed_at', null).order('name');
    if (itemsError || !items) return null;
    let lines: RecipeIngredient[] = [];
    if (menuItemId) {
      // A product's per-size lines are kept by the database (sync_product_stock)
      // and are not part of what the form edits.
      const { data, error } = await supabase.from('recipe_lines')
        .select('stock_item_id, qty').eq('menu_item_id', menuItemId).is('variant_id', null);
      if (error || !data) return null;
      lines = data.map(r => ({ stockItemId: r.stock_item_id, qty: Number(r.qty) }));
    }
    return {
      items: items.map(s => ({ id: s.id, name: s.name, unit: s.unit, type: s.type ?? 'ingredient', createdAt: s.created_at })),
      lines,
    };
  } catch { return null; }
}

// Replace one menu item's recipe with `lines`. Upsert-then-prune so a failed
// write never wipes the existing recipe (same safety as saveMenu).
export async function saveRecipe(menuItemId: string, lines: RecipeIngredient[]): Promise<string | null> {
  if (!_companyId) return 'Şirkət konteksti yoxdur';
  try {
    const rows = cleanRecipe(lines).map(l => ({ company_id: _companyId, menu_item_id: menuItemId, stock_item_id: l.stockItemId, qty: l.qty }));
    if (rows.length > 0) {
      const { error } = await supabase.from('recipe_lines').upsert(rows, { onConflict: 'menu_item_id,stock_item_id' });
      if (error) { console.error('[saveRecipe upsert]', error); return error.message; }
    }
    let del = supabase.from('recipe_lines').delete().eq('menu_item_id', menuItemId).eq('company_id', _companyId).is('variant_id', null);
    if (rows.length > 0) del = del.not('stock_item_id', 'in', `(${rows.map(r => `"${r.stock_item_id}"`).join(',')})`);
    const { error: delError } = await del;
    if (delError) { console.error('[saveRecipe prune]', delError); return delError.message; }
    return null;
  } catch (e) {
    console.error('[saveRecipe]', e);
    return 'Şəbəkə xətası — resept yadda saxlanmadı';
  }
}

/** A Məhsul's own rows that have stock or history: what turning it into a
 *  Yemək would leave in Anbar. Null when the read failed. */
export async function fetchProductStockLeft(menuItemId: string): Promise<LeftStock[] | null> {
  const { data, error } = await supabase.rpc('product_stock_left', { p_menu_item_id: menuItemId });
  if (error || !data) { console.error('[fetchProductStockLeft]', error); return null; }
  return (data as { stock_item_id: string; name: string; unit: string; qty: number | string }[])
    .map(r => ({ stockItemId: r.stock_item_id, name: r.name, unit: r.unit, qty: Number(r.qty) }));
}

/** The owner's answer for those rows: keep them as ingredients, or trash them. */
export async function settleProductStock(stockItemIds: string[], keep: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('settle_product_stock', { p_stock_item_ids: stockItemIds, p_keep: keep });
  if (error) { console.error('[settleProductStock]', error); return error.message; }
  return null;
}

// Back a menu product with its own stock item + qty-1 self recipe + a 0 balance
// in the sales warehouse, so it shows in Qalıqlar and deducts itself on sale.
// Idempotent: a menu item that already has a recipe is left untouched.
export async function linkProductStock(menuItemId: string, unit = 'ədəd'): Promise<string | null> {
  const { error } = await supabase.rpc('link_product_stock', { p_menu_item_id: menuItemId, p_unit: unit });
  if (error) {
    console.error('[linkProductStock]', error);
    if (error.message.includes('no_sales_warehouse')) return 'Əvvəlcə satış anbarı seçin (Anbar → Anbarlar)';
    if (error.message.includes('not_owner')) return 'Yalnız sahib məhsulu anbara əlavə edə bilər';
    return error.message;
  }
  return null;
}

export async function fetchSalesWarehouse(): Promise<string | null> {
  try {
    if (!_companyId) return null;
    const { data, error } = await supabase.from('companies').select('sales_warehouse_id').eq('id', _companyId).single();
    if (error || !data) return null;
    return data.sales_warehouse_id ?? null;
  } catch { return null; }
}

export async function setSalesWarehouse(id: string | null): Promise<string | null> {
  const { error } = await supabase.rpc('set_sales_warehouse', { p_id: id });
  if (error) { console.error('[setSalesWarehouse]', error); return error.message; }
  return null;
}

// ─── Public: company by slug ──────────────────────────────────────────────────

export async function fetchCompanyBySlug(slug: string): Promise<{ id: string; name: string; logoUrl: string | null; brandColor: string | null } | null> {
  try {
    const { data, error } = await supabase.from('companies').select('id, name, logo_url, brand_color').eq('slug', slug).eq('active', true).single();
    if (error || !data) return null;
    return { id: data.id, name: data.name, logoUrl: data.logo_url ?? null, brandColor: data.brand_color ?? null };
  } catch { return null; }
}

export async function fetchCompanySlug(id: string): Promise<string | null> {
  try {
    const { data } = await supabase.from('companies').select('slug').eq('id', id).single();
    return data?.slug ?? null;
  } catch { return null; }
}

// Through the server: the browser can no longer read seller_token, which let
// anyone with the public key take every restaurant's till link.
export async function fetchSellerToken(companyId: string): Promise<string | null> {
  if (!companyId) return null;
  try {
    const res = await fetch('/api/seller-token', { headers: await authHeaders() });
    if (!res.ok) return null;
    return ((await res.json()) as { token?: string | null }).token ?? null;
  } catch { return null; }
}

/**
 * One of the owner's switches, as this machine last heard it.
 *
 * Every reader below used to query the companies row directly and, on failure,
 * return the permissive answer. RLS refuses that row to a terminal with no
 * session, so on the desktop till every switch failed and every switch came
 * back "on" — an owner who turned Kassa off watched the till keep selling, with
 * nothing anywhere reporting a problem.
 *
 * Null means "this build has no local copy", which sends the caller down the
 * Supabase path it has always taken. See lib/till-sync.ts for what fills it.
 */
async function fromSettings<T>(pick: (s: TillSettings) => T): Promise<T | null> {
  const till = typeof window === 'undefined' ? null : window.posNative?.till;
  if (!till || !_companyId) return null;
  try {
    const { settings } = await till.settings(_companyId);
    return settings ? pick(settings) : null;
  } catch {
    return null;
  }
}

// ─── Tables ───────────────────────────────────────────────────────────────────

// Takeaway-only companies turn tables off: sellers then skip table selection
// entirely and orders are created without a table.
export async function fetchTablesEnabled(): Promise<boolean> {
  const local = await fromSettings(s => s.tablesEnabled);
  if (local !== null) return local;
  try {
    if (!_companyId) return true;
    const { data, error } = await supabase.from('companies').select('tables_enabled').eq('id', _companyId).single();
    if (error || !data) return true;
    return data.tables_enabled !== false;
  } catch { return true; }
}

export async function setTablesEnabled(enabled: boolean): Promise<void> {
  // RLS allows only superadmins to update companies — owners flip this flag
  // through a security definer RPC scoped to their own company.
  const { error } = await supabase.rpc('set_tables_enabled', { enabled });
  if (error) console.error('[setTablesEnabled]', error);
}

// ─── Çatdırılma ───────────────────────────────────────────────────────────────

// Whether the seller panel offers courier orders at all. Separate from having
// couriers on file: a venue that stops delivering turns this off and keeps its
// riders, their debts and their history.
export async function fetchDeliveryEnabled(): Promise<boolean> {
  // `?? null` rather than the bare field: a till that pulled its settings before
  // this flag existed has the key missing, and undefined would read as "off".
  const local = await fromSettings(s => s.deliveryEnabled ?? null);
  if (local !== null) return local;
  try {
    if (!_companyId) return true;
    const { data, error } = await supabase.from('companies').select('delivery_enabled').eq('id', _companyId).single();
    if (error || !data) return true;
    return data.delivery_enabled !== false;
  } catch { return true; }
}

export async function setDeliveryEnabled(enabled: boolean): Promise<void> {
  // Owners cannot UPDATE companies under RLS — see the RPC in
  // supabase/migrations/20260908_delivery_enabled.sql.
  const { error } = await supabase.rpc('set_delivery_enabled', { enabled });
  if (error) console.error('[setDeliveryEnabled]', error);
}

export async function fetchQrEnabled(): Promise<boolean> {
  try {
    if (!_companyId) return true;
    const { data, error } = await supabase.from('companies').select('qr_enabled').eq('id', _companyId).single();
    if (error || !data) return true;
    return data.qr_enabled !== false;
  } catch { return true; }
}

export async function setQrEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_qr_enabled', { enabled });
  if (error) console.error('[setQrEnabled]', error);
}

// ─── Branding (logo + accent color) ───────────────────────────────────────────

// null: the read failed, so the screen keeps the brand it opened with rather
// than dropping to teal and the cup.
export async function fetchBranding(): Promise<{ logoUrl: string | null; brandColor: string | null } | null> {
  const local = await fromSettings(s => ({ logoUrl: s.logoUrl, brandColor: s.brandColor }));
  if (local !== null) return local;
  try {
    if (!_companyId) return null;
    const { data, error } = await supabase.from('companies').select('logo_url, brand_color').eq('id', _companyId).single();
    if (error || !data) return null;
    return { logoUrl: data.logo_url ?? null, brandColor: data.brand_color ?? null };
  } catch { return null; }
}

export async function setLogoUrl(url: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_logo_url', { url: url ?? '' });
  if (error) console.error('[setLogoUrl]', error);
}

export async function setBrandColor(color: string): Promise<void> {
  const { error } = await supabase.rpc('set_brand_color', { c: color });
  if (error) console.error('[setBrandColor]', error);
}

export async function fetchMenuOnly(): Promise<boolean> {
  const local = await fromSettings(s => s.menuOnly);
  if (local !== null) return local;
  try {
    if (!_companyId) return false;
    const { data, error } = await supabase.from('companies').select('menu_only').eq('id', _companyId).single();
    if (error || !data) return false;
    return data.menu_only === true;
  } catch { return false; }
}

export async function setMenuOnly(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_menu_only', { enabled });
  if (error) console.error('[setMenuOnly]', error);
}

export async function fetchPrintReceipt(): Promise<boolean> {
  const local = await fromSettings(s => s.printReceipt);
  if (local !== null) return local;
  try {
    if (!_companyId) return true;
    const { data, error } = await supabase.from('companies').select('print_receipt').eq('id', _companyId).single();
    if (error || !data) return true;
    return data.print_receipt !== false;
  } catch { return true; }
}

export async function setPrintReceiptEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_print_receipt', { enabled });
  if (error) console.error('[setPrintReceiptEnabled]', error);
}

export async function fetchSoundEnabled(): Promise<boolean> {
  const local = await fromSettings(s => s.soundEnabled);
  if (local !== null) return local;
  try {
    if (!_companyId) return true;
    const { data, error } = await supabase.from('companies').select('sound_enabled').eq('id', _companyId).single();
    if (error || !data) return true;
    return data.sound_enabled !== false;
  } catch { return true; }
}

export async function setSoundEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_sound_enabled', { enabled });
  if (error) console.error('[setSoundEnabled]', error);
}

// The "MASA DƏYİŞDİ" slip at the stations. Only the admin reads it: the move
// trigger checks it in the database, so no till needs to know. Null when the
// read failed — the switch must not show "on" for a restaurant that turned it off.
export async function fetchPrintTableMove(): Promise<boolean | null> {
  try {
    if (!_companyId) return null;
    const { data, error } = await supabase.from('companies').select('print_table_move').eq('id', _companyId).single();
    if (error || !data) return null;
    return data.print_table_move !== false;
  } catch { return null; }
}

// supabase/migrations/20261103_table_move_slip.sql
export async function setPrintTableMove(enabled: boolean): Promise<boolean> {
  const { error } = await supabase.rpc('set_print_table_move', { enabled });
  if (error) { console.error('[setPrintTableMove]', error); return false; }
  return true;
}

// Restoran or Mağaza for the till (lib/company-kind). The exe and the APK keep
// it with their settings; a signed-in till reads its own row. Null when the
// read failed: the screen keeps what it has, so a blip never turns a shop's
// till back into a restaurant's in the middle of a sale.
export async function fetchCompanyKind(): Promise<CompanyKind | null> {
  const local = await fromSettings(s => s.kind ?? null);
  if (local !== null) return cleanKind(local);
  try {
    if (!_companyId) return null;
    const { data, error } = await supabase.from('companies').select('kind').eq('id', _companyId).single();
    if (error || !data) return null;
    return cleanKind(data.kind);
  } catch { return null; }
}

export async function fetchKassaEnabled(): Promise<boolean> {
  const local = await fromSettings(s => s.kassaEnabled);
  if (local !== null) return local;
  try {
    if (!_companyId) return true;
    const { data, error } = await supabase.from('companies').select('kassa_enabled').eq('id', _companyId).single();
    if (error || !data) return true;
    return data.kassa_enabled !== false;
  } catch { return true; }
}

export async function setKassaEnabled(enabled: boolean): Promise<{ error?: string }> {
  if (!enabled) {
    const { data } = await supabase.from('cash_shifts').select('id').eq('company_id', _companyId).is('closed_at', null).maybeSingle();
    if (data) return { error: 'Açıq növbə var — əvvəlcə növbəni bağlayın.' };
  }
  const { error } = await supabase.rpc('set_kassa_enabled', { enabled });
  if (error) console.error('[setKassaEnabled]', error);
  return {};
}

type LocalTableRow = RestaurantTable & { hall_id?: string | null };

/** The till's own copy keeps the rows as /api/public-tables sent them, with
 *  hall_id. Read as they were, every table sat in the first hall. */
export function localTables(rows: LocalTableRow[]): RestaurantTable[] {
  return rows.map(({ hall_id, ...t }) => ({ ...t, hallId: t.hallId ?? hall_id ?? undefined }));
}

export async function fetchTablesOrNull(opts?: ReadOpts): Promise<RestaurantTable[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    localTables(((await till.tables(companyId)) as { tables: LocalTableRow[] }).tables));
  if (local) return local;

  try {
    const { data, error } = await supabase.from('restaurant_tables').select('id, name, capacity, x, y, w, h, shape, hall_id').order('id');
    if (error || !data) return null;
    return data.map(r => ({
      id: r.id,
      name: r.name ?? `Masa ${r.id}`,
      capacity: r.capacity ?? 4,
      x: r.x ?? undefined,
      y: r.y ?? undefined,
      w: r.w ?? 100,
      h: r.h ?? 70,
      shape: (r.shape ?? 'rect') as 'rect' | 'round' | 'rect-v',
      hallId: r.hall_id ?? undefined,
    }));
  } catch { return null; }
}

/** fetchTablesOrNull, with a failed read as an empty list — for screens that
 *  only show it. A screen that keeps what it has on a failure uses the OrNull. */
export async function fetchTables(opts?: ReadOpts): Promise<RestaurantTable[]> {
  return (await fetchTablesOrNull(opts)) ?? [];
}

export async function createTable(name: string, capacity: number, shape: string = 'rect', w?: number, h?: number, hallId?: string | null): Promise<string | null> {
  const { data, error } = await supabase
    .from('restaurant_tables')
    .insert({ name, capacity, shape, w: w ?? null, h: h ?? null, hall_id: hallId ?? null, company_id: _companyId })
    .select('id')
    .single();
  if (error) { console.error('[createTable]', error); return error.message; }
  return null;
}

// Table writes answer with their error: the screen showed "saved" even when the
// write never landed (supabase returns its errors, it does not throw them).
async function tableUpdate(tag: string, id: number, patch: Record<string, unknown>): Promise<string | null> {
  try {
    const { error } = await supabase.from('restaurant_tables').update(patch).eq('id', id);
    if (error) { console.error(`[${tag}]`, error); return error.message; }
    return null;
  } catch (e) {
    console.error(`[${tag}]`, e);
    return 'Şəbəkə xətası — masa yadda saxlanmadı';
  }
}

export function updateTable(id: number, name: string, capacity: number): Promise<string | null> {
  return tableUpdate('updateTable', id, { name, capacity });
}

export function updateTableLayout(id: number, x: number, y: number, w: number, h: number, shape: string): Promise<string | null> {
  return tableUpdate('updateTableLayout', id, { x, y, w, h, shape });
}

export function moveTableToHall(id: number, hallId: string): Promise<string | null> {
  return tableUpdate('moveTableToHall', id, { hall_id: hallId });
}

export async function deleteTable(id: number): Promise<string | null> {
  const { error } = await supabase.from('restaurant_tables').delete().eq('id', id);
  if (error) {
    console.error('[deleteTable]', error);
    // Old orders keep the table's name (orders.table_name); an open one still
    // holds the table (table_delete_guard).
    return /table_has_open_order/.test(error.message) ? 'Aktiv sifarişi olan masanı silmək olmaz.' : error.message;
  }
  return null;
}

// ─── Zallar ───────────────────────────────────────────────────────────────────

export async function fetchHallsOrNull(opts?: ReadOpts): Promise<Hall[] | null> {
  const local = await fromLocal(opts, async (till, companyId) =>
    ((await till.tables(companyId)) as { halls: Hall[] }).halls);
  if (local) return local;

  try {
    const { data, error } = await supabase.from('halls').select('id, name, position').order('position').order('name');
    if (error || !data) return null;
    return data.map(r => ({ id: r.id, name: r.name, position: r.position ?? 0 }));
  } catch { return null; }
}

/** fetchHallsOrNull, with a failed read as an empty list — for screens that
 *  only show it. A screen that keeps what it has on a failure uses the OrNull. */
export async function fetchHalls(opts?: ReadOpts): Promise<Hall[]> {
  return (await fetchHallsOrNull(opts)) ?? [];
}

export async function createHall(name: string, position = 0): Promise<{ id?: string; error?: string }> {
  const { data, error } = await supabase
    .from('halls')
    .insert({ name, company_id: _companyId, position })
    .select('id')
    .single();
  if (error) {
    console.error('[createHall]', error);
    return { error: error.code === '23505' ? 'Bu adda zal artıq var.' : error.message };
  }
  return { id: data.id };
}

/** Saves every hall's position (from hallsMoved); the first error, or null. */
export async function saveHallOrder(halls: { id: string; position: number }[]): Promise<string | null> {
  const results = await Promise.all(
    halls.map(h => supabase.from('halls').update({ position: h.position }).eq('id', h.id)),
  );
  const failed = results.find(r => r.error)?.error;
  if (failed) {
    console.error('[saveHallOrder]', failed);
    return failed.message;
  }
  return null;
}

export async function renameHall(id: string, name: string): Promise<string | null> {
  const { error } = await supabase.from('halls').update({ name }).eq('id', id);
  if (error) {
    console.error('[renameHall]', error);
    return error.code === '23505' ? 'Bu adda zal artıq var.' : error.message;
  }
  return null;
}

/** Deletes the hall and the tables it shows (`tableIds`, asked for by the
 *  screen's confirm). The tables go in one statement, so a single open order
 *  (table_delete_guard) keeps them all and the hall. */
export async function deleteHall(id: string, tableIds: number[] = []): Promise<string | null> {
  if (tableIds.length > 0) {
    const { error } = await supabase.from('restaurant_tables').delete().in('id', tableIds);
    if (error) {
      console.error('[deleteHall tables]', error);
      return /table_has_open_order/.test(error.message) ? 'Bu zalda aktiv sifarişi olan masa var.' : error.message;
    }
  }
  const { error } = await supabase.from('halls').delete().eq('id', id);
  // 23503: restaurant_tables.hall_id still points here — the hall is not empty.
  if (error) {
    console.error('[deleteHall]', error);
    return error.code === '23503' ? 'Bu zalda masalar var — əvvəlcə onları köçürün və ya silin.' : error.message;
  }
  return null;
}

// Tables created before halls existed (or by a company whose first hall is only
// being made now) carry hall_id = null; adopt them into the hall being created.
export async function adoptOrphanTables(hallId: string): Promise<void> {
  try {
    await supabase.from('restaurant_tables').update({ hall_id: hallId }).is('hall_id', null);
  } catch (e) { console.error('[adoptOrphanTables]', e); }
}

// ─── Superadmin: Health report ────────────────────────────────────────────────

function toHealthReport(r: { id: number; run_at: string; problems: unknown }): HealthReport {
  return { id: r.id, runAt: r.run_at, problems: Array.isArray(r.problems) ? shownProblems(r.problems as HealthProblem[]) : [] };
}

/** The last nights, newest first; null when the read failed (not "no problems"). */
export async function fetchHealthReportsOrNull(limit = 14): Promise<HealthReport[] | null> {
  try {
    const { data, error } = await supabase.from('health_reports')
      .select('id, run_at, problems').order('run_at', { ascending: false }).limit(limit);
    if (error || !data) return null;
    return data.map(toHealthReport);
  } catch { return null; }
}

/** Runs the check now and saves it like a night's report. */
export async function runHealthReport(): Promise<{ report: HealthReport | null; error: string | null }> {
  try {
    const { data, error } = await supabase.rpc('save_health_report');
    if (error || !data) return { report: null, error: error?.message ?? 'no report' };
    return { report: toHealthReport(data), error: null };
  } catch (e) { return { report: null, error: String(e) }; }
}

// ─── Superadmin: Companies ────────────────────────────────────────────────────

export async function fetchCompanies(): Promise<{ id: string; name: string; slug: string; active: boolean; createdAt: string; expiresAt: string | null; ownerName: string | null; address: string | null; phone: string | null; timezone: string; parentId: string | null }[]> {
  try {
    const { data, error } = await supabase.from('companies').select('id, name, slug, active, created_at, expires_at, owner_name, address, phone, timezone, trashed_at, parent_id').is('trashed_at', null).order('created_at');
    if (error || !data) return [];
    return data.map(c => ({ id: c.id, name: c.name, slug: c.slug, active: c.active, createdAt: c.created_at, expiresAt: c.expires_at ?? null, ownerName: c.owner_name ?? null, address: c.address ?? null, phone: c.phone ?? null, timezone: c.timezone || DEFAULT_TZ, parentId: c.parent_id ?? null }));
  } catch { return []; }
}

export async function createCompany(name: string, slug: string, kind: CompanyKind = 'restaurant'): Promise<void> {
  try {
    await supabase.from('companies').insert(newCompanyRow(name, slug, kind));
  } catch (e) { console.error('[createCompany]', e); }
}

// Restoran or Mağaza, per company (lib/company-kind). Read on its own, not in
// fetchCompanies: a database without the column must still list the companies
// (20261104_company_groups.sql — one missing column emptied the whole list).
export async function fetchCompanyKinds(): Promise<Record<string, CompanyKind>> {
  try {
    const { data, error } = await supabase.from('companies').select('id, kind');
    if (error || !data) return {};
    return Object.fromEntries(data.map(c => [c.id, cleanKind(c.kind)]));
  } catch { return {}; }
}

// Superadmin only — companies_update refuses everyone else.
export async function updateCompanyKind(id: string, kind: CompanyKind): Promise<string | null> {
  const { error } = await supabase.from('companies').update({ kind }).eq('id', id);
  if (error) { console.error('[updateCompanyKind]', error); return error.message; }
  return null;
}

// Trash = soft delete. The company row and ALL its data (profiles, menu,
// orders, tables, shifts) stay untouched; only trashed_at is set. Real
// deletion happens solely in permanentlyDeleteCompany.
export async function fetchCompanyTrash(): Promise<TrashItem[]> {
  try {
    // auto-purge: anything in the bin longer than 30 days is gone for good
    await supabase.from('companies').delete().not('trashed_at', 'is', null).lt('trashed_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());
    const { data, error } = await supabase.from('companies').select('id, name, slug, active, created_at, expires_at, owner_name, address, phone, timezone, trashed_at').not('trashed_at', 'is', null).order('trashed_at', { ascending: false });
    if (error || !data) return [];
    return data.map(c => ({
      id: c.id,
      type: 'company',
      data: { id: c.id, name: c.name, slug: c.slug, active: c.active, expiresAt: c.expires_at ?? null, ownerName: c.owner_name ?? null, address: c.address ?? null, phone: c.phone ?? null, timezone: c.timezone || DEFAULT_TZ },
      deletedAt: c.trashed_at,
    }));
  } catch { return []; }
}

export async function trashCompany(companyId: string): Promise<string | null> {
  const { error } = await supabase.from('companies').update({ trashed_at: new Date().toISOString() }).eq('id', companyId);
  if (error) { console.error('[trashCompany]', error); return error.message; }
  return null;
}

export async function restoreCompany(item: TrashItem): Promise<void> {
  const { error } = await supabase.from('companies').update({ trashed_at: null }).eq('id', item.id);
  if (error) console.error('[restoreCompany]', error);
}

export async function permanentlyDeleteCompany(companyId: string): Promise<string | null> {
  const { error } = await supabase.from('companies').delete().eq('id', companyId);
  if (error) { console.error('[permanentlyDeleteCompany]', error); return error.message; }
  return null;
}

export async function toggleCompanyActive(id: string, active: boolean): Promise<void> {
  try {
    await supabase.from('companies').update({ active }).eq('id', id);
  } catch (e) { console.error('[toggleCompanyActive]', e); }
}

export async function updateCompanyName(id: string, name: string): Promise<void> {
  try {
    await supabase.from('companies').update({ name }).eq('id', id);
  } catch (e) { console.error('[updateCompanyName]', e); }
}

export async function updateCompanyExpiry(id: string, expiresAt: string | null): Promise<string | null> {
  const { error } = await supabase.from('companies').update({ expires_at: expiresAt }).eq('id', id);
  if (error) { console.error('[updateCompanyExpiry]', error); return error.message; }
  return null;
}

export async function updateCompanyProfile(id: string, ownerName: string, address: string, phone: string): Promise<string | null> {
  const { error } = await supabase.from('companies').update({ owner_name: ownerName, address, phone }).eq('id', id);
  if (error) { console.error('[updateCompanyProfile]', error); return error.message; }
  return null;
}

// Owner's own profile save — direct updates to companies are superadmin-only
// under RLS, so owners go through a security definer RPC like set_work_hours.
export async function updateMyCompanyProfile(name: string, ownerName: string, address: string, phone: string): Promise<void> {
  const { error } = await supabase.rpc('set_company_profile', { name_t: name, owner_name_t: ownerName, address_t: address, phone_t: phone });
  if (error) console.error('[updateMyCompanyProfile]', error);
}

// Timezone + working hours drive how the statistics "business day" is computed
export async function fetchCompanySettings(id: string): Promise<CompanySettings> {
  // The desktop till cannot read the companies row (see fromSettings), and the
  // default below starts the day at midnight — so Tarixçə counted orders taken
  // after midnight but before closing as today's.
  const local = await fromSettings(s => s.workClose != null ? s : null);
  if (local && id === _companyId) {
    return {
      timezone: local.timezone || DEFAULT_TZ,
      workOpen: local.workOpen || '00:00',
      workClose: local.workClose || '00:00',
    };
  }
  try {
    const { data, error } = await supabase.from('companies').select('timezone, work_open, work_close').eq('id', id).single();
    if (error || !data) return DEFAULT_SETTINGS;
    return {
      timezone: data.timezone || DEFAULT_TZ,
      workOpen: data.work_open || '00:00',
      workClose: data.work_close || '00:00',
    };
  } catch { return DEFAULT_SETTINGS; }
}

export async function updateCompanyHours(workOpen: string, workClose: string): Promise<void> {
  // RLS allows only superadmins to update companies — owners set their working
  // hours through a security definer RPC scoped to their own company.
  const { error } = await supabase.rpc('set_work_hours', { open_t: workOpen, close_t: workClose });
  if (error) console.error('[updateCompanyHours]', error);
}

export async function updateCompanyTimezone(id: string, timezone: string): Promise<string | null> {
  const { error } = await supabase.from('companies').update({ timezone }).eq('id', id);
  if (error) { console.error('[updateCompanyTimezone]', error); return error.message; }
  return null;
}

// Superadmin: which main məkan this company sits inside (lib/switch-company).
export async function updateCompanyParent(id: string, parentId: string | null): Promise<string | null> {
  const { error } = await supabase.from('companies').update({ parent_id: parentId }).eq('id', id);
  if (error) { console.error('[updateCompanyParent]', error); return error.message; }
  return null;
}

export async function fetchCompanyProfile(id: string): Promise<{ name: string; ownerName: string; address: string; phone: string } | null> {
  try {
    const { data, error } = await supabase.from('companies').select('name, owner_name, address, phone').eq('id', id).single();
    if (error || !data) return null;
    return { name: data.name ?? '', ownerName: data.owner_name ?? '', address: data.address ?? '', phone: data.phone ?? '' };
  } catch { return null; }
}

// The session caches the display name but not the login, so the profile modal
// reads it straight from the row — profiles_select allows id = auth.uid().
export async function fetchMyUsername(id: string): Promise<string> {
  try {
    const { data } = await supabase.from('profiles').select('username').eq('id', id).single();
    return data?.username ?? '';
  } catch { return ''; }
}

export async function verifyPassword(id: string, password: string): Promise<boolean> {
  try {
    const res = await fetch('/api/users/verify-password', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ id, password }),
    });
    const { valid } = await res.json();
    return !!valid;
  } catch { return false; }
}

// ─── Login events ─────────────────────────────────────────────────────────────

export type { LoginEvent };

// Null when the read failed, so the screen keeps what it shows.
export async function fetchLoginEvents(): Promise<LoginEvent[] | null> {
  try {
    const res = await fetch('/api/login-events', { headers: await authHeaders() });
    if (!res.ok) return null;
    const data = await res.json();
    return data.map(loginEventFromRow);
  } catch { return null; }
}

// ─── Superadmin: Users ────────────────────────────────────────────────────────

// Null when the read failed, so the screen keeps what it shows.
export async function fetchAllUsers(): Promise<{ id: string; username: string; name: string; role: string; companyId: string | null; active: boolean; createdAt: string; stationId: string | null }[] | null> {
  try {
    const res = await fetch('/api/users', { headers: await authHeaders() });
    if (!res.ok) return null;
    const data = await res.json();
    return data.map((u: Record<string, unknown>) => ({ id: u.id, username: u.username, name: u.name, role: u.role, companyId: u.company_id ?? null, active: u.active, createdAt: u.created_at, stationId: (u.station_id as string | null) ?? null }));
  } catch { return null; }
}

// ─── Owner: sex employees ─────────────────────────────────────────────────────
// Same /api/users endpoints the superadmin uses — the route decides what an owner
// may do (their own company, sellers and employees only). These just carry the sex.

export async function createEmployee(
  username: string, password: string, name: string, stationId: string,
): Promise<string | null> {
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ username, password, name, role: 'employee', stationId }),
  });
  if (!res.ok) {
    const { error } = await res.json();
    return error ?? 'Xəta baş verdi';
  }
  return null;
}

export async function updateEmployee(
  id: string,
  fields: { name?: string; username?: string; password?: string; stationId?: string },
): Promise<string | null> {
  const res = await fetch(`/api/users/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify(fields),
  });
  if (!res.ok) {
    const { error } = await res.json();
    return error ?? 'Xəta baş verdi';
  }
  return null;
}

export async function createUser(username: string, password: string, name: string, role: string, companyId: string | null): Promise<string | null> {
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ username, password, name, role, companyId }),
  });
  if (!res.ok) {
    const { error } = await res.json();
    return error ?? 'Xəta baş verdi';
  }
  return null;
}

export async function deleteUser(id: string): Promise<string | null> {
  const res = await fetch(`/api/users/${id}`, { method: 'DELETE', headers: await authHeaders() });
  if (!res.ok) {
    const { error } = await res.json();
    return error ?? 'Xəta baş verdi';
  }
  return null;
}

export async function toggleUserActive(id: string, active: boolean): Promise<void> {
  await fetch(`/api/users/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ active }),
  });
}

export async function updateUser(id: string, name: string, password: string): Promise<void> {
  await fetch(`/api/users/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ name, password }),
  });
}

export async function updateOwnerAccount(id: string, name: string, username: string, password?: string): Promise<string | null> {
  const res = await fetch(`/api/users/${id}`, {
    method: 'PATCH',
    headers: await authHeaders(),
    body: JSON.stringify({ name, username, ...(password ? { password } : {}) }),
  });
  if (!res.ok) {
    const { error } = await res.json();
    return error ?? 'Xəta baş verdi';
  }
  return null;
}

// ─── Cash shifts (kassa) ──────────────────────────────────────────────────────

function mapShift(r: {
  id: string; opened_at: string; opened_by: string; opening_cash: number;
  closed_at: string | null; closed_by: string | null;
  expected_cash: number | null; counted_cash: number | null;
  card_sales: number | null; counted_card: number | null; movements: unknown; edits?: unknown;
}): CashShift {
  return {
    id: r.id,
    openedAt: r.opened_at,
    openedBy: r.opened_by,
    openingCash: Number(r.opening_cash),
    closedAt: r.closed_at ?? undefined,
    closedBy: r.closed_by ?? undefined,
    expectedCash: r.expected_cash !== null ? Number(r.expected_cash) : undefined,
    countedCash: r.counted_cash !== null ? Number(r.counted_cash) : undefined,
    cardSales: r.card_sales !== null ? Number(r.card_sales) : undefined,
    countedCard: r.counted_card !== null ? Number(r.counted_card) : undefined,
    movements: Array.isArray(r.movements) ? (r.movements as ShiftMovement[]) : [],
    edits: Array.isArray(r.edits) ? (r.edits as ShiftEdit[]) : [],
  };
}

/**
 * The open shift; null when there is none; undefined when the read failed.
 *
 * Test Restoran, 2026-10-06: a failed read came back as null, so a seller on
 * Kassa or Tarixçə was thrown to Sifarişlər ("the admin closed the shift"),
 * or the whole till turned into "Növbəni aç", on any blip.
 */
export async function readOpenShift(opts?: ReadOpts): Promise<CashShift | null | undefined> {
  // A null shift is a real answer here — most of the day there is no open shift
  // — so this cannot use the `?? fall through` shape the others do.
  const till = localTill(opts);
  if (till && _companyId) {
    try {
      return ((await till.shift(_companyId)) as { shift: CashShift | null }).shift;
    } catch { /* broken local copy: ask the server */ }
  }

  try {
    const { data, error } = await supabase
      .from('cash_shifts').select('*')
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1).maybeSingle();
    if (error) return undefined;
    return data ? mapShift(data) : null;
  } catch { return undefined; }
}

/** readOpenShift, with a failed read as "no open shift". */
export async function fetchOpenShift(opts?: ReadOpts): Promise<CashShift | null> {
  return (await readOpenShift(opts)) ?? null;
}

export async function fetchShifts(limit = 60): Promise<CashShift[]> {
  try {
    const { data, error } = await supabase
      .from('cash_shifts').select('*')
      .order('opened_at', { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data.map(mapShift);
  } catch { return []; }
}

export async function openShift(openingCash: number, openedBy: string): Promise<CashShift | null> {
  // The till chooses the id and the opening time so a shift can begin with no
  // line at all: receipts and cash movements reference this id straight away,
  // and app/api/open-shift honours both when the insert is finally replayed.
  const shiftId = crypto.randomUUID();
  const openedAt = new Date().toISOString();
  const local = await toLocal(undefined, `shift:${shiftId}`, '/api/open-shift', {
    openingCash, openedBy, shiftId, openedAt,
  });
  if (local) {
    if (!local.ok) return fetchOpenShift();   // someone already opened one
    return { id: shiftId, openedAt, openedBy, openingCash, movements: [], edits: [] };
  }

  const { data, error } = await supabase
    .from('cash_shifts')
    .insert({ company_id: _companyId, opening_cash: openingCash, opened_by: openedBy })
    .select('*').single();
  if (error || !data) {
    // Unique index allows one open shift per company — if someone else just
    // opened one, join theirs instead of failing
    const existing = await fetchOpenShift();
    if (existing) return existing;
    console.error('[openShift]', error);
    return null;
  }
  return mapShift(data);
}

export async function addShiftMovement(shiftId: string, movement: ShiftMovement): Promise<void> {
  // The movement already carries the id an admin uses to correct it later, which
  // makes it exactly the right idempotency key — append_shift_movement appends
  // unconditionally, so a replay without one leaves the drawer short at close.
  const local = movement.id
    ? await toLocal(undefined, `movement:${movement.id}`, '/api/add-shift-movement', { shiftId, movement })
    : null;
  if (local) return;

  // Atomic jsonb append in the DB — concurrent movements can't overwrite each other
  const { error } = await supabase.rpc('append_shift_movement', { shift_id: shiftId, movement });
  if (error) console.error('[addShiftMovement]', error);
}

// ── Admin corrections ────────────────────────────────────────────────────────
// Each RPC applies the change and appends its audit entry in one statement, so
// a shift can never be edited without a trail. These return the error text
// instead of swallowing it: a correction that silently fails would leave the
// admin believing the books are fixed when they aren't.

export async function updateShiftMovement(
  shiftId: string, movementId: string, amount: number, reason: string, by: string,
): Promise<string | null> {
  const { error } = await supabase.rpc('update_shift_movement', {
    shift_id: shiftId, movement_id: movementId,
    new_amount: amount, new_reason: reason, by_name: by,
  });
  if (error) { console.error('[updateShiftMovement]', error); return error.message; }
  return null;
}

export async function deleteShiftMovement(
  shiftId: string, movementId: string, by: string,
): Promise<string | null> {
  const { error } = await supabase.rpc('delete_shift_movement', {
    shift_id: shiftId, movement_id: movementId, by_name: by,
  });
  if (error) { console.error('[deleteShiftMovement]', error); return error.message; }
  return null;
}

// Closed shifts only — expected_cash stays derived and is never passed in.
export async function correctShiftTotals(
  shiftId: string, countedCash: number, countedCard: number | null, by: string,
): Promise<string | null> {
  const { error } = await supabase.rpc('correct_shift_totals', {
    shift_id: shiftId,
    new_counted_cash: countedCash, new_counted_card: countedCard, by_name: by,
  });
  if (error) { console.error('[correctShiftTotals]', error); return error.message; }
  return null;
}

export async function closeShift(
  shiftId: string, expectedCash: number, countedCash: number, closedBy: string,
  cardSales?: number, countedCard?: number,
): Promise<void> {
  // The seller screen already refuses to close while the line is down or the
  // outbox is not empty — see handleCloseShift — so this lands locally and is
  // replayed within seconds, keeping the till's own record in step with what
  // was sent rather than a shift that reads open until the next pull.
  const local = await toLocal(undefined, `close:${shiftId}`, '/api/close-shift', {
    shiftId, expectedCash, countedCash, closedBy, cardSales, countedCard,
  });
  if (local) return;

  const { error } = await supabase
    .from('cash_shifts')
    .update({
      closed_at: new Date().toISOString(), closed_by: closedBy,
      expected_cash: expectedCash, counted_cash: countedCash,
      card_sales: cardSales ?? null, counted_card: countedCard ?? null,
    })
    .eq('id', shiftId)
    // A second close must not write over the first (app/api/close-shift).
    .is('closed_at', null);
  if (error) console.error('[closeShift]', error);
}

// Cash/card taken since the shift opened (paid orders only, by payment time —
// an order created yesterday but paid during this shift counts). cash_amount is
// net of change — i.e. exactly what went into the drawer.
/** Sales since the shift opened, or null when they could not be read — never
 *  zeros for a failure, which closing the shift would save as the takings. */
export async function fetchShiftSales(openedAt: string, opts?: ReadOpts & { shop?: boolean; closing?: boolean }): Promise<ShiftSales | null> {
  // Payments made during an outage exist only on this machine until they sync,
  // so a drawer reconciled against the server would read short by exactly what
  // the till took while the line was down.
  const local = await fromLocal(opts, (till, companyId) =>
    till.shiftSales(companyId, openedAt) as Promise<ShiftSales>);
  // This machine holds no returns: a shop's card returns come off the Terminal
  // figure from the server. Unread (no internet), Kassa still shows this
  // machine's sales and says returns are not in; a shift never closes on it.
  if (local && opts?.shop) {
    const back = await fetchReturnsOrNull(openedAt);
    if (back) return { ...local, card: Math.round((local.card - returnTotals(back).card) * 100) / 100 };
    return opts.closing ? null : local;
  }
  if (local) return local;

  try {
    const [data, courierCard] = await Promise.all([
      readAll(async (a, b) => supabase
        .from('orders')
        .select('cash_amount, card_amount, courier_debt, courier_cash, courier_card')
        .eq('status', 'ödənilib')
        .gte('paid_at', openedAt)
        .order('id').range(a, b)),
      // Courier settlements by card land on the bank terminal — see
      // app/api/public-shift-sales.
      readAll(async (a, b) => supabase
        .from('courier_payments')
        .select('amount')
        .eq('method', 'kart')
        .gte('created_at', openedAt)
        .order('id').range(a, b)),
    ]);
    if (!data) return null;
    // As app/api/public-shift-sales: without the courier card part the Terminal
    // figure is short by all of it, and closing the shift saved it (2026-10-09).
    if (!courierCard) return null;
    // A shop's card returns since the shift opened (lib/returns), as the route.
    const back = await fetchReturnsOrNull(openedAt);
    if (!back) return null;
    return shiftSales(data, courierCard, back.filter(r => r.pay === 'card'));
  } catch { return null; }
}

// ─── Maliyyə (owner's money accounts, admin only) ─────────────────────────────

export interface FinanceData {
  /** Deleted accounts too: lib/finance tells them apart. */
  accounts: FinanceAccount[];
  transactions: FinanceTransaction[];
  sources: FinanceSource[];
  /** Shifts closed since the first account was set to take shift money, and the open one:
   *  its inkassasiya counts already, and its opening cash is what a new cash
   *  account starts from. */
  shifts: CashShift[];
  /** The newest closed month. Lines and shifts are read from its end on only. */
  closing?: FinanceClosing;
}

/** Everything Maliyyə counts with, or null when any part could not be read — a
 *  balance from half the rows must not reach the screen. */
export async function fetchFinance(): Promise<FinanceData | null> {
  try {
    // The newest closing first: it says from when the rest has to be read.
    const { data: closed, error: closedError } = await supabase.from('finance_closings')
      .select('month, until, moved').order('month', { ascending: false }).limit(1).maybeSingle();
    if (closedError) return null;
    const until = closed ? new Date(closed.until).toISOString() : undefined;

    const [accounts, transactions, sources] = await Promise.all([
      readAll(async (a, b) => supabase.from('finance_accounts')
        .select('id, name, kind, opening_balance, active, created_at, edits, deleted_at, deleted_by').order('created_at').order('id').range(a, b)),
      readAll(async (a, b) => {
        const q = supabase.from('finance_transactions')
          .select('id, kind, account_id, to_account_id, amount, category, note, happened_at, created_by, edits, deleted_at, deleted_by');
        // Deleted lines of any age: Silinənlər lists them all.
        return (until ? q.or(`happened_at.gte.${until},deleted_at.not.is.null`) : q)
          .order('happened_at', { ascending: false }).order('id').range(a, b);
      }),
      readAll(async (a, b) => supabase.from('finance_sources')
        .select('kind, account_id, from_at').order('from_at').order('id').range(a, b)),
    ]);
    if (!accounts || !transactions || !sources) return null;

    const first = sources.filter(s => s.account_id).map(s => new Date(s.from_at as string).toISOString()).sort()[0];
    const since = first && until && until > first ? until : first;
    const shifts = await readAll(async (a, b) => {
      const q = supabase.from('cash_shifts').select('*');
      return (since ? q.or(`closed_at.gte.${since},closed_at.is.null`) : q.is('closed_at', null))
        .order('opened_at', { ascending: false }).order('id').range(a, b);
    });
    if (!shifts) return null;

    return {
      accounts: accounts.map(a => ({
        id: a.id, name: a.name, kind: a.kind as AccountKind, openingBalance: Number(a.opening_balance),
        active: a.active, createdAt: a.created_at, edits: Array.isArray(a.edits) ? (a.edits as AccountEdit[]) : [],
        deletedAt: a.deleted_at ?? undefined, deletedBy: a.deleted_by ?? undefined,
      })),
      transactions: transactions.map(t => ({
        id: t.id, kind: t.kind as FinanceTransaction['kind'], accountId: t.account_id,
        toAccountId: t.to_account_id ?? undefined, amount: Number(t.amount),
        category: t.category ?? undefined, note: t.note ?? undefined,
        happenedAt: t.happened_at, createdBy: t.created_by ?? undefined,
        edits: Array.isArray(t.edits) ? (t.edits as TransactionEdit[]) : [],
        deletedAt: t.deleted_at ?? undefined, deletedBy: t.deleted_by ?? undefined,
      })),
      sources: sources.map(s => ({ kind: s.kind as SourceKind, accountId: s.account_id ?? undefined, fromAt: s.from_at })),
      shifts: shifts.map(mapShift),
      closing: closed && until ? {
        month: closed.month, until, moved: (closed.moved ?? {}) as Record<string, number>,
      } : undefined,
    };
  } catch { return null; }
}

/** A closed month's lines as they were saved, or null when they could not be read. */
export async function fetchFinanceClosing(month: string): Promise<FinanceEntry[] | null> {
  try {
    const { data, error } = await supabase.from('finance_closings').select('entries').eq('month', month).maybeSingle();
    if (error) return null;
    return (Array.isArray(data?.entries) ? data.entries as FinanceEntry[] : []).map(e => ({ ...e, closed: true }));
  } catch { return null; }
}

/** Saves the months that are due, oldest first. A month already saved (a second tab) is kept as it is. */
export async function saveFinanceClosings(closings: FinanceClosing[], closedBy: string): Promise<string | null> {
  for (const c of closings) {
    const { error } = await supabase.from('finance_closings').upsert({
      company_id: _companyId, month: c.month, until: c.until, moved: c.moved,
      entries: c.entries ?? [], closed_by: closedBy,
    }, { onConflict: 'company_id,month', ignoreDuplicates: true });
    if (error) { console.error('[saveFinanceClosings]', error); return error.message; }
  }
  return null;
}

function financeError(error: { code?: string; message: string }): string {
  if (error.code === 'FN001') return 'Bu tarix bağlanmış aya düşür. Bağlanmış aya yazı əlavə etmək və ya oradan silmək olmur.';
  if (error.code === '23505') return 'Bu adda hesab artıq var.';
  if (error.code === '23503') return 'Bu hesabda əməliyyat var — silmək olmur. Hesabı söndürün.';
  return error.message;
}

export async function createFinanceAccount(name: string, kind: AccountKind, openingBalance: number, createdBy: string): Promise<string | null> {
  const { error } = await supabase.from('finance_accounts')
    .insert({ company_id: _companyId, name: name.trim(), kind, opening_balance: openingBalance, created_by: createdBy });
  if (error) { console.error('[createFinanceAccount]', error); return financeError(error); }
  return null;
}

export async function updateFinanceAccount(id: string, patch: { name: string; kind: AccountKind; openingBalance: number; active: boolean }): Promise<string | null> {
  const { error } = await supabase.from('finance_accounts')
    .update({ name: patch.name.trim(), kind: patch.kind, opening_balance: patch.openingBalance, active: patch.active })
    .eq('id', id);
  if (error) { console.error('[updateFinanceAccount]', error); return financeError(error); }
  return null;
}

/** Marks an account deleted. Only one nothing ever touched; one with history is refused (switch it off instead). */
export async function deleteFinanceAccount(id: string, by: string): Promise<string | null> {
  const { error } = await supabase.from('finance_accounts')
    .update({ deleted_at: new Date().toISOString(), deleted_by: by }).eq('id', id).is('deleted_at', null);
  if (error) { console.error('[deleteFinanceAccount]', error); return financeError(error); }
  return null;
}

/**
 * Makes the accounts every restaurant starts with, once (finance_defaults in
 * the database decides what is missing). Says what it made, or null when it
 * could not: the page then shows what there is.
 */
export async function ensureFinanceDefaults(createdBy: string): Promise<'all' | 'inkassasiya' | 'none' | null> {
  try {
    const { data, error } = await supabase.rpc('finance_defaults', { p_company_id: _companyId, p_by: createdBy });
    if (error) { console.error('[ensureFinanceDefaults]', error); return null; }
    return data === 'all' || data === 'inkassasiya' ? data : 'none';
  } catch { return null; }
}

/** From now on, closed shifts' cash (or card) money, or inkassasiya as it is written, goes to this account; null turns it off. */
export async function setFinanceSource(kind: SourceKind, accountId: string | null, createdBy: string): Promise<string | null> {
  const { error } = await supabase.from('finance_sources')
    .insert({ company_id: _companyId, kind, account_id: accountId, created_by: createdBy });
  if (error) { console.error('[setFinanceSource]', error); return error.message; }
  return null;
}

/** `t.id` comes from the form, so pressing save again after a lost reply keeps one row. */
export async function addFinanceTransaction(t: FinanceTransaction): Promise<string | null> {
  const { error } = await supabase.from('finance_transactions').upsert({
    id: t.id, company_id: _companyId, kind: t.kind, account_id: t.accountId, to_account_id: t.toAccountId ?? null,
    amount: t.amount, category: t.category || null, note: t.note || null,
    happened_at: t.happenedAt, created_by: t.createdBy ?? null,
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) { console.error('[addFinanceTransaction]', error); return error.code === 'FN001' ? financeError(error) : error.message; }
  return null;
}

/**
 * Corrects a typed line: amount, account(s), category, note, date. Its kind
 * stays; the database writes what changed, by whom and when, on the line.
 */
export async function updateFinanceTransaction(t: FinanceTransaction): Promise<string | null> {
  const { data, error } = await supabase.from('finance_transactions').update({
    account_id: t.accountId, to_account_id: t.kind === 'transfer' ? t.toAccountId ?? null : null,
    amount: t.amount, category: t.category || null, note: t.note || null, happened_at: t.happenedAt,
  }).eq('id', t.id).is('deleted_at', null).select('id');
  if (error) { console.error('[updateFinanceTransaction]', error); return error.code === 'FN001' ? financeError(error) : error.message; }
  // No row: deleted meanwhile (another tab), or not ours.
  if (!data || data.length === 0) return 'Bu yazı artıq silinib və ya tapılmadı. Səhifəni yeniləyin.';
  return null;
}

/**
 * Statistika's Xərc: Maliyyə's expense total for [from, to), read the way
 * Maliyyə reads it (the open months counted, the closed ones as saved).
 * Null when any part could not be read: a half sum is not a number to show.
 */
export async function fetchFinanceExpense(from: string, to: string): Promise<number | null> {
  try {
    const data = await fetchFinance();
    if (!data) return null;
    const open = financeEntries(data.transactions, data.shifts, data.sources, data.closing);
    let closed: FinanceEntry[] = [];
    if (data.closing && Date.parse(from) < Date.parse(data.closing.until)) {
      const { data: rows, error } = await supabase.from('finance_closings').select('entries').gt('until', from);
      if (error || !rows) return null;
      closed = rows.flatMap(r => (Array.isArray(r.entries) ? r.entries as FinanceEntry[] : []));
    }
    return expenseBetween(open, closed, from, to);
  } catch { return null; }
}

/** Marks the line deleted. It is never erased: the database keeps it, with who and when, for Silinənlər. */
export async function deleteFinanceTransaction(id: string, by: string): Promise<string | null> {
  const { error } = await supabase.from('finance_transactions')
    .update({ deleted_at: new Date().toISOString(), deleted_by: by }).eq('id', id).is('deleted_at', null);
  if (error) { console.error('[deleteFinanceTransaction]', error); return error.code === 'FN001' ? financeError(error) : error.message; }
  return null;
}
