// Kitchen printing, driven by the POS itself.
//
// The old design was a separate program (agent/) on the restaurant's network
// holding a service-role key. That key bypasses every RLS policy for every
// company, so it could never be shipped to a customer's machine. Here the
// desktop shell *is* the POS: it is already signed in as a waiter, so it claims
// only its own restaurant's tickets, and the machine-specific part — putting
// bytes on a socket — is the one thing it asks the native side to do.
//
// Runs inside the Electron shell or the Android app (lib/android-bridge.ts).
// A plain browser cannot reach the network printers; it collects only the
// tickets of sexes set to "USB", and only with a USB printer plugged in, so the
// same bundle is safe on the tablets and phones that will never see a printer.
// The apps likewise leave the "USB" sexes alone with no printer of their own.

import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { markPrinted, wasPrinted } from './printed-jobs';
import { URGENT_SAFETY_NET_MS, listenTill, tillSignalUp, timerDue } from './till-signal';
import { type TicketPayload } from './escpos';
import { buildStationTicketRaster } from './station-ticket';
import { tillPost } from './till-write';
import { siteGet } from './till-data';
import { tableTitle } from './order-place';
import { prepLines, stationsForItem } from './stations';
import { isUsbPrinter } from './station-printer';
import { isWebUSBAvailable, ownsUsbTickets, printRawToUsb, usbPrinterReady } from './printer';
import { claimPending } from './print-claim';
import { installAndroidBridge } from './android-bridge';
import { stationIdsAt } from './printer-mac';
import type { MenuItem, OrderItem, Station } from '@/types';

// The Android app's printers become posNative here, before anything below asks.
installAndroidBridge();

/**
 * The switches an owner flips in the admin panel, as the till sees them.
 *
 * Kept on the machine rather than read from the companies row, which RLS will
 * not show a terminal that has no session — see app/api/public-settings.
 */
export interface TillSettings {
  tablesEnabled: boolean;
  deliveryEnabled: boolean;
  kassaEnabled: boolean;
  printReceipt: boolean;
  soundEnabled: boolean;
  menuOnly: boolean;
  logoUrl: string | null;
  brandColor: string | null;
  /** Business-day settings. Missing on a till that pulled before they existed. */
  timezone?: string | null;
  workOpen?: string | null;
  workClose?: string | null;
  /** Who needs a manager's PIN for what (lib/till-rules). Missing = all free. */
  tillRules?: unknown;
  /** Sifariş növləri as companies.order_types holds them (lib/order-types). */
  orderTypes?: unknown;
  serviceCharge?: unknown;
  /** Restoran or Mağaza (lib/company-kind). Missing on a till that pulled before it existed. */
  kind?: string;
}

/** The till's local database, present only in a build that ships the app. */
export interface TillDb {
  /** The site whose /api routes the outbox replays against. */
  origin(): Promise<{ origin: string }>;
  /** The terminal link this machine was set up with, as JSON. See lib/terminal-link.ts. */
  link(): Promise<{ link: string | null }>;
  setLink(value: string | null): Promise<unknown>;
  /** Pull menu photographs onto the disk so they render offline. See lib/till-image.ts. */
  cacheImages(urls: string[]): Promise<{ cached: number }>;
  /** The company's on/off switches, as last pulled. See app/api/public-settings. */
  settings(companyId: string): Promise<{ settings: TillSettings | null }>;
  putSettings(companyId: string, settings: TillSettings): Promise<unknown>;
  /**
   * A request to the site, made by the main process.
   *
   * The page is served from app://till, so a fetch to possiblle.com is
   * cross-origin and the browser refuses it before it leaves. This is the only
   * way out; see the handler in electron/till-ipc.ts.
   */
  api(
    path: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ): Promise<{ ok: boolean; status: number; body: string }>;
  menu(companyId: string): Promise<unknown>;
  categories(companyId: string): Promise<unknown>;
  tables(companyId: string): Promise<unknown>;
  staff(companyId: string): Promise<unknown>;
  couriers(companyId: string): Promise<unknown>;
  modifiers(companyId: string): Promise<unknown>;
  stations(companyId: string): Promise<unknown>;
  nextOrderNumber(companyId: string): Promise<{ orderNumber: number }>;
  stationReady(companyId: string): Promise<unknown>;
  orders(companyId: string, opts?: unknown): Promise<unknown>;
  shift(companyId: string): Promise<unknown>;
  shiftSales(companyId: string, openedAt: string): Promise<unknown>;
  /** Courier settlements in [from, to), split nağd/kart. */
  courierCollections(companyId: string, from: string, to: string): Promise<unknown>;

  putReference(table: string, companyId: string, rows: unknown): Promise<unknown>;
  putOrders(companyId: string, orders: unknown): Promise<unknown>;
  putStationReady(companyId: string, rows: unknown): Promise<unknown>;
  putShift(companyId: string, shift: unknown): Promise<unknown>;

  /** Apply one write locally and record it for Supabase. See lib/till-write.ts. */
  write(id: string, kind: string, body: unknown, companyId: string): Promise<{ ok: boolean; error?: string }>;
  outbox(): Promise<{ pending: number }>;
  /** Oldest first — the order Supabase has to see them in. */
  outboxList(): Promise<{ entries: OutboxEntry[] }>;
  outboxDrop(id: string): Promise<unknown>;
  outboxAttempted(id: string): Promise<unknown>;
}

/** One write the till has made that Supabase has not seen. */
export interface OutboxEntry {
  id: string;
  seq: number;
  /** The API route that will replay it, or a `supabase:` marker. */
  kind: string;
  body: unknown;
  companyId: string | null;
  queuedAt: string;
  attempts: number;
}

export interface PosNative {
  isDesktop: true;
  print(ip: string, port: number, bytes: Uint8Array, timeoutMs?: number, avoid?: string[]): Promise<void>;
  /** Network printers answering on port 9100. Absent in installers before 0.3.7. */
  scanPrinters?(): Promise<string[]>;
  /** A kitchen printer found at a new IP (electron/printer-find.ts). Absent in older installers. */
  onPrinterMoved?(cb: (moved: { from: string; to: string }) => void): () => void;
  // A receipt printer on the Android device itself (android/…/LocalPrinters.java).
  // Android only, and absent in APKs built before it.
  usbPrinters?(): Promise<LocalPrinter[]>;
  printUsb?(id: string, bytes: Uint8Array): Promise<void>;
  btPrinters?(): Promise<LocalPrinter[]>;
  printBt?(id: string, bytes: Uint8Array): Promise<void>;
  // Absent when the shell was pointed at a website with --url=: that build is
  // the web app in a window and still reads through the API routes.
  till?: TillDb;
  /** Give the window keyboard focus back (lib/exe-focus). Absent in older installers. */
  focusWindow?(): Promise<void>;
  /** The clipboard's text (lib/paste.ts). Exe only; absent in older installers. */
  readClipboard?(): Promise<string>;
  // Absent in installers built before the updater existed.
  update?: {
    status(): Promise<DesktopUpdate | null>;
    onReady(cb: (status: DesktopUpdate) => void): () => void;
    install(): Promise<void>;
  };
}

/** A USB printer ("vid:pid") or a paired Bluetooth one (its address), and its name. */
export interface LocalPrinter {
  id: string;
  name: string;
}

/** A downloaded update. `required` when it was already waiting as the app opened. */
export interface DesktopUpdate {
  version: string;
  required: boolean;
  /** False on Android: after the install the waiter opens the app again. */
  reopens?: boolean;
}

declare global {
  interface Window {
    posNative?: PosNative;
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.posNative?.isDesktop === true;
}

/** A plain browser that may have the till's USB printer — see the header. */
function isBrowserUsbTill(): boolean {
  return typeof window !== 'undefined' && !window.posNative && isWebUSBAvailable();
}

/** This till collects kitchen tickets: the exe and Android app all of them, a browser its USB sexes'. */
export function collectsTickets(): boolean {
  return isDesktop() || isBrowserUsbTill();
}

const MAX_ATTEMPTS = 5;
const POLL_MS = 15_000;   // safety net under the realtime push
const LINK_POLL_MS = 4_000; // a linked till has no push, so this is how tickets arrive
const CLAIM_LIMIT = 10;

interface ClaimedJob {
  id: string;
  station_id: string | null;
  order_id: string;
  kind: string;
  payload: TicketPayload;
  attempts: number;
}

type StationPrinter = { ip: string | null; port: number; name: string };
// Tables and halls, for what the room calls a table: "Terras · Masa 5".
type Places = {
  tables: { id: number; name: string; hallId?: string }[];
  halls: { id: string; name: string }[];
};
type TableRow = { id: number; name: string; hall_id?: string | null };

function toPlaces(tables: TableRow[], halls: Places['halls']): Places {
  return { tables: tables.map(t => ({ id: t.id, name: t.name, hallId: t.hall_id ?? undefined })), halls };
}

type Outcome =
  | { result: 'printed' }
  | { result: 'release' }
  | { result: 'failed'; attempts: number; error: string; giveUp: boolean };

/**
 * Who this till is to the server when it collects tickets.
 *
 * A signed-in till claims under its session, through RLS. A till opened with
 * only its terminal link has no session — RLS hands it nothing, and its sexes
 * never printed — so it goes through token-gated routes instead.
 */
export type PrintAuth =
  | { kind: 'session'; companyId: string }
  | { kind: 'link'; companyId: string; token: string };

interface JobSource {
  /** `only`: just these sexes' tickets, the rest left for another till. */
  claim(only?: string[]): Promise<ClaimedJob[] | null>;
  stations(): Promise<Map<string, StationPrinter>>;
  /** Table and hall names, for putting on the ticket in place of the bare id. */
  tables(): Promise<Places>;
  report(id: string, outcome: Outcome): Promise<void>;
}

const sessionSource = (companyId: string): JobSource => ({
  async claim(only) {
    if (only) {
      const res = await claimPending(supabase, companyId, CLAIM_LIMIT, only);
      if (res.status === 401) { await loginRejected(); return null; }
      if ('error' in res) { console.error('[print] claim', res.error); return null; }
      return res.jobs as unknown as ClaimedJob[];
    }
    const { data, error, status } = await supabase.rpc('claim_print_jobs', { p_limit: CLAIM_LIMIT });
    // The server no longer takes this till's login. Asking again every 15 s
    // changes nothing — the phone till did that for an hour, printing nothing
    // and saying nothing (Test Restoran, 2026-10-21).
    if (status === 401) { await loginRejected(); return null; }
    if (error) { console.error('[print] claim', error.message); return null; }
    return (data ?? []) as ClaimedJob[];
  },
  async stations() {
    const { data } = await supabase.from('stations').select('id, name, printer_ip, printer_port');
    const next = new Map<string, StationPrinter>();
    for (const s of data ?? []) {
      next.set(s.id as string, {
        ip: (s.printer_ip as string | null) ?? null,
        port: (s.printer_port as number | null) ?? 9100,
        name: s.name as string,
      });
    }
    return next;
  },
  async tables() {
    const [t, h] = await Promise.all([
      supabase.from('restaurant_tables').select('id, name, hall_id'),
      supabase.from('halls').select('id, name').order('position').order('name'),
    ]);
    return toPlaces((t.data ?? []) as TableRow[], h.data ?? []);
  },
  async report(id, outcome) {
    await supabase.from('print_jobs').update(
      outcome.result === 'printed'
        ? { status: 'printed', printed_at: new Date().toISOString(), error: null }
        : outcome.result === 'release'
          ? { status: 'pending', claimed_at: null }
          : {
              status: outcome.giveUp ? 'failed' : 'pending',
              claimed_at: null,
              attempts: outcome.attempts,
              error: outcome.error,
            },
    ).eq('id', id);
  },
});

function linkSource(companyId: string, token: string): JobSource {
  return {
    async claim(only) {
      const res = await tillPost<{ ok: boolean; jobs?: ClaimedJob[]; error?: string }>(
        '/api/claim-print-jobs', { companyId, token, limit: CLAIM_LIMIT, stationIds: only });
      if (!res.ok) { console.error('[print] claim', res.error); return null; }
      return res.jobs ?? [];
    },
    async stations() {
      const next = new Map<string, StationPrinter>();
      for (const s of await fetchStationPrinters(companyId)) {
        next.set(s.id, { ip: s.printerIp, port: s.printerPort, name: s.name });
      }
      return next;
    },
    async tables() {
      const till = window.posNative?.till;
      const path = `/api/public-tables?companyId=${encodeURIComponent(companyId)}`;
      try {
        const body = till ? JSON.parse((await till.api(path)).body) : await (await siteGet(path)).json();
        const b = body as { tables?: TableRow[]; halls?: Places['halls'] };
        return toPlaces(b.tables ?? [], b.halls ?? []);
      } catch {
        return { tables: [], halls: [] };
      }
    },
    async report(id, outcome) {
      await tillPost('/api/report-print-job', { companyId, token, id, outcome });
    },
  };
}

export interface StationPrinterRow { id: string; name: string; printerIp: string | null; printerPort: number }

/** The sexes and their printers, read without a session. */
export async function fetchStationPrinters(companyId: string): Promise<StationPrinterRow[]> {
  const till = window.posNative?.till;
  const path = `/api/public-stations?companyId=${encodeURIComponent(companyId)}`;
  try {
    const body = till
      ? JSON.parse((await till.api(path)).body)
      : await (await siteGet(path)).json();
    return ((body as { stations?: StationPrinterRow[] }).stations ?? []);
  } catch {
    return [];
  }
}

/** Set one sex's printer IP from the till. null clears it. */
export async function saveStationPrinter(
  companyId: string, token: string, stationId: string, ip: string | null,
): Promise<boolean> {
  const res = await tillPost<{ ok: boolean }>('/api/update-station-printer', { companyId, token, stationId, ip });
  if (res.ok) stationCache = null;
  return res.ok;
}

let source: JobSource | null = null;

// What the seller page does when the login is gone for good: back to the login
// screen, where staff can see it and sign in again.
let onLoginLost: (() => void) | null = null;

// A login that only went stale — a phone asleep past its refresh — comes back
// with one refresh. One that was ended elsewhere does not, and only then is
// anyone sent to log in. No internet is not a lost login.
async function loginRejected(): Promise<void> {
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (data.session) return;
    if (error && isAuthRetryableFetchError(error)) return;
  } catch {
    return;
  }
  onLoginLost?.();
}

// Station rows change rarely, but an IP corrected mid-service must take effect
// without restarting the app — hence a short-lived cache rather than a load
// once at startup.
let stationCache: Map<string, StationPrinter> | null = null;
let stationCacheAt = 0;

async function stations() {
  if (stationCache && Date.now() - stationCacheAt < 60_000) return stationCache;
  if (!source) return new Map<string, StationPrinter>();
  stationCache = await source.stations();
  stationCacheAt = Date.now();
  return stationCache;
}

// Same short life as the stations: a table renamed mid-service shows up on the
// next ticket without a restart.
let tableCache: Places | null = null;
let tableCacheAt = 0;

async function tables() {
  if (tableCache && Date.now() - tableCacheAt < 60_000) return tableCache;
  if (!source) return { tables: [], halls: [] };
  tableCache = await source.tables();
  tableCacheAt = Date.now();
  return tableCache;
}

async function runJob(source: JobSource, job: ClaimedJob): Promise<void> {
  // Printed here before, its report lost: say so again, do not print again.
  if (wasPrinted(job.id)) return source.report(job.id, { result: 'printed' });

  const native = window.posNative;
  const station = job.station_id ? (await stations()).get(job.station_id) : undefined;

  // No printer configured for this station yet. The ticket is not lost — it
  // prints the moment an IP is set, and costs no attempt in the meantime.
  if (!station?.ip) return source.report(job.id, { result: 'release' });

  // Back into the queue, untouched, when this machine cannot print the job for
  // a reason that is nobody's fault and costs no attempt: a browser and a
  // network printer.
  if (!native && !isUsbPrinter(station.ip)) return source.report(job.id, { result: 'release' });

  try {
    const known = await tables();
    // The other sexes' printers: a search for this one, moved, must never
    // settle on one of them (two printers behind one Wi-Fi extender share a MAC).
    const others = [...(await stations()).values()].map(s => s.ip).filter((ip): ip is string => !!ip && ip !== station.ip);
    await printTo(native, station.ip, station.port,
      await buildStationTicketRaster(job.payload, id => tableTitle(known.tables, id, undefined, known.halls)), undefined, others);
  } catch (err) {
    const attempts = job.attempts + 1;
    const message = err instanceof Error ? err.message : String(err);
    // Five refusals and the seller screen shows a red badge on the order, so a
    // ticket that never came out is visible to the waiter instead of silently
    // lost. Short of that it goes back in the queue and the next poll retries.
    await source.report(job.id, {
      result: 'failed', attempts, error: message, giveUp: attempts >= MAX_ATTEMPTS,
    });
    console.error(`[print] ${job.kind} → ${station.name}: ${message}`);
    return;
  }
  // On paper: remembered first, so a report that fails is not a reprint, and
  // outside the catch, so it is not counted as a failed print either.
  markPrinted(job.id);
  await source.report(job.id, { result: 'printed' });
}

// ── Printing at the till ──────────────────────────────────────────────────────
// The queue above costs 5-10 seconds a ticket: the order has to reach Supabase,
// the trigger has to fire, and the till has to hear about it and claim it back.
// The till already has everything a ticket needs, and the printer is on its own
// network, so for a new order or an append it prints first and writes after.
//
// Each line that printed carries printedStationId, and the insert trigger
// records that station's job as already printed instead of queueing it (see
// 20261002_till_printed_tickets.sql). A station that did not print — no IP,
// printer off, unplugged — carries nothing, and its ticket goes through the
// queue exactly as before. So the worst a failure here costs is the old delay.
//
// Cancels, removals and table moves are untouched: they still come from the
// triggers, through the queue.

// Long enough for a printer on the LAN to answer, short enough that a waiter
// standing at a till whose kitchen printer is off is not kept waiting long.
const LOCAL_PRINT_MS = 1_500;

export interface KitchenTicket {
  companyId: string;
  kind: 'new' | 'append';
  orderNumber: number;
  table: number | null;
  courier: string | null;
  waiter: string | null;
  note: string | null;
  items: OrderItem[];
  menu: MenuItem[];
  tableName: (id: number) => string;
  /**
   * A sex with a printer did not take its ticket. The queue still tries again,
   * but the waiter is told now, not after the queue's tries (Natiq, 2026-12-01).
   */
  onMissed?: () => void;
}

/** The number this till's database will give the next order, or null off the desktop. */
export async function nextLocalOrderNumber(companyId: string): Promise<number | null> {
  const till = window.posNative?.till;
  if (!till?.nextOrderNumber) return null;
  try {
    const { orderNumber } = await till.nextOrderNumber(companyId);
    return Number.isInteger(orderNumber) && orderNumber > 0 ? orderNumber : null;
  } catch {
    return null;
  }
}

/**
 * Print a new order's (or an append's) kitchen tickets now, from the till.
 *
 * Returns the items with printedStationId set on every line whose ticket came
 * out. Never throws: anything that goes wrong leaves the line unmarked, and the
 * queue prints it.
 */
export async function printKitchenNow(t: KitchenTicket): Promise<OrderItem[]> {
  const native = window.posNative;
  if (!native?.till) return t.items;

  let stations: Station[];
  try {
    stations = ((await native.till.stations(t.companyId)) as { stations?: Station[] }).stations ?? [];
  } catch {
    return t.items;
  }
  if (stations.length === 0) return t.items;

  // Same split as the trigger: a dish with no sex prints nowhere, and a set's
  // parts each go to their own (prepLines).
  const menuById = new Map(t.menu.map(m => [String(m.id), m]));
  const groups = new Map<string, { i: number; line: OrderItem }[]>();
  t.items.forEach((oi, i) => {
    if (oi.noPrint || oi.removedAt) return;
    for (const { stationId, item } of prepLines(oi, menuById, stations)) {
      groups.set(stationId, [...(groups.get(stationId) ?? []), { i, line: item }]);
    }
  });

  const printed = new Map<number, Set<string>>();
  let missed = false;
  const at = new Date().toISOString();
  // One at a time: two stations often share one printer, and two tickets on
  // the same socket at once come out as one unreadable slip.
  for (const [stationId, lines] of groups) {
    const station = stations.find(s => s.id === stationId);
    if (!station?.printerIp) continue;
    const payload: TicketPayload = {
      kind: t.kind,
      station: station.name,
      orderNumber: t.orderNumber,
      table: t.table,
      courier: t.courier,
      waiter: t.waiter,
      note: t.note,
      at,
      items: lines
        .map(({ line }) => ({
          name: line.menuItem.name, qty: line.quantity, modifiers: line.modifiers ?? null,
          // A weighed dish prints "0.35 kq", not "0.35x" (lib/weight ticketQty).
          ...(line.menuItem.byWeight && !line.inSet ? { kg: true } : {}),
          ...(line.inSet ? { set: line.inSet.name, setQty: line.inSet.qty, setKey: line.inSet.key } : {}),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
    try {
      await printTo(native, station.printerIp, station.printerPort ?? 9100,
        await buildStationTicketRaster(payload, t.tableName), LOCAL_PRINT_MS);
      for (const { i } of lines) printed.set(i, (printed.get(i) ?? new Set()).add(stationId));
    } catch (err) {
      console.error(`[print] till → ${station.name}: ${err instanceof Error ? err.message : String(err)}`);
      // A "USB" sex on a device with no USB printer is not a missed ticket: the
      // till with the printer takes it from the queue. Only a printer this
      // machine should reach and could not is worth the red warning.
      if (!isUsbPrinter(station.printerIp) || await usbPrinterReady()) missed = true;
    }
  }
  if (missed) t.onMissed?.();

  // printedStationId alone is what a server from before printed_station_ids
  // reads, so a line that went to one sex still carries it.
  return t.items.map((oi, i) => {
    const done = [...(printed.get(i) ?? [])];
    if (done.length === 0) return oi;
    return { ...oi, printedStationIds: done, ...(done.length === 1 ? { printedStationId: done[0] } : {}) };
  });
}

export interface NoteTicket {
  companyId: string;
  orderNumber: number;
  table: number | null;
  courier: string | null;
  waiter: string | null;
  note: string;
  // Every line the order has had, removed ones included: a station that printed
  // a dish since taken off still holds the order's ticket.
  items: OrderItem[];
  menu: MenuItem[];
  tableName: (id: number) => string;
}

/**
 * Print a QEYD slip — the note alone — at the stations holding this order's
 * ticket, or the first station if nothing was sent yet. The same choice
 * enqueue_note_ticket makes on the server.
 *
 * Returns the stations it came out at, for the server to record as printed.
 * Never throws: a station that did not print gets it through the queue.
 */
export async function printNoteNow(t: NoteTicket): Promise<string[]> {
  const native = window.posNative;
  if (!native?.till) return [];

  let stations: Station[];
  try {
    stations = ((await native.till.stations(t.companyId)) as { stations?: Station[] }).stations ?? [];
  } catch {
    return [];
  }
  if (stations.length === 0) return [];

  const menuById = new Map(t.menu.map(m => [String(m.id), m]));
  const ids = new Set<string>();
  for (const oi of t.items) {
    if (oi.noPrint) continue;
    for (const id of stationsForItem(oi, menuById, stations)) ids.add(id);
  }
  if (ids.size === 0) ids.add(stations[0].id);

  const printed: string[] = [];
  const at = new Date().toISOString();
  for (const stationId of ids) {
    const station = stations.find(s => s.id === stationId);
    if (!station?.printerIp) continue;
    const payload: TicketPayload = {
      kind: 'note', station: station.name, orderNumber: t.orderNumber,
      table: t.table, courier: t.courier, waiter: t.waiter, note: t.note, at, items: [],
    };
    try {
      await printTo(native, station.printerIp, station.printerPort ?? 9100,
        await buildStationTicketRaster(payload, t.tableName), LOCAL_PRINT_MS);
      printed.push(stationId);
    } catch (err) {
      console.error(`[print] till → ${station.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return printed;
}

/** A sex's ticket to wherever its printer is: the network, or this till's USB printer. */
function printTo(native: PosNative | undefined, ip: string, port: number, bytes: Uint8Array, timeoutMs?: number, avoid?: string[]): Promise<void> {
  if (isUsbPrinter(ip)) return printRawToUsb(bytes);
  if (!native) return Promise.reject(new Error('no network printing in a browser'));
  return native.print(ip, port, bytes, timeoutMs, avoid);
}

// A browser takes only what its own USB printer can print, and only while one
// is plugged in: a phone or tablet with Chrome has WebUSB too, and no printer,
// and must not take the kitchen's tickets and burn their attempts.
async function browserStations(): Promise<string[]> {
  const usb = [...(await stations())].filter(([, s]) => isUsbPrinter(s.ip)).map(([id]) => id);
  return usb.length && (await usbPrinterReady()) ? usb : [];
}

// The exe and the Android app take every sex's tickets, except that one with no
// printer of its own leaves the "USB" sexes to the till that has it. Undefined
// means all of them, as before.
async function nativeStations(): Promise<string[] | undefined> {
  if (await ownsUsbTickets()) return undefined;
  // Sexes that could not be read are no reason to stop collecting: the claim
  // below is also what notices a login the server no longer takes, and a ticket
  // whose sex is unknown goes back uncounted (runJob).
  let all: [string, StationPrinter][] = [];
  try { all = [...(await stations())]; } catch { /* as if none were USB */ }
  if (!all.some(([, s]) => isUsbPrinter(s.ip))) return undefined;
  return all.filter(([, s]) => s.ip && !isUsbPrinter(s.ip)).map(([id]) => id);
}

let draining = false;
// A push that lands mid-drain used to be dropped, and its ticket waited for the
// 15-second poll. Now it just asks the running drain to go round once more.
let drainAgain = false;
// Only while startKitchenPrinting is running: the seller page kicks the queue
// after every send, and a till that was refused (another company's session)
// must not start claiming through the default source.
let printingActive = false;
// When the queue was last asked, by anyone — the signal, the seller page's kick
// after a send, or the timer. The timer skips a tick the others just covered.
let lastDrainAt = 0;

export async function drainPrintQueue(): Promise<void> {
  const from = source;
  if (!collectsTickets() || !printingActive || !from) return;
  if (draining) { drainAgain = true; return; }
  draining = true;
  lastDrainAt = Date.now();
  try {
    do {
      drainAgain = false;
      const only = isDesktop() ? await nativeStations() : await browserStations();
      if (only?.length === 0) continue;
      const jobs = await from.claim(only);
      // Sequential, not Promise.all: one printer, and two tickets interleaved on
      // the same socket come out as one unreadable slip.
      for (const job of jobs ?? []) {
        await runJob(from, job);
      }
    } while (drainAgain);
  } finally {
    draining = false;
  }
}

// Call once from the seller screen. Returns the teardown.
export function startKitchenPrinting(auth: PrintAuth, loginLost?: () => void): () => void {
  if (!collectsTickets()) return () => {};

  source = auth.kind === 'session' ? sessionSource(auth.companyId) : linkSource(auth.companyId, auth.token);
  onLoginLost = loginLost ?? null;
  stationCache = null;
  tableCache = null;
  printingActive = true;

  void drainPrintQueue();

  // The exe found a sex's printer at a new IP and printed there. Save it, so
  // admin shows it and the other tills go straight to it.
  const unmoved = window.posNative?.onPrinterMoved?.(m => void savePrinterMove(auth, m));

  // Realtime only reaches a signed-in till: print_jobs is behind RLS, and a
  // linked till's socket would sit there hearing nothing. It polls faster instead.
  const channel = auth.kind === 'session'
    ? supabase
        .channel('desktop-print-jobs')
        .on('postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'print_jobs', filter: `company_id=eq.${auth.companyId}` },
          () => void drainPrintQueue())
        .subscribe()
    : null;

  // A linked till hears about tickets on the restaurant's signal instead — see
  // lib/till-signal.ts. Without it, it asked the site every 4 s all day.
  const unlisten = auth.kind === 'session'
    ? null
    : listenTill(auth.companyId, kind => { if (kind === 'print') void drainPrintQueue(); });

  // Realtime sockets die quietly on sleep and Wi-Fi drops. Polling is the floor
  // under that: a ticket may be late, but it is never lost. A linked till whose
  // signal is up only asks every three minutes; with it down, every 4 s as before.
  const timer = setInterval(() => {
    if (channel || timerDue(lastDrainAt, Date.now(), tillSignalUp(), URGENT_SAFETY_NET_MS)) void drainPrintQueue();
  }, channel ? POLL_MS : LINK_POLL_MS);

  return () => {
    printingActive = false;
    onLoginLost = null;
    clearInterval(timer);
    if (channel) void supabase.removeChannel(channel);
    unlisten?.();
    unmoved?.();
  };
}

/** Every sex that printed at `from` now prints at `to`. */
async function savePrinterMove(auth: PrintAuth, { from, to }: { from: string; to: string }): Promise<void> {
  try {
    if (auth.kind === 'session') {
      await supabase.from('stations').update({ printer_ip: to })
        .eq('company_id', auth.companyId).eq('printer_ip', from);
    } else {
      const rows = await fetchStationPrinters(auth.companyId);
      for (const id of stationIdsAt(rows, from)) await saveStationPrinter(auth.companyId, auth.token, id, to);
    }
  } catch (e) {
    // The exe keeps printing at the new address until it restarts anyway.
    console.error('[print] saving the moved printer', e);
  }
  stationCache = null;
}
