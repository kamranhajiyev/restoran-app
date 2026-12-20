'use client';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  PanelLeftClose, PanelLeftOpen, LogOut, X,
  Receipt, Coffee, ShoppingBag, UtensilsCrossed,
  ShoppingCart, ChevronLeft, ChevronRight, ChevronDown, Wallet,
  History, Search, Delete, KeyRound, Trash2, Check, Bell, BellOff, Printer, CloudOff,
  Bike, Tag, List, RefreshCw, RotateCcw,
} from 'lucide-react';
import { getSession, logout, validateSession, loginAfterCheck, clearLocalSession, homeFor } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { pinKey } from '@/lib/pin-keys';
import {
  addOrder, addItemsToOrder, removeOrderItems, splitOrder, fetchOrders, fetchOrdersOrNull, fetchOrdersCount, updateOrderStatus, cancelOrder, moveOrderTable, setCompanyContext,
  fetchTablesEnabled, fetchDeliveryEnabled, fetchKassaEnabled, fetchCompanyKind, fetchOrderNumber, noteReturnInLocalShift, fetchLowStockForTill,
  recordReturn, fetchSaleForReturn, fetchReturnsOrNull, fetchOpenShift, fetchShifts, openShift, closeShift, addShiftMovement, fetchShiftSales,
  fetchCompanySettings, verifyStaffPin, verifyStaffCard, getDeviceId, fetchPrintReceipt, setPrintReceiptEnabled, fetchBranding,
  fetchSoundEnabled, fetchFailedPrintOrders, retryPrintJobs,
  fetchStations, fetchStationReady, fetchStationReadyOrNull, type StationReady,
  fetchCouriersWithBalance, addCourierPayment, fetchCourierCollections, changeOrderCourier,
  fetchMenuOrNull, fetchCategoriesOrNull, fetchTablesOrNull, fetchHallsOrNull, fetchStaffAndRulesOrNull, fetchModifierGroupsOrNull, readOpenShift,
  fetchTillRules, markBillPrinted, fetchSaleSettings,
} from '@/lib/store';
import { jsonOrNull, keepCategory, listOrNull, salesOrNull, shiftOrUnknown } from '@/lib/keep-on-fail';
import { menuIndex, lineReady, readyStationIds } from '@/lib/stations';
import { unlockSound, armSoundOnFirstGesture, playOrderReady } from '@/lib/sound';
import { applyBrand, rememberLogo, rememberedLogo } from '@/lib/branding';
import { orderClosedAt } from '@/lib/order-items';
import { CompanySettings, DEFAULT_SETTINGS, keepSettings, businessDay, businessToday, businessDayStartUtc, tzTime } from '@/lib/business-day';
import { courierOwed, type Collections, type ShiftSales } from '@/lib/courier-pending';
import { pickableCouriers, settleableCouriers } from '@/lib/couriers';
import { historyTotals, ordersOfShift, shiftLoadWindow, shiftTotals, shiftsOfDay, shiftWindow, type HistoryShift } from '@/lib/history-shifts';
import { CashShift, Category, Courier, CourierPayMethod, CourierPendingOrder, Hall, MenuItem, ModifierGroup, Order, OrderItem, OrderStatus, RestaurantTable, SelectedModifier, ShiftMovement, Staff, Station, isOrderOpen } from '@/types';
import InstallPWA from '@/components/InstallPWA';
import { connectPrinter, disconnectPrinter, selectPrinter, printBill, printReceipt, printHistoryReport, openCashDrawer, printReturnReceipt } from '@/lib/printer';
import { cashGiven } from '@/lib/cash-given';
import { historyReport, historyReportLines } from '@/lib/history-report';
import { itemSales, itemSalesAfterReturns, itemSalesLines, shownSizes } from '@/lib/item-sales';
import { installExeFocusFix } from '@/lib/exe-focus';
import { collectsTickets, drainPrintQueue, isDesktop, nextLocalOrderNumber, printKitchenNow, printNoteNow, startKitchenPrinting } from '@/lib/desktopPrint';
import StationPrinters from '@/components/StationPrinters';
import { postOrQueue, isOnline, startConnectivityWatch, onConnectivityChange } from '@/lib/offline-net';
import { tillFetch, hasLocalDb, localCourierCollections, siteGet, setTillToken } from '@/lib/till-data';
import { hasLocalData, pullAll, pullChanged, pullNewOrders, pullStationReady } from '@/lib/till-sync';
import { focusRefreshDue } from '@/lib/focus-refresh';
import { rereadAfterSend } from '@/lib/open-reread';
import { SAFETY_NET_MS, URGENT_SAFETY_NET_MS, listenTill, onTillSignalStatus, tillSignalUp, timerDue, type TillSignal } from '@/lib/till-signal';
import TillSetup from '@/components/TillSetup';
import SyncStatus from '@/components/SyncStatus';
import OrderSyncDot from '@/components/OrderSyncDot';
import TillLink from '@/components/TillLink';
import { CartItems } from '@/components/seller/CartItems';
import { MenuSizeButton } from '@/components/seller/MenuSizeButton';
import { DEFAULT_MENU_SIZE, MENU_SHARE_CLASS, MENU_SIZE_CLASSES, categoryRows, firstLetter, loadMenuSize, menuColumns, saveMenuSize, type MenuSize } from '@/lib/menu-size';
import { pullMayStart } from '@/lib/pull-refresh';
import { setCartLineNote } from '@/lib/item-note';
import { addAgainLine, submitButton, takeBackOne } from '@/lib/add-again';
import { cartCount as countCart, isByWeight, isCartLine, returnRoom, qtyLabel, roundQty, lineMoney, soldLabel, stepDown, sumQty, takeOffStep, weighedItem } from '@/lib/weight';
import { OrderRow, ORDER_GRID } from '@/components/seller/OrderRow';
import { PrintMissedBanner } from '@/components/seller/PrintMissedBanner';
import { MISSED_GRACE_MS, dueMissed, keepDismissed, loadDismissed, printWarnings, saveDismissed, settleMissed } from '@/lib/print-failed';
import SplitBill from '@/components/seller/SplitBill';
import { splitRequest, type SplitPart } from '@/lib/split-bill';
import { PrintKitchenToggle } from '@/components/seller/PrintKitchenToggle';
import { STATUS_COLORS, STATUS_LABELS, orderTotal, round2, tableAmount, tableTotal } from '@/components/seller/order-format';
import { cardOverBill, otherPart } from '@/lib/pay-split';
import { canLink, checkLink, clearLink, readLink, saveLink, type Terminal } from '@/lib/terminal-link';
import TillRefused from '@/components/TillRefused';
import { subscriptionBanner, SUPPORT_URL } from '@/lib/subscription';
import { tillImage } from '@/lib/till-image';
import { TILL_ACTIONS, addAction, approveWith, approvedBy, cleanRules, managerByCardOffline, managerByPinOffline, removalAction, ruleFor, rulesApply, strictest, type TillAction, type TillRules } from '@/lib/till-rules';
import { ApprovalPad } from '@/components/seller/ApprovalPad';
import { cardCatcher } from '@/lib/card-reader';
import DialogHost from '@/components/DialogHost';
import { askConfirm, showAlert } from '@/lib/dialog-queue';
import { orderLabel, orderSearchText } from '@/lib/order-label';
import {
  changeFor, changeLabel, cleanOrderTypes, DEFAULT_ORDER_TYPES, NO_CHANGE, openingType, orderTypeFields, pricedLine, shownTypes,
  typedPrice, typeFlow, type OrderType as SaleType,
} from '@/lib/order-types';
import { addedCharge, cartToPay, chargeFor, cleanServiceCharge, dishesTotal, newOrderTypeId, NO_SERVICE_CHARGE, orderServiceCharge, serviceAmount, type ServiceCharge } from '@/lib/service-charge';
import { fitPlan, tableBox, tableRadius } from '@/lib/floor-plan';
import { movedToTable, orderPlace as placeOf, tableTitle, withHall } from '@/lib/order-place';
import { flushQueue, pendingOrderIds, ADD_ORDER, sendOrderByLink } from '@/lib/sync';
import { verifyPinOffline, rememberPin, forgetPins } from '@/lib/offline-pin';
import { queueSize, enqueue, onEnqueue } from '@/lib/offline-queue';
import { onLocalWrite, pendingWrites, tillPost } from '@/lib/till-write';
import OrderNote from '@/components/OrderNote';
import { OPENING_TAB, sellerTabs, type SellerTab } from '@/lib/seller-nav';
import { cleanKind, type CompanyKind } from '@/lib/company-kind';
import { paysNow, printsKitchen, shopDeliveryType, shopSaleType, tabLabel, takesNotes } from '@/lib/shop-mode';
import { findByBarcode, searchedFor, RECEIPT_MIN_KEYS, SCAN_MIN_KEYS, scanCatcher } from '@/lib/barcode';
import { leftLabel, lowKey } from '@/lib/low-stock';
import { afterReturns, cartToReturnLines, parseReceiptLabel, requestTotal, returnErrorText, returnRefused, returnTotals, rowToReturn, type ReturnReply, type ReturnRequest, type SaleForReturn, type SaleLookup, type SaleReturn } from '@/lib/returns';
import { READ_MS } from '@/lib/timeout';
import { mustAskFirst, pendingOutcome, pendingWindow, readPendingReturn, writePendingReturn } from '@/lib/pending-return';
import { refundNeeds } from '@/lib/till-rules';

const TAB_ICONS: Record<SellerTab, typeof Receipt> = {
  'new-order': ShoppingBag, orders: Receipt, kassa: Wallet, couriers: Bike, history: History,
};
import { moneyDiff } from '@/lib/shift-check';
import { cardSalesToSave, expectedCash as drawerCash, movementsIn, movementsOut, movementsTotal } from '@/lib/shift-cash';
import { REFRESH_GATHER_MS } from '@/lib/coalesce';
import { changedOrderId, gatherOrderIds, patchOrders, patchReady } from '@/lib/order-patch';
import { onCompanyChange } from '@/lib/company-changes';
import { DATA_TABLES, gatherParts, type Part } from '@/lib/data-refresh';
import { azNormalize } from '@/lib/az-text';
import { formatDayMonthTime, formatTime } from '@/lib/dates';
import { tableTap } from '@/lib/table-tap';
import { dropOvertakenDrafts, dropTableDraft, loadTableDrafts, openTableDraft, putTableDraft, saveTableDrafts, tableDraftLabel, type TableDrafts } from '@/lib/table-drafts';

// How many writes the server has not seen. Two stores answer that question — the
// browser till's IndexedDB queue and the desktop till's SQLite outbox — but only
// one of them exists on any given machine, and the badge and the shift-close
// guard want a single number either way.
async function pendingTotal(): Promise<number> {
  return hasLocalDb() ? pendingWrites() : queueSize();
}

// How often the desktop till refreshes its copy of the restaurant. Long, because
// it is a full re-read of the menu and the room: the things it catches — a price
// edited in the office, a table another terminal seated — are not things a waiter
// is standing there waiting for.
const PULL_EVERY_MS = 5 * 60_000;
// How soon a queue that still has something in it is tried again. Short enough
// that a waiter does not watch an order sit there, long enough that a real
// outage is not hammered — the queue stops on the first entry it cannot send,
// so this is one request, not a flood.
const RETRY_SEND_MS = 15_000;
// How often the till asks outright which sexes have finished, whatever the
// realtime socket is doing. Food going cold is measured in minutes, so this is
// the number that decides whether the waiter is told in time.
const READY_EVERY_MS = 10_000;
// How often the desktop till asks for orders placed elsewhere — the menu link,
// another till. See pullNewOrders. The answer is almost always empty, so this
// is one tiny request per tick.
const NEW_ORDERS_EVERY_MS = 20_000;

/**
 * The terminal's read of the room, or null when it did not get an answer.
 *
 * The public route replies `{ orders: [] }` on its own failures — a 400 for a
 * missing company, a 500 for a database that would not answer — so a caller that
 * only guards its `.catch()` is guarding the one failure that never happens
 * here: the body parses, the empty list is applied, and every open table leaves
 * the screen until the next poll brings them back. The status is the only thing
 * that separates "nothing is open" from "ask me again".
 *
 * See fetchOrdersOrNull in lib/store.ts — the same rule on the signed-in side.
 */
async function readTerminalOrders(
  companyId: string,
  params = '&limit=200',
): Promise<{ orders: Order[]; total: number } | null> {
  try {
    const res = await tillFetch(`/api/public-orders?companyId=${companyId}${params}`);
    if (!res.ok) return null;
    const d = await res.json();
    if (!Array.isArray(d?.orders)) return null;
    return { orders: d.orders as Order[], total: (d.total as number) ?? d.orders.length };
  } catch {
    return null;
  }
}

// The tables and halls the terminal route sends together, or null when the
// read failed — so a blip keeps the floor plan on screen (lib/keep-on-fail).
async function readTerminalTables(companyId: string): Promise<{ tables: RestaurantTable[]; halls: Hall[] } | null> {
  const d = await jsonOrNull(tillFetch(`/api/public-tables?companyId=${companyId}`));
  if (!Array.isArray(d?.tables)) return null;
  return { tables: normalizeTables(d.tables), halls: (d.halls ?? []) as Hall[] };
}

// The staff list and the till rules from the one route, or null when the read
// failed. Rules undefined = not in the answer: keep the ones in hand. The exe
// and the APK answer the staff from their own database, and keep the rules
// with their settings — a disk read, not a request.
async function readTerminalStaff(companyId: string): Promise<{ staff: Staff[]; rules: TillRules | null | undefined } | null> {
  const d = await jsonOrNull(tillFetch(`/api/public-staff?companyId=${companyId}`));
  if (!Array.isArray(d?.staff)) return null;
  const rules = hasLocalDb() ? await fetchTillRules() : 'tillRules' in d ? cleanRules(d.tillRules) : undefined;
  return { staff: d.staff as Staff[], rules };
}

const CANCEL_REASONS =['Müştəri imtina etdi', 'Səhv sifariş', 'Məhsul yoxdur', 'Digər'];

// What couriers handed over inside a window, split nağd/kart — the amount the
// history tiles add to the day's takings. A terminal linked by token asks the
// public route, a signed-in seller goes through Supabase, and both fall back to
// this machine's own rows when the line is down (see localCourierCollections for
// why that is a fallback rather than the first stop).
async function courierCollections(
  from: string,
  to: string,
  companyId: string | null | undefined,
): Promise<Collections> {
  if (!companyId) return fetchCourierCollections(from, to);
  try {
    // siteGet, not fetch: this route is not one the local database answers, and
    // inside the shell a bare relative fetch never leaves the machine — the till
    // would fall to its own rows below on every single call and quietly report
    // one counter's collections as the whole restaurant's.
    const r = await siteGet(
      `/api/public-courier-collections?companyId=${companyId}` +
      `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
    if (!r.ok) throw new Error('bad response');
    const d = await r.json();
    return { nagd: Number(d.nagd ?? 0), kart: Number(d.kart ?? 0), paidOrderIds: d.paidOrderIds };
  } catch {
    return (await localCourierCollections(companyId, from, to)) ?? { nagd: 0, kart: 0 };
  }
}

// A shop's returns in a window, for Tarixçə and Kassa. siteGet, not tillFetch:
// the till's own database holds no returns. Null when the read failed.
async function returnsBetween(from: string, to: string, companyId: string | null | undefined): Promise<SaleReturn[] | null> {
  if (!companyId) return fetchReturnsOrNull(from, to);
  const d = await jsonOrNull(siteGet(`/api/public-returns?companyId=${companyId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`));
  return Array.isArray(d?.returns) ? (d.returns as Record<string, unknown>[]).map(rowToReturn) : null;
}

// Orders in a window, the same read for Tarixçə and Kassa so the two count the
// same orders.
// Null when the read failed: a blip must not show Tarixçə empty or Kassa at 0 ₼.
function ordersBetween(from: string, to: string, companyId: string | null | undefined): Promise<Order[] | null> {
  return companyId
    ? listOrNull<Order>(tillFetch(`/api/public-orders?companyId=${companyId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=1000`), 'orders')
    : fetchOrdersOrNull({ from, to, limit: 1000 });
}

// The owner's order types and Xidmət haqqı. The exe and the APK keep them with
// their settings and a signed-in till reads the companies row (both
// fetchSaleSettings); a link in a browser has no session for that row and asks
// /api/public-settings. Null when the read failed: keep the ones in hand.
// Restoran or Mağaza (lib/company-kind) comes the same way; null kind = the
// read failed, keep the one in hand.
async function readSaleSettings(linkCompanyId: string | null): Promise<{ types: SaleType[]; serviceCharge: ServiceCharge; kind: CompanyKind | null } | null> {
  if (linkCompanyId && !hasLocalDb()) {
    const d = await jsonOrNull(tillFetch(`/api/public-settings?companyId=${linkCompanyId}`));
    return d?.settings ? { types: cleanOrderTypes(d.settings.orderTypes), serviceCharge: cleanServiceCharge(d.settings.serviceCharge), kind: cleanKind(d.settings.kind) } : null;
  }
  const [sale, kind] = await Promise.all([fetchSaleSettings(), fetchCompanyKind()]);
  return sale ? { ...sale, kind } : null;
}

// The station panel reads tables over the public API, which hands back raw DB
// rows (hall_id, not hallId) — bring them to the shape the rest of the page uses.
type ApiTableRow = Omit<RestaurantTable, 'hallId'> & { hall_id?: string | null };
function normalizeTables(rows: ApiTableRow[]): RestaurantTable[] {
  return rows.map(({ hall_id, ...t }) => ({ ...t, hallId: hall_id ?? undefined }));
}

type View = 'orders' | 'new-order' | 'menu' | 'kassa' | 'history' | 'couriers' | 'qaytarma';
type PayMethod = 'nağd' | 'kart';
type OrderType = 'masa' | 'takeaway' | 'kuryer';
// How a courier order closes. 'paid' is the ordinary cash/card sheet — the guest
// settled at the counter. 'debt' tenders nothing and books the total against the
// rider instead.
type CourierPayMode = 'paid' | 'debt';

// The cart's total, with the Xidmət haqqı on its own line when there is one,
// the way the bill will print it.
function CartTotal({ dishes, percent, charge, big }: { dishes: number; percent: number; charge: number; big?: boolean }) {
  return (
    <div className="space-y-1">
      {charge > 0 && (
        <>
          <div className="flex justify-between text-sm text-stone-500">
            <span>Məbləğ:</span><span>{dishes.toFixed(2)} ₼</span>
          </div>
          <div className="flex justify-between text-sm text-stone-500">
            <span>Xidmət haqqı ({percent}%):</span><span>{charge.toFixed(2)} ₼</span>
          </div>
        </>
      )}
      <div className="flex justify-between items-center">
        <span className="text-sm text-stone-600">Cəmi:</span>
        <span className={`font-bold text-primary-700 ${big ? 'text-xl' : 'text-lg'}`}>{cartToPay(dishes, charge).toFixed(2)} ₼</span>
      </div>
    </div>
  );
}

// The picture on a "Yeni sifariş" card. A type the owner added gets a plain tag.
// One line-icon family for every type — the takeaway emoji drew in its own
// colours and size next to the others.
function SaleTypeIcon({ t, small }: { t: SaleType; small?: boolean }) {
  const Icon = t.builtIn === 'masa' ? UtensilsCrossed : t.builtIn === 'delivery' ? Bike : t.builtIn === 'takeaway' ? ShoppingBag : Tag;
  if (small) return <Icon className="w-4 h-4" />;
  return (
    <span className="w-12 h-12 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center">
      <Icon className="w-6 h-6" />
    </span>
  );
}

// What happens after the tap, under the type's name.
const SALE_TYPE_HINT: Record<string, string> = {
  masa: 'Masa seçin',
  takeaway: 'Özü aparır',
  delivery: 'Kuryer seçin',
};

function tableHasActive(n: number, orders: Order[]): boolean {
  return orders.some(o => o.tableNumber === n && isOrderOpen(o));
}

export interface SellerProps {
  overrideCompanyId?: string;
  overrideCompanyName?: string;
  overrideToken?: string;
  overrideLogoUrl?: string | null;
  overrideBrandColor?: string | null;
  overrideExpiresAt?: string | null;
}

// ── How this page is entered ─────────────────────────────────────────────────
// Three ways, and the till below is identical in all three:
//
//   · /seller in a browser, signed in as a waiter — no props.
//   · /s/<slug>/<token>, a terminal with no account — that route resolves the
//     link and passes it down as props.
//   · the Windows app, which has no address bar. It opens app://till/seller
//     every time and asks the machine which terminal it was set up as, which is
//     the same two values from the same link, pasted once (components/TillLink).
//
// The wrapper exists to keep the third case out of the till: resolving a link
// is asynchronous, and the props below are read by state initialisers that run
// once. Deciding before the till mounts is what makes an outage open at the PIN
// pad instead of at a setup screen.
export default function SellerRoute(props: SellerProps = {}) {
  const [terminal, setTerminal] = useState<Terminal | null>(null);
  // undefined until the machine has been asked. Both the server render and the
  // first client render see it, so there is nothing to mismatch on hydration.
  const [linked, setLinked] = useState<boolean | undefined>(undefined);
  // The server said this machine's link is right but closed: the restaurant is
  // switched off or its grace days are over. The link stays on the machine, and
  // the same link opens the till again once that changes (lib/subscription.ts).
  const [refused, setRefused] = useState<'inactive' | 'expired' | null>(null);

  // Ask the server about the stored link, and act on the answer.
  const recheck = useCallback(async (stored: Terminal, isLive: () => boolean = () => true) => {
    const result = await checkLink(stored.slug, stored.token, stored.tillNumber);
    if (result.status === 'offline') return;
    if (result.status === 'invalid') {
      await clearLink();
      if (!isLive()) return;
      setRefused(null);
      setTerminal(null);
      setLinked(false);
      return;
    }
    if (result.status === 'refused') {
      if (isLive()) setRefused(result.reason);
      return;
    }
    await saveLink(result.terminal);
    if (isLive()) setRefused(null);
  }, []);

  useEffect(() => {
    let live = true;
    // A browser, or a route that already knows its terminal: nothing to look up.
    // A machine someone has signed into with an account is also already answered
    // — the link is the way in for a till that has no account, not a replacement
    // for the one it has.
    const skip = Boolean(props.overrideCompanyId) || !canLink() || getSession() !== null;

    void (skip ? Promise.resolve(null) : readLink()).then(stored => {
      if (!live) return;
      setTerminal(stored);
      setLinked(skip || stored !== null);
      if (!stored) return;

      // Revalidate in the background — the till is already open by then. A
      // revoked link stops this machine the moment the server can say so; an
      // outage changes nothing, which is the whole point of storing the answer.
      // The till's own number is carried in, not fetched: it is a fact about
      // which counter this machine sits on, which the server has no way to know.
      // Omitting it here would quietly reset every second till to 1 on the first
      // refresh after it was set up.
      void recheck(stored, () => live);
    });

    return () => { live = false; };
  }, [props.overrideCompanyId, recheck]);

  const retry = useCallback(async () => { if (terminal) await recheck(terminal); }, [terminal, recheck]);

  // One frame, on the desktop only, while SQLite answers.
  if (linked === undefined) return null;

  if (!linked) {
    return <TillLink onLinked={t => { setTerminal(t); setLinked(true); }} />;
  }

  if (refused && terminal) {
    return <TillRefused reason={refused} companyId={terminal.companyId} token={terminal.token} onRetry={retry} />;
  }

  return terminal
    ? (
      <SellerPage
        overrideCompanyId={terminal.companyId}
        overrideCompanyName={terminal.companyName}
        overrideToken={terminal.token}
        overrideLogoUrl={terminal.logoUrl}
        overrideBrandColor={terminal.brandColor}
        overrideExpiresAt={terminal.expiresAt}
      />
    )
    : <SellerPage {...props} />;
}

/** Every screen of the till, with its popups on top (see lib/dialog-queue.ts). */
export function SellerPage(props: SellerProps = {}) {
  return (
    <>
      <SellerScreens {...props} />
      <DialogHost />
    </>
  );
}

function SellerScreens({ overrideCompanyId, overrideCompanyName, overrideToken, overrideLogoUrl, overrideBrandColor, overrideExpiresAt }: SellerProps = {}) {
  const router = useRouter();
  // Set before any effect runs, so the first read already proves which till
  // this is (lib/till-read-token.ts).
  setTillToken(overrideToken);
  // undefined: not known yet — a blank box, not the cup, until it is.
  const [logoUrl, setLogoUrl] = useState<string | null | undefined>(overrideCompanyId ? (overrideLogoUrl ?? null) : undefined);
  const [view, setView]             = useState<View>(OPENING_TAB);
  const [menu, setMenu]             = useState<MenuItem[]>([]);
  const [availableCategories, setAvailableCategories] = useState<Category[]>([]);
  const [orders, setOrders]         = useState<Order[]>([]);

  // ── Which picture of the room wins ─────────────────────────────────────────
  // Three things replace this list wholesale — the terminal's 40s poll, the
  // realtime refresh, and the re-read after a sync — and each of them is a
  // photograph of a moment that has already passed by the time it lands. The
  // seller's own taps, meanwhile, apply straight to state. With no rule for
  // which is newer, the last answer to arrive won even when it was the oldest:
  // an order rung up after the photograph was taken vanished off the screen, and
  // one paid after it came back open in Sifarişlər. It read as lost data; a
  // reload always "fixed" it, because the database had been right all along.
  //
  // So a read takes a ticket before it leaves and may only apply if nothing
  // newer happened while it was out — no later read (`readSeq`), and no write of
  // the seller's own (`mutSeq`). A discarded snapshot costs nothing: the state it
  // declined to overwrite is the fresher of the two, and another read is already
  // on its way.
  const readSeq = useRef(0);
  const mutSeq  = useRef(0);

  /** Claim a place in line for a read that is about to start. */
  const beginOrdersRead = useCallback(() => ({ seq: ++readSeq.current, mut: mutSeq.current }), []);

  /** Apply a snapshot, unless it was overtaken in flight. */
  const applyOrders = useCallback((ticket: { seq: number; mut: number }, apply: () => void) => {
    if (ticket.seq !== readSeq.current || ticket.mut !== mutSeq.current) return;
    apply();
  }, []);

  /**
   * The seller's own change to the list — always newer than anything in flight,
   * because it happened here and now. Every read still out is invalidated.
   */
  const mutateOrders = useCallback((update: (prev: Order[]) => Order[]) => {
    mutSeq.current++;
    setOrders(update);
  }, []);

  const [sellerName, setSellerName] = useState('Satıcı');
  const [online, setOnline]         = useState(true);
  const [collapsed, setCollapsed]   = useState(false);

  // new order
  const [tables, setTables]                 = useState<RestaurantTable[]>([]);
  const [halls, setHalls]                   = useState<Hall[]>([]);
  const [activeHallId, setActiveHallId]     = useState<string | null>(null);
  // Tables off (takeaway-only company): the Masa/Takeaway screen is skipped and
  // "Yeni sifariş" opens the product menu directly
  const [tablesOn, setTablesOn]             = useState(true);
  // Restoran or Mağaza (lib/company-kind, lib/shop-mode). Starts a restaurant
  // until the settings say otherwise, like every other switch here.
  const [kind, setKind]                     = useState<CompanyKind>('restaurant');
  const isShop = kind === 'shop';
  // Az qalan mal (lib/low-stock): product (or product:size) → how many left,
  // only for those below the owner's limit. A failed read keeps what it has.
  const [lowLeft, setLowLeft]               = useState<Record<string, number>>({});
  // Qaytarma (lib/returns): the product screen in return mode, its own tab.
  // With a receipt, `returnSale` is the sale it came from: only its products,
  // at the price paid, no more than was bought.
  const [returnMode, setReturnMode]         = useState(false);
  const [returnPay, setReturnPay]           = useState<'cash' | 'card'>('cash');
  const [returnSale, setReturnSale]         = useState<SaleForReturn | null>(null);
  const [returnCode, setReturnCode]         = useState('');
  const [returnBusy, setReturnBusy]         = useState(false);
  // One id per return being made: pressed again after a lost reply, it is the
  // same return, saved once (record_return).
  const returnIdRef = useRef<{ key: string; id: string } | null>(null);
  // Today's returns, for Tarixçə's boxes and its Hesabat.
  // Null: not read for what is in view, which is not "none".
  const [historyReturns, setHistoryReturns] = useState<SaleReturn[] | null>([]);
  const historyReturnsFor = useRef('');
  // Çatdırılma, switched on by the owner in the admin panel. Starts off like
  // kassaOn so a venue that does not deliver never flashes a Kuryerlər tab it
  // will lose a moment later; the boot fetch turns it on where it belongs.
  const [deliveryOn, setDeliveryOn]         = useState(false);
  const [kassaOn, setKassaOn]               = useState(false);
  const [orderType, setOrderType]           = useState<OrderType | null>(null);
  // Sifariş növləri (lib/order-types): the owner's list, and the one this new
  // order was started under. `orderType` above stays the flow (table, courier
  // or straight to the menu); this is which card started it, and its prices.
  const [saleTypes, setSaleTypes]           = useState<SaleType[]>(DEFAULT_ORDER_TYPES);
  const [saleTypeId, setSaleTypeId]         = useState<string | null>(null);
  const [serviceCharge, setServiceCharge]   = useState<ServiceCharge>(NO_SERVICE_CHARGE);
  const [selectedTable, setSelectedTable]   = useState<number | null>(null);
  // Couriers. `outstanding` on each row is what the rider is holding: the server's
  // figure, already adjusted by anything this till has done since its last sync.
  const [couriers, setCouriers]             = useState<Courier[]>([]);
  const [selectedCourier, setSelectedCourier] = useState<string | null>(null);
  const [payingCourier, setPayingCourier]   = useState<Courier | null>(null);
  // Settling: the orders ticked, and how their total came back. Card is whatever
  // of the total cash does not cover, so the two can never disagree with it.
  const [courierPick, setCourierPick]       = useState<string[]>([]);
  const [courierCashInput, setCourierCashInput] = useState('');
  const [courierBusy, setCourierBusy]       = useState(false);
  const [cart, setCart]                     = useState<OrderItem[]>([]);
  // The weighed cart line whose weight box opens by itself (lib/weight cartLineRef).
  const [weighLine, setWeighLine]           = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState('');
  const [note, setNote]                     = useState('');
  // "Mətbəxə çap et". Back to on after every order, so an untick meant for one
  // counter drink can't silently keep the kitchen in the dark for the next table.
  const [printKitchen, setPrintKitchen]     = useState(true);
  // A shop never prints for a kitchen, whatever the toggle says (lib/shop-mode).
  const toKitchen = printKitchen && printsKitchen(kind);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [submitting, setSubmitting]         = useState(false);

  // What is waiting on the line. A waiter who cannot tell the difference between
  // "saved" and "saved here only" will close the till on an unsent shift.
  // (`online` above already drives the Oflayn badge; the watch below keeps it
  // honest instead of leaving it stuck on the last page load's result.)
  const [pendingCount, setPendingCount] = useState(0);
  // Which orders are still only on this machine. Keyed by order id so a row can
  // say it about itself — the count in the corner cannot answer "is my bill in?"
  const [unsent, setUnsent] = useState<Set<string>>(() => new Set());
  // A flush is on the wire right now. Only the badge cares — nothing waits on it.
  const [sending, setSending] = useState(false);

  // Poster-style PIN lock
  const [pinStaffList, setPinStaffList] = useState<Staff[]>([]);
  const [activeStaff, setActiveStaff]   = useState<{ id: string; name: string } | null>(() => {
    try {
      const saved = sessionStorage.getItem('activeStaff');
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });
  const [pinInput, setPinInput]         = useState('');
  const [pinBusy, setPinBusy]           = useState(false);
  const [pinMsg, setPinMsg]             = useState('');

  // ── First run on a new machine ──────────────────────────────────────────────
  // Only the desktop build has a local database, and only an empty one needs
  // filling. In a browser tab needsSetup never becomes true and none of this
  // costs anything.
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupCompanyId, setSetupCompanyId] = useState<string | null>(null);
  // Bumped when the pull finishes, to send the loader below back for the data
  // that has just landed — it will have read an empty database a moment ago.
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => {
    if (!hasLocalDb()) return;
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (!companyId) return;
    setSetupCompanyId(companyId);
    void hasLocalData(companyId).then(filled => setNeedsSetup(!filled));
  }, [overrideCompanyId]);

  const pinEnabled = pinStaffList.some(s => s.active);
  const pinLocked  = pinEnabled && !activeStaff;
  const effectiveSeller = activeStaff?.name ?? sellerName;

  /** One digit, or several that came in one go from the keyboard. */
  async function pressPin(digit: string) {
    if (pinBusy || pinInput.length >= 4) return;
    const next = (pinInput + digit).slice(0, 4);
    setPinInput(next);
    setPinMsg('');
    if (next.length < 4) return;
    setPinBusy(true);
    const deviceId = getDeviceId();
    // What the PIN check can answer, from the server or from this machine. The
    // fields are optional because a refusal carries none of the success ones.
    type PinReply = {
      ok: boolean; id?: string; name?: string;
      error?: string; attemptsLeft?: number; locked_until?: string;
    };
    // Public terminal has no Supabase session — verify via server-side API route
    const res = (overrideCompanyId
      ? isOnline()
        // Through the main process on the desktop till: a relative fetch here
        // resolves against app://till, which has no server behind it, and the
        // PIN pad would tell a waiter to "sign in online first" on a machine
        // with a working connection. See electron/till-ipc.ts.
        ? await tillPost<PinReply>('/api/verify-pin', {
            companyId: overrideCompanyId, pin: next, token: overrideToken, deviceId,
          })
        // Nobody to ask. Fall back to what this machine remembers from a
        // successful unlock earlier — see lib/offline-pin.ts for what that
        // does and does not protect.
        : await verifyPinOffline(next, overrideCompanyId)
      : await verifyStaffPin(next, deviceId)) as PinReply;
    setPinBusy(false);
    setPinInput('');
    // An "ok" with no staff on it is not an unlock. It cannot happen from either
    // checker, but this is the door to the till, and a malformed answer must
    // close it rather than open it with an unnamed waiter.
    if (res.ok && res.id && res.name) {
      const staff = { id: res.id, name: res.name };
      // Only the server's word is worth remembering; re-storing an offline
      // unlock would let a cached record refresh itself indefinitely.
      if (overrideCompanyId && isOnline()) void rememberPin(next, staff, overrideCompanyId);
      sessionStorage.setItem('activeStaff', JSON.stringify(staff));
      setActiveStaff(staff);
    } else if (res.error === 'wrong') {
      const left = res.attemptsLeft ?? 0;
      setPinMsg(`Yanlış PIN${left > 0 ? ` · ${left} cəhd qaldı` : ''}`);
    } else if (res.error === 'unavailable') {
      // Offline and this waiter has not unlocked on this machine before, so
      // there is nothing to check against. Say that, rather than "wrong PIN".
      setPinMsg('Oflayn — bu cihazda əvvəlcə onlayn daxil olun');
    } else if (res.error === 'locked') {
      const until = res.locked_until ? new Date(res.locked_until) : null;
      const mins = until ? Math.ceil((until.getTime() - Date.now()) / 60000) : '?';
      setPinMsg(`Çox sayda yanlış cəhd — ${mins} dəqiqə gözləyin`);
    } else {
      setPinMsg('Şəbəkə xətası, yenidən cəhd edin');
    }
  }

  // ── Manager approval (lib/till-rules) ─────────────────────────────────────
  // The owner's rules say, per role, which actions are free, need a manager's
  // PIN, or are not allowed. They only apply where people sign in with PINs:
  // without staff there is nobody to be a manager.
  const [tillRules, setTillRules] = useState<TillRules | null>(null);
  const [approval, setApproval] = useState<{ label: string; resolve: (approver: string | null) => void } | null>(null);
  const [approvalPin, setApprovalPin] = useState('');
  const [approvalMsg, setApprovalMsg] = useState('');
  const [approvalBusy, setApprovalBusy] = useState(false);
  // The PIN or card that last approved, for a return: the server checks it again
  // itself (20261114_return_approval.sql) instead of taking the name on trust.
  const approvalCredRef = useRef<{ pin?: string; card?: string } | null>(null);
  // PIN, card or either, as the owner chose in İcazələr.
  const approvalMode = approveWith(tillRules);

  const myRole = pinStaffList.find(s => s.id === activeStaff?.id)?.role ?? 'seller';
  const rulesOn = rulesApply(pinStaffList) && !!activeStaff;
  // "Qadağan" for Kassa hides it altogether: no tab, and no "Növbəni aç".
  const kassaShown = kassaOn && !(rulesOn && ruleFor(tillRules, myRole, 'kassa') === 'deny');
  const couriersShown = deliveryOn && !(rulesOn && ruleFor(tillRules, myRole, 'couriers') === 'deny');

  /** Not allowed at all for whoever is signed in? Says so, so the tap is refused on the spot. */
  function refused(action: TillAction): boolean {
    if (!rulesOn || ruleFor(tillRules, myRole, action) !== 'deny') return false;
    showAlert(`İcazəniz yoxdur: ${TILL_ACTIONS.find(a => a.id === action)?.label ?? action}`);
    return true;
  }

  /**
   * Ask before doing these actions. Resolves ok with the approving manager's
   * name (null when no PIN was needed), or not ok when refused or cancelled.
   */
  function guard(actions: TillAction[]): Promise<{ ok: boolean; approver: string | null }> {
    if (!rulesOn) return Promise.resolve({ ok: true, approver: null });
    const { rule, action } = strictest(tillRules, myRole, actions);
    if (rule === 'free' || !action) return Promise.resolve({ ok: true, approver: null });
    const label = TILL_ACTIONS.find(a => a.id === action)?.label ?? action;
    if (rule === 'deny') {
      showAlert(`İcazəniz yoxdur: ${label}`);
      return Promise.resolve({ ok: false, approver: null });
    }
    return new Promise(resolve => {
      setApprovalPin('');
      setApprovalMsg('');
      setApproval({ label, resolve: approver => resolve({ ok: !!approver, approver }) });
    });
  }

  function closeApproval(approver: string | null) {
    approval?.resolve(approver);
    setApproval(null);
    setApprovalPin('');
    setApprovalMsg('');
  }

  // The server checks the PIN when there is a line (with the same lockout as
  // the PIN screen); without one, the managers' hashes this till holds do.
  /** One digit, or several that came in one go from the keyboard. */
  async function pressApprovalPin(digit: string) {
    if (approvalMode === 'card') return;
    if (approvalBusy || approvalPin.length >= 4) return;
    const next = (approvalPin + digit).slice(0, 4);
    setApprovalPin(next);
    setApprovalMsg('');
    if (next.length < 4) return;
    setApprovalBusy(true);
    let manager: string | null = null;
    let msg = '';
    if (isOnline()) {
      type PinReply = { ok: boolean; id?: string; name?: string; role?: string; error?: string; locked_until?: string; lockedUntil?: string };
      const res = (overrideCompanyId
        ? await tillPost<PinReply>('/api/verify-pin', { companyId: overrideCompanyId, pin: next, token: overrideToken, deviceId: getDeviceId() })
        : await verifyStaffPin(next, getDeviceId())) as PinReply;
      if (res.ok && res.id && res.name) {
        const role = res.role ?? pinStaffList.find(s => s.id === res.id)?.role;
        if (role === 'manager') manager = res.name;
        else msg = 'Bu PIN menecerə aid deyil';
      } else if (res.error === 'wrong') {
        msg = 'Yanlış PIN';
      } else if (res.error === 'locked') {
        msg = 'Çox sayda yanlış cəhd — bir az gözləyin';
      }
      // Anything else is the line failing: the till's own copy answers below.
    }
    if (!manager && !msg) {
      const m = await managerByPinOffline(next, pinStaffList);
      if (m) manager = m.name;
      else msg = isOnline() ? 'Yanlış PIN' : 'Oflayn — PIN tanınmadı';
    }
    setApprovalBusy(false);
    if (manager) { approvalCredRef.current = { pin: next }; closeApproval(manager); return; }
    setApprovalPin('');
    setApprovalMsg(msg);
  }

  // A manager's card (Kart in İcazələr): checked the same way as the PIN —
  // the server with a line, the till's own copy of the managers' card hashes
  // without one.
  async function tapApprovalCard(card: string) {
    if (approvalBusy || approvalMode === 'pin') return;
    setApprovalBusy(true);
    setApprovalMsg('');
    let manager: string | null = null;
    let msg = '';
    if (isOnline()) {
      type CardReply = { ok: boolean; id?: string; name?: string; role?: string; error?: string };
      const res = (overrideCompanyId
        ? await tillPost<CardReply>('/api/verify-pin', { companyId: overrideCompanyId, card, token: overrideToken, deviceId: getDeviceId() })
        : await verifyStaffCard(card, getDeviceId())) as CardReply;
      if (res.ok && res.id && res.name) {
        const role = res.role ?? pinStaffList.find(s => s.id === res.id)?.role;
        if (role === 'manager') manager = res.name;
        else msg = 'Bu kart menecerə aid deyil';
      } else if (res.error === 'wrong') {
        msg = 'Kart tanınmadı';
      } else if (res.error === 'locked') {
        msg = 'Çox sayda yanlış cəhd — bir az gözləyin';
      }
      // Anything else is the line failing: the till's own copy answers below.
    }
    if (!manager && !msg) {
      const m = await managerByCardOffline(card, pinStaffList);
      if (m) manager = m.name;
      else msg = isOnline() ? 'Kart tanınmadı' : 'Oflayn — kart tanınmadı';
    }
    setApprovalBusy(false);
    if (manager) { approvalCredRef.current = { card }; closeApproval(manager); return; }
    setApprovalPin('');
    setApprovalMsg(msg);
  }

  // Hardware keyboard on the lock screen (desktop terminals)
  useEffect(() => { setExpiresAt(getSession()?.expiresAt ?? null); }, []);
  useEffect(() => {
    connectPrinter().then(setPrinterConnected);
    return () => { disconnectPrinter(); };
  }, []);
  // In the exe a click into Kart could fail to take the cursor (lib/exe-focus).
  useEffect(() => { installExeFocusFix(); }, []);

  // A card on the till's reader types its number here too. Taken as a PIN, its
  // first four digits were a wrong PIN, and a few taps locked the till; a card
  // is told apart (lib/card-reader) and only gets a word. Typed digits come in
  // a moment later, together, so the latest PIN is read through a ref.
  const pressPinRef = useRef(pressPin);
  useEffect(() => { pressPinRef.current = pressPin; });
  const lockCatcher = useRef<ReturnType<typeof cardCatcher> | null>(null);
  useEffect(() => {
    if (!pinLocked) return;
    const c = cardCatcher(
      () => { setPinInput(''); setPinMsg('Kart yalnız menecer təsdiqi üçündür — PIN daxil edin'); },
      keys => { void pressPinRef.current(keys); },
    );
    lockCatcher.current = c;
    return () => { c.stop(); lockCatcher.current = null; };
  }, [pinLocked]);
  useEffect(() => {
    if (!pinLocked) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'Tab') { if (lockCatcher.current?.enter()) e.preventDefault(); return; }
      if (e.key === ',' || e.key === '.') { lockCatcher.current?.key(e.key); return; }
      const k = pinKey(e);
      if (k && typeof k === 'object') lockCatcher.current?.key(k.digit);
      else if (k === 'back') setPinInput(p => p.slice(0, -1));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [pinLocked]);

  // Always start PIN screen with a clean slate
  useEffect(() => {
    if (pinLocked) { setPinInput(''); setPinMsg(''); }
  }, [pinLocked]);

  // Kick out an already-logged-in seller who gets deactivated (or deleted) while inside the app.
  // The staff list is refreshed by the terminal poll / focus sync; if the active seller is no
  // longer present-and-active there, clear the session so they drop to the PIN lock screen.
  // Only act on a non-empty list so a transient failed fetch can't force a false logout.
  useEffect(() => {
    if (!activeStaff || pinStaffList.length === 0) return;
    const stillValid = pinStaffList.some(s => s.id === activeStaff.id && s.active);
    if (!stillValid) {
      sessionStorage.removeItem('activeStaff');
      setActiveStaff(null);
    }
  }, [pinStaffList, activeStaff]);

  // Tarixçə and Kassa were opened for one person: whoever signs in next starts
  // on the orders, so they cannot use what someone else was let into.
  useEffect(() => {
    setView(v => (v === 'history' || v === 'kassa' || v === 'couriers' ? 'orders' : v));
  }, [activeStaff?.id]);

  // The owner closed Kassa or Kuryerlər to this role while it was open on screen.
  useEffect(() => {
    if (!kassaShown) setView(v => (v === 'kassa' ? 'orders' : v));
  }, [kassaShown]);
  useEffect(() => {
    if (!couriersShown) setView(v => (v === 'couriers' ? 'orders' : v));
  }, [couriersShown]);

  // order history
  const [historySearch, setHistorySearch]   = useState('');
  const [historyPay, setHistoryPay]         = useState<'all' | 'nagd' | 'kart' | 'kuryer'>('all');
  const [historyShifts, setHistoryShifts]   = useState<HistoryShift[]>([]);
  const [historyShiftId, setHistoryShiftId] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  // when set, the menu view appends items to this existing order instead of creating a new one
  const [appendOrderId, setAppendOrderId]   = useState<string | null>(null);

  // Each table's unsent cart (lib/table-drafts), kept on this device only. The
  // cart on screen is copied into its table's draft while that table's new
  // order is open; leaving keeps it, sending or emptying the cart drops it.
  const [tableDrafts, setTableDrafts] = useState<TableDrafts>({});
  const draftCompany = useRef<string | null>(null);
  useEffect(() => {
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    draftCompany.current = companyId;
    setTableDrafts(companyId ? loadTableDrafts(companyId) : {});
  }, [overrideCompanyId]);
  const updateTableDrafts = useCallback((change: (prev: TableDrafts) => TableDrafts) => {
    setTableDrafts(prev => {
      const next = change(prev);
      if (next !== prev && draftCompany.current) saveTableDrafts(draftCompany.current, next);
      return next;
    });
  }, []);
  // A table another device ordered on after its cart here was last touched
  // drops that cart, or it would come back and send the same dishes again.
  useEffect(() => {
    updateTableDrafts(d => dropOvertakenDrafts(d, orders.filter(isOrderOpen)));
  }, [orders, updateTableDrafts]);
  const draftTable = view === 'menu' && orderType === 'masa' && !appendOrderId ? selectedTable : null;
  useEffect(() => {
    if (draftTable == null) return;
    updateTableDrafts(d => putTableDraft(d, draftTable, { items: cart, note, saleTypeId }));
  }, [draftTable, cart, note, saleTypeId, updateTableDrafts]);
  // Units staged for removal on the append screen, keyed by order_items.id. Taps of "−" only
  // land here; nothing reaches the server until "Silinməni əlavə et". Sending each tap on its
  // own is what turned one five-unit deletion into five separate struck-through lines on the
  // card and five LEGV slips at the bar.
  const [pendingRemovals, setPendingRemovals] = useState<Record<string, number>>({});
  // The same map, kept in step for reads that happen before React has re-rendered.
  // handleNav clears the staged units and then calls startNewOrder, which asks again:
  // off the state that second read still sees the old map and prompts a second time.
  const pendingRemovalsRef = useRef<Record<string, number>>({});
  function updatePendingRemovals(
    next: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>),
  ) {
    const value = typeof next === 'function' ? next(pendingRemovalsRef.current) : next;
    pendingRemovalsRef.current = value;
    setPendingRemovals(value);
  }
  const [removing, setRemoving]             = useState(false);
  // brief confirmation shown after an existing line's quantity is edited/removed on the server
  const [savedToast, setSavedToast]         = useState(false);
  const savedToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function flashSaved() {
    setSavedToast(true);
    if (savedToastTimer.current) clearTimeout(savedToastTimer.current);
    savedToastTimer.current = setTimeout(() => setSavedToast(false), 1600);
  }
  const [totalOrders, setTotalOrders]       = useState(0);
  const [historyOrders, setHistoryOrders]   = useState<Order[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // Courier money that reached the restaurant today. Separate from the orders
  // because it is not attached to them: a rider settles when they get back, which
  // may be days after the delivery closed.
  const [historyCollected, setHistoryCollected] = useState<Collections>({ nagd: 0, kart: 0 });
  // The from–to the list was loaded for, printed on the Hesabat.
  const [historyWindow, setHistoryWindow]   = useState<{ from: string; to: string } | null>(null);
  const [reportBusy, setReportBusy]         = useState(false);
  const [itemsOpen, setItemsOpen]           = useState(false);
  const [itemsBusy, setItemsBusy]           = useState(false);
  const [loadingMore, setLoadingMore]       = useState(false);

  // cancel modal — preset reason required, free text only for "Digər"
  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason]       = useState<string | null>(null);
  const [cancelOtherText, setCancelOtherText] = useState('');
  const [cancelBusy, setCancelBusy]           = useState(false);

  // move-table modal — a busy target needs a second tap to confirm
  const [movingOrder, setMovingOrder]   = useState<Order | null>(null);
  const [moveTarget, setMoveTarget]     = useState<number | null>(null);
  const [moveBusy, setMoveBusy]         = useState(false);
  // "Hesabı böl" sheet
  const [splittingOrder, setSplittingOrder] = useState<Order | null>(null);
  const [splitBusy, setSplitBusy] = useState(false);
  // Reassigning a delivery — the same modal shape as the move above, because it
  // is the same question asked about the other column.
  const [reassigningOrder, setReassigningOrder] = useState<Order | null>(null);
  const [reassignTarget, setReassignTarget]     = useState<string | null>(null);
  const [reassignBusy, setReassignBusy]         = useState(false);

  // payment modal
  const [payingOrder, setPayingOrder] = useState<Order | null>(null);
  const [cashInput, setCashInput]     = useState('');
  const [cardInput, setCardInput]     = useState('');
  // Until the seller types into Kart, it follows Nağd: whatever cash leaves
  // unpaid lands on the card, so a split payment is one number, not two.
  const [cardTyped, setCardTyped]     = useState(false);
  const [cashTyped, setCashTyped]     = useState(false);
  const [discountInput, setDiscountInput] = useState('');
  const [discountType, setDiscountType]   = useState<'%' | '₼'>('₼');
  // Courier orders only: which of the two ways this one is closing.
  const [courierMode, setCourierMode]     = useState<CourierPayMode>('paid');
  /** Which rider the payment sheet is currently writing onto a link order. */
  const [payCourierBusy, setPayCourierBusy] = useState<string | null>(null);

  // kassa (cash shift)
  const [shift, setShift]               = useState<CashShift | null>(null);
  const [shiftChecked, setShiftChecked] = useState(false);
  const [openCashInput, setOpenCashInput] = useState('');
  const [shiftBusy, setShiftBusy]       = useState(false);
  // Kassa's Ümumi satış box: the open shift as Tarixçə counts it (Natiq Aslan,
  // 2026-10-06: "rəqəmləri sadəcə oradan götürməsi lazımdır").
  // A shop's returns in the open shift; null: could not be read.
  const [kassaBack, setKassaBack]       = useState<{ total: number } | null>(null);
  const [kassaTotals, setKassaTotals]   = useState<{ nagd: number; kart: number; kuryer: number; cemi: number } | null>(null);
  const [shiftSales, setShiftSales]     = useState<{ cash: number; card: number; courierCard?: number; courierSales?: number; courier?: number }>({ cash: 0, card: 0 });
  const [countedInput, setCountedInput] = useState('');
  const [terminalInput, setTerminalInput] = useState('');
  const [movAmount, setMovAmount]       = useState('');
  const [movReason, setMovReason]       = useState('');
  // 'ink': inkassasiya, cash taken out of the drawer and handed over, not spent.
  const [movKind, setMovKind]           = useState<'out' | 'in' | 'ink'>('out');
  const [showMovForm, setShowMovForm]   = useState(false);
  const [justClosed, setJustClosed]     = useState(false);

  const [menuSearch, setMenuSearch] = useState('');
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [printerConnected, setPrinterConnected] = useState(false);
  const [shouldPrintReceipt, setShouldPrintReceipt] = useState(true);
  // Which order's bill is on its way to the printer. Holds the id rather than a
  // flag so only that row's button goes quiet — pairing shows a browser dialog,
  // and a second press behind it would queue a duplicate bill.
  const [printBillBusy, setPrintBillBusy] = useState<string | null>(null);

  // modifier / variant modal
  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>([]);
  const [modifierItem, setModifierItem] = useState<MenuItem | null>(null);
  // group id → the option ids picked in it. A pick-one group holds at most one.
  const [selectedMods, setSelectedMods] = useState<Record<string, string[]>>({});
  const [selectedVariant, setSelectedVariant] = useState<{ id: string; name: string; price: number } | null>(null);

  // Company timezone + working hours: "Bu gün" follows the business day, so a
  // night shift's post-midnight orders stay under today until closing time
  const [bizSettings, setBizSettings] = useState<CompanySettings>(DEFAULT_SETTINGS);

  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  const [menuSize, setMenuSize] = useState<MenuSize>(DEFAULT_MENU_SIZE);
  useEffect(() => { setMenuSize(loadMenuSize()); }, []);
  const sizeCls = MENU_SIZE_CLASSES[menuSize];

  const catScrollRef = useRef<HTMLDivElement>(null);
  // Whether the category strip has more to show on each side. The arrows only
  // appear then — a "‹" always on screen next to the back button read as a
  // second back button.
  const [catMore, setCatMore] = useState({ left: false, right: false });
  const updateCatMore = useCallback(() => {
    const el = catScrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setCatMore(m => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  useEffect(() => {
    updateCatMore();
    window.addEventListener('resize', updateCatMore);
    return () => window.removeEventListener('resize', updateCatMore);
  }, [view, menu, menuSize, updateCatMore]);
  // Another size moves the buttons: keep the chosen category in view.
  useEffect(() => {
    const strip = catScrollRef.current;
    const chosen = strip?.querySelector<HTMLElement>('[data-active]');
    if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
  }, [menuSize]);
  // The meals scroll on their own, so another category or search starts at its top.
  const menuGridRef = useRef<HTMLDivElement>(null);
  useEffect(() => { menuGridRef.current?.scrollTo({ top: 0 }); }, [activeCategory, menuSearch]);
  const touchStartY = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const PULL_THRESHOLD = 72;

  const refreshAll = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setPullRefreshing(true);
    const ticket = beginOrdersRead();
    try {
      if (overrideCompanyId) {
        // The orders land the moment they arrive rather than waiting on the
        // seven reads beside them. They used to be applied after the whole
        // Promise.all, which meant a photograph taken at the start of the
        // refresh was written to the screen as much as several seconds later —
        // the widest window in the page for a stale list to overwrite a fresh
        // one, and it opened every forty seconds.
        //
        // Null when the read failed, and then the list stands: a blank
        // Sifarişlər every forty seconds is how a working restaurant looks like
        // an empty one.
        const ordersRead = readTerminalOrders(overrideCompanyId);
        ordersRead.then(d => { if (d) applyOrders(ticket, () => setOrders(d.orders)); });

        // Every read is null on a failure, and a null keeps what the screen has
        // (lib/keep-on-fail): a blip must not blank the menu or the tables.
        const [m, c, tb, st, rd, mg, kr] = await Promise.all([
          listOrNull<MenuItem>(tillFetch(`/api/public-menu?companyId=${overrideCompanyId}`), 'items'),
          listOrNull<Category>(tillFetch(`/api/public-categories?companyId=${overrideCompanyId}`), 'categories'),
          readTerminalTables(overrideCompanyId),
          readTerminalStaff(overrideCompanyId),
          listOrNull<StationReady>(tillFetch(`/api/public-station-ready?companyId=${overrideCompanyId}`), 'ready'),
          listOrNull<ModifierGroup>(tillFetch(`/api/public-modifiers?companyId=${overrideCompanyId}`), 'groups'),
          listOrNull<Courier>(tillFetch(`/api/public-couriers?companyId=${overrideCompanyId}`), 'couriers'),
        ]);
        if (m) setMenu(m);
        if (tb) { setTables(tb.tables); setHalls(tb.halls); }
        if (c) setAvailableCategories(c.filter(cat => cat.available));
        if (st) { setPinStaffList(st.staff); if (st.rules !== undefined) setTillRules(st.rules); }
        if (rd) setReadyRows(rd);
        if (kr) setCouriers(kr);
        // Keep the sets already in hand if the read failed: an empty list would
        // silently drop priced options off the next sale.
        if (mg) setModifierGroups(mg);
      } else {
        const [m, o, c, st, s, mg, tb, hl, kr] = await Promise.all([
          fetchMenuOrNull(), fetchOrdersOrNull({ limit: 200 }), fetchCategoriesOrNull(), fetchStaffAndRulesOrNull(), readOpenShift(), fetchModifierGroupsOrNull(),
          fetchTablesOrNull(), fetchHallsOrNull(), fetchCouriersWithBalance(),
        ]);
        if (m) setMenu(m);
        if (s !== undefined) setShift(s);
        if (tb) setTables(tb);
        if (hl) setHalls(hl);
        if (o) applyOrders(ticket, () => setOrders(o));
        if (c) setAvailableCategories(c.filter(cat => cat.available));
        if (st) { setPinStaffList(st.staff); if (st.rules !== undefined) setTillRules(st.rules); }
        if (mg) setModifierGroups(mg);
        if (kr) setCouriers(kr);
      }
    } catch { /* ignore */ } finally {
      if (!silent) setPullRefreshing(false);
    }
  }, [overrideCompanyId, beginOrdersRead, applyOrders]);

  // An edit in admin re-reads only what it touched (lib/data-refresh), not the
  // whole of refreshAll. A failed read keeps what the screen has.
  const refreshParts = useCallback(async (parts: Set<Part>) => {
    try {
      if (parts.has('menu')) {
        const [m, c] = overrideCompanyId
          ? await Promise.all([
              listOrNull<MenuItem>(tillFetch(`/api/public-menu?companyId=${overrideCompanyId}`), 'items'),
              listOrNull<Category>(tillFetch(`/api/public-categories?companyId=${overrideCompanyId}`), 'categories'),
            ])
          : await Promise.all([fetchMenuOrNull(), fetchCategoriesOrNull()]);
        if (m) setMenu(m);
        if (c) setAvailableCategories(c.filter(cat => cat.available));
      }
      if (parts.has('tables')) {
        if (overrideCompanyId) {
          const tb = await readTerminalTables(overrideCompanyId);
          if (tb) { setTables(tb.tables); setHalls(tb.halls); }
        } else {
          const [tb, hl] = await Promise.all([fetchTablesOrNull(), fetchHallsOrNull()]);
          if (tb) setTables(tb);
          if (hl) setHalls(hl);
        }
      }
    } catch { /* ignore */ }
  }, [overrideCompanyId]);

  const [refreshing, setRefreshing] = useState(false);
  const refreshOrders = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    if (!silent) setRefreshing(true);
    // Three realtime handlers call this, unthrottled, and so do the sync paths —
    // several are routinely in flight at once, and nothing guaranteed they came
    // back in the order they went out.
    const ticket = beginOrdersRead();
    try {
      if (overrideCompanyId) {
        const [d, r] = await Promise.all([
          // null, not an empty list: offline these two are indistinguishable, and
          // treating a dead line as "this restaurant has no open orders" wipes
          // every occupied table off the screen mid-service. The guard has to be
          // on the status rather than on the catch — the route answers its own
          // failures with `{ orders: [] }` and a 500, which parses perfectly.
          readTerminalOrders(overrideCompanyId),
          tillFetch(`/api/public-station-ready?companyId=${overrideCompanyId}`).then(r => r.json()).then(d => d.ready ?? []).catch(() => null),
        ]);
        if (d) applyOrders(ticket, () => { setOrders(d.orders); setTotalOrders(d.total); });
        // null = the request failed. Keep the last known green rather than blanking
        // the list: a blip must not make ready food look unready.
        if (r) setReadyRows(r);
      } else {
        const [o, total, r] = await Promise.all([fetchOrdersOrNull({ limit: 200 }), fetchOrdersCount(), fetchStationReadyOrNull()]);
        if (o) applyOrders(ticket, () => { setOrders(o); setTotalOrders(total); });
        // The same guard as the branch above: [] would blank the green badges on
        // a blip and make ready food look unready to the seller.
        if (r) setReadyRows(r);
      }
    } finally { if (!silent) setRefreshing(false); }
  }, [overrideCompanyId, beginOrdersRead, applyOrders]);

  // A sex finished, and the news is on the server. See refreshReady below.
  //
  // The desktop till reads readiness off its own disk, and nothing puts it there
  // between sweeps — five minutes apart, and skipped entirely while the outbox
  // has anything in it. So this handler, which has been subscribed all along,
  // was answering "an order just became ready" by re-reading a copy that did not
  // say so yet: the green arrived minutes late, and the chime with it, which on
  // a busy night is food sitting on the pass.
  //
  // Bring the readiness across first, then redraw. A browser has no local copy
  // and reads Supabase directly, so there it is the same refresh as before.
  const refreshReady = useCallback(async () => {
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (hasLocalDb() && companyId) await pullStationReady(companyId);
    await refreshOrders({ silent: true });
  }, [overrideCompanyId, refreshOrders]);

  // And on a clock, because the signal above cannot be relied on to arrive.
  //
  // The till is subscribed to order_station_ready, but it runs from a terminal
  // link and has no session of its own: whether replication actually delivers a
  // row to it is a question of RLS and of a socket staying up through a night of
  // restaurant wifi, and the answer observed on the floor was a minute and a
  // half. The waiter cannot tell a quiet kitchen from a dead socket, and neither
  // can this page.
  //
  // So readiness is also asked for outright. Cheap — one bounded read of a route
  // the till already calls — and it makes the worst case this interval instead
  // of however long the socket takes to notice it is gone. The realtime handler
  // stays: when it works it is instant, and this only ever catches what it
  // missed.
  //
  // Desktop only. A browser reads Supabase directly and has nothing to catch up.
  //
  // With the restaurant's signal up (lib/till-signal.ts) the kitchen's tap
  // arrives on it, and this only runs every three minutes as a safety net.
  const lastReadyAt = useRef(0);
  useEffect(() => {
    if (!hasLocalDb()) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (!isOnline()) return;
      if (!timerDue(lastReadyAt.current, Date.now(), tillSignalUp(), URGENT_SAFETY_NET_MS)) return;
      lastReadyAt.current = Date.now();
      void refreshReady();
    }, READY_EVERY_MS);
    return () => clearInterval(id);
  }, [refreshReady]);

  // Orders placed somewhere else reach the desktop till's screen within seconds,
  // not at the five-minute sweep. The screen is redrawn only when one arrived.
  // A safety net like the one above while the signal is up, every five minutes.
  const lastNewOrdersAt = useRef(0);
  const pullNew = useCallback(async () => {
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (!companyId) return;
    lastNewOrdersAt.current = Date.now();
    if ((await pullNewOrders(companyId, pendingOrderIds)) > 0) void refreshOrders({ silent: true });
  }, [overrideCompanyId, refreshOrders]);
  useEffect(() => {
    if (!hasLocalDb()) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden' || !isOnline()) return;
      if (!timerDue(lastNewOrdersAt.current, Date.now(), tillSignalUp(), SAFETY_NET_MS)) return;
      void pullNew();
    }, NEW_ORDERS_EVERY_MS);
    return () => clearInterval(id);
  }, [pullNew]);

  // The restaurant's signal: the database says what changed, and only then does
  // the till go and look. For the desktop till (which reads its own copy) and
  // the browser terminal link (which has no realtime of its own). A signed-in
  // browser already hears postgres_changes and is left as it was.
  useEffect(() => {
    if (!hasLocalDb() && !overrideCompanyId) return;
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (!companyId) return;
    return listenTill(companyId, kind => {
      if (kind === 'orders') {
        if (hasLocalDb()) void pullNew();
        else void refreshOrders({ silent: true });
      } else if (kind === 'ready') {
        lastReadyAt.current = Date.now();
        void refreshReady();
      } else if (kind === 'shift') {
        window.dispatchEvent(new Event('till-shift-signal'));
      }
    });
  }, [overrideCompanyId, pullNew, refreshOrders, refreshReady]);

  // ── The line ────────────────────────────────────────────────────────────────
  // Watch the connection for as long as the till is open, and the moment it comes
  // back, send everything that piled up — then re-read, so the screen shows what
  // the server actually has rather than the till's optimistic copy of it.
  useEffect(() => {
    const stop = startConnectivityWatch();
    void pendingTotal().then(setPendingCount);
    void pendingOrderIds().then(setUnsent);

    const drain = async (pull = true, opening = false) => {
      setSending(true);
      let sent = 0;
      try {
        sent = (await flushQueue(overrideCompanyId ?? getSession()?.companyId ?? null)).synced;
      } finally {
        setSending(false);
      }
      // The order just reached the server, so its kitchen tickets exist now.
      // Collect them here rather than waiting on realtime or the poll.
      void drainPrintQueue();
      const left = await pendingTotal();
      setPendingCount(left);
      setUnsent(await pendingOrderIds());
      if (left !== 0 || !pull) return;

      // Push before pull, always. The desktop till reads from its own database,
      // so re-reading after a flush would only show it its own copy back. What
      // it actually needs is the server's — the price the owner changed, the
      // table the other terminal seated — and pulling that on top of writes that
      // have not left yet would overwrite them with the server's older answer.
      // Hence the gate above: nothing is pulled until the outbox is empty.
      const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
      if (hasLocalDb() && companyId) {
        await pullAll(companyId);
        setDataVersion(v => v + 1);
      }
      // On open the page is already reading the orders (lib/open-reread.ts).
      if (rereadAfterSend({ opening, localDb: hasLocalDb(), sent })) void refreshOrders({ silent: true });
    };

    const off = onConnectivityChange(up => {
      setOnline(up);
      if (up) void drain();
    });

    // Once on open, too. onConnectivityChange reports *changes*, and a till that
    // starts up with the line already good never sees one — so a machine closed
    // mid-outage and reopened the next morning would hold last night's orders
    // until the connection happened to flap, or until the five-minute refresh
    // below got round to it. That is the exact moment the queue most needs
    // sending: everything in it was taken while nobody could reach the server.
    void drain(true, true);

    // And whenever the waiter does something. The sweep above is a safety net,
    // not the mechanism: waiting for it meant an order taken on a machine with a
    // perfectly good line reached the database three minutes later, which to
    // anyone watching the admin panel is indistinguishable from a lost sale.
    //
    // Debounced, because a waiter builds an order in bursts — five dishes and a
    // payment is six writes in as many seconds, and each one is already safely on
    // the disk. No pull afterwards either: that is a refresh of the whole
    // restaurant, and it belongs to the timer above rather than to every tap.
    let kick: ReturnType<typeof setTimeout> | undefined;
    const send = () => {
      clearTimeout(kick);
      kick = setTimeout(() => void drain(false), 1200);
      // The retry clock below stops once the queue empties. A write parked
      // after that has to start it again, or a browser tab whose first send
      // failed held the order until the line happened to flap — 23 minutes
      // for Latte Art №4171, with its payment refused in the meantime.
      if (!retry) retry = setTimeout(() => void again(), RETRY_SEND_MS);
    };
    const offWrite = onLocalWrite(send);
    // The browser's queue, which holds only what could not go straight out.
    const offEnqueue = onEnqueue(send);

    // A send that did not get through, tried again shortly.
    //
    // Everything above fires once: the write, the reconnection, the open. If the
    // attempt behind any of them fails — a few lost seconds of wifi is all it
    // takes, and the queue stops on the first entry it cannot send — the next
    // one is either the five-minute sweep or the connection happening to flap.
    // Which is why the same machine sent one order instantly and held the next
    // one for minutes, with nothing to tell the waiter which he was watching.
    //
    // So while anything is still queued, ask again on a short clock. It stops as
    // soon as the queue is empty, so a working till pays nothing for it.
    // `retry` is unset whenever the clock is not running, which is what lets
    // send() above restart it without starting a second one.
    let retry: ReturnType<typeof setTimeout> | undefined;
    const again = async () => {
      retry = undefined;
      if ((await pendingTotal()) === 0) return;
      await drain(false);
      if (!retry) retry = setTimeout(() => void again(), RETRY_SEND_MS);
    };
    retry = setTimeout(() => void again(), RETRY_SEND_MS);

    return () => { stop(); off(); offWrite(); offEnqueue(); clearTimeout(kick); clearTimeout(retry); };
  }, [overrideCompanyId, refreshOrders]);

  // While the line stays up nothing above ever fires again — onConnectivityChange
  // reports transitions, and a till that opens online and stays online would run
  // on the copy it pulled this morning. A quiet refresh on a timer is what keeps
  // a price change and another terminal's orders arriving during service.
  useEffect(() => {
    if (!hasLocalDb()) return;
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (!companyId) return;

    // What the signal said changed since the last sweep, so the sweep fetches
    // only that (planPull in lib/till-sync.ts). upSince: anything said before
    // the socket came up was never heard, so the sweep after it is a whole one.
    const heard = new Set<TillSignal>();
    let upSince = Date.now();
    const offSignal = listenTill(companyId, kind => { heard.add(kind); });
    const offStatus = onTillSignalStatus(up => { if (up) upSince = Date.now(); });

    const t = setInterval(async () => {
      if (!isOnline()) return;
      // Same rule as above: never pull over writes that have not been sent.
      setSending(true);
      try {
        await flushQueue(companyId);
      } finally {
        setSending(false);
      }
      const left = await pendingTotal();
      setPendingCount(left);
      setUnsent(await pendingOrderIds());
      if (left !== 0) return;
      const kinds = [...heard];
      heard.clear();
      const { ok, ran } = await pullChanged(companyId, kinds, tillSignalUp(), upSince);
      // A step that failed is asked for again next time.
      if (!ok) for (const k of kinds) heard.add(k);
      if (!ran) return;
      setDataVersion(v => v + 1);
      void refreshOrders({ silent: true });
    }, PULL_EVERY_MS);

    return () => { clearInterval(t); offSignal(); offStatus(); };
  }, [overrideCompanyId, refreshOrders]);

  // The badge would otherwise only move on a connection change, leaving a waiter
  // watching a stale "3 waiting" while the queue drains.
  useEffect(() => {
    if (online && pendingCount === 0) return;
    const t = setInterval(() => {
      void pendingTotal().then(setPendingCount);
      void pendingOrderIds().then(setUnsent);
    }, 3000);
    return () => clearInterval(t);
  }, [online, pendingCount]);

  // Which sex has finished its part of which order. The sexes themselves are needed
  // to work out which sex owns a line — an order line only carries menu_item_id.
  const [stations, setStations] = useState<Station[]>([]);
  const [readyRows, setReadyRows] = useState<StationReady[]>([]);

  // ── Order alerts ────────────────────────────────────────────────────────────
  // This screen makes exactly one sound: "the food is ready". Orders being punched
  // in or lines being deleted are the kitchen's business, and beep on the sex
  // screen they were sent to — a waiter has no use for another waiter's tap.
  //
  // Detection diffs the ready rows rather than reading realtime payloads, because
  // every path — realtime push (authed) and the 40s poll (public terminal) — lands
  // in the same state. One mechanism covers both modes.
  const [soundOn, setSoundOn] = useState(false);              // company-wide, admin-controlled
  const [deviceMuted, setDeviceMuted] = useState(false);      // this device only
  const [soundReady, setSoundReady] = useState(false);        // browser has allowed audio
  // Only true once asking the waiter is the last resort left: a real gesture came and
  // the browser still refused, a beep died mid-shift, or nobody has touched an idle
  // screen at all. The banner hangs off this, not off !soundReady, so an ordinary
  // waiter — who arms the sound with his first tap — never sees it.
  const [soundBlocked, setSoundBlocked] = useState(false);
  // The banner's button was pressed and the browser still said no. Distinguishes
  // "we haven't asked yet" from "asking didn't work", which the banner reports.
  const [soundAttemptFailed, setSoundAttemptFailed] = useState(false);
  const soundWanted = soundOn && !deviceMuted;

  // Whether the tab is in front, so the "food ready" diff below can hold a missed chime
  // until the waiter looks back instead of swallowing it while hidden.
  const [pageVisible, setPageVisible] = useState(true);
  useEffect(() => {
    const onVis = () => setPageVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // The mute flag is read here rather than in a useState initializer: /seller is
  // prerendered, and a server-rendered "unmuted" that flips to "muted" on hydrate
  // is a mismatch.
  useEffect(() => {
    fetchSoundEnabled().then(on => {
      setSoundOn(on);
      setDeviceMuted(localStorage.getItem('soundMuted') === '1');
    });
  }, [overrideCompanyId]);

  // ── "Food is ready" ─────────────────────────────────────────────────────────
  // The seller has ten orders on screen and one sex just finished its part of the
  // seventh. Without a sound he finds out when the food is cold.
  //
  // Keyed on order+sex, not a count: a row deleted by an undo and a different sex
  // finishing would leave the total unchanged and swallow the second alert.
  const seenReady = useRef<Set<string> | null>(null);
  useEffect(() => {
    const key = (r: StationReady) => `${r.orderId}:${r.stationId}`;
    const current = new Set(readyRows.map(key));
    const prev = seenReady.current;
    if (!prev) { seenReady.current = current; return; }  // first load — no backlog chime
    if (!soundWanted) { seenReady.current = current; return; }
    // A hidden tab cannot make a sound — the browser suspends the audio engine. Don't
    // advance the snapshot while hidden: hold the ready rows that arrived so the chime
    // fires the instant the waiter looks back (the catch-up beep), instead of being
    // silently marked seen and lost. OS push covers the truly-away case; this covers
    // the return. Re-runs on pageVisible so the held rows chime the moment we're back.
    if (document.visibilityState === 'hidden') return;
    seenReady.current = current;
    if (!soundReady) return;
    // Only orders still on the list: a paid order dropping out of the 200-row window
    // takes its ready rows with it, and that is not news.
    const openIds = new Set(orders.filter(isOrderOpen).map(o => o.id));
    for (const k of current) {
      if (!prev.has(k) && openIds.has(k.slice(0, k.lastIndexOf(':')))) {
        playOrderReady().then(ok => { if (!ok) { setSoundReady(false); setSoundBlocked(true); setSoundAttemptFailed(false); } });
        break;                       // one chime per refresh, however many sexes finished
      }
    }
  }, [readyRows, orders, soundWanted, soundReady, pageVisible]);

  // ── Failed station tickets ──────────────────────────────────────────────────
  // The agent gives up after five attempts. If the waiter isn't told, the order
  // simply never gets cooked and nobody finds out until the customer asks.
  // Once a try has failed, not after all five (lib/print-failed.ts), and asked
  // every few seconds, not only when the order list changes: a waiter who
  // switched the printer off and sent three orders saw no warning at all
  // (Natiq, 2026-12-01).
  const [serverFailed, setServerFailed] = useState<Set<string>>(new Set());
  // Orders whose ticket this till just failed to print itself (printKitchenNow).
  // Not shown at once: the queue usually prints it seconds later. After
  // MISSED_GRACE_MS the server is asked about them (lib/print-failed.ts
  // settleMissed); only with no answer at all are they shown from here.
  const missedHere = useRef<Map<string, number>>(new Map());
  const [missedShown, setMissedShown] = useState<Set<string>>(new Set());
  const printFailed = useMemo(() => new Set([...serverFailed, ...missedShown]), [serverFailed, missedShown]);
  // The pop-up across the top, on every screen (components/seller/PrintMissedBanner).
  // "Bağla" hides it until a ticket of that order fails again, and is kept on
  // the device: closing the program brought it back (2026-12-07).
  const printCompanyId = getSession()?.companyId ?? overrideCompanyId ?? null;
  const [printDismissed, setPrintDismissed] = useState<Set<string>>(new Set());
  // Until the server has answered once, the failed list is empty and would
  // throw every saved "Bağla" away.
  const [printChecked, setPrintChecked] = useState(false);
  useEffect(() => {
    setPrintChecked(false);
    setPrintDismissed(loadDismissed(printCompanyId, typeof window === 'undefined' ? undefined : window.localStorage));
  }, [printCompanyId]);
  useEffect(() => {
    if (!printChecked) return;
    setPrintDismissed(prev => { const next = keepDismissed(prev, printFailed); return next.size === prev.size ? prev : next; });
  }, [printFailed, printChecked]);
  useEffect(() => {
    if (printChecked) saveDismissed(printCompanyId, window.localStorage, printDismissed);
  }, [printDismissed, printChecked, printCompanyId]);
  const printWarned = useMemo(() => printWarnings(printFailed, orders, printDismissed), [printFailed, orders, printDismissed]);
  const refreshRef = useRef<() => void>(() => {});
  const markPrintMissed = useCallback((orderId: string) => {
    missedHere.current = new Map(missedHere.current).set(orderId, Date.now());
    setTimeout(() => refreshRef.current(), MISSED_GRACE_MS + 500);
  }, []);

  // print_jobs is behind RLS: a till signed in asks under its session, one with
  // only its terminal link through a route that checks the link. A session of
  // another company asks nothing — a terminal link must not show another
  // restaurant's warnings.
  const printLink = useMemo(() => {
    const companyId = getSession()?.companyId;
    if (companyId) return overrideCompanyId && overrideCompanyId !== companyId ? null : { link: undefined };
    if (overrideCompanyId && overrideToken) return { link: { companyId: overrideCompanyId, token: overrideToken } };
    return null;
  }, [overrideCompanyId, overrideToken]);

  const refreshPrintFailed = useCallback(async () => {
    const due = dueMissed(missedHere.current);
    const ids = printLink ? await fetchFailedPrintOrders(printLink.link, due) : null;
    if (due.length > 0) {
      setMissedShown(prev => {
        const next = settleMissed(missedHere.current, prev, due, ids !== null);
        missedHere.current = next.missed;
        return next.shown;
      });
    }
    if (!ids) return;   // could not ask: keep what is shown
    setServerFailed(new Set(ids));
    setPrintChecked(true);
  }, [printLink]);
  useEffect(() => { refreshRef.current = () => { void refreshPrintFailed(); }; }, [refreshPrintFailed]);

  useEffect(() => { refreshPrintFailed(); }, [refreshPrintFailed, orders]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshPrintFailed();
    }, 8_000);
    return () => clearInterval(timer);
  }, [refreshPrintFailed]);

  async function handleReprint(orderId: string) {
    const err = await retryPrintJobs(orderId, printLink?.link);
    if (err) { showAlert('Yenidən çap alınmadı: ' + err); return; }
    setServerFailed(prev => { const next = new Set(prev); next.delete(orderId); return next; });
    missedHere.current = new Map([...missedHere.current].filter(([id]) => id !== orderId));
    setMissedShown(prev => { const next = new Set(prev); next.delete(orderId); return next; });
    // A requeued ticket sends no signal (only new ones do), so a till that
    // prints would wait for its slow poll. This one asks at once.
    if (collectsTickets()) void drainPrintQueue();
    flashSaved();
  }

  async function enableSound() {
    const ok = await unlockSound(true);   // a real click — don't join a pre-gesture attempt
    setSoundReady(ok);
    setSoundBlocked(!ok);
    // Without this the banner looks identical before and after a click, so a waiter whose
    // device is simply muted has no way to tell the button did anything at all.
    setSoundAttemptFailed(!ok);
    if (ok) { setDeviceMuted(false); localStorage.removeItem('soundMuted'); }
  }

  // Arm the audio engine off whatever the waiter taps first — an order, Yenilə, the PIN
  // pad — instead of making him dismiss a banner to grant a permission he grants anyway
  // by working. The immediate unlockSound() covers a reload of a page already gestured
  // on; the listener covers a cold open.
  //
  // The timer is for the case a gesture never comes: a tablet left on a shelf would
  // otherwise sit silent with nothing on screen explaining why. After 10s untouched we
  // put the banner up, which is both the explanation and the tap we need.
  useEffect(() => {
    if (!soundWanted || soundReady) return;
    let alive = true;
    const armed = (ok: boolean) => {
      if (!alive || !ok) return;
      clearTimeout(timer);
      setSoundReady(true);
      setSoundBlocked(false);
      setSoundAttemptFailed(false);
    };
    const timer = setTimeout(() => { if (alive) setSoundBlocked(true); }, 10000);
    unlockSound().then(armed);
    const off = armSoundOnFirstGesture(armed);
    return () => { alive = false; clearTimeout(timer); off(); };
  }, [soundWanted, soundReady]);

  // Coming back to the screen after a lock / app-switch is exactly when iOS has
  // suspended (or zombified) the audio engine. Re-arm it the moment the tab is
  // visible again, so the next order chimes instead of us waiting for a play to
  // fail first. unlockSound() rebuilds a dead context.
  //
  // This re-arm can only promote sound to ready, never demote it. Its failures are
  // not evidence of anything: a resume outside a gesture is allowed to fail, and it
  // would flip soundReady off, restart the 10s timer above and put the banner in
  // front of a waiter whose sound works fine — on every tab switch. What audio is
  // genuinely dead looks like is a *beep* that failed to come out, and that path
  // (playOrderReady, above) still turns soundReady off and the banner on.
  //
  // focus and visibilitychange both fire on one switch back, so this runs twice;
  // unlockSound() shares a revive already in flight rather than racing itself.
  useEffect(() => {
    if (!soundWanted) return;
    const rearm = async () => {
      if (document.visibilityState !== 'visible') return;
      if (await unlockSound()) { setSoundReady(true); setSoundBlocked(false); setSoundAttemptFailed(false); }
    };
    window.addEventListener('focus', rearm);
    document.addEventListener('visibilitychange', rearm);
    return () => {
      window.removeEventListener('focus', rearm);
      document.removeEventListener('visibilitychange', rearm);
    };
  }, [soundWanted]);

  function muteDevice() {
    setDeviceMuted(true);
    localStorage.setItem('soundMuted', '1');
  }

  // The menu came back: show its categories, and keep the seller on the one
  // they are on. Test Restoran, 2026-10-06: every pull put the till back on the
  // first category, and a seller reaching for a beer tapped something else.
  const showCategories = useCallback((m: MenuItem[], c: Category[]) => {
    const available = c.filter(cat => cat.available);
    setAvailableCategories(available);
    const cats = available.filter(a => m.some(i => i.category === a.name)).map(a => a.name);
    setActiveCategory(cur => keepCategory(cur, cats));
  }, []);

  useEffect(() => {
    if (overrideCompanyId) {
      // Public terminal mode — company context comes from the secret URL token,
      // no Supabase auth session required.
      setCompanyContext(overrideCompanyId);
      setSellerName(overrideCompanyName ?? 'Satıcı');
      applyBrand(overrideBrandColor);
      // No session here, so the expiry the banner reads has to be handed in by the
      // route. Without it the terminal is the one screen that never warns.
      setExpiresAt(overrideExpiresAt ?? null);
      fetchCompanySettings(overrideCompanyId).then(next => setBizSettings(prev => keepSettings(prev, next)));
      tillFetch(`/api/public-orders?companyId=${overrideCompanyId}&limit=1`)
        .then(r => r.json()).then(d => setTotalOrders(d.total ?? 0)).catch(() => {});
      // Sexes change about once a year — fetched once at boot, not per refresh.
      // A failed read keeps the stations it has, not none.
      listOrNull<Station>(tillFetch(`/api/public-stations?companyId=${overrideCompanyId}`), 'stations')
        .then(list => { if (list) setStations(list); });
      // Fetch staff and shift together via server-side routes (bypass RLS — no auth session).
      // This effect runs again after every pull, so a failed read keeps what
      // the screen has (lib/keep-on-fail) — a blip turned the till into
      // "Növbəni aç" (Test Restoran, 2026-10-06).
      Promise.all([
        readTerminalStaff(overrideCompanyId),
        shiftOrUnknown<CashShift>(tillFetch(`/api/public-shift?companyId=${overrideCompanyId}`)),
      ]).then(([st, s]) => {
        if (st) { setPinStaffList(st.staff); if (st.rules !== undefined) setTillRules(st.rules); }
        if (s !== undefined) setShift(s);
        setShiftChecked(true);
      });
      listOrNull<ModifierGroup>(tillFetch(`/api/public-modifiers?companyId=${overrideCompanyId}`), 'groups')
        .then(mg => { if (mg) setModifierGroups(mg); });
      listOrNull<Courier>(tillFetch(`/api/public-couriers?companyId=${overrideCompanyId}`), 'couriers')
        .then(kr => { if (kr) setCouriers(kr); });
      // Guarded like every other whole-list read: this effect runs again after
      // each pull (dataVersion), by which time the seller has a screen worth
      // keeping.
      const bootTicket = beginOrdersRead();
      Promise.all([
        listOrNull<MenuItem>(tillFetch(`/api/public-menu?companyId=${overrideCompanyId}`), 'items'),
        readTerminalOrders(overrideCompanyId),
        listOrNull<Category>(tillFetch(`/api/public-categories?companyId=${overrideCompanyId}`), 'categories'),
        readTerminalTables(overrideCompanyId),
        fetchTablesEnabled(),
        fetchKassaEnabled(),
        fetchDeliveryEnabled(),
      ]).then(([m, o, c, tb, te, ke, de]) => {
        setOnline(true); setTablesOn(te); setKassaOn(ke as boolean); setDeliveryOn(de as boolean);
        if (m) setMenu(m);
        if (tb) { setTables(tb.tables); setHalls(tb.halls); }
        if (o) applyOrders(bootTicket, () => setOrders(o.orders));
        if (m && c) showCategories(m, c);
      }).catch(() => setOnline(false));
      return;
    }

    const session = getSession();
    if (!session) { router.replace('/login'); return; }
    // The till is not an employee's screen — send them to their own sex rather than
    // to a login form they are already past.
    if (session.role !== 'seller' && session.role !== 'owner') { router.replace(homeFor(session)); return; }
    validateSession(session, 'till').then(valid => {
      if (!valid) { logout(); router.replace(loginAfterCheck()); return; }
      const exp = getSession()?.expiresAt;
      if (exp !== undefined) setExpiresAt(exp);
    });
    // If another tab logs into a different account, this tab's company context
    // no longer matches the shared auth token — force re-login instead of
    // firing doomed cross-company requests.
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, s) => {
      if (!s || s.user.id !== session.id) { clearLocalSession(); router.replace('/login'); }
    });
    setCompanyContext(session.companyId);
    setSellerName(session.name);
    fetchCompanySettings(session.companyId ?? '').then(next => setBizSettings(prev => keepSettings(prev, next)));
    const cachedLogo = rememberedLogo();
    if (cachedLogo !== undefined) setLogoUrl(cachedLogo);
    fetchBranding().then(br => {
      if (!br) return;
      setLogoUrl(br.logoUrl); rememberLogo(br.logoUrl); applyBrand(br.brandColor);
    });
    // Runs again after every pull: a failed read keeps what the screen has.
    Promise.all([readOpenShift(), fetchStaffAndRulesOrNull()]).then(([s, st]) => {
      if (s !== undefined) setShift(s);
      if (st) { setPinStaffList(st.staff); if (st.rules !== undefined) setTillRules(st.rules); }
      setShiftChecked(true);
    });
    fetchOrdersCount().then(setTotalOrders);
    fetchStations().then(setStations);
    fetchStationReady().then(setReadyRows);
    fetchModifierGroupsOrNull().then(mg => { if (mg) setModifierGroups(mg); });
    fetchHallsOrNull().then(hl => { if (hl) setHalls(hl); });
    const bootTicket = beginOrdersRead();
    Promise.all([fetchMenuOrNull(), fetchOrdersOrNull({ limit: 200 }), fetchCategoriesOrNull(), fetchTablesOrNull(), fetchTablesEnabled(), fetchKassaEnabled(), fetchPrintReceipt(), fetchDeliveryEnabled()]).then(([m, o, c, tb, te, ke, pr, de]) => {
      setOnline(true); setTablesOn(te); setKassaOn(ke); setShouldPrintReceipt(pr); setDeliveryOn(de);
      if (m) setMenu(m);
      if (tb) setTables(tb);
      if (o) applyOrders(bootTicket, () => setOrders(o));
      if (m && c) showCategories(m, c);
    }).catch(() => setOnline(false));
    return () => authSub.subscription.unsubscribe();
  }, [router, overrideCompanyId, overrideCompanyName, overrideBrandColor, overrideExpiresAt, dataVersion, beginOrdersRead, applyOrders, showCategories]);

  // ── Kitchen printers ────────────────────────────────────────────────────────
  // Inside the desktop shell, or a browser with the till's USB printer for the
  // sexes set to "USB" (lib/desktopPrint.ts). Elsewhere a no-op, so the tablets
  // are unaffected.
  //
  // What decides it is the session on the machine, not the route that drew the
  // page. The register runs the terminal link inside the shell with an owner
  // already signed in, and refusing on the route alone left that session unused —
  // slips piled up in print_jobs with nothing on the network to carry them.
  //
  // A session belonging to another company is the one case to refuse: a terminal
  // link pointed at one restaurant must never drain another's queue.
  //
  // A till opened with only its terminal link and nobody signed in used to stop
  // here, and its sexes never printed. It collects through the link's token now.
  useEffect(() => {
    if (!collectsTickets()) return;
    const companyId = getSession()?.companyId;
    if (companyId) {
      if (overrideCompanyId && overrideCompanyId !== companyId) return;
      return startKitchenPrinting({ kind: 'session', companyId }, () => { clearLocalSession(); router.replace('/login'); });
    }
    if (overrideCompanyId && overrideToken) {
      return startKitchenPrinting({ kind: 'link', companyId: overrideCompanyId, token: overrideToken });
    }
  }, [overrideCompanyId, overrideToken, router]);

  useEffect(() => {
    if (overrideCompanyId) return;
    let last = 0;
    async function sync() {
      if (!getSession()) return;
      // Focus and visibilitychange fire together (lib/focus-refresh.ts).
      if (!focusRefreshDue(last, Date.now())) return;
      last = Date.now();
      const ticket = beginOrdersRead();
      try {
        const [m, o, c, st, s, mg] = await Promise.all([
          fetchMenuOrNull(), fetchOrdersOrNull({ limit: 200 }), fetchCategoriesOrNull(), fetchStaffAndRulesOrNull(), readOpenShift(), fetchModifierGroupsOrNull(),
        ]);
        if (m) setMenu(m);
        if (s !== undefined) setShift(s);
        if (mg) setModifierGroups(mg);
        if (o) applyOrders(ticket, () => setOrders(o));
        if (c) setAvailableCategories(c.filter(cat => cat.available));
        if (st) { setPinStaffList(st.staff); if (st.rules !== undefined) setTillRules(st.rules); }
      } catch { /* ignore focus sync errors */ }
    }
    function onVisible() {
      if (document.visibilityState === 'visible') sync();
    }
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [overrideCompanyId, beginOrdersRead, applyOrders]);

  // Public terminal: the anon supabase client can't receive realtime (no auth session, RLS),
  // so poll the public endpoints on an interval and on tab-focus. This propagates admin-side
  // changes (hidden menu items, deactivated sellers) to an open terminal without a manual refresh.
  // (The wrapper page handles token revalidation / link revocation separately.)
  //
  // New orders arrive on the restaurant's signal; while it is up this full
  // re-read only has the menu and the staff left to catch, so it runs every few
  // minutes instead of every 40 s.
  useEffect(() => {
    if (!overrideCompanyId) return;
    let last = Date.now();
    const sync = () => {
      if (document.visibilityState === 'hidden') return;
      last = Date.now();
      refreshAll({ silent: true });
    };
    const id = setInterval(() => {
      if (timerDue(last, Date.now(), tillSignalUp(), 3 * 60_000)) sync();
    }, 40000);
    // Focus and visibilitychange fire together, and a window switched to often
    // re-read the lot every time (lib/focus-refresh.ts).
    const onFocus = () => { if (focusRefreshDue(last, Date.now())) sync(); };
    const onVisible = () => { if (document.visibilityState === 'visible') onFocus(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [overrideCompanyId, refreshAll]);

  // Mobile browsers suspend the realtime socket on lock / app-switch / Wi-Fi↔LTE handoff
  // and it does not reliably re-subscribe, so a phone can sit on a dead channel and silently
  // never see new orders. Track the channel's live status: `realtimeUp` gates the polling
  // fallback below (desktop keeps a healthy socket and never polls), and `rtAttempt` forces
  // a fresh channel when we wake up on a dead one.
  const [realtimeUp, setRealtimeUp] = useState(false);
  const [rtAttempt, setRtAttempt] = useState(0);

  // A change names its order. The browser downloads that order and its ready
  // marks and patches the list (lib/order-patch) instead of the last 200. The
  // exe and the terminal link reread in full: the exe from its own disk, and
  // the link has no realtime of its own.
  const refreshChanged = useCallback(async (ids: Set<string>) => {
    const list = [...ids];
    const ticket = beginOrdersRead();
    const [o, total, r] = await Promise.all([fetchOrdersOrNull({ ids: list }), fetchOrdersCount(), fetchStationReadyOrNull(list)]);
    if (!o) { await refreshOrders({ silent: true }); return; }
    applyOrders(ticket, () => { setOrders(prev => patchOrders(prev, ids, o)); setTotalOrders(total); });
    if (r) setReadyRows(prev => patchReady(prev, ids, r));
  }, [beginOrdersRead, applyOrders, refreshOrders]);

  useEffect(() => {
    const patching = !hasLocalDb() && !overrideCompanyId;
    const refreshSoon = gatherOrderIds(ids => {
      if (ids && patching) void refreshChanged(ids);
      else void refreshOrders();
    }, REFRESH_GATHER_MS);
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (!companyId) return;
    let channel = supabase.channel('seller-orders');
    channel = onCompanyChange(channel, 'orders', companyId, p => refreshSoon(changedOrderId('orders', p)));
    channel = onCompanyChange(channel, 'order_items', companyId, p => refreshSoon(changedOrderId('order_items', p)));
    // A sex finishing its part is the one change the seller doesn't make himself,
    // so it's the one he'd never learn about without this.
    channel = onCompanyChange(channel, 'order_station_ready', companyId, p => {
      if (patching) refreshSoon(changedOrderId('order_station_ready', p));
      else void refreshReady();
    });
    channel.subscribe(status => setRealtimeUp(status === 'SUBSCRIBED'));
    return () => { refreshSoon.cancel(); setRealtimeUp(false); supabase.removeChannel(channel); };
  }, [refreshOrders, refreshReady, refreshChanged, overrideCompanyId, rtAttempt]);

  useEffect(() => {
    if (realtimeUp) return;
    const retry = () => setRtAttempt(a => a + 1);
    const onVisible = () => { if (document.visibilityState === 'visible') retry(); };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [realtimeUp]);

  // Only runs while the socket is not confirmed subscribed — in practice a phone whose
  // channel died. A missed order is the one failure a POS can't take, so this is the seatbelt.
  // (The public terminal has its own 40s poll and no realtime at all.)
  useEffect(() => {
    if (overrideCompanyId || realtimeUp) return;
    const id = setInterval(() => {
      if (document.visibilityState !== 'hidden') refreshOrders({ silent: true });
    }, 20000);
    return () => clearInterval(id);
  }, [overrideCompanyId, realtimeUp, refreshOrders]);

  useEffect(() => {
    const companyId = overrideCompanyId ?? getSession()?.companyId ?? null;
    if (!companyId) return;
    const editsSoon = gatherParts(parts => { void refreshParts(parts); });
    const loadSaleTypes = () => readSaleSettings(overrideCompanyId ?? null).then(s => {
      if (s) { setSaleTypes(s.types); setServiceCharge(s.serviceCharge); if (s.kind) setKind(s.kind); }
    });
    void loadSaleTypes();
    let channel = supabase.channel('seller-data');
    for (const table of DATA_TABLES) {
      channel = onCompanyChange(channel, table, companyId, () => editsSoon(table));
    }
    channel = onCompanyChange(channel, 'companies', companyId, async () => {
      const [te, ke, de] = await Promise.all([fetchTablesEnabled(), fetchKassaEnabled(), fetchDeliveryEnabled()]);
      setTablesOn(te); setKassaOn(ke); setDeliveryOn(de);
      void loadSaleTypes();
      // The owner just switched çatdırılma off and a seller may be standing on
      // one of its screens — the nav item they arrived through is gone, so
      // leaving them there is a dead end.
      if (!de) {
        setView(v => (v === 'couriers' ? 'orders' : v));
        setOrderType(t => (t === 'kuryer' ? null : t));
      }
    });
    channel.subscribe();
    return () => { editsSoon.cancel(); supabase.removeChannel(channel); };
  }, [refreshParts, overrideCompanyId]);

  // The exe and APK read Xidmət haqqı and the order types from their own copy,
  // and the companies message above arrives before that copy is downloaded
  // again — so a charge switched on in admin reached the till only on a restart
  // (2026-12-01). Read them again after every pull, like Kassa and tables.
  useEffect(() => {
    if (dataVersion === 0) return;
    void readSaleSettings(overrideCompanyId ?? null).then(s => {
      if (s) { setSaleTypes(s.types); setServiceCharge(s.serviceCharge); if (s.kind) setKind(s.kind); }
    });
  }, [dataVersion, overrideCompanyId]);

  // ── cart helpers ──────────────────────────────────────────────────────────

  // Two cart lines merge only when they are the same product, the same picks AND
  // the same price. Price is in the key because the same label can now cost
  // different amounts — a set re-priced mid-cart must not fold two lines together
  // and charge both at one price.
  // A weighed line is found by its own id (lib/weight isCartLine).
  function sameCartLine(ci: OrderItem, itemId: string, mods?: string, price?: number, lineId?: string): boolean {
    return isCartLine(ci, itemId, mods, price, lineId);
  }

  // `item.price` is the menu price (size and modifiers in it); the order type's
  // change goes on here, the one place a line gets its price, and the line
  // keeps the menu price beside it (lib/order-types pricedLine).
  function addToCart(item: MenuItem, mods?: string, variantId?: string, modifiersDetail?: SelectedModifier[]) {
    const { price, menuPrice } = pricedLine(item.price, activeChange);
    const priced = price === item.price ? item : { ...item, price };
    // A weighed dish tapped again is a second plate: its own line and weight
    // (0,350 + 0,400), never 1 kq added to the weight already typed.
    if (item.byWeight) {
      const id = crypto.randomUUID();
      setCart(prev => [...prev, { id, menuItem: priced, quantity: 1, modifiers: mods, variantId, modifiersDetail, ...(menuPrice !== undefined ? { menuPrice } : {}) }]);
      setWeighLine(id);
      return;
    }
    setCart(prev => {
      const ex = prev.find(ci => sameCartLine(ci, item.id, mods, price));
      if (ex) return prev.map(ci =>
        sameCartLine(ci, item.id, mods, price) ? { ...ci, quantity: roundQty(ci.quantity + 1) } : ci
      );
      return [...prev, { menuItem: priced, quantity: 1, modifiers: mods, variantId, modifiersDetail, ...(menuPrice !== undefined ? { menuPrice } : {}) }];
    });
  }

  // The weight typed on a cart line (lib/weight): it replaces the quantity.
  function setCartLineQty(line: OrderItem, qty: number) {
    // Returning with a receipt: never more than it has left, as addFromSale.
    if (returnMode && returnSale) {
      const sold = returnSale.lines.find(l => l.menuItemId === line.menuItem.id && l.variantId === (line.variantId ?? null));
      const room = sold ? returnRoom(sold.left, cart, line) : 0;
      if (qty > room) { showAlert(`${line.menuItem.name}: qəbzdə ${qtyLabel(room, true)} qaytarıla bilər.`); return; }
    }
    setCart(prev => prev.map(ci =>
      sameCartLine(ci, line.menuItem.id, line.modifiers, line.menuItem.price, line.id) ? { ...ci, quantity: roundQty(qty) } : ci
    ));
  }

  // "+" on a line already in the cart: one more of that line, at its price.
  // Going through addToCart would put the type's change on a second time.
  function addCartLineAgain(item: MenuItem, mods?: string, lineId?: string) {
    // Returning with a receipt: never more than it has, as addFromSale.
    if (returnMode && returnSale) {
      const line = cart.find(ci => sameCartLine(ci, item.id, mods, item.price, lineId));
      const sold = line && returnSale.lines.find(l => l.menuItemId === item.id && l.variantId === (line.variantId ?? null));
      if (sold) { addFromSale(sold); return; }
    }
    setCart(prev => prev.map(ci =>
      sameCartLine(ci, item.id, mods, item.price, lineId) ? { ...ci, quantity: roundQty(ci.quantity + 1) } : ci
    ));
  }

  // "Şərh" on a cart line: a note for that dish alone, carried in its modifiers.
  function setLineNote(line: OrderItem, note: string) {
    setCart(prev => setCartLineNote(prev, line, note));
  }

  // The "+" beside a line already on the order: one more of it, into the new batch.
  function addAgainFor(oi: OrderItem): (() => void) | null {
    const line = addAgainLine(oi, menu);
    return line ? () => addToCart(line.item, line.mods, line.variantId, line.detail) : null;
  }

  function removeFromCart(itemId: string, mods?: string, price?: number, lineId?: string) {
    setCart(prev => {
      const ex = prev.find(ci => sameCartLine(ci, itemId, mods, price, lineId));
      if (!ex) return prev;
      // 1 kq less on a weighed line; under 1 kq (0.35) it comes off whole.
      const next = stepDown(ex.quantity);
      if (next <= 0) return prev.filter(ci => ci !== ex);
      return prev.map(ci => (ci === ex ? { ...ci, quantity: next } : ci));
    });
  }

  // Name every line here, as it leaves the cart, rather than leaving it to
  // whichever store saves it. A line is edited by its id — "one Cola off" — and
  // the "−" button only appears once it has one, so a line named downstream
  // cannot be touched until a read brings the name back. Online that read is a
  // realtime refresh a second later and the wait goes unnoticed; offline there
  // is no read to wait for, and the button arrives at the next sync or not at
  // all. SQLite, the API routes and the direct insert all keep an id the client
  // supplies, so naming it early changes nothing downstream.
  function named(items: OrderItem[]): OrderItem[] {
    return items.map(ci => (ci.id ? ci : { ...ci, id: crypto.randomUUID() }));
  }

  // The reusable sets this item offers, in the order the owner arranged them.
  function groupsForItem(item: MenuItem): ModifierGroup[] {
    const ids = item.modifierGroupIds ?? [];
    if (ids.length === 0) return [];
    return ids
      .map(id => modifierGroups.find(g => g.id === id))
      .filter((g): g is ModifierGroup => !!g && g.options.length > 0);
  }

  // ── Qaytarma (lib/returns) ─────────────────────────────────────────────────
  // A manager approves every return (lib/till-rules refundNeeds). Asked
  // through the same PIN/card pad as every other approval.
  function askManager(label: string): Promise<string | null> {
    return new Promise(resolve => {
      setApprovalPin('');
      setApprovalMsg('');
      setApproval({ label, resolve });
    });
  }
  // Who approves a return, and the PIN or card that proves it: the server checks
  // it again (a name alone could be sent by anyone holding the till's link). A
  // manager at the till types their own PIN too, for the same reason.
  async function approveReturn(): Promise<{ name: string; pin?: string; card?: string } | null> {
    const need = refundNeeds(rulesOn ? tillRules : null, activeStaff ? myRole : undefined);
    if (need === 'deny') { showAlert('İcazəniz yoxdur: Qaytarma'); return null; }
    const managers = pinStaffList.some(st => st.active && st.role === 'manager');
    // The owner, signed in, in a company with no manager: their session approves.
    if (!managers && !overrideCompanyId && getSession()?.role === 'owner') return { name: getSession()?.name || effectiveSeller };
    if (!managers) {
      showAlert('Qaytarma üçün menecer təsdiqi lazımdır.\n\nAdmin → Əməkdaşlar bölməsində menecer əlavə edin.');
      return null;
    }
    approvalCredRef.current = null;
    const name = await askManager('Qaytarma');
    const cred = approvalCredRef.current as { pin?: string; card?: string } | null;
    approvalCredRef.current = null;
    if (!name || !cred) return null;
    return { name, ...cred };
  }

  // With a receipt: the sale, any day, by its number (or its barcode).
  async function findReturnSale(raw: string) {
    if (!parseReceiptLabel(raw)) { showAlert(`Qəbz nömrəsi düzgün deyil: ${raw.trim()}`); return; }
    // siteGet: a receipt of any day, which only the server has (the exe looked
    // for it in its own files and said "tapılmadı", Natiq 2026-11-24).
    const found: SaleLookup = overrideCompanyId
      ? await jsonOrNull(siteGet(`/api/public-sale?companyId=${overrideCompanyId}&label=${encodeURIComponent(raw.trim())}`))
          .then(d => d && 'sale' in d ? (d.sale ? { state: 'found', sale: d.sale as SaleForReturn } : { state: 'none' }) : { state: 'failed' })
      : await fetchSaleForReturn(raw);
    // Left Qaytarma meanwhile: the cart on screen is another sale's.
    if (!receiptWaitRef.current) return;
    if (found.state === 'failed') { showAlert('Qəbz yoxlanmadı — internet bağlantısını yoxlayıb yenidən cəhd edin.'); return; }
    setReturnCode('');
    if (found.state === 'none') {
      showAlert(`Qəbz №${raw.trim()} tapılmadı.${pendingCount > 0 ? '\n\nBu kassada hələ serverə göndərilməmiş satışlar var — bir az sonra yenidən yoxlayın.' : ''}`);
      return;
    }
    const sale = found.sale;
    if (sale.lines.length === 0) { showAlert(`Qəbz №${sale.label}: hamısı artıq qaytarılıb.`); return; }
    setReturnSale(sale); setCart([]); returnIdRef.current = null;
  }

  // A product off the receipt: at the price paid, never more than is left.
  function addFromSale(line: SaleForReturn['lines'][number]) {
    const inCart = sumQty(cart.filter(c => c.menuItem.id === line.menuItemId && (c.variantId ?? null) === line.variantId));
    const known = menu.find(m => m.id === line.menuItemId);
    if (inCart >= line.left) { showAlert(`${line.name}: qəbzdə ${qtyLabel(line.left, known?.byWeight)} qaytarıla bilər.`); return; }
    // One piece, or 1 kq, but never more than the receipt has left (0.35 kq).
    const step = takeOffStep(roundQty(line.left - inCart));
    setCart(prev => {
      const k = prev.findIndex(c => c.menuItem.id === line.menuItemId && (c.variantId ?? null) === line.variantId);
      if (k >= 0) return prev.map((c, i) => i === k ? { ...c, quantity: roundQty(c.quantity + step) } : c);
      const item = { ...(known ?? { category: '', available: true }), id: line.menuItemId, name: line.name, price: line.price } as MenuItem;
      return [...prev, { menuItem: item, quantity: step, ...(line.variantId ? { variantId: line.variantId } : {}) }];
    });
  }

  const returnCompany = () => overrideCompanyId ?? getSession()?.companyId ?? '';
  // An earlier return whose answer never came is looked up before a new one is
  // sent: saved, the cashier is told and decides; unread, nothing is sent.
  async function settlePendingReturn(key: string): Promise<boolean> {
    const pending = readPendingReturn(returnCompany());
    if (!pending || !mustAskFirst(pending, returnIdRef.current, key)) return true;
    setReturnBusy(true);
    const { from, to } = pendingWindow(pending);
    const outcome = pendingOutcome(pending, await returnsBetween(from, to, overrideCompanyId));
    setReturnBusy(false);
    if (outcome.state === 'unknown') {
      showAlert('Əvvəlki qaytarmanın yazılıb-yazılmadığı bilinmir. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
      return false;
    }
    writePendingReturn(returnCompany(), null);
    if (outcome.state === 'not_saved') return true;
    if (pending.pay === 'cash' && shift && pending.at >= shift.openedAt) await noteReturnInLocalShift(pending.id, outcome.total, pending.receipt, pending.seller);
    if (await askConfirm(
      `Əvvəlki qaytarma artıq yazılıb: −${outcome.total.toFixed(2)} ₼ (${formatDayMonthTime(pending.at, bizSettings.timezone)}${pending.receipt ? `, qəbz №${pending.receipt}` : ''}).\n\nSəbətdəki başqa qaytarmadır?`,
      { confirmLabel: 'Bəli, başqadır' },
    )) return true;
    setCart([]); setReturnSale(null); setReturnCode(''); setMobileCartOpen(false);
    returnIdRef.current = null;
    return false;
  }

  async function submitReturn() {
    if (cart.length === 0 || returnBusy) return;
    const lines = cartToReturnLines(cart);
    const key = JSON.stringify([returnSale?.id ?? null, returnPay, lines]);
    if (!(await settlePendingReturn(key))) return;
    const approver = await approveReturn();
    if (!approver) return;
    // The same return pressed again (a lost reply) keeps its id; a changed one gets a new one.
    if (returnIdRef.current?.key !== key) returnIdRef.current = { key, id: crypto.randomUUID() };
    const request: ReturnRequest = {
      id: returnIdRef.current.id, orderId: returnSale?.id ?? null, pay: returnPay,
      seller: effectiveSeller, approvedBy: approver.name, pin: approver.pin, card: approver.card, device: getDeviceId(), lines,
    };
    setReturnBusy(true);
    // Until the server answers, this one may or may not be saved (lib/pending-return).
    writePendingReturn(returnCompany(), { id: request.id, key, at: new Date().toISOString(), total: requestTotal(lines), pay: request.pay, receipt: returnSale?.label ?? null, seller: request.seller });
    let err: string | null = null;
    let total = requestTotal(lines);
    let approvedBy = approver.name;
    let reply: ReturnReply;
    if (overrideCompanyId) {
      reply = await tillPost<ReturnReply>('/api/add-return', { companyId: overrideCompanyId, token: overrideToken, request }, READ_MS);
    } else {
      reply = await recordReturn(request);
    }
    if (!reply.ok) err = reply.error ?? 'not_approved';
    else { total = Number(reply.total ?? total); approvedBy = reply.approvedBy || approvedBy; }
    setReturnBusy(false);
    if (!err || returnRefused(err)) writePendingReturn(returnCompany(), null);
    if (err && !returnRefused(err)) { showAlert(returnErrorText(err)); return; }
    if (err) { showAlert(`Qaytarılmadı.\n\n${returnErrorText(err)}`); return; }
    // The exe/APK count the drawer from their own copy of the shift: the cash
    // that went back has to be in it too (the server's copy already has it).
    if (request.pay === 'cash') await noteReturnInLocalShift(request.id, total, returnSale?.label ?? null, request.seller);
    returnIdRef.current = null;
    const paper = { total, pay: request.pay, sellerName: request.seller, approvedBy, createdAt: new Date().toISOString(),
      // As saved: the server prices them, and the slip adds up to its total.
      lines: (reply.lines ?? lines).map(l => ({ menuItemId: null, variantId: null, name: l.name, qty: l.qty, price: l.price })) };
    if (printerConnected) {
      if (shouldPrintReceipt) void printReturnReceipt(paper, overrideCompanyName || getSession()?.companyName || '', returnSale?.label ?? null);
      if (request.pay === 'cash') openCashDrawer();
    }
    setCart([]); setReturnSale(null); setReturnCode(''); setMobileCartOpen(false);
    showAlert(`Qaytarıldı: −${total.toFixed(2)} ₼ (${request.pay === 'cash' ? 'kassadan nağd' : 'karta'}).`);
    void loadLow();
  }

  // The return cart's own part: the receipt (optional), each line's price when
  // there is no receipt, and how the money goes back.
  function returnPanel() {
    return (
      <div className="space-y-2.5">
        {!returnSale ? (
          <div className="flex gap-2">
            <input value={returnCode} onChange={e => setReturnCode(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && returnCode.trim()) { e.preventDefault(); void findReturnSale(returnCode); } }}
              placeholder="Qəbz № skan edin (varsa)"
              className="flex-1 min-w-0 border border-stone-200 rounded-lg px-3 py-1.5 text-sm" />
            <button onClick={() => returnCode.trim() && void findReturnSale(returnCode)} className="px-3 rounded-lg border border-stone-200 text-sm font-semibold text-stone-700 hover:bg-stone-50">Tap</button>
          </div>
        ) : (
          <div className="rounded-xl border border-red-200 bg-red-50/50 p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-stone-800">Qəbz №{returnSale.label}</span>
              <button onClick={() => { setReturnSale(null); setReturnCode(''); setCart([]); }} title="Qəbzi sil — qəbzsiz qaytar"
                className="w-6 h-6 flex items-center justify-center rounded-md text-stone-500 hover:bg-white hover:text-red-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {returnSale.lines.map((l, k) => (
                <button key={k} onClick={() => addFromSale(l)}
                  className="px-2 py-1 rounded-lg bg-white border border-stone-200 text-xs text-stone-700 hover:border-red-300">
                  {l.name} {weighedItem(menu, l.menuItemId ?? '') ? qtyLabel(l.left, true) : `×${l.left}`} · {l.price.toFixed(2)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-stone-500">Ödənilən qiymətlə, alınandan çox olmaz.</p>
          </div>
        )}
        {!returnSale && cart.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-stone-500">Qiymət — müştəri başqa qiymətə alıbsa dəyişin:</p>
            {cart.map((oi, idx) => (
              <div key={idx} className="flex items-center gap-2 text-sm">
                <span className="flex-1 truncate text-stone-700">{oi.menuItem.name} × {isByWeight(oi) ? qtyLabel(oi.quantity, true) : oi.quantity}</span>
                <input type="number" step="0.01" min="0" value={oi.menuItem.price}
                  onChange={e => { const v = Math.max(0, parseFloat(e.target.value) || 0); setCart(c => c.map((x, k) => k === idx ? { ...x, menuItem: { ...x.menuItem, price: v } } : x)); }}
                  className="w-20 border border-stone-200 rounded-lg px-2 py-1 text-sm text-right tabular-nums" />
              </div>
            ))}
          </div>
        )}
        <div className="flex bg-stone-100 rounded-xl p-1">
          {(['cash', 'card'] as const).map(m => (
            <button key={m} onClick={() => setReturnPay(m)}
              className={`flex-1 h-8 rounded-lg text-sm font-semibold ${returnPay === m ? 'bg-white shadow-sm text-stone-900' : 'text-stone-500'}`}>
              {m === 'cash' ? 'Nağd (kassadan)' : 'Karta'}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // A barcode, scanned anywhere on the products or typed into the search box
  // and Enter (lib/barcode). One more of the same product is the same line, +1.
  // A product with option groups still asks for them; a size is already chosen.
  function scanned(raw: string) {
    const hit = findByBarcode(menu, raw);
    const searched = searchedFor(raw, menuSearch, filtered);
    if (returnMode) {
      // No sale picked yet and not a product: it is the receipt's barcode.
      // "1.5" typed while products show is a search, not receipt 1 of till 5.
      const search = raw.includes('.') && searched.length > 0;
      if (!returnSale && !hit && !search && parseReceiptLabel(raw)) { setMenuSearch(''); void findReturnSale(raw); return; }
      if (returnSale) {
        setMenuSearch('');
        const line = hit && returnSale.lines.find(l => l.menuItemId === hit.item.id && l.variantId === (hit.variant?.id ?? null));
        if (!line) { showAlert(hit ? `${hit.item.name} həmin qəbzdə yoxdur.` : `Barkod tapılmadı: ${raw.trim()}`); return; }
        addFromSale(line);
        return;
      }
    }
    if (!hit) {
      // Typed text that names products is a search: Enter on exactly one adds
      // it, on several does nothing. Only a code that matches nothing at all
      // is a failed scan.
      if (searched.length === 1) { setMenuSearch(''); handleMenuItemTap(searched[0]); return; }
      if (searched.length > 1) return;
      showAlert(`Barkod tapılmadı: ${raw.trim()}`);
      return;
    }
    setMenuSearch('');
    // Off sale is for selling: what was sold earlier can still come back.
    if (!hit.item.available && !returnMode) { showAlert(`${hit.item.name} hazırda satışda deyil.`); return; }
    if (!hit.variant) { handleMenuItemTap(hit.item); return; }
    const v = hit.variant;
    if (groupsForItem(hit.item).length > 0) {
      setSelectedMods({});
      setSelectedVariant({ id: v.id, name: v.name, price: v.price });
      setModifierItem(hit.item);
      return;
    }
    addToCart({ ...hit.item, price: v.price }, v.name, v.id);
  }

  // Read on opening, every minute, and after each sale (orders change).
  const loadLow = useCallback(async () => {
    const low = overrideCompanyId
      ? await jsonOrNull(siteGet(`/api/public-low-stock?companyId=${overrideCompanyId}`)).then(d => (d?.low ?? null) as Record<string, number> | null)
      : await fetchLowStockForTill();
    if (low) setLowLeft(low);
  }, [overrideCompanyId]);
  useEffect(() => {
    void loadLow();
    const id = setInterval(() => void loadLow(), 60_000);
    return () => clearInterval(id);
  }, [loadLow, orders.length]);

  // A scan with the cursor anywhere else on the products screen. The search
  // box takes its own (onKeyDown above); a pop-up open over the products, or
  // another box being typed in, is left alone.
  const scannedRef = useRef(scanned);
  scannedRef.current = scanned;
  const receiptWaitRef = useRef(false);
  receiptWaitRef.current = returnMode && !returnSale;
  useEffect(() => {
    if (view !== 'menu' || modifierItem || payingOrder) return;
    // Qaytarma with no receipt yet: a short receipt number is a scan too.
    const catcher = scanCatcher(code => scannedRef.current(code), Date.now,
      () => (receiptWaitRef.current ? RECEIPT_MIN_KEYS : SCAN_MIN_KEYS));
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'Enter') { if (catcher.enter()) e.preventDefault(); return; }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) catcher.key(e.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, modifierItem, payingOrder]);

  function handleMenuItemTap(item: MenuItem) {
    // Returning with a receipt: only what that sale had, at its price.
    if (returnMode && returnSale) {
      const line = returnSale.lines.find(l => l.menuItemId === item.id && (!item.variants?.length || l.variantId));
      if (!line) { showAlert(`${item.name} həmin qəbzdə yoxdur.`); return; }
      if (item.variants?.length && returnSale.lines.filter(l => l.menuItemId === item.id).length > 1) {
        showAlert('Ölçünü qəbz bölməsindən seçin.');
        return;
      }
      addFromSale(line);
      return;
    }
    const groups = groupsForItem(item);
    const hasVariants = (item.variants?.length ?? 0) > 0;
    if (hasVariants || groups.length > 0) {
      // Nothing is preselected: with prices in play, a default pick would quietly
      // add money the seller never chose. Required groups are enforced instead.
      setSelectedMods({});
      setSelectedVariant(hasVariants ? { id: item.variants![0].id, name: item.variants![0].name, price: item.variants![0].price } : null);
      setModifierItem(item);
    } else {
      addToCart(item);
    }
  }

  // What the current modal selection comes to. One place computes the price, the
  // label and the snapshot, so what the seller is shown and what is charged can
  // never disagree.
  const modifierDraft = useMemo(() => {
    if (!modifierItem) return null;
    const base = selectedVariant?.price ?? modifierItem.price;
    const detail: SelectedModifier[] = [];
    for (const g of groupsForItem(modifierItem)) {
      for (const optId of selectedMods[g.id] ?? []) {
        const opt = g.options.find(o => o.id === optId);
        if (opt) detail.push({ groupName: g.name, optionName: opt.name, price: opt.price });
      }
    }
    // Two decimals: summing 0.1-style prices in binary floating point otherwise
    // leaves 3.0000000000000004 on the receipt.
    const price = Math.round((base + detail.reduce((s, d) => s + d.price, 0)) * 100) / 100;
    const label = [selectedVariant?.name, ...detail.map(d => d.optionName)].filter(Boolean).join(' · ');
    // A required group with nothing picked blocks the add.
    const missing = groupsForItem(modifierItem).some(g => g.minSelect > 0 && (selectedMods[g.id]?.length ?? 0) === 0);
    return { price, label, detail, missing };
  // groupsForItem reads modifierGroups; both are in the deps below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modifierItem, selectedVariant, selectedMods, modifierGroups]);

  function toggleModOption(group: ModifierGroup, optionId: string) {
    setSelectedMods(prev => {
      const current = prev[group.id] ?? [];
      const isOn = current.includes(optionId);
      // Pick-one replaces; tapping the picked option again clears it, so a
      // non-required group can be left empty on purpose.
      if (group.maxSelect === 1) return { ...prev, [group.id]: isOn ? [] : [optionId] };
      if (isOn) return { ...prev, [group.id]: current.filter(id => id !== optionId) };
      if (group.maxSelect !== null && current.length >= group.maxSelect) return prev;
      return { ...prev, [group.id]: [...current, optionId] };
    });
  }

  function confirmModifiers() {
    if (!modifierItem || !modifierDraft || modifierDraft.missing) return;
    // The folded price rides on menuItem.price — the snapshot every total reads.
    const itemToAdd = { ...modifierItem, price: modifierDraft.price };
    addToCart(
      itemToAdd,
      modifierDraft.label || undefined,
      selectedVariant?.id,
      modifierDraft.detail.length > 0 ? modifierDraft.detail : undefined,
    );
    setModifierItem(null);
    setSelectedVariant(null);
    setSelectedMods({});
  }

  function tableName(id: number | null): string {
    if (!id) return tablesOn ? 'Takeaway' : '';
    return withHall(tables.find(t => t.id === id)?.name ?? `Masa ${id}`, tables, id, halls);
  }

  // What the open-orders list writes beside the order number: where this order
  // is going. The rule itself lives in lib/order-place.ts, because the admin
  // history shows the same thing about the same rows.
  function orderPlace(order: Pick<Order, 'tableNumber' | 'tableName' | 'courierId' | 'online'>): string {
    return placeOf(order, { tables, tablesOn: tablesOn && !isShop, deliveryOn, halls, shop: isShop });
  }

  function hallName(id: string | undefined): string {
    return halls.find(h => h.id === (id ?? halls[0]?.id))?.name ?? '';
  }

  // Tables predating halls have no hall_id; they belong to the first hall so the
  // floor plan never hides a table the seller can still be handed an order for.
  const firstHallId = halls[0]?.id ?? null;
  const hallTables = useMemo(
    () => tables.filter(t => (t.hallId ?? firstHallId) === activeHallId),
    [tables, activeHallId, firstHallId],
  );

  // The floor plan is scaled to the width it has and the screen down to its
  // bottom, so the whole hall shows at once (lib/floor-plan.ts).
  const [planEl, setPlanEl] = useState<HTMLDivElement | null>(null);
  const [planRoom, setPlanRoom] = useState({ width: 0, maxHeight: 440 });
  useEffect(() => {
    if (!planEl) return;
    const measure = () => {
      const r = planEl.getBoundingClientRect();
      const width = Math.round(r.width);
      // 32px: the new-order panel's bottom padding.
      const maxHeight = Math.max(280, Math.round(window.innerHeight - r.top - 32));
      setPlanRoom(p => (p.width === width && p.maxHeight === maxHeight ? p : { width, maxHeight }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(planEl);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [planEl]);
  const plan = useMemo(
    () => fitPlan(hallTables.map(tableBox), planRoom.width, planRoom.maxHeight),
    [hallTables, planRoom],
  );

  useEffect(() => {
    if (halls.length === 0) { setActiveHallId(null); return; }
    setActiveHallId(prev => (prev && halls.some(h => h.id === prev) ? prev : halls[0].id));
  }, [halls]);

  // Couriers the seller can pick from, and whether the feature is on screen at
  // all. A restaurant with no couriers on file never sees any of it.
  const activeCouriers = useMemo(() => pickableCouriers(couriers), [couriers]);
  // The Kuryerlər tab: these, plus a deactivated or deleted rider still holding money.
  const settleCouriers = useMemo(() => settleableCouriers(couriers), [couriers]);
  const courierNames = useMemo(
    () => Object.fromEntries(couriers.map(c => [c.id, c.name])) as Record<string, string>,
    [couriers],
  );
  const courierDebtTotal = useMemo(
    () => couriers.reduce((s, c) => s + Math.max(0, c.outstanding ?? 0), 0),
    [couriers],
  );
  // Each courier's unpaid deliveries: the list the server sent, brought up to
  // date with the orders on screen — a delivery closed a moment ago joins it, one
  // settled or returned since drops out.
  const courierPendingById = useMemo(() => {
    const byId = new Map(orders.map(o => [o.id, o]));
    const out: Record<string, CourierPendingOrder[]> = {};
    for (const c of couriers) {
      const list: CourierPendingOrder[] = [];
      for (const p of c.pending ?? []) {
        const o = byId.get(p.id);
        if (!o) { list.push(p); continue; }
        const owed = o.status === 'ödənilib' && o.courierId === c.id ? courierOwed(o) : 0;
        if (owed > 0.005) list.push({ ...p, owed });
      }
      for (const o of orders) {
        if (o.courierId !== c.id || o.status !== 'ödənilib' || list.some(p => p.id === o.id)) continue;
        const owed = courierOwed(o);
        if (owed > 0.005) list.push({ id: o.id, orderNumber: o.orderNumber, createdAt: o.createdAt, owed });
      }
      out[c.id] = list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    return out;
  }, [couriers, orders]);

  // Returns the list as well as storing it: the shift-close check needs the
  // figure in the same tick, and reading `couriers` there would see the render
  // before this one.
  const refreshCouriers = useCallback(async (): Promise<Courier[] | null> => {
    try {
      if (overrideCompanyId) {
        const d = await tillFetch(`/api/public-couriers?companyId=${overrideCompanyId}`).then(r => r.json());
        if (!d.couriers) return null;
        setCouriers(d.couriers);
        return d.couriers as Courier[];
      }
      const list = await fetchCouriersWithBalance();
      if (!list) return null;
      setCouriers(list);
      return list;
    } catch {
      // Keep what is on screen — an empty list would read as "nobody owes anything".
      return null;
    }
  }, [overrideCompanyId]);

  async function handleNav(id: View) {
    if (id === 'qaytarma') {
      if (!(await confirmDiscardRemovals())) return;
      updatePendingRemovals({});
      setAppendOrderId(null);
      setReturnPay('cash');
      setReturnMode(true); setReturnSale(null); setReturnCode(''); returnIdRef.current = null;
      setCart([]); setMobileCartOpen(false); setMenuSearch('');
      setSaleTypeId(shopType.id); setOrderType('takeaway'); setSelectedCourier(null);
      setView('menu');
      return;
    }
    if (id === 'new-order') setReturnMode(false);
    if (id === 'kassa' && !kassaShown) return;
    if (id === 'couriers' && !couriersShown) return;
    // Asked on every way in, before anything on screen is thrown away.
    if (id === 'history' && view !== 'history' && !(await guard(['view_history'])).ok) return;
    if (id === 'kassa' && view !== 'kassa' && !(await guard(['kassa'])).ok) return;
    if (id === 'couriers' && view !== 'couriers' && !(await guard(['couriers'])).ok) return;
    if (!(await confirmDiscardRemovals())) return;
    updatePendingRemovals({});
    setAppendOrderId(null);
    if (id === 'couriers') refreshCouriers();
    if (id === 'new-order') {
      // One kind of order that needs no table or courier: nothing to choose,
      // so it starts. Two or more, and the chooser has to appear after all.
      if (offeredTypes.length === 1 && typeFlow(offeredTypes[0], tablesOn) === 'takeaway') {
        void pickSaleType(offeredTypes[0]);
        return;
      }
      openOnMasa(); setCart([]); setSelectedCourier(null);
    }
    setView(id);
  }

  // "Yeni sifariş" opens with Masa already picked and the table map showing —
  // most orders are a table's — and the type row above to change it. Without a
  // Masa type (no tables, or the owner turned it off) the tiles ask first.
  function openOnMasa() {
    const masa = openingType(offeredTypes, tablesOn);
    setSaleTypeId(masa ? masa.id : null);
    setOrderType(masa ? 'masa' : null);
  }

  // "Hesabı böl": guests 2, 3, … become new orders on the same table. One write,
  // in the database or on this machine's own copy (lib/split-bill), and nothing
  // goes to the kitchen again. A link till goes through /api/split-order.
  async function openSplit(order: Order) {
    if (!(await guard(['split_bill'])).ok) return;
    setSplittingOrder(order);
  }

  async function confirmSplit(order: Order, parts: SplitPart[]) {
    if (splitBusy) return;
    const request = splitRequest(parts);
    if (request.length === 0) return;
    // The new bills' ids are in the key: pressing Böl again after a failure
    // without changing anything sends the same split, never a second one.
    const key = `split:${order.id}:${request.map(p => p.orderId).join(',')}`;
    setSplitBusy(true);
    const error = overrideCompanyId
      ? await postOrQueue(key, '/api/split-order',
          { orderId: order.id, parts: request, companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        ).then(r => (r.ok ? null : 'failed'))
      : await splitOrder(order.id, request, key);
    setSplitBusy(false);
    if (error) {
      showAlert(error === 'closed'
        ? 'Hesab bölünmədi.\n\nBu sifariş artıq bağlanıb.'
        : `Hesab bölünmədi.\n\nSəbəb: ${error}\n\nYenidən cəhd edin.`);
      return;
    }
    setSplittingOrder(null);
    refreshOrders();
  }

  // A card on "Yeni sifariş": remember which one (its prices), then run the
  // flow it starts — a table, a courier, or straight to the menu.
  async function pickSaleType(t: SaleType) {
    setSaleTypeId(t.id);
    const flow = typeFlow(t, tablesOn);
    if (flow === 'takeaway') await startNewOrder('takeaway');
    else setOrderType(flow);
  }

  async function startNewOrder(type: OrderType, tableNum?: number, courierId?: string) {
    if (!(await confirmDiscardRemovals())) return;
    updatePendingRemovals({});
    setAppendOrderId(null);
    setOrderType(type);
    setSelectedTable(tableNum ?? null);
    setSelectedCourier(courierId ?? null);
    // A table left half-ordered opens with what was in its cart, under the
    // order type it was started with while that type still exists, at today's
    // prices for that type.
    const saved = type === 'masa' && tableNum != null ? tableDrafts[String(tableNum)] : undefined;
    const typeId = saved?.saleTypeId && saleTypes.some(t => t.id === saved.saleTypeId) ? saved.saleTypeId : saleTypeId;
    const draft = saved ? openTableDraft(tableDrafts, tableNum!, menu, changeFor(typeId ?? undefined, saleTypes)) : null;
    if (draft) setSaleTypeId(typeId);
    setCart(draft?.items ?? []);
    setNote(draft?.note ?? '');
    setMenuSearch('');
    const cats = availableCategories.filter(a => menu.some(i => i.category === a.name)).map(a => a.name);
    if (cats.length > 0) setActiveCategory(cats[0]);
    setView('menu');
  }

  // A table on the "Yeni sifariş" map (lib/table-tap): a free one starts an
  // order, a busy one opens its order for adding, as Düzəliş does.
  async function tapTable(tableId: number) {
    const tap = tableTap(tableId, orders);
    if (tap.kind === 'new') { void startNewOrder('masa', tableId); return; }
    // startNewOrder asks before throwing staged removals away; this way must too.
    if (!(await confirmDiscardRemovals())) return;
    if (tap.kind === 'append') { startAppend(tap.order); return; }
    setExpandedOrderId(tap.orders[0].id);
    setView('orders');
  }

  // Open the menu in "append to existing order" mode (reuses the same cart UI).
  function startAppend(order: Order) {
    setAppendOrderId(order.id);
    updatePendingRemovals({});          // never carry another order's staged units in
    setCart([]);
    setNote(order.note ?? '');
    setMenuSearch('');
    const cats = availableCategories.filter(a => menu.some(i => i.category === a.name)).map(a => a.name);
    if (cats.length > 0) setActiveCategory(cats[0]);
    setView('menu');
  }

  async function cancelAppend() {
    if (!(await confirmDiscardRemovals())) return;
    updatePendingRemovals({});
    setAppendOrderId(null);
    setCart([]);
    setMenuSearch('');
    setView('orders');
  }

  async function submitAppend() {
    if (submitting || removing || !appendOrderId) return;
    const orderId = appendOrderId;
    // "Əlavə et" saves the whole edit, removals included — leaving them staged here would
    // discard them the moment the screen closes. They go first: if they fail, the alert has
    // already been shown and the screen stays put with the staged units intact.
    const target = orders.find(o => o.id === orderId);
    // A changed note is saved before the removals: the LƏĞV slip is printed by a trigger the
    // moment they land, and it reads the note off the order — saved afterwards, the kitchen got
    // the old one. This also keeps a note edited alongside removals only, which was dropped.
    const editedNote = note.trim();
    const hasRemovals = Object.values(pendingRemovalsRef.current).some(n => n > 0);
    // One manager's PIN covers the whole edit, by its strictest part: lines
    // taken off (before or after the bill) and lines added after the bill.
    let approver: string | null = null;
    if (target) {
      const actions: TillAction[] = [];
      for (const [itemId, n] of Object.entries(pendingRemovalsRef.current)) {
        const oi = target.items.find(x => x.id === itemId);
        if (n > 0 && oi) actions.push(removalAction(target, oi));
      }
      const adding = cart.length > 0 ? addAction(target) : null;
      if (adding) actions.push(adding);
      const g = await guard(actions);
      if (!g.ok) return;
      approver = g.approver;
    }
    if (target && hasRemovals && editedNote !== (target.note ?? '').trim()) {
      const noteError = overrideCompanyId
        ? (await postOrQueue(
            `note:${orderId}:${crypto.randomUUID()}`,
            '/api/add-order-items',
            { orderId, items: [], companyId: overrideCompanyId, note: editedNote, token: overrideToken },
            overrideCompanyId,
          )).ok ? null : 'failed'
        : await addItemsToOrder(orderId, [], editedNote);
      if (noteError) {
        showAlert(`Qeyd yadda saxlanmadı.\n\nSəbəb: ${noteError}\n\nYenidən cəhd edin.`);
        return;
      }
      mutateOrders(prev => prev.map(o => o.id === orderId ? { ...o, note: editedNote || undefined } : o));
    }
    if (target && !(await commitRemovals(target, approver))) return;
    // Only the note changed: save it, and send it to the kitchen on its own QEYD
    // slip. A cleared note is just saved — there is nothing to tell the cook.
    if (cart.length === 0 && !hasRemovals && target && editedNote !== (target.note ?? '').trim()) {
      setSubmitting(true);
      let noteTicket: { printed: string[] } | undefined;
      if (toKitchen && editedNote) {
        const printCompany = overrideCompanyId ?? getSession()?.companyId;
        noteTicket = {
          printed: hasLocalDb() && printCompany
            ? await printNoteNow({
                companyId: printCompany,
                orderNumber: target.orderNumber,
                table: target.tableNumber || null,
                courier: couriers.find(c => c.id === target.courierId)?.name ?? null,
                waiter: target.sellerName ?? null,
                note: editedNote,
                items: [...target.items, ...(target.removedItems ?? [])],
                menu,
                tableName: id => tableTitle(tables, id, undefined, halls),
              })
            : [],
        };
      }
      const noteError = overrideCompanyId
        ? (await postOrQueue(
            `note:${orderId}:${crypto.randomUUID()}`,
            '/api/add-order-items',
            { orderId, items: [], companyId: overrideCompanyId, note: editedNote, noteTicket, token: overrideToken },
            overrideCompanyId,
          )).ok ? null : 'failed'
        : await addItemsToOrder(orderId, [], editedNote, noteTicket);
      setSubmitting(false);
      if (noteError) {
        showAlert(`Qeyd göndərilmədi.\n\nSəbəb: ${noteError}\n\nYenidən cəhd edin.`);
        return;
      }
      mutateOrders(prev => prev.map(o => o.id === orderId ? { ...o, note: editedNote || undefined } : o));
      setPrintKitchen(true);
    }
    if (cart.length === 0) {
      // Nothing to append — the removals were the whole edit.
      setExpandedOrderId(orderId);
      setAppendOrderId(null);
      setCart([]); setNote(''); setMenuSearch('');
      setMobileCartOpen(false);
      setView('orders');
      return;
    }
    let newItems = toKitchen ? named(cart) : named(cart).map(oi => ({ ...oi, noPrint: true }));
    const newNote = note.trim();
    setSubmitting(true);
    // The desktop till prints the kitchen ticket itself, before the write; see
    // printKitchenNow. Lines it printed are marked so the server does not queue
    // them a second time.
    const printCompany = overrideCompanyId ?? getSession()?.companyId;
    if (hasLocalDb() && target && printCompany) {
      newItems = await printKitchenNow({
        companyId: printCompany,
        // Mirrors the trigger: 'append' once the kitchen holds a ticket for this order.
        kind: target.items.some(oi => !oi.noPrint) ? 'append' : 'new',
        orderNumber: target.orderNumber,
        table: target.tableNumber || null,
        courier: couriers.find(c => c.id === target.courierId)?.name ?? null,
        waiter: target.sellerName ?? null,
        note: newNote || target.note || null,
        items: newItems,
        menu,
        tableName: id => tableTitle(tables, id, undefined, halls),
        onMissed: () => markPrintMissed(orderId),
      });
    }
    const saveError = overrideCompanyId
      ? (await postOrQueue(
          // A fresh key per append: the same dish added twice to one order is two
          // legitimate writes, not a retry.
          `append:${crypto.randomUUID()}`,
          '/api/add-order-items',
          { orderId, items: newItems, companyId: overrideCompanyId, note: newNote, token: overrideToken },
          overrideCompanyId,
        )).ok ? null : 'failed'
      : await addItemsToOrder(orderId, newItems, newNote);
    setSubmitting(false);
    if (saveError) {
      const reason = /fetch|network|failed to fetch|load failed|failed/i.test(saveError)
        ? 'İnternet bağlantısı yoxdur.'
        : /closed|409/i.test(saveError)
        ? 'Sifariş artıq bağlanıb.'
        : saveError;
      showAlert(`Məhsullar əlavə edilmədi.\n\nSəbəb: ${reason}\n\nYenidən cəhd edin.`);
      return;
    }
    // Optimistically merge the new items into the order (status stays the same).
    mutateOrders(prev => prev.map(o => o.id === orderId ? { ...o, items: [...o.items, ...newItems], note: newNote || undefined } : o));
    setExpandedOrderId(orderId);
    setAppendOrderId(null);
    setCart([]); setNote(''); setMenuSearch(''); setPrintKitchen(true);
    setMobileCartOpen(false);
    setView('orders');
  }

  // Stage one unit of an existing line for removal (from the "Əlavə et" edit screen). Nothing is
  // sent yet — the tap only moves a unit into pendingRemovals, and commitRemovals() below does the
  // writing. Five taps on a five-unit line therefore become one server call, one struck-through
  // "5 əd" line on the card and one LEGV slip, instead of five of each.
  async function handleDecrementItem(order: Order, oi: OrderItem) {
    if (!oi.id || !isOrderOpen(order) || removing) return;
    const staged = pendingRemovalsRef.current[oi.id] ?? 0;
    if (staged >= oi.quantity) return;          // nothing left on the line to take off
    // Not allowed for this person at all: say so now, not after five taps. A
    // manager's PIN, when needed, is asked once when the edit is saved.
    if (staged === 0 && refused(removalAction(order, oi))) return;
    // Already cooked: taking it off now bins real food, and somebody pays for it. Not
    // blocked — the guest may genuinely have changed their mind — but not a silent tap
    // either. Asked once per line, not once per unit; who did it is on the record
    // (removed_by, removed_at) when the batch lands.
    if (staged === 0 && isItemReady(order, oi) && !(await askConfirm(`"${oi.menuItem.name}" hazırdır. Yenə də silinsin?`, { confirmLabel: 'Sil' }))) return;
    // Read again: other taps may have landed while the question was open.
    const now = pendingRemovalsRef.current[oi.id] ?? 0;
    if (now >= oi.quantity) return;
    // One piece, or 1 kq, never more than is left: 0.35 kq comes off as 0.35.
    updatePendingRemovals(p => ({ ...p, [oi.id!]: roundQty(now + takeOffStep(oi.quantity - now)) }));
  }

  function takeBackOneRemoval(oi: OrderItem) {
    const id = oi.id;
    if (!id) return;
    updatePendingRemovals(prev => takeBackOne(prev, id));
  }

  // Send everything staged as ONE batch. A SOFT delete: the row survives, struck through on the
  // card, and is what the kitchen's LEGV slip prints. One call rather than one per line, because
  // each call printed its own slip — Fanta, Cola and Su taken off together were three tickets at
  // the bar. No stock impact — apply_stock_on_payment() skips removed rows, so the warehouse never
  // drains for a dish that wasn't made.
  //
  // Returns false if the batch failed, so a caller chaining another write (submitAppend) can stop
  // rather than navigate away from removals that never landed.
  async function commitRemovals(order: Order, approver: string | null): Promise<boolean> {
    const staged = Object.entries(pendingRemovalsRef.current).filter(([, n]) => n > 0);
    if (staged.length === 0) return true;
    // The manager who approved goes on the record beside whoever removed it.
    const removedBy = approvedBy(effectiveSeller, approver);

    const now = new Date().toISOString();
    const batch: { oi: OrderItem; count: number; newQty: number; ghostId: string }[] = [];
    for (const [itemId, count] of staged) {
      const oi = order.items.find(x => x.id === itemId);
      if (!oi) continue;                        // line vanished under us; the refresh below settles it
      // The ghost's id is chosen here so the struck-through line on screen is the server's row.
      batch.push({ oi, count, newQty: Math.max(0, roundQty(oi.quantity - count)), ghostId: crypto.randomUUID() });
    }
    if (batch.length === 0) { updatePendingRemovals({}); refreshOrders(); return true; }
    setRemoving(true);

    const lines = batch.map(b => ({ orderItemId: b.oi.id!, quantity: b.newQty, ghostId: b.ghostId }));
    // Keyed by what each line lands on, so pressing the button again after a failure is a retry
    // of the same batch, not a second one.
    const key = `removals:${order.id}:${lines.map(l => `${l.orderItemId}=${l.quantity}`).sort().join(',')}`;
    const ok = overrideCompanyId
      ? (await postOrQueue(
          key,
          '/api/remove-order-items',
          { orderId: order.id, lines, companyId: overrideCompanyId, token: overrideToken, removedBy },
          overrideCompanyId,
        )).ok
      : await removeOrderItems(order.id, lines, removedBy, key);
    const applied = ok ? batch : [];
    const failed = ok ? [] : batch.map(b => b.oi.menuItem.name);

    // Optimistically apply what landed, then reconcile with the server. A removed line must move
    // into removedItems, not vanish: dropping it would make it flicker off the card and back on
    // at the next refresh.
    if (applied.length > 0) {
      mutateOrders(prev => prev.map(o => {
        if (o.id !== order.id) return o;
        let items = o.items;
        const ghosts: OrderItem[] = [];
        for (const { oi, count, newQty, ghostId } of applied) {
          const full = newQty <= 0;
          ghosts.push({
            ...oi,
            id: full ? oi.id : ghostId,             // a partial removal's ghost is a separate server row
            quantity: count,                        // …carrying only the units that were taken away
            // A fully-removed line keeps its original timestamp and stays in the batch it
            // was ordered in; a partial removal's ghost belongs to the moment it happened.
            createdAt: full ? oi.createdAt : now,
            removedAt: now,
            removedBy,
          });
          items = full
            ? items.filter(x => x.id !== oi.id)
            : items.map(x => x.id === oi.id ? { ...x, quantity: newQty } : x);
        }
        return { ...o, items, removedItems: [...(o.removedItems ?? []), ...ghosts] };
      }));
    }

    // Only clear what actually landed — a failed line keeps its staged units so the
    // seller can press the button again without re-tapping "−".
    updatePendingRemovals(prev => {
      const next = { ...prev };
      for (const { oi } of applied) delete next[oi.id!];
      return next;
    });
    setRemoving(false);
    if (failed.length > 0) {
      showAlert(`Silinmədi: ${failed.join(', ')}\n\nYenidən cəhd edin.`);
      refreshOrders();
      return false;
    }
    flashSaved();
    refreshOrders();
    return true;
  }

  // Staged units are not on the server yet, so walking away throws them out. Ask first —
  // a waiter who tapped "−" five times and left would otherwise believe the guest was
  // credited for drinks that are still on the bill.
  async function confirmDiscardRemovals(): Promise<boolean> {
    const total = Object.values(pendingRemovalsRef.current).reduce((s, n) => s + n, 0);
    if (total === 0) return true;
    return askConfirm(`${total} ədəd silinmə hələ təsdiqlənməyib.\n\nÇıxsanız ləğv olunacaq. Davam edilsin?`, { confirmLabel: 'Çıx' });
  }

  async function submitOrder() {
    if (appendOrderId) { submitAppend(); return; }
    if (cart.length === 0 || submitting) return;
    if (orderType === 'masa' && !selectedTable) return;
    if (orderType === 'kuryer' && !selectedCourier) return;
    setSubmitting(true);
    const payNow = shopSale;
    const order: Order = {
      id: crypto.randomUUID(),
      // A guess, from the orders this screen happens to be holding — the web
      // till's optimistic number, replaced by the server's on the next read.
      // The desktop till sends 0 instead and lets its own database number the
      // order: that number is the one that gets printed, so it must come from
      // the whole local table rather than from whatever is on screen.
      orderNumber: hasLocalDb() ? 0 : (orders[0]?.orderNumber ?? 0) + 1,
      tableNumber: orderType === 'masa' ? selectedTable! : 0,
      items: toKitchen && !payNow ? named(cart) : named(cart).map(oi => ({ ...oi, noPrint: true })),
      status: 'gözləyir',
      createdAt: new Date().toISOString(),
      sellerName: effectiveSeller,
      staffId: activeStaff?.id,
      courierId: orderType === 'kuryer' ? selectedCourier! : undefined,
      note: note.trim() || undefined,
      ...orderTypeFields(saleType),
      ...(cartPercent > 0 ? { serviceChargePercent: cartPercent } : {}),
    };
    // The desktop till prints the kitchen ticket itself, before the write; see
    // printKitchenNow. It needs the order's number for that, so it asks its own
    // database for the one the write would have given — the same number, since
    // nothing else writes orders on this machine between the two calls.
    const printCompany = overrideCompanyId ?? getSession()?.companyId;
    if (hasLocalDb() && printCompany) {
      const number = await nextLocalOrderNumber(printCompany);
      if (number) {
        order.orderNumber = number;
        order.items = await printKitchenNow({
          companyId: printCompany,
          kind: 'new',
          orderNumber: number,
          table: order.tableNumber || null,
          courier: couriers.find(c => c.id === order.courierId)?.name ?? null,
          waiter: order.sellerName ?? null,
          note: order.note ?? null,
          items: order.items,
          menu,
          tableName: id => tableTitle(tables, id, undefined, halls),
          onMissed: () => markPrintMissed(order.id),
        });
      }
    }
    // Offline the insert cannot go now, but the order still exists: it goes into
    // the queue under its own id, the kitchen ticket still prints over the LAN,
    // and the real order_number arrives when the line does.
    //
    // On the desktop till the question does not arise — addOrder writes to the
    // machine's own database and returns before a network could have answered —
    // so isOnline() is asked only where there is nowhere else for the order to
    // go. Asking it anyway would send a perfectly-saveable order to IndexedDB
    // whenever the probe happened to be mid-flight.
    //
    // A browser tab opened by a terminal link has no account, so it goes through
    // the server with the link's token, like every other write it makes.
    const saveError = hasLocalDb()
      ? await addOrder(order)
      : isOnline()
      ? (overrideCompanyId && overrideToken
          ? await sendOrderByLink(order, overrideCompanyId, overrideToken, `order:${order.id}`)
              .then(r => r?.reason ?? null, (e: unknown) => String(e))
          : await addOrder(order))
      : (await enqueue(`order:${order.id}`, ADD_ORDER, order, overrideCompanyId ?? null), null);
    setSubmitting(false);
    if (saveError) {
      const reason = /fetch|network|failed to fetch|load failed/i.test(saveError)
        ? 'İnternet bağlantısı yoxdur.'
        : /jwt|auth/i.test(saveError)
        ? 'Sessiya başa çatıb, səhifəni yeniləyin.'
        : /policy|permission/i.test(saveError)
        ? 'İcazə xətası.'
        : saveError;
      showAlert(`Sifariş yadda saxlanılmadı.\n\nSəbəb: ${reason}\n\nYenidən cəhd edin.`);
      return;
    }
    mutateOrders(prev => [order, ...prev]);
    if (order.tableNumber) updateTableDrafts(d => dropTableDraft(d, order.tableNumber));
    setCart([]); setNote(''); setPrintKitchen(true); setSelectedTable(null); setOrderType(null); setSaleTypeId(null); setSelectedCourier(null);
    setMobileCartOpen(false);
    // A shop: pay now, then the empty "Yeni satış" is back for the next one.
    // The sheet is opened on purpose here — the customer is at the counter with
    // the money; the restaurant reason below (a stray tap closing a table's
    // unpaid order) does not apply.
    if (payNow) { setView('new-order'); openPayment(order); return; }
    setView('orders');
    // No payment sheet here on purpose. It used to open the moment the order was
    // placed, pre-filled with the full amount as cash, so one stray tap on
    // "Ödənildi ✓" closed an order nobody had paid for yet. Payment is now always
    // deliberate: the waiter opens it from the order card's Ödəniş button when the
    // money is actually in hand.
  }

  // The bill the waiter takes to the table, printed on demand from the still-open
  // order. Nothing is written to the DB: this is a piece of paper, not a state
  // change, so it can be printed as many times as the table asks for it.
  //
  // Pairing happens here rather than sending the cashier to the admin panel. Only
  // admin has "Yazıcı seç", and a waiter who has never opened admin would press
  // this button and get silence — so an unpaired printer asks to be picked, once,
  // on the click that needs it.
  async function handlePrintBill(order: Order) {
    if (printBillBusy) return;
    setPrintBillBusy(order.id);
    try {
      let ready = printerConnected;
      if (!ready) {
        ready = await selectPrinter();
        setPrinterConnected(ready);
        // Cancelling the browser's device picker is a decision, not a fault —
        // the waiter closed it on purpose and doesn't need an alert about it.
        if (!ready) return;
      }
      const ok = await printBill(order, overrideCompanyName || getSession()?.companyName || '', logoUrl, tableTitle(tables, order.tableNumber, order.tableName, halls));
      if (!ok) {
        setPrinterConnected(false);
        showAlert('Hesab çap olunmadı — yazıcı bağlantısını yoxlayın.');
        return;
      }
      // The guest has now seen these lines: from here, taking one off or adding
      // to the order follows the after-bill rules (lib/till-rules).
      const at = new Date().toISOString();
      mutateOrders(prev => prev.map(o => o.id === order.id ? { ...o, billPrintedAt: at } : o));
      if (overrideCompanyId) {
        void postOrQueue(`bill:${order.id}:${at}`, '/api/bill-printed', { orderId: order.id, at, companyId: overrideCompanyId, token: overrideToken }, overrideCompanyId);
      } else {
        void markBillPrinted(order.id, at);
      }
    } finally {
      setPrintBillBusy(null);
    }
  }

  // The same paper the customer got when they paid, printed again from Tarixçə —
  // for the receipt that jammed, tore, or was thrown away before anyone read it.
  // Like the bill, this writes nothing: the order was closed once and stays closed,
  // so the second copy is identical to the first rather than a fresh event.
  // A shop's receipt carries its number as a barcode (Qaytarma finds the sale
  // by it), so it must be the server's number, never the browser's guess. The
  // exe and APK number orders themselves; a link till reads its recent list.
  async function realOrderNumber(order: Order): Promise<number | null> {
    if (hasLocalDb()) return order.orderNumber || null;
    if (overrideCompanyId) {
      const d = await readTerminalOrders(overrideCompanyId, '&limit=30');
      return d?.orders.find(o => o.id === order.id)?.orderNumber ?? null;
    }
    return fetchOrderNumber(order.id);
  }
  async function printShopReceipt(order: Order, cName: string): Promise<boolean> {
    const n = await realOrderNumber(order);
    const forPaper = n ? { ...order, orderNumber: n } : order;
    return printReceipt(forPaper, cName, logoUrl, tableTitle(tables, order.tableNumber, order.tableName, halls), { delivery: deliveryOn }, !!n);
  }

  async function handleReprintReceipt(order: Order) {
    if (printBillBusy) return;
    setPrintBillBusy(order.id);
    try {
      let ready = printerConnected;
      if (!ready) {
        ready = await selectPrinter();
        setPrinterConnected(ready);
        if (!ready) return;
      }
      const ok = isShop
        ? await printShopReceipt(order, overrideCompanyName || getSession()?.companyName || '')
        : await printReceipt(order, overrideCompanyName || getSession()?.companyName || '', logoUrl, tableTitle(tables, order.tableNumber, order.tableName, halls));
      if (!ok) {
        setPrinterConnected(false);
        showAlert('Qəbz çap olunmadı — yazıcı bağlantısını yoxlayın.');
      }
    } finally {
      setPrintBillBusy(null);
    }
  }

  // Tarixçə's Hesabat: the orders in view on paper, with the boxes' numbers.
  // Writes nothing, so it can be printed as often as wanted.
  async function handlePrintReport() {
    if (reportBusy || !historyWindow) return;
    setReportBusy(true);
    try {
      let ready = printerConnected;
      if (!ready) {
        ready = await selectPrinter();
        setPrinterConnected(ready);
        if (!ready) return;
      }
      const shiftNo = historyShifts.findIndex(s => s.id === historyShiftId);
      const lines = historyReportLines(historyReport(historyOrders, orderTotal, historyPaidIds), {
        companyName: overrideCompanyName || getSession()?.companyName || '',
        from: historyWindow.from,
        to: historyWindow.to,
        printedBy: effectiveSeller,
        timezone: bizSettings.timezone,
        shift: shiftNo >= 0 ? `Növbə ${shiftNo + 1}` : undefined,
        returns: isShop ? (historyBackUnread ? null : historyBack) : undefined,
      });
      if (!(await printHistoryReport(lines))) {
        setPrinterConnected(false);
        showAlert('Hesabat çap olunmadı — yazıcı bağlantısını yoxlayın.');
      }
    } finally {
      setReportBusy(false);
    }
  }

  // Tarixçə's Məhsullar on paper: what each item sold in view, as the list shows it.
  async function handlePrintItems() {
    if (itemsBusy || !historyWindow) return;
    setItemsBusy(true);
    try {
      let ready = printerConnected;
      if (!ready) {
        ready = await selectPrinter();
        setPrinterConnected(ready);
        if (!ready) return;
      }
      const shiftNo = historyShifts.findIndex(s => s.id === historyShiftId);
      const lines = itemSalesLines(historyItems, menu, {
        note: historyBackUnread ? 'Qaytarmalar oxunmadı (internet)' : undefined,
        companyName: overrideCompanyName || getSession()?.companyName || '',
        from: historyWindow.from,
        timezone: bizSettings.timezone,
        shift: shiftNo >= 0 ? `Növbə ${shiftNo + 1}` : undefined,
      });
      if (!(await printHistoryReport(lines))) {
        setPrinterConnected(false);
        showAlert('Məhsullar çap olunmadı — yazıcı bağlantısını yoxlayın.');
      }
    } finally {
      setItemsBusy(false);
    }
  }

  // Pre-fill cash with the total — the common case is exact cash payment;
  // the field selects on focus so a different amount can be typed straight over it.
  function openPayment(order: Order) {
    // An order with no lines on it has no bill, and a bill of 0.00 is never a real
    // one — it means this copy of the order arrived before its items did (a stale
    // read, or the cached list the service worker answers with during an outage).
    // Paying against it books the whole tendered amount as change: cash_amount 0,
    // change_amount 5, and the day's Nağd total quietly short by a coffee. Four
    // orders went out that way on 7 Sep. Refuse, and say why — the lines are on
    // their way, and the next read brings them.
    if (order.items.length === 0) {
      showAlert('Sifarişin məhsulları hələ yüklənməyib.\n\nBir neçə saniyə gözləyin, sonra yenidən cəhd edin.');
      refreshOrders();
      return;
    }
    setPayingOrder(order);
    setCashInput(orderTotal(order).toFixed(2));
    setCardInput('');
    setCardTyped(false);
    setCashTyped(false);
    setDiscountInput('');
    setDiscountType('₼');
    // A courier order opens on the debt path, because that is the ordinary case:
    // the rider is out with the food and the money is not here yet. The seller
    // switches to "Ödənilib" only when the guest settled at the counter.
    setCourierMode(order.courierId ? 'debt' : 'paid');
  }

  function calcDiscount(fullTotal: number): number {
    const raw = parseFloat(discountInput) || 0;
    if (discountType === '%') return round2(Math.min(fullTotal, (fullTotal * raw) / 100));
    return round2(Math.min(fullTotal, raw));
  }

  async function confirmPayment() {
    if (!payingOrder) return;
    const order = payingOrder;
    // The same rule as openPayment, held at the moment it costs money. The sheet
    // takes a snapshot, so this can only fire if an empty order got past the door,
    // but closing an order at a 0.00 bill is the one mistake with no trace on the
    // receipt and no way back — so it is checked on both sides of the sheet.
    if (order.items.length === 0) { setPayingOrder(null); refreshOrders(); return; }
    const fullTotal = orderTotal(order);
    const discountAmt = calcDiscount(fullTotal);
    // Asked before the sheet closes, so a refused discount leaves it open to fix.
    if (discountAmt > 0 && !(await guard(['discount'])).ok) return;
    const total = round2(fullTotal - discountAmt);
    // The courier is collecting: nothing is tendered here, so nothing goes into
    // the drawer and the whole discounted total rides out with the order.
    const onDebt = !!order.courierId && courierMode === 'debt';
    const cash = onDebt ? 0 : round2(parseFloat(cashInput) || 0);
    const card = onDebt ? 0 : round2(parseFloat(cardInput) || 0);
    if (cardOverBill(card, total)) return;
    const overpay = round2(Math.max(0, cash + card - total));
    const change = Math.min(overpay, cash);
    const cashKept = round2(cash - change);
    const courierDebt = onDebt ? total : 0;
    const paidAt = new Date().toISOString(); // sent along: a queued payment keeps its time
    setPayingOrder(null);
    // The DB update is conditional — a no-op if someone else already paid this order
    // One key per order: whether this payment goes now or waits in the queue,
    // the server applies it exactly once.
    const paid = overrideCompanyId
      ? (await postOrQueue(
          `pay:${order.id}`,
          '/api/update-order-status',
          { orderId: order.id, status: 'ödənilib', cashAmount: cashKept, cardAmount: card, changeAmount: change, discountAmount: discountAmt || undefined, discountType: discountAmt ? discountType : undefined, courierDebt, paidAt, companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        )).ok
      : await updateOrderStatus(order.id, 'ödənilib', cashKept, card, change, discountAmt || undefined, discountAmt ? discountType : undefined, courierDebt);
    if (paid) {
      // paidAt mirrors what the DB just wrote, so the history shows a closing time
      // straight away instead of a dash until the next fetch
      const paidOrder = { ...order, status: 'ödənilib' as const, paidAt, cashAmount: cashKept, cardAmount: card, changeAmount: change, discountAmount: discountAmt || undefined, discountType: discountAmt ? discountType : undefined, courierDebt: courierDebt || undefined };
      mutateOrders(prev => prev.map(o => o.id === order.id ? paidOrder : o));
      // The rider now owes this, and the Kuryerlər screen is one tap away —
      // wait for a refresh and it shows yesterday's figure.
      if (courierDebt > 0) {
        setCouriers(prev => prev.map(c =>
          c.id === order.courierId ? { ...c, outstanding: (c.outstanding ?? 0) + courierDebt } : c));
      }
      if (printerConnected) {
        // The public terminal link has no session, so the name has to come off
        // the props there or the receipt prints with a blank header.
        const cName = overrideCompanyName || getSession()?.companyName || '';
        if (shouldPrintReceipt) {
          if (isShop) void printShopReceipt(paidOrder, cName);
          else printReceipt(paidOrder, cName, logoUrl, tableTitle(tables, paidOrder.tableNumber, paidOrder.tableName, halls));
        }
        // Every closed bill, not just the ones that put notes in the till: a card
        // payment still needs the drawer for change owed from an earlier round,
        // and a cashier who has to open it by key stops trusting the button.
        openCashDrawer();
      }
    } else {
      refreshOrders();
    }
  }

  // ── Kuryer borcu ───────────────────────────────────────────────────────────

  function openCourierSettle(c: Courier) {
    setPayingCourier(c);
    setCourierPick([]);
    setCourierCashInput('');
  }

  // The courier settles up at the counter for the orders the seller ticks —
  // cash in hand, a card the guest tapped on the rider's terminal, or some of
  // each. A split is two payments naming the same orders, cash first, which is
  // also the order the server spreads them in.
  //
  // Each payment id is minted here and used three times over: as the outbox key,
  // as the row's primary key, and as the id of the drawer movement it produces.
  // That is what makes a resend — a double-tap, the queue flushing twice — land
  // on money that has already been counted instead of counting it again.
  async function confirmCourierPayment() {
    if (!payingCourier || courierBusy) return;
    const courier = payingCourier;
    const picked = (courierPendingById[courier.id] ?? []).filter(p => courierPick.includes(p.id));
    const total = Math.round(picked.reduce((s, p) => s + p.owed, 0) * 100) / 100;
    const cashAmt = Math.round(Math.min(total, Math.max(0, parseFloat(courierCashInput) || 0)) * 100) / 100;
    const cardAmt = Math.round((total - cashAmt) * 100) / 100;
    const owed = courier.outstanding ?? 0;
    if (total <= 0 || total > owed + 0.005) return;
    // A split is only allowed on one order: across several, nobody could say
    // which order was the cash and which the card. The modal hides the inputs.
    if (picked.length > 1 && cashAmt > 0.005 && cardAmt > 0.005) return;

    // Cash with no open drawer to put it in. The kassa module being on means
    // somebody counts this till at the end of the night, and money that arrived
    // outside a shift is money that will not be there when they do. Card money
    // never touches the drawer, so it has no shift to wait for.
    if (kassaOn && !shift && cashAmt > 0) {
      showAlert('Növbə bağlıdır.\n\nKuryerdən nağd pul götürmək üçün əvvəlcə növbəni açın.');
      return;
    }

    const orderIds = picked.map(p => p.id);
    const parts = ([['nağd', cashAmt], ['kart', cardAmt]] as [CourierPayMethod, number][])
      .filter(([, a]) => a > 0.005)
      .map(([method, amount]) => ({ method, amount, paymentId: crypto.randomUUID() }));

    setCourierBusy(true);
    const done: typeof parts = [];
    for (const part of parts) {
      const ok = overrideCompanyId
        ? (await postOrQueue(
            `courier-pay:${part.paymentId}`,
            '/api/add-courier-payment',
            {
              paymentId: part.paymentId, courierId: courier.id, amount: part.amount, by: effectiveSeller,
              method: part.method, orderIds,
              staffId: activeStaff?.id ?? null, shiftId: shift?.id ?? null,
              companyId: overrideCompanyId, token: overrideToken,
            },
            overrideCompanyId,
          )).ok
        : !(await addCourierPayment(
            courier.id, part.amount, effectiveSeller, activeStaff?.id ?? null, shift?.id ?? null, '',
            part.paymentId, part.method, orderIds,
          ));
      if (!ok) break;
      done.push(part);
    }
    setCourierBusy(false);

    if (done.length < parts.length) {
      showAlert(done.length
        ? 'Ödənişin yalnız bir hissəsi yazıldı. Kuryerin borcunu yoxlayıb qalanını yenidən qəbul edin.'
        : 'Ödəniş yazılmadı. Yenidən cəhd edin.');
      refreshCouriers();
      refreshOrders();
      if (!done.length) return;
    }

    const paidCash = done.filter(p => p.method === 'nağd').reduce((s, p) => s + p.amount, 0);
    const paidCard = done.filter(p => p.method === 'kart').reduce((s, p) => s + p.amount, 0);
    const paidTotal = paidCash + paidCard;

    // Spread over the ticked orders the way the server will — oldest first,
    // cash before card — so Tarixçə shows them paid without waiting for a sync.
    const share = new Map<string, { cash: number; card: number }>();
    let leftCash = paidCash, leftCard = paidCard;
    for (const p of picked) {
      const fromCash = Math.min(leftCash, p.owed);
      const fromCard = Math.min(leftCard, p.owed - fromCash);
      leftCash -= fromCash; leftCard -= fromCard;
      if (fromCash + fromCard > 0) share.set(p.id, { cash: fromCash, card: fromCard });
    }
    const settle = (o: Order): Order => {
      const s = share.get(o.id);
      return s ? { ...o, courierCash: (o.courierCash ?? 0) + s.cash, courierCard: (o.courierCard ?? 0) + s.card } : o;
    };
    mutateOrders(prev => prev.map(settle));
    setHistoryOrders(prev => prev.map(settle));

    setPayingCourier(null);
    setCourierPick([]);
    setCourierCashInput('');
    setCouriers(prev => prev.map(c => c.id === courier.id
      ? { ...c, outstanding: owed - paidTotal, pending: (c.pending ?? []).filter(p => !share.has(p.id)) }
      : c));
    // The history screen is showing a number this just changed.
    setHistoryCollected(prev => ({
      nagd: prev.nagd + paidCash, kart: prev.kart + paidCard,
      paidOrderIds: prev.paidOrderIds && [...prev.paidOrderIds, ...share.keys()],
    }));
    // Show it in the drawer immediately — the seller is standing at the Kassa
    // screen a tap away, and "Kassada olmalıdır" that lags by a refresh is the
    // number they will trust least.
    const cashPart = done.find(p => p.method === 'nağd');
    if (shift && cashPart) {
      setShift(prev => prev && prev.id === shift.id
        ? { ...prev, movements: [...prev.movements, { id: cashPart.paymentId, at: new Date().toISOString(), amount: cashPart.amount, reason: 'Kuryer ödənişi', by: effectiveSeller }] }
        : prev);
    }
  }

  function openCancel(order: Order) {
    setCancellingOrder(order);
    setCancelReason(null);
    setCancelOtherText('');
  }

  async function confirmCancel() {
    if (!cancellingOrder || !cancelReason || cancelBusy) return;
    const cancelling = cancellingOrder;
    const reason = cancelReason === 'Digər' ? cancelOtherText.trim() : cancelReason;
    if (!reason) return;
    const g = await guard(['cancel']);
    if (!g.ok) return;
    const by = approvedBy(effectiveSeller, g.approver);
    setCancelBusy(true);
    // Conditional in the DB — a no-op if the order got paid in the meantime
    const ok = overrideCompanyId
      ? (await postOrQueue(
          `cancel:${cancelling.id}`,
          '/api/cancel-order',
          { orderId: cancelling.id, reason, by, companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        )).ok
      : await cancelOrder(cancelling.id, reason, by);
    setCancelBusy(false);
    setCancellingOrder(null);
    if (ok) {
      mutateOrders(prev => prev.map(o => o.id === cancelling.id
        ? { ...o, status: 'ləğv edildi' as OrderStatus, cancelReason: reason, cancelledBy: by, cancelledAt: new Date().toISOString() }
        : o));
    } else {
      refreshOrders();
    }
  }

  async function openMove(order: Order) {
    if (!(await guard(['move_table'])).ok) return;
    setMovingOrder(order);
    setMoveTarget(null);
  }

  async function confirmMove() {
    if (!movingOrder || !moveTarget || moveBusy) return;
    const moving = movingOrder;
    const target = moveTarget;
    setMoveBusy(true);
    // Conditional in the DB — a no-op if the order got paid or closed meanwhile
    const ok = overrideCompanyId
      ? (await postOrQueue(
          // The target is in the key: moving a party twice while offline is two
          // separate writes, and both must land in the order they were made.
          `move:${moving.id}:${target}`,
          '/api/move-table',
          { orderId: moving.id, tableId: target, companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        )).ok
      : await moveOrderTable(moving.id, target);
    setMoveBusy(false);
    setMovingOrder(null);
    if (ok) {
      mutateOrders(prev => prev.map(o => o.id === moving.id ? movedToTable(o, target) : o));
    } else {
      refreshOrders();
    }
  }

  // Who is actually taking this one. The seller picks a rider when the order is
  // rung up, but the food is not ready yet and the rider who leaves with it is
  // often someone else — so the choice stays changeable until the order closes.
  function openReassign(order: Order) {
    setReassigningOrder(order);
    setReassignTarget(null);
  }

  // The write itself, shared by the modal above and the payment sheet — a link
  // order gets its first rider from inside the sheet, where the seller is
  // standing when the question comes up.
  async function assignCourier(order: Order, target: string): Promise<boolean> {
    // Conditional in the DB — a no-op if the order got paid or closed meanwhile
    const ok = overrideCompanyId
      ? (await postOrQueue(
          // The rider is in the key: two reassignments made offline are two
          // writes, and both must land in the order they were made.
          `courier:${order.id}:${target}`,
          '/api/change-courier',
          { orderId: order.id, courierId: target, companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        )).ok
      : await changeOrderCourier(order.id, target);
    if (ok) {
      mutateOrders(prev => prev.map(o => o.id === order.id ? { ...o, courierId: target } : o));
    } else {
      refreshOrders();
    }
    return ok;
  }

  async function confirmReassign() {
    if (!reassigningOrder || !reassignTarget || reassignBusy) return;
    const order = reassigningOrder;
    const target = reassignTarget;
    setReassignBusy(true);
    await assignCourier(order, target);
    setReassignBusy(false);
    setReassigningOrder(null);
  }

  // Picking the rider without leaving the payment sheet. The order is written
  // straight away rather than held until "Ödə": the sheet's whole shape depends
  // on having a courier — the Ödənilib/Kuryer yığacaq choice, and the debt that
  // choice writes — and a rider chosen but not yet saved would leave those
  // reading from a value the order does not have.
  async function pickPayingCourier(target: string) {
    if (!payingOrder || payCourierBusy) return;
    const order = payingOrder;
    setPayCourierBusy(target);
    const ok = await assignCourier(order, target);
    setPayCourierBusy(null);
    if (ok) {
      setPayingOrder({ ...order, courierId: target });
      // The ordinary case for a delivery, and the same default openPayment uses:
      // the rider is leaving with the food and brings the money back.
      setCourierMode('debt');
    }
  }

  // ── kassa (cash shift) ────────────────────────────────────────────────────

  const expectedCash = shift ? drawerCash(shift, shiftSales.cash) : 0;

  useEffect(() => {
    if (view === 'kassa' && shift) {
      if (overrideCompanyId) {
        salesOrNull<ShiftSales>(tillFetch(`/api/public-shift-sales?companyId=${overrideCompanyId}&openedAt=${encodeURIComponent(shift.openedAt)}`))
          .then(s => { if (s) setShiftSales(s); });
      } else {
        fetchShiftSales(shift.openedAt, { shop: isShop }).then(s => { if (s) setShiftSales(s); });
      }
      const now = new Date().toISOString();
      const hs: HistoryShift = { id: shift.id, openedAt: shift.openedAt, openedBy: shift.openedBy };
      const win = shiftLoadWindow(hs, now);
      Promise.all([
        ordersBetween(win.from, win.to, overrideCompanyId),
        courierCollections(shift.openedAt, now, overrideCompanyId),
        isShop ? returnsBetween(shift.openedAt, now, overrideCompanyId) : [],
      ]).then(([list, collected, returns]) => {
        setKassaBack(returns && returnTotals(returns));
        if (list) setKassaTotals(shiftTotals(list, hs, now, orderTotal,
          collected.paidOrderIds ? new Set(collected.paidOrderIds) : undefined));
      });
    }
  }, [view, shift, overrideCompanyId, isShop]);

  // Detect when admin closes the shift externally
  // — at once on the restaurant's signal, and on a clock that slows to every
  // five minutes while the signal is up.
  useEffect(() => {
    let last = Date.now();
    const check = async () => {
      last = Date.now();
      const open = overrideCompanyId
        ? await shiftOrUnknown<CashShift>(tillFetch(`/api/public-shift?companyId=${overrideCompanyId}`))
        : await readOpenShift();
      // undefined is a failed read, not a closed shift: on a blip the seller was
      // thrown to Sifarişlər from Kassa or Tarixçə (Test Restoran, 2026-10-06).
      if (open === null && shift) { setShift(null); setView('orders'); }
      // Opened on another till: a waiter kept off the kassa is waiting for it.
      else if (open && !shift) setShift(open);
    };
    const id = setInterval(() => {
      if (timerDue(last, Date.now(), tillSignalUp(), SAFETY_NET_MS)) void check();
    }, 30_000);
    const onSignal = () => void check();
    window.addEventListener('till-shift-signal', onSignal);
    return () => { clearInterval(id); window.removeEventListener('till-shift-signal', onSignal); };
  }, [shift, overrideCompanyId]);

  // Today's orders, or one kassa shift's when one is picked in Tarixçə.
  const loadHistory = useCallback(() => {
    if (!bizSettings.timezone) return;
    const dayStart = businessDayStartUtc(businessToday(bizSettings), bizSettings).toISOString();
    const now = new Date().toISOString();
    setHistoryLoading(true);
    // The orders never wait on the shift list: a slow line there must not
    // leave Tarixçə empty. A shift can only be picked once the list is in.
    const picked = historyShifts.find(s => s.id === historyShiftId);
    const { from, to } = picked ? shiftWindow(picked, now) : { from: dayStart, to: now };
    // A shift's orders are the ones it was paid in (ordersOfShift), so the
    // fetch reaches back for orders opened before it began.
    const fetchWin = picked ? shiftLoadWindow(picked, now) : { from, to };
    const load = ordersBetween(fetchWin.from, fetchWin.to, overrideCompanyId);
    // The boxes need both: which deliveries were paid back in view decides
    // their Nağd / Kart / Kuryer split, so neither is shown without the other.
    Promise.all([
      load.then(list => { if (list) { setHistoryOrders(picked ? ordersOfShift(list, picked, now) : list); setHistoryWindow({ from, to }); } }),
      courierCollections(from, to, overrideCompanyId).then(setHistoryCollected),
      // A shop's returns in the same window (lib/returns). A failed read keeps what it has
      // of this same view, never another shift's.
      ...(isShop ? [returnsBetween(from, to, overrideCompanyId).then(rs => {
        const key = picked?.id ?? dayStart;
        if (rs) { historyReturnsFor.current = key; setHistoryReturns(rs); }
        else if (historyReturnsFor.current !== key) setHistoryReturns(null);
      })] : []),
    ]).finally(() => setHistoryLoading(false));
    // siteGet, not tillFetch: the till keeps only the open shift, and closed
    // ones are what this list is for. Offline the picker simply stays hidden.
    const shiftsLoad: Promise<HistoryShift[]> = overrideCompanyId
      ? siteGet(`/api/public-shifts?companyId=${overrideCompanyId}&from=${encodeURIComponent(dayStart)}&to=${encodeURIComponent(now)}`)
          .then(r => r.json()).then(d => d.shifts ?? []).catch(() => [])
      : fetchShifts(20);
    shiftsLoad.then(list => setHistoryShifts(shiftsOfDay(list, dayStart, now)));
    // historyShifts is read, not watched: a fresh list must not reload the orders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bizSettings, overrideCompanyId, historyShiftId, isShop]);

  useEffect(() => {
    if (view === 'history') loadHistory();
  }, [view, loadHistory]);

  async function handleOpenShift() {
    if (!(await guard(['kassa'])).ok) return;
    const cash = parseFloat(openCashInput) || 0;
    setShiftBusy(true);
    let s = null;
    if (overrideCompanyId) {
      // The till chooses the id and the opening time, so a shift can be opened
      // with no line at all: cash movements and receipts reference this id
      // straight away, and the insert carrying it is replayed later.
      const shiftId = crypto.randomUUID();
      const openedAt = new Date().toISOString();
      const body = { companyId: overrideCompanyId, openingCash: cash, openedBy: effectiveSeller, token: overrideToken, shiftId, openedAt };

      if (hasLocalDb()) {
        // The machine is the authority here: the shift opens on the disk and
        // the insert follows. Nothing to wait for, and nothing to lose if the
        // line never comes back before the drawer does.
        const res = await postOrQueue(`shift:${shiftId}`, '/api/open-shift', body, overrideCompanyId);
        if (res.ok) s = { id: shiftId, openedAt, openedBy: effectiveSeller, openingCash: cash, movements: [], edits: [] };
      } else if (isOnline()) {
        const d = await fetch('/api/open-shift', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `shift:${shiftId}` },
          body: JSON.stringify(body),
          // Weak internet must not leave "Növbəni aç" spinning forever.
          signal: AbortSignal.timeout(15000),
        }).then(r => r.json()).catch(() => ({ shift: null }));
        if (d.shift) s = { id: d.shift.id, openedAt: d.shift.opened_at, openedBy: d.shift.opened_by, openingCash: Number(d.shift.opening_cash), closedAt: d.shift.closed_at ?? undefined, movements: Array.isArray(d.shift.movements) ? d.shift.movements : [], edits: [] };
      } else {
        await enqueue(`shift:${shiftId}`, '/api/open-shift', body, overrideCompanyId);
        s = { id: shiftId, openedAt, openedBy: effectiveSeller, openingCash: cash, movements: [], edits: [] };
      }
    } else {
      s = await openShift(cash, effectiveSeller);
    }
    setShiftBusy(false);
    if (s) { setShift(s); setOpenCashInput(''); setJustClosed(false); }
  }

  async function handleAddMovement() {
    if (!shift) return;
    const raw = parseFloat(movAmount) || 0;
    // Maliyyə reads this reason and puts the money in the owner's inkassasiya
    // account straight away (isInkassasiya).
    const reason = movKind === 'ink' ? 'İnkassasiya' : movReason.trim();
    if (raw <= 0 || !reason) return;
    // The id is what lets an admin correct this entry later — generate it here so
    // the optimistic row and the stored one are the same movement.
    const mv: ShiftMovement = { id: crypto.randomUUID(), at: new Date().toISOString(), amount: movKind === 'in' ? raw : -raw, reason, by: effectiveSeller };
    const prevShift = shift;
    setShift({ ...shift, movements: [...shift.movements, mv] });
    setShowMovForm(false); setMovAmount(''); setMovReason(''); setMovKind('out');
    try {
      if (overrideCompanyId) {
        // The movement already carries the id an admin uses to correct it later,
        // which makes it exactly the right idempotency key.
        const res = await postOrQueue(
          `movement:${mv.id}`,
          '/api/add-shift-movement',
          { shiftId: shift.id, movement: mv, companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        );
        if (!res.ok) throw new Error('failed');
      } else {
        await addShiftMovement(shift.id, mv);
      }
    } catch {
      setShift(prevShift);
      showAlert('Hərəkət yadda saxlanılmadı. Yenidən cəhd edin.');
    }
  }

  async function handleCloseShift() {
    if (!shift || countedInput === '') return;

    // The one thing the till must not do offline. Closing reconciles the drawer
    // against the day's sales, and those come from the server — offline that
    // request fails and the sales read as zero, so the shift would be recorded
    // as short by exactly a full day's takings. The same applies while writes
    // are still queued: the sales figure would be missing whatever has not
    // landed yet. Better to make them wait than to write a false record.
    if (!online || pendingCount > 0) {
      showAlert(
        !online
          ? 'İnternet yoxdur — növbəni bağlamaq olmaz.\n\nBağlantı bərpa olunanda yenidən cəhd edin.'
          : `Hələ ${pendingCount} əməliyyat serverə göndərilməyib.\n\nGözləyin, sonra növbəni bağlayın.`,
      );
      return;
    }

    // Money that is out with a rider and not in the drawer. A warning, never a
    // block: courier debt is a running balance carried across days by design, so
    // refusing to close until every courier is square would mean the shift can
    // never close at all — and a seller who cannot close will invent a payment.
    const freshCouriers = (await refreshCouriers()) ?? couriers;
    const owedNow = freshCouriers.reduce((s, c) => s + Math.max(0, c.outstanding ?? 0), 0);
    if (owedNow > 0.005 && !(await askConfirm(
      `Kuryerlərdə ${owedNow.toFixed(2)} ₼ borc qalıb.\n\nBu pul kassada deyil — növbənin hesabına daxil edilmir.\n\nNövbəni bağlayaq?`,
      { confirmLabel: 'Növbəni bağla' },
    ))) return;

    const counted = parseFloat(countedInput) || 0;
    const countedCard = terminalInput === '' ? undefined : parseFloat(terminalInput) || 0;
    setShiftBusy(true);
    // re-fetch shift + sales right before closing so movements added elsewhere
    // and last-second payments are all in the snapshot
    const fresh = overrideCompanyId
      ? await tillFetch(`/api/public-shift?companyId=${overrideCompanyId}`).then(r => r.json()).then(d => d.shift ?? shift).catch(() => shift)
      : (await fetchOpenShift()) ?? shift;
    // A shop closes on the server's figures: this machine's own count has no
    // card returns. The check above proved the line up and nothing unsent.
    const read = isShop ? siteGet : tillFetch;
    const sales = overrideCompanyId
      ? await salesOrNull<ShiftSales>(read(`/api/public-shift-sales?companyId=${overrideCompanyId}&openedAt=${encodeURIComponent(fresh.openedAt)}`))
      : await fetchShiftSales(fresh.openedAt, { shop: isShop, closing: true });
    // Closing on unread sales would save 0 ₼ as the shift's takings.
    if (!sales) {
      setShiftBusy(false);
      showAlert('Satışlar oxunmadı — internet bağlantısını yoxlayıb yenidən cəhd edin.');
      return;
    }
    const expected = drawerCash(fresh, sales.cash);
    if (overrideCompanyId) {
      const closeBody = { shiftId: fresh.id, expectedCash: expected, countedCash: counted, closedBy: effectiveSeller, cardSales: cardSalesToSave(sales.card), countedCard, closedAt: new Date().toISOString(), companyId: overrideCompanyId, token: overrideToken };
      // Local-first on the desktop, so the till's own shift closes with the same
      // figures it just sent rather than reading open until the next pull. The
      // guard above already proved the line is up and the outbox empty.
      await postOrQueue(`close:${fresh.id}`, '/api/close-shift', closeBody, overrideCompanyId);
    } else {
      await closeShift(fresh.id, expected, counted, effectiveSeller, cardSalesToSave(sales.card), countedCard);
    }
    setShiftBusy(false);
    setShift(null); setCountedInput(''); setTerminalInput(''); setView('orders');
    setJustClosed(true);
  }

  async function loadMoreOrders() {
    setLoadingMore(true);
    try {
      // A failed read is not "no more orders": say so instead of adding nothing.
      const more = overrideCompanyId
        ? await listOrNull<Order>(tillFetch(`/api/public-orders?companyId=${overrideCompanyId}&limit=200&offset=${orders.length}`), 'orders')
        : await fetchOrdersOrNull({ limit: 200, offset: orders.length });
      if (!more) { showAlert('Sifarişlər yüklənmədi — internet bağlantısını yoxlayıb yenidən cəhd edin.'); return; }
      mutateOrders(prev => [...prev, ...more.filter((m: { id: string }) => !prev.some(p => p.id === m.id))]);
    } finally { setLoadingMore(false); }
  }

  async function handleStatusChange(id: string, status: OrderStatus) {
    const prevStatus = orders.find(o => o.id === id)?.status;
    mutateOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
    const ok = overrideCompanyId
      ? (await postOrQueue(
          `status:${id}:${status}`,
          '/api/update-order-status',
          { orderId: id, status, paidAt: new Date().toISOString(), companyId: overrideCompanyId, token: overrideToken },
          overrideCompanyId,
        )).ok
      : await updateOrderStatus(id, status);
    if (!ok && prevStatus) {
      mutateOrders(prev => prev.map(o => o.id === id ? { ...o, status: prevStatus } : o));
    }
  }

  const cartTotal   = dishesTotal(cart);
  // A weighed line counts as one thing, not as 0.35 (lib/weight).
  const cartCount   = countCart(cart);
  const appendOrder = appendOrderId ? orders.find(o => o.id === appendOrderId) ?? null : null;
  // The type this cart is priced under: the open order's when adding to one,
  // otherwise the card the new order was started from.
  const saleType = saleTypes.find(t => t.id === saleTypeId) ?? null;
  const activeChange = appendOrder ? changeFor(appendOrder.orderType, saleTypes) : saleType?.change ?? NO_CHANGE;
  const offeredTypes = shownTypes(saleTypes, { tablesOn, deliveryOn });
  const navTabs = sellerTabs({ kassaShown, couriersShown })
    .map(id => ({ id: id as View, label: tabLabel(id, kind), icon: TAB_ICONS[id] }))
    // A shop's Qaytarma, last in the menu (SHOP-MODE.md).
    .concat(isShop ? [{ id: 'qaytarma' as View, label: 'Qaytarma', icon: RotateCcw }] : []);
  // Return mode lasts only while on the products screen.
  useEffect(() => { if (view !== 'menu' && returnMode) { setReturnMode(false); setReturnSale(null); setReturnCode(''); returnIdRef.current = null; } }, [view, returnMode]);

  // A shop has no type row and no table map: "Yeni satış" is the products,
  // with the sale already a Mağazada one. Runs whenever the till lands on
  // "new-order" — on opening, on the tab, and after each payment.
  const shopType = shopSaleType(saleTypes);
  const shopDelivery = couriersShown ? shopDeliveryType(saleTypes, deliveryOn) : null;
  useEffect(() => {
    if (isShop && view === 'new-order' && !appendOrderId) void pickSaleType(shopType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, isShop]);

  // The till opens on "Yeni sifariş" (lib/seller-nav), so it has to start the
  // way pressing that tab does: Masa picked and the table map showing. The
  // owner's types and the tables switch arrive after the first paint, so this
  // runs again when they do — but only while nothing has been started yet.
  const offeredKey = offeredTypes.map(t => t.id).join(',');
  const openedRef = useRef(false);
  useEffect(() => {
    if (isShop || view !== 'new-order' || cart.length > 0 || selectedTable !== null || appendOrderId) return;
    if (openedRef.current && orderType !== null && orderType !== 'masa') return;
    openedRef.current = true;
    // One kind of order that needs no table: straight to the menu, as the tab does.
    if (offeredTypes.length === 1 && typeFlow(offeredTypes[0], tablesOn) === 'takeaway') {
      void pickSaleType(offeredTypes[0]);
      return;
    }
    openOnMasa();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offeredKey, tablesOn]);
  // Xidmət haqqı on what is in the cart: the open order's percent when adding
  // to one (it was set when the order was taken), otherwise the new order's.
  const cartPercent = appendOrder ? appendOrder.serviceChargePercent ?? 0 : chargeFor(serviceCharge, newOrderTypeId(saleType, orderType));
  const cartCharge = appendOrder ? addedCharge(appendOrder, cart) : serviceAmount(cartTotal, cartPercent);
  // A shop sale is paid on the spot (lib/shop-mode): no note, no kitchen, and
  // the button opens payment. A delivery is still sent and paid later.
  const shopSale = paysNow({ kind, appending: !!appendOrderId, delivery: orderType === 'kuryer' });
  // No Şərh per line and no Qeyd for the order in a shop (lib/shop-mode takesNotes).
  const lineNote = takesNotes(kind) ? setLineNote : undefined;
  const cartToPayNow = cartToPay(cartTotal, cartCharge);
  // The line under the cart's title: where this order is going, with the
  // type's name in front when it is one the owner added ("Banket · Masa 5").
  function cartHeading(): string {
    if (appendOrder) return `№${orderLabel(appendOrder)}-ə əlavə`;
    const place = orderType === 'kuryer' ? `Kuryer · ${courierNames[selectedCourier ?? ''] ?? ''}`
      : !tablesOn ? 'Yeni sifariş'
      : orderType === 'takeaway' ? (isShop ? 'Mağazada' : 'Takeaway')
      : tableName(selectedTable);
    if (!saleType || saleType.builtIn) return place;
    return orderType === 'masa' ? `${saleType.name} · ${place}` : saleType.name;
  }
  // The edit screen's button also sends removals and a changed note (a QEYD slip)
  // on their own, so an empty cart doesn't disable it then.
  const submit = submitButton({
    appending: !!appendOrder,
    cartCount: cart.length,
    removals: Object.values(pendingRemovals).reduce((s, n) => s + n, 0),
    noteChanged: !!appendOrder && note.trim() !== (appendOrder.note ?? '').trim(),
    busy: submitting || removing,
  });
  // Category tab order follows the admin's saved category order
  const categories  = [...new Set(availableCategories.filter(a => menu.some(i => i.category === a.name)).map(a => a.name))];
  const menuQuery   = azNormalize(menuSearch.trim());
  const filtered    = menuQuery
    ? menu.filter(m => (m.available || returnMode) && (azNormalize(m.name).includes(menuQuery) || !!findByBarcode([m], menuSearch)))
    : menu.filter(m => m.category === activeCategory && (m.available || returnMode));
  const active      = orders.filter(isOrderOpen);
  const bizToday    = businessToday(bizSettings);
  const isToday     = (iso: string) => businessDay(iso, bizSettings) === bizToday;
  const todayOrders = active.filter(o => isToday(o.createdAt));
  const prevOrders  = active.filter(o => !isToday(o.createdAt));

  // ── Which sexes have finished ───────────────────────────────────────────────
  // The only signal on this screen: green means the food is on the counter. A line
  // is green when the sex that makes it has said so.
  const menuById = useMemo(() => menuIndex(menu), [menu]);
  // readyStationIds, not the raw rows: a sex that said "done" before the waiter added
  // one more beer is not done any more, and the beer must not read as ready.
  const readyByOrder = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const o of active) m.set(o.id, readyStationIds(o, readyRows, menuById, stations));
    return m;
  }, [active, readyRows, menuById, stations]);

  // "3/10 hazır" counts LINES, not sexes: the waiter is carrying plates, and a sex
  // with one beer and a sex with nine kebabs are not half the order each.
  const readyProgress = useCallback((o: Order): { done: number; total: number } => {
    const ready = readyByOrder.get(o.id);
    if (!ready || ready.size === 0) return { done: 0, total: o.items.length };
    let done = 0;
    for (const item of o.items) if (lineReady(item, ready, menuById, stations)) done++;
    return { done, total: o.items.length };
  }, [readyByOrder, menuById, stations]);

  const isItemReady = useCallback((o: Order, item: OrderItem): boolean => {
    const ready = readyByOrder.get(o.id);
    if (!ready) return false;
    return lineReady(item, ready, menuById, stations);
  }, [readyByOrder, menuById, stations]);

  const historyQuery = historySearch.trim().toLowerCase();
  // A split payment is both cash and card, so it shows under either filter.
  const filteredHistoryOrders = historyOrders.filter(o =>
    // Kuryer is every delivery, paid back or not — the status pill says which.
    // A delivery the rider has settled also counts under Nağd or Kart, by the
    // road its money came back; a split one under both.
    (historyPay === 'all' ||
      (historyPay === 'kuryer' ? !!o.courierId :
        o.status === 'ödənilib' && (historyPay === 'nagd'
          ? (o.cashAmount ?? 0) + (o.courierCash ?? 0)
          : (o.cardAmount ?? 0) + (o.courierCard ?? 0)) > 0)) &&
    (!historyQuery ||
      orderSearchText(o).includes(historyQuery) ||
      (o.sellerName ?? '').toLowerCase().includes(historyQuery) ||
      orderPlace(o).toLowerCase().includes(historyQuery)));
  // Only the sales in view: Nağd + Kart + Kuryer = Cəmi. Courier money for
  // orders outside the view is in Kassa's Mədaxil, not here.
  const historyPaidIds = historyCollected.paidOrderIds ? new Set(historyCollected.paidOrderIds) : undefined;
  const { nagd: historyNagd, kart: historyKart, kuryer: historyKuryer, cemi: historyRevenue } =
    historyTotals(historyOrders, orderTotal, historyPaidIds);
  // A shop's returns in view: their own box, and Cəmi after them (lib/returns).
  const historyBack = returnTotals(historyReturns ?? []);
  const historyBackUnread = isShop && historyReturns === null;
  const historyShown = historyOrders.length > 0 || (isShop && (historyBackUnread || historyBack.total > 0));
  // Məhsullar: every order in view like the boxes, not only the ones the search shows.
  const historyItems = itemSalesAfterReturns(itemSales(historyOrders), isShop ? historyReturns ?? [] : [], menu);

  // ── sidebar (desktop only) ────────────────────────────────────────────────

  function SidebarContent() {
    return (
      <div className="flex flex-col h-full bg-white">
        <div className={`flex items-center h-14 border-b border-stone-100/50 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          {!collapsed && (
            <span className="font-semibold text-stone-800 text-sm truncate max-w-[180px]">{overrideCompanyName || getSession()?.companyName || 'Satıcı Paneli'}</span>
          )}
          <button
            onClick={() => setCollapsed(c => !c)}
            className="w-8 h-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-700 transition-colors flex"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className={`flex flex-col gap-1 p-3 flex-1 ${collapsed ? 'items-center' : ''}`}>
          {navTabs.map(n => {
            const Icon = n.icon;
            const isActive = n.id === 'qaytarma' ? returnMode && view === 'menu' : view === n.id || (n.id === 'new-order' && view === 'menu' && !returnMode);
            const badge = n.id === 'orders' && active.length > 0 ? active.length : null;

            if (collapsed) {
              return (
                <button
                  key={n.id}
                  title={n.label}
                  onClick={() => handleNav(n.id)}
                  className={`relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors ${isActive ? 'bg-primary-100 text-primary-800' : 'text-stone-500 hover:bg-stone-100 hover:text-stone-700'}`}
                >
                  <Icon className="w-4 h-4" />
                  {badge && <span className="absolute -top-1 -right-1 w-4 h-4 bg-primary-800 text-white text-[9px] rounded-full flex items-center justify-center font-bold">{badge}</span>}
                </button>
              );
            }

            return (
              <button
                key={n.id}
                onClick={() => handleNav(n.id)}
                className={`flex items-center gap-3 h-9 px-3 rounded-lg text-sm font-medium transition-colors w-full ${isActive ? 'bg-primary-800 text-white shadow-sm' : 'text-stone-600 hover:bg-primary-50 hover:text-primary-900'}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left truncate">{n.label}</span>
                {badge && (
                  <span className={`text-xs rounded-full px-1.5 py-0.5 font-semibold ${isActive ? 'bg-white/20 text-white' : 'bg-primary-800 text-white'}`}>
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {!collapsed ? (
          <div className="px-4 py-4 border-t border-stone-100/50">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-bold">
                {effectiveSeller[0]?.toUpperCase()}
              </div>
              <span className="text-xs text-stone-600 truncate">{effectiveSeller}</span>
              {/* Offline is not an error here — the till keeps working. What the
                  waiter needs to know is how much has not reached the server yet,
                  because that is what is lost if this machine dies. */}
              <div className="ml-auto">
                <SyncStatus online={online} pending={pendingCount} sending={sending} />
              </div>
            </div>
            {!overrideCompanyId && (
              <button onClick={() => { forgetPins(); logout(); router.push("/login"); }} className="flex items-center gap-2 text-xs text-stone-500 hover:text-red-500 transition-colors">
                <LogOut className="w-3.5 h-3.5" /> Çıxış
              </button>
            )}
          </div>
        ) : (
          <div className="py-4 flex flex-col items-center gap-2 border-t border-stone-100/50">
            <div className="w-7 h-7 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-bold">
              {effectiveSeller[0]?.toUpperCase()}
            </div>
            <SyncStatus online={online} pending={pendingCount} sending={sending} compact />
            {!overrideCompanyId && (
              <button onClick={() => { forgetPins(); logout(); router.push("/login"); }} title="Çıxış" className="text-stone-500 hover:text-red-500 transition-colors">
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── render ────────────────────────────────────────────────────────────────

  // A freshly installed desktop till has an empty database. Fill it before
  // anything else: every screen below reads the local copy, and they would each
  // render an empty version of themselves — no menu, no room, no staff, which
  // also means no PIN pad and no way in.
  if (needsSetup && setupCompanyId) {
    return (
      <TillSetup
        companyId={setupCompanyId}
        onDone={() => { setNeedsSetup(false); setDataVersion(v => v + 1); }}
      />
    );
  }

  // No taking money without an open shift: until one exists, the only screen
  // a seller can see is the open-shift form.
  if (pinLocked) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6">
        <div className="w-12 h-12 rounded-2xl bg-primary-800 flex items-center justify-center mb-4">
          <Coffee className="w-6 h-6 text-white" />
        </div>
        <h2 className="font-bold text-xl text-stone-800">{overrideCompanyName || getSession()?.companyName || 'Satıcı Paneli'}</h2>
        <p className="text-sm text-stone-500 mt-1 mb-6">PIN kodunuzu daxil edin</p>

        <div className="flex gap-3 mb-3 h-4 items-center">
          {[0, 1, 2, 3].map(i => (
            <span key={i} className={`rounded-full transition-all ${i < pinInput.length ? 'w-3.5 h-3.5 bg-primary-800' : 'w-3 h-3 bg-stone-300'}`} />
          ))}
        </div>
        <p className={`text-sm h-5 mb-4 ${pinMsg ? 'text-red-500' : 'text-transparent'}`}>{pinMsg || '·'}</p>

        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
            <button key={d} onClick={() => pressPin(d)} disabled={pinBusy}
              className="w-[4.5rem] h-[4.5rem] sm:w-20 sm:h-20 rounded-2xl bg-white border border-stone-200 text-2xl font-semibold text-stone-700 hover:bg-stone-50 active:scale-95 transition-all disabled:opacity-50">
              {d}
            </button>
          ))}
          <span />
          <button onClick={() => pressPin('0')} disabled={pinBusy}
            className="w-[4.5rem] h-[4.5rem] sm:w-20 sm:h-20 rounded-2xl bg-white border border-stone-200 text-2xl font-semibold text-stone-700 hover:bg-stone-50 active:scale-95 transition-all disabled:opacity-50">
            0
          </button>
          <button onClick={() => setPinInput(p => p.slice(0, -1))} disabled={pinBusy || pinInput.length === 0}
            className="w-[4.5rem] h-[4.5rem] sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center text-stone-500 hover:bg-stone-200/50 active:scale-95 transition-all disabled:opacity-30">
            {pinBusy
              ? <span className="w-5 h-5 border-2 border-stone-300 border-t-primary-800 rounded-full animate-spin" />
              : <Delete className="w-6 h-6" />}
          </button>
        </div>

        {!overrideCompanyId && (
          <button onClick={() => setLogoutConfirm(true)} className="mt-8 flex items-center gap-2 text-xs text-stone-400 hover:text-red-500 transition-colors">
            <LogOut className="w-3.5 h-3.5" /> Terminaldan çıxış
          </button>
        )}
        {logoutConfirm && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 px-4">
            <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-xs text-center">
              <p className="font-semibold text-stone-800 mb-1">Terminaldan çıxmaq istəyirsiniz?</p>
              <p className="text-sm text-stone-500 mb-5">Hesabdan tam çıxış olacaq. Davam etmək üçün sahibkarın yenidən daxil olması tələb olunacaq.</p>
              <div className="flex gap-3">
                <button onClick={() => setLogoutConfirm(false)} className="flex-1 py-2.5 rounded-xl border border-stone-200 text-sm font-semibold text-stone-600 hover:bg-stone-50 transition-colors">Ləğv et</button>
                <button onClick={() => { forgetPins(); logout(); router.push("/login"); }} className="flex-1 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 text-white text-sm font-semibold transition-colors">Çıxış</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!shiftChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <span className="w-8 h-8 border-2 border-stone-200 border-t-primary-800 rounded-full animate-spin" />
      </div>
    );
  }

  if (!shift && kassaOn && !kassaShown) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 w-full max-w-sm text-center">
          <div className="w-12 h-12 rounded-2xl bg-stone-200 flex items-center justify-center mx-auto mb-3">
            <Wallet className="w-6 h-6 text-stone-500" />
          </div>
          <h1 className="text-xl font-bold text-stone-800">Növbə açılmayıb</h1>
          <p className="text-stone-600 text-sm mt-1 mb-6">Kassir və ya menecer növbəni açandan sonra işə başlaya bilərsiniz.</p>
          <button
            onClick={() => { sessionStorage.removeItem('activeStaff'); setActiveStaff(null); }}
            className="w-full bg-primary-800 hover:bg-primary-900 text-white font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2"
          >
            <KeyRound className="w-4 h-4" /> Başqa əməkdaş
          </button>
        </div>
      </div>
    );
  }

  if (!shift && kassaOn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 w-full max-w-sm">
          <div className="text-center mb-6">
            <div className="w-12 h-12 rounded-2xl bg-primary-800 flex items-center justify-center mx-auto mb-3">
              <Wallet className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-xl font-bold text-stone-800">{justClosed ? 'Növbə bağlandı ✓' : 'Növbəni aç'}</h1>
            <p className="text-stone-600 text-sm mt-1">
              {justClosed ? 'Yeni növbə açmaq üçün başlanğıc məbləği daxil et' : 'İşə başlamaq üçün kassadakı məbləği daxil et'}
            </p>
          </div>
          <label className="block text-sm font-medium text-stone-700 mb-1.5">Kassada başlanğıc məbləğ (₼)</label>
          <input
            type="number" min="0" step="0.01" placeholder="0.00"
            value={openCashInput}
            onChange={e => setOpenCashInput(e.target.value)}
            className="w-full border border-stone-200 rounded-xl px-4 py-3 text-base font-semibold text-center focus:outline-none focus:ring-2 focus:ring-primary-700 mb-4"
            autoFocus
          />
          <button
            onClick={handleOpenShift}
            disabled={shiftBusy || openCashInput === ''}
            className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2"
          >
            {shiftBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
            Növbəni aç
          </button>
          {!overrideCompanyId && (
            <button
              onClick={() => { forgetPins(); logout(); router.push("/login"); }}
              className="w-full mt-3 text-sm text-stone-500 hover:text-red-500 transition-colors flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" /> Çıxış
            </button>
          )}
        </div>
        {approval && (
          <ApprovalPad
            action={approval.label}
            mode={approvalMode}
            pin={approvalPin}
            msg={approvalMsg}
            busy={approvalBusy}
            onDigit={d => void pressApprovalPin(d)}
            onCard={c => void tapApprovalCard(c)}
            onBack={() => setApprovalPin(p => p.slice(0, -1))}
            onCancel={() => closeApproval(null)}
          />
        )}
      </div>
    );
  }

  function onTouchStart(e: React.TouchEvent) {
    touchStartY.current = pullMayStart(e.target as Element) ? e.touches[0].clientY : null;
  }
  function onTouchMove(e: React.TouchEvent) {
    if (touchStartY.current === null) return;
    const delta = e.touches[0].clientY - touchStartY.current;
    if (delta > 5) setPullDistance(Math.min(delta * 0.5, PULL_THRESHOLD));
    else setPullDistance(0);
  }
  function onTouchEnd() {
    if (pullDistance >= PULL_THRESHOLD && !pullRefreshing) refreshAll();
    setPullDistance(0);
    touchStartY.current = null;
  }

  return (
    <div
      // The menu is exactly as tall as the screen: only the meals and the cart's
      // lines scroll, so search, categories and "Sifariş ver" never leave it.
      className={view === 'menu' ? 'h-screen supports-[height:100dvh]:h-dvh flex flex-col overflow-hidden bg-white' : 'min-h-screen bg-white'}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >

      {/* Transient "saved" toast — confirms an existing-line edit reached the server */}
      {savedToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 bg-primary-800 text-white text-sm font-medium px-4 py-2 rounded-full shadow-lg">
          <Check className="w-4 h-4" />
          Yadda saxlanıldı
        </div>
      )}

      <PrintMissedBanner
        orders={printWarned}
        onReprint={() => { for (const o of printWarned) void handleReprint(o.id); }}
        onClose={() => setPrintDismissed(prev => new Set([...prev, ...printWarned.map(o => o.id)]))}
      />

      {/* Offline, said once and plainly, across the top of the till.
          The corner badge answers "how much is waiting"; it does not answer the
          question a waiter has the moment the wifi drops, which is "is this
          thing still working?" — and the honest answer is yes, so the strip is
          amber rather than red and says what still works rather than what does
          not. A red banner would stop a room full of staff taking orders at
          exactly the moment the design says they should carry on. */}
      {!online && (
        <div className="sticky top-0 z-[60] shrink-0 bg-amber-100 border-b border-amber-200 px-4 py-1.5 flex items-center justify-center gap-2 text-amber-900 text-xs font-medium">
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
          <span>İnternet yoxdur — işləməyə davam edin. Sifarişlər saxlanılır və qayıdanda öz-özünə göndəriləcək.</span>
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-200 tabular-nums">{pendingCount}</span>
          )}
        </div>
      )}

      {/* Header */}
      {/* A phone held sideways is ~360px tall: on the menu its height goes to the meals. */}
      <header className={`sticky top-0 z-50 h-14 shrink-0 border-b border-stone-100/60 bg-white/90 backdrop-blur-sm flex items-center gap-3 px-4 ${view === 'menu' ? '[@media(max-height:480px)]:hidden' : ''}`}>
        <div className="flex items-center gap-2">
          {logoUrl ? (
            <img src={tillImage(logoUrl)} alt="" className="w-7 h-7 rounded-lg object-cover border border-stone-100" />
          ) : logoUrl === undefined ? (
            <div className="w-7 h-7 rounded-lg bg-stone-100" />
          ) : (
            <div className="w-7 h-7 rounded-lg bg-primary-800 flex items-center justify-center">
              <Coffee className="w-4 h-4 text-white" />
            </div>
          )}
          <span className="font-semibold text-stone-800 text-sm md:hidden truncate max-w-[160px]">{overrideCompanyName || getSession()?.companyName}</span>
        </div>
        <div className="flex-1" />
        {/* Whether the server has tonight's service. Green when it does, amber
            with a count while it is catching up, grey when there is nothing to
            catch up with. Here rather than only in the sidebar footer, which is
            collapsed on a small screen and easy to never look at. */}
        <SyncStatus online={online} pending={pendingCount} sending={sending} below />
        {/* The desktop shell has no browser chrome, so a till opened from admin
            would be a room with no door. Only shown to a machine that is actually
            signed in — on a waiter's tablet there is no admin to go back to. */}
        {overrideCompanyId && isDesktop() && getSession()?.companyId === overrideCompanyId && (
          <button
            onClick={() => router.push('/admin')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50 transition-colors"
            title="Admin panelinə qayıt"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Admin</span>
          </button>
        )}
        {/* The sexes' printer IPs, set at the till the printers sit next to. Only
            on the desktop, which is the one that prints, and only with a link
            token to authorise the change. */}
        {overrideCompanyId && overrideToken && isDesktop() && (
          <StationPrinters companyId={overrideCompanyId} token={overrideToken} />
        )}
        {/* The drawer belongs to whoever is standing at the machine, not to the
            admin panel: change is handed over here, and a note goes in here. Kept
            usable with no printer paired — the drawer opens through the printer
            cable, so an unpaired till pairs first and then kicks it. */}
        <button
          onClick={async () => {
            let ready = printerConnected;
            if (!ready) {
              ready = await selectPrinter();
              setPrinterConnected(ready);
            }
            if (ready) openCashDrawer();
          }}
          title="Pul çəkməcəsini aç"
          className="flex items-center gap-1.5 px-3 py-1.5 bg-stone-50 border border-stone-100 rounded-xl hover:border-emerald-300 hover:bg-emerald-50 transition-colors"
        >
          <Printer className="w-4 h-4 text-emerald-600" />
          <span className="hidden sm:inline text-xs font-semibold text-emerald-700">Pul çəkməcəsi</span>
        </button>
        {/* Not on a phone: with it the top bar was wider than the screen and
            the bottom menu fell out of view. "Dəyiş" still switches the waiter. */}
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-stone-50 border border-stone-100 rounded-xl">
          <div className="w-6 h-6 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-bold">
            {effectiveSeller[0]?.toUpperCase()}
          </div>
          <span className="text-sm font-medium text-stone-700 hidden sm:inline">{effectiveSeller}</span>
        </div>
        {pinEnabled && activeStaff && (
          <button
            onClick={() => { sessionStorage.removeItem('activeStaff'); setActiveStaff(null); }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50 transition-colors"
            title="Satıcını dəyiş"
          >
            <KeyRound className="w-4 h-4" />
            <span className="hidden sm:inline">Dəyiş</span>
          </button>
        )}
        <InstallPWA />
      </header>

      {/* Pull-to-refresh indicator */}
      {(pullDistance > 0 || pullRefreshing) && (
        <div
          className="shrink-0 flex items-center justify-center gap-2 text-sm text-stone-500 overflow-hidden"
          style={{ height: pullRefreshing ? 44 : Math.round(pullDistance * (44 / PULL_THRESHOLD)) }}
        >
          {pullRefreshing ? (
            <><span className="w-4 h-4 border-2 border-stone-300 border-t-primary-800 rounded-full animate-spin" /><span>Yenilənir...</span></>
          ) : (
            <>
              <span style={{ display: 'inline-block', transform: `rotate(${pullDistance >= PULL_THRESHOLD ? 180 : 0}deg)`, transition: 'transform 0.2s' }}>↓</span>
              <span>{pullDistance >= PULL_THRESHOLD ? 'Buraxın' : 'Yeniləmək üçün çəkin'}</span>
            </>
          )}
        </div>
      )}

      {/* ── Subscription warning banner ── */}
      {(() => {
        // Words and days from lib/subscription, the same as admin's banner.
        const banner = subscriptionBanner(expiresAt, bizSettings);
        if (!banner) return null;
        const expired = banner.expired;
        return (
          <div className={`relative shrink-0 flex items-center justify-between gap-4 px-5 py-3 ${expired ? 'bg-red-600' : 'bg-primary-500'}`}>
            <div className="flex items-center gap-3">
              <span className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${expired ? 'bg-red-200' : 'bg-primary-200'}`} />
              <p className="text-white text-sm font-medium">
                {banner.text}
              </p>
            </div>
            <a
              href={SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`shrink-0 text-xs font-bold px-4 py-1.5 rounded-lg transition-colors ${expired ? 'bg-white text-red-600 hover:bg-red-50' : 'bg-white text-primary-600 hover:bg-primary-50'}`}
            >
              Ödəniş et
            </a>
          </div>
        );
      })()}

      <div className={`flex bg-white ${view === 'menu' ? 'flex-1 min-h-0' : 'min-h-[calc(100vh-3.5rem)]'}`}>

        {/* Desktop sidebar */}
        {/* z-40: sticky makes the sidebar its own layer, and without it the
            product cards painted over its popups (the unsent list, on a tablet). */}
        <aside className={`hidden md:block flex-shrink-0 z-40 ${view === 'menu' ? 'relative' : 'sticky top-14 self-start h-[calc(100vh-3.5rem)]'} transition-all duration-200 border-r border-stone-100/60 ${collapsed ? 'w-14' : 'w-56'}`}>
          <SidebarContent />
        </aside>

        {/* Main — pb-16 reserves space for mobile bottom nav */}
        <main className="flex-1 min-w-0 bg-white md:rounded-tl-2xl md:border-l md:border-t border-stone-200 overflow-hidden flex flex-col pb-16 md:pb-0">

          {/* ── ORDERS ── */}
          {view === 'orders' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* One line: the title, the counts, and the two controls — the sound
                  bell and Yenilə. */}
              <div className="px-4 md:px-6 pt-5 pb-3 flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-semibold text-stone-900 mr-1">{isShop ? 'Satışlar' : 'Sifarişlər'}</h1>
                <span className="px-2.5 py-0.5 rounded-full bg-stone-200/70 text-xs text-stone-700">Cəmi <span className="font-semibold text-stone-900">{active.length}</span></span>
                <span className="px-2.5 py-0.5 rounded-full bg-white ring-1 ring-inset ring-stone-300 text-xs text-stone-700">Gözləyir <span className="font-semibold">{orders.filter(o => o.status === 'gözləyir').length}</span></span>
                <span className="px-2.5 py-0.5 rounded-full bg-green-50 border border-green-200 text-xs text-green-800">Hazır <span className="font-semibold">{orders.filter(o => o.status === 'hazırdır').length}</span></span>
                <div className="flex-1" />
                {soundOn && soundReady && !deviceMuted && (
                  <button
                    onClick={muteDevice}
                    title="Səs açıqdır — bu cihazda söndür"
                    aria-label="Səs açıqdır — bu cihazda söndür"
                    className="w-9 h-9 flex items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:text-stone-900 transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                  </button>
                )}
                {soundOn && deviceMuted && (
                  <button
                    onClick={enableSound}
                    title="Səs söndürülüb — aç"
                    aria-label="Səs söndürülüb — aç"
                    className="w-9 h-9 flex items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                  >
                    <BellOff className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => refreshOrders()}
                  disabled={refreshing}
                  className="h-9 flex items-center gap-1.5 text-sm text-stone-700 hover:text-stone-900 border border-stone-200 rounded-lg px-3 hover:bg-white transition-colors bg-white disabled:opacity-60"
                >
                  {refreshing
                    ? <span className="w-3.5 h-3.5 border-2 border-stone-200 border-t-primary-800 rounded-full animate-spin" />
                    : <RefreshCw className="w-3.5 h-3.5" />}
                  Yenilə
                </button>
              </div>

              {/* Last resort only. The waiter's own tapping normally arms the sound
                  before this can appear; it shows for the screen nobody touches, or
                  when the browser refused a gesture we did get. */}
              {soundOn && !deviceMuted && !soundReady && soundBlocked && (
                <div className="mx-4 md:mx-6 mb-2 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5">
                  <Bell className="w-4 h-4 text-amber-600 shrink-0" />
                  <p className="flex-1 text-sm text-amber-900">
                    {soundAttemptFailed
                      ? 'Səs alınmadı — cihazın səsini və brauzer icazəsini yoxlayın.'
                      : 'Yeni sifariş səsi söndürülüb — brauzer icazə istəyir.'}
                  </p>
                  <button
                    onClick={enableSound}
                    className="shrink-0 text-sm font-medium bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg transition-colors"
                  >
                    {soundAttemptFailed ? 'Yenidən cəhd et' : 'Səsi aktivləşdir'}
                  </button>
                  {/* A device with no working output would otherwise show this banner all
                      shift with no way to put it down. Muting is the existing escape and
                      the red bell above ("Səs söndürülüb — aç") is the way back. */}
                  <button
                    onClick={muteDevice}
                    title="Bağla — bu cihazda səsi söndür"
                    className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-amber-700 hover:bg-amber-100 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* The list is one white card on the grey page (desktop); on a phone
                  each order is a card of its own already. */}
              <div className="flex-1 md:flex-initial min-h-0 flex flex-col md:mx-6 md:mb-4 md:bg-white md:rounded-xl md:border md:border-stone-200 md:overflow-hidden">
              {/* Desktop table header */}
              <div className="hidden md:block border-b border-stone-200 bg-stone-50">
                <div className={`${ORDER_GRID} py-2.5 text-xs font-semibold text-stone-600 uppercase tracking-wide`}>
                  <span>Vaxt</span><span>Sifariş</span><span className="hidden xl:block">Durum</span><span className="hidden lg:block"></span><span className="text-right">Ümumi</span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto relative">
                {active.length === 0 && (
                  <div className="text-center py-20 text-stone-500">
                    <div className="text-5xl mb-3">📋</div>
                    <p>Aktiv sifariş yoxdur</p>
                  </div>
                )}
                {prevOrders.length > 0 && (
                  <div>
                    <div className="px-4 xl:px-6 py-2 bg-stone-50 md:border-b md:border-stone-200 text-xs font-semibold text-stone-600 uppercase tracking-wide">Əvvəlki günlər · {prevOrders.length}</div>
                    {prevOrders.map(o => <OrderRow key={o.id} order={o} tableLabel={orderPlace(o)} tz={bizSettings.timezone} printFailed={printFailed.has(o.id)} unsent={unsent.has(o.id)} progress={readyProgress(o)} isItemReady={item => isItemReady(o, item)} onReprint={() => handleReprint(o.id)} onPay={() => openPayment(o)} onCancel={() => openCancel(o)} courierName={o.courierId ? courierNames[o.courierId] : undefined} canPickCourier={deliveryOn && activeCouriers.length > 0 && !!(o.courierId || o.online)} onAppend={() => startAppend(o)} onMove={() => openMove(o)} onSplit={() => openSplit(o)} onReassign={() => openReassign(o)} onPrintBill={() => handlePrintBill(o)} billBusy={printBillBusy === o.id} onStatusChange={handleStatusChange} />)}
                  </div>
                )}
                {todayOrders.length > 0 && (
                  <div>
                    <div className="px-4 xl:px-6 py-2 bg-stone-50 md:border-b md:border-stone-200 text-xs font-semibold text-stone-600 uppercase tracking-wide">Bu gün · {todayOrders.length}</div>
                    {todayOrders.map(o => <OrderRow key={o.id} order={o} tableLabel={orderPlace(o)} tz={bizSettings.timezone} printFailed={printFailed.has(o.id)} unsent={unsent.has(o.id)} progress={readyProgress(o)} isItemReady={item => isItemReady(o, item)} onReprint={() => handleReprint(o.id)} onPay={() => openPayment(o)} onCancel={() => openCancel(o)} courierName={o.courierId ? courierNames[o.courierId] : undefined} canPickCourier={deliveryOn && activeCouriers.length > 0 && !!(o.courierId || o.online)} onAppend={() => startAppend(o)} onMove={() => openMove(o)} onSplit={() => openSplit(o)} onReassign={() => openReassign(o)} onPrintBill={() => handlePrintBill(o)} billBusy={printBillBusy === o.id} onStatusChange={handleStatusChange} />)}
                  </div>
                )}
              </div>
              </div>
            </div>
          )}

          {/* ── HISTORY ── */}
          {view === 'history' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-4 md:px-6 pt-5 pb-2 flex items-end justify-between gap-3">
                <div>
                  <h1 className="text-lg font-semibold text-stone-900">{isShop ? 'Bu günün satışları' : 'Bu günün sifarişləri'}</h1>
                  <p className="text-sm text-stone-600 mt-0.5">
                    {historyLoading ? 'Yüklənir...' : `${historyOrders.length} ${isShop ? 'satış' : 'sifariş'}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                <button
                  onClick={() => setItemsOpen(true)}
                  disabled={historyLoading || !historyWindow}
                  className="flex items-center gap-1.5 text-sm text-stone-700 hover:text-stone-900 border border-stone-200 rounded-lg px-3 py-1.5 hover:bg-white transition-colors bg-white disabled:opacity-60"
                >
                  <List className="w-3.5 h-3.5" />
                  Məhsullar
                </button>
                <button
                  onClick={handlePrintReport}
                  disabled={historyLoading || reportBusy || !historyWindow}
                  className="flex items-center gap-1.5 text-sm text-stone-700 hover:text-stone-900 border border-stone-200 rounded-lg px-3 py-1.5 hover:bg-white transition-colors bg-white disabled:opacity-60"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {reportBusy ? 'Çap olunur...' : 'Hesabat çap et'}
                </button>
                <button
                  onClick={loadHistory}
                  disabled={historyLoading}
                  className="flex items-center gap-1.5 text-sm text-stone-700 hover:text-stone-900 border border-stone-200 rounded-lg px-3 py-1.5 hover:bg-white transition-colors bg-white disabled:opacity-60"
                >
                  {historyLoading
                    ? <span className="w-3.5 h-3.5 border-2 border-stone-200 border-t-primary-800 rounded-full animate-spin" />
                    : <RefreshCw className="w-3.5 h-3.5" />}
                  Yenilə
                </button>
                </div>
              </div>

              {/* One kassa shift at a time — the owner checks a shift's money
                  against its receipts, and the day view mixes two shifts. */}
              {historyShifts.length > 0 && (
                <div className="px-4 md:px-6 pb-2 flex gap-2 overflow-x-auto">
                  {[null, ...historyShifts].map((s, i) => {
                    const time = (iso: string) => formatTime(iso, bizSettings.timezone);
                    const on = (s?.id ?? null) === historyShiftId;
                    return (
                      <button
                        key={s?.id ?? 'all'}
                        onClick={() => setHistoryShiftId(s?.id ?? null)}
                        className={`px-3 py-1.5 text-sm rounded-xl border whitespace-nowrap transition-colors ${on ? 'bg-primary-800 border-primary-800 text-white font-medium' : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'}`}
                      >
                        {s ? `Növbə ${i} · ${time(s.openedAt)}–${s.closedAt ? time(s.closedAt) : ''}` : 'Bütün gün'}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Nağd / Kart summary */}
              {!historyLoading && historyShown && (
                <div className="px-4 md:px-6 pb-2">
                  <div className="flex gap-3">
                    <div className="flex-1 bg-white rounded-xl border border-stone-100 px-4 py-3">
                      <p className="text-xs text-stone-500 mb-0.5">Nağd</p>
                      <p className="text-lg font-bold text-stone-800">{historyNagd.toFixed(2)} ₼</p>
                    </div>
                    <div className="flex-1 bg-white rounded-xl border border-stone-100 px-4 py-3">
                      <p className="text-xs text-stone-500 mb-0.5">Kart</p>
                      <p className="text-lg font-bold text-stone-800">{historyKart.toFixed(2)} ₼</p>
                    </div>
                    {/* Deliveries not paid back inside this view — without it the
                        boxes do not add up and the screen looks wrong. */}
                    {historyKuryer > 0.005 && (
                      <div className="flex-1 bg-white rounded-xl border border-stone-100 px-4 py-3">
                        <p className="text-xs text-stone-500 mb-0.5">Kuryer</p>
                        <p className="text-lg font-bold text-amber-700">{historyKuryer.toFixed(2)} ₼</p>
                      </div>
                    )}
                    {isShop && (
                      <div className="flex-1 bg-white rounded-xl border border-red-100 px-4 py-3">
                        <p className="text-xs text-stone-500 mb-0.5">Qaytarma</p>
                        <p className="text-lg font-bold text-red-600">{historyBackUnread ? '— (internet)' : `${historyBack.total > 0 ? '−' : ''}${historyBack.total.toFixed(2)} ₼`}</p>
                      </div>
                    )}
                    <div className="flex-1 bg-primary-50 rounded-xl border border-primary-100 px-4 py-3">
                      <p className="text-xs text-primary-700 mb-0.5">{historyBackUnread ? 'Cəmi (qaytarmasız)' : 'Cəmi'}</p>
                      <p className="text-lg font-bold text-primary-800">{afterReturns(historyRevenue, isShop ? historyBack : { total: 0 }).toFixed(2)} ₼</p>
                    </div>
                  </div>
                </div>
              )}

              <div className="px-4 md:px-6 py-2 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={historySearch}
                    onChange={e => setHistorySearch(e.target.value)}
                    placeholder="Sifariş №, masa və ya satıcı ilə axtar"
                    className="w-full bg-white border border-stone-200 rounded-xl pl-9 pr-3 py-2 text-sm text-stone-700 placeholder:text-stone-400 focus:outline-none focus:border-primary-300"
                  />
                </div>
                <div className="flex bg-white border border-stone-200 rounded-xl p-0.5">
                  {([['all', 'Hamısı'], ['nagd', 'Nağd'], ['kart', 'Kart'], ...(couriers.length ? [['kuryer', 'Kuryer']] as const : [])] as const).map(([v, label]) => (
                    <button
                      key={v}
                      onClick={() => setHistoryPay(v)}
                      className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${historyPay === v ? 'bg-primary-800 text-white font-medium' : 'text-stone-600 hover:bg-stone-50'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-4">
                {historyLoading && (
                  <div className="flex justify-center py-20">
                    <span className="w-7 h-7 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />
                  </div>
                )}

                {!historyLoading && historyOrders.length === 0 && (
                  <div className="text-center py-20 text-stone-500">
                    <div className="text-5xl mb-3">🕐</div>
                    <p>Bu gün hələlik sifariş yoxdur</p>
                  </div>
                )}

                {!historyLoading && historyOrders.length > 0 && filteredHistoryOrders.length === 0 && (
                  <div className="bg-white rounded-xl border border-stone-100 p-10 text-center">
                    <p className="text-sm text-stone-500">Axtarışa uyğun sifariş tapılmadı</p>
                  </div>
                )}

                {!historyLoading && filteredHistoryOrders.length > 0 && (
                  <div className="bg-white rounded-xl border border-stone-100 overflow-hidden">
                    {filteredHistoryOrders.map((order, i) => {
                      const isExpanded = expandedOrderId === order.id;
                      const tLabel = orderPlace(order);
                      const closedAt = orderClosedAt(order);
                      return (
                        <div key={order.id} className={i < filteredHistoryOrders.length - 1 ? 'border-b border-stone-50' : ''}>
                          <button
                            onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                            className="w-full flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 hover:bg-stone-50 transition-colors text-left"
                          >
                            <ChevronDown className={`w-4 h-4 text-stone-400 flex-shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                            <span className="w-12 text-xs font-bold text-primary-900 flex-shrink-0">№{orderLabel(order)}</span>
                            <OrderSyncDot unsent={unsent.has(order.id)} />
                            <span className="flex-1 text-sm text-stone-700 truncate">
                              {[tLabel, order.sellerName].filter(Boolean).join(' · ')}
                            </span>
                            <span className="text-xs text-stone-500 flex-shrink-0 hidden sm:block">
                              {formatDayMonthTime(order.createdAt, bizSettings.timezone)}
                              {' → '}
                              {closedAt
                                ? formatTime(closedAt, bizSettings.timezone)
                                : '—'}
                            </span>
                            <span className="text-sm font-semibold text-stone-800 flex-shrink-0 text-right">
                              {(order.discountAmount ?? 0) > 0
                                ? <><span className="text-xs text-stone-400 line-through mr-1">{(orderTotal(order) + order.discountAmount!).toFixed(2)}</span>{orderTotal(order).toFixed(2)}</>
                                : orderTotal(order).toFixed(2)
                              } ₼
                            </span>
                            {(order.discountAmount ?? 0) > 0 && (
                              <span className="text-xs font-semibold text-green-700 bg-green-50 border border-green-200 rounded-lg px-1.5 py-0.5 flex-shrink-0 hidden sm:inline">
                                🏷️ -{order.discountAmount!.toFixed(2)} ₼
                              </span>
                            )}
                            {order.status === 'ödənilib' && courierOwed(order) > 0.005
                              // Closed at the till, but the rider still has the money.
                              ? <span className="text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 text-center truncate bg-amber-100 text-amber-800">Kuryer gözlənilir</span>
                              : <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 text-center truncate ${STATUS_COLORS[order.status]}`}>{STATUS_LABELS[order.status]}</span>}
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-4 bg-stone-50 border-t border-stone-100">
                              <p className="pt-3 text-xs text-stone-500 sm:hidden">
                                Açıldı: {formatDayMonthTime(order.createdAt, bizSettings.timezone)}
                                {' · '}
                                {closedAt
                                  ? `Bağlandı: ${formatTime(closedAt, bizSettings.timezone)}`
                                  : 'açıqdır'}
                              </p>
                              <div className="pt-3 space-y-1 mb-3">
                                {order.items.map((oi, j) => (
                                  <div key={j} className="flex justify-between text-sm text-stone-700 py-0.5">
                                    <span className="flex-1">
                                      {oi.menuItem.name}
                                      {oi.modifiers && <span className="text-xs text-primary-600 ml-1 wrap-anywhere">({oi.modifiers})</span>}
                                    </span>
                                    <span className="text-stone-500 mx-4">{qtyLabel(oi.quantity, isByWeight(oi))}</span>
                                    <span className="font-medium">{lineMoney(oi.menuItem.price, oi.quantity).toFixed(2)} ₼</span>
                                  </div>
                                ))}
                              </div>
                              {order.note && <OrderNote note={order.note} className="text-xs text-stone-500 italic mb-3" />}
                              {order.status === 'ləğv edildi' && (
                                <p className="text-xs text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-3">
                                  Ödənişsiz bağlandı{order.cancelledBy ? ` — ${order.cancelledBy}` : ''}
                                  {order.cancelledAt ? `, ${formatDayMonthTime(order.cancelledAt, bizSettings.timezone)}` : ''}
                                  {order.cancelReason ? ` · Səbəb: ${order.cancelReason}` : ''}
                                </p>
                              )}
                              <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-stone-200">
                                <div className="flex items-center gap-2 flex-wrap">
                                  {isOrderOpen(order) && (
                                    <>
                                      <button
                                        onClick={() => openPayment(order)}
                                        className="text-xs font-semibold text-white bg-primary-800 hover:bg-primary-900 rounded-lg px-2.5 py-1 transition-colors"
                                      >
                                        Ödəniş
                                      </button>
                                      <button
                                        onClick={() => openCancel(order)}
                                        className="text-xs font-semibold text-red-500 border border-red-200 hover:bg-red-50 rounded-lg px-2.5 py-1 transition-colors"
                                      >
                                        Ödənişsiz bağla
                                      </button>
                                    </>
                                  )}
                                  {order.status === 'ödənilib' && (
                                    <button
                                      onClick={() => handleReprintReceipt(order)}
                                      disabled={printBillBusy === order.id}
                                      className="text-xs font-semibold text-stone-600 border border-stone-300 hover:bg-white rounded-lg px-2.5 py-1 transition-colors disabled:opacity-50"
                                    >
                                      {printBillBusy === order.id ? 'Çap olunur...' : 'Qəbzi çap et'}
                                    </button>
                                  )}
                                  {(order.cashAmount || order.cardAmount) && (
                                    <span className="text-xs text-stone-500">
                                      {[order.cashAmount ? `💵 ${order.cashAmount.toFixed(2)}` : '', order.cardAmount ? `💳 ${order.cardAmount.toFixed(2)}` : ''].filter(Boolean).join(' · ')}
                                    </span>
                                  )}
                                  {/* What the courier brought back for it — absent until they settle. */}
                                  {(order.courierCash || order.courierCard) && (
                                    <span className="text-xs text-stone-500">
                                      {[order.courierCash ? `💵 ${order.courierCash.toFixed(2)}` : '', order.courierCard ? `💳 ${order.courierCard.toFixed(2)}` : ''].filter(Boolean).join(' · ')}
                                    </span>
                                  )}
                                  {(order.discountAmount ?? 0) > 0 && (
                                    <span className="text-xs font-semibold text-green-600 bg-green-50 border border-green-200 rounded px-1.5 py-0.5">
                                      🏷️ endirim -{order.discountAmount!.toFixed(2)} ₼{order.discountType === '%' ? ` (${order.discountType})` : ''}
                                    </span>
                                  )}
                                  {(order.changeAmount ?? 0) > 0 && (
                                    <span className="text-xs text-stone-500">
                                      💸 {cashGiven(order).toFixed(2)} alındı · {order.changeAmount!.toFixed(2)} qaytarıldı
                                    </span>
                                  )}
                                </div>
                                <div className="text-right">
                                  {(order.discountAmount ?? 0) > 0 && <p className="text-xs text-stone-400 line-through">{(orderTotal(order) + order.discountAmount!).toFixed(2)} ₼</p>}
                                  <span className="font-bold text-primary-900">{orderTotal(order).toFixed(2)} ₼</span>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

              </div>
            </div>
          )}

          {/* ── KASSA ── */}
          {view === 'kassa' && shift && (
            <div className="flex-1 p-4 md:p-8 overflow-y-auto">
              <div className="max-w-md space-y-4">
                <div>
                  <h1 className="text-lg font-semibold text-stone-900">Kassa</h1>
                  <p className="text-sm text-stone-600 mt-0.5">
                    Açılıb: {formatTime(shift.openedAt, bizSettings.timezone)} · {shift.openedBy}
                  </p>
                </div>

                {/* Summary */}
                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm p-5 space-y-2.5">
                  <div className="flex justify-between text-sm text-stone-600">
                    <span>Başlanğıc məbləğ</span><span className="font-semibold">{shift.openingCash.toFixed(2)} ₼</span>
                  </div>
                  <div className="flex justify-between text-sm text-stone-600">
                    <span>Nağd satış</span><span className="font-semibold">{shiftSales.cash.toFixed(2)} ₼</span>
                  </div>
                  {movementsTotal(shift) !== 0 && (
                    <div className="flex justify-between text-sm text-stone-600">
                      <span>Mədaxil / məxaric</span>
                      <span className={`font-semibold ${movementsTotal(shift) < 0 ? 'text-red-500' : 'text-green-600'}`}>
                        {movementsTotal(shift) > 0 ? '+' : ''}{movementsTotal(shift).toFixed(2)} ₼
                      </span>
                    </div>
                  )}
                  {/* Deliberately outside the sum below: this money is on a bike,
                      not in the drawer. It enters the drawer only when a courier
                      hands it over, as a movement like any other. */}
                  {courierDebtTotal > 0.005 && (
                    <div className="flex justify-between items-baseline text-sm text-stone-600">
                      <span>Kuryerlərdə <span className="text-xs text-stone-400">· kassada deyil</span></span>
                      <span className="font-semibold text-red-600 tabular-nums">{courierDebtTotal.toFixed(2)} ₼</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center border-t pt-3 font-bold text-lg">
                    <span>Kassada olmalıdır</span><span className="text-primary-700">{expectedCash.toFixed(2)} ₼</span>
                  </div>
                </div>

                {/* Terminal (card) — separate from drawer math */}
                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm p-5">
                  <div className="flex justify-between items-center font-bold">
                    <span className="text-stone-800">{isShop && kassaTotals && !kassaBack ? '💳 Terminal (qaytarmasız)' : '💳 Terminal (kart məbləği)'}</span>
                    <span className="text-primary-700 text-lg">{shiftSales.card.toFixed(2)} ₼</span>
                  </div>
                  <p className="text-xs text-stone-500 mt-1">Kassaya daxil deyil — bank terminalından keçir</p>
                </div>

                {/* Sales — the same numbers Tarixçə shows for this shift
                    (shiftTotals): Nağd + Kart + Kuryer = Ümumi satış. */}
                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm p-5 space-y-2.5">
                  {!kassaTotals ? (
                    <div className="flex justify-center py-2">
                      <span className="w-5 h-5 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-sm text-stone-600">
                        <span>Nağd satış</span><span className="font-semibold">{kassaTotals.nagd.toFixed(2)} ₼</span>
                      </div>
                      <div className="flex justify-between text-sm text-stone-600">
                        <span>Kart satışı</span><span className="font-semibold">{kassaTotals.kart.toFixed(2)} ₼</span>
                      </div>
                      {kassaTotals.kuryer > 0.005 && (
                        <div className="flex justify-between text-sm text-stone-600">
                          <span>Kuryer</span><span className="font-semibold">{kassaTotals.kuryer.toFixed(2)} ₼</span>
                        </div>
                      )}
                      {isShop && (!kassaBack || kassaBack.total > 0.005) && (
                        <div className="flex justify-between text-sm text-red-600">
                          <span>Qaytarma</span><span className="font-semibold">{kassaBack ? `−${kassaBack.total.toFixed(2)} ₼` : '— (internet)'}</span>
                        </div>
                      )}
                      <div className="flex justify-between items-center border-t pt-3 font-bold text-lg">
                        <span>{isShop && !kassaBack ? 'Ümumi satış (qaytarmasız)' : 'Ümumi satış'}</span>
                        <span className="text-primary-700">{afterReturns(kassaTotals.cemi, (isShop && kassaBack) || { total: 0 }).toFixed(2)} ₼</span>
                      </div>
                    </>
                  )}
                </div>

                {/* Movements */}
                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-semibold text-stone-800 text-sm">Mədaxil / məxaric</h2>
                    <div className="flex items-center gap-1.5">
                      {/* Its own button: nobody looks for inkassasiya behind "+ Əlavə et". */}
                      {!showMovForm && (
                        <button
                          onClick={() => { setMovKind('ink'); setShowMovForm(true); }}
                          className="text-xs font-semibold text-white bg-primary-800 hover:bg-primary-900 px-2.5 py-1 rounded-lg transition-colors"
                        >İnkassasiya</button>
                      )}
                      <button
                        onClick={() => { if (!showMovForm) setMovKind('out'); setShowMovForm(v => !v); }}
                        className="text-xs font-semibold text-primary-800 hover:text-primary-950 px-2.5 py-1 rounded-lg hover:bg-primary-50 transition-colors"
                      >
                        {showMovForm ? 'Bağla' : '+ Əlavə et'}
                      </button>
                    </div>
                  </div>
                  {showMovForm && (
                    <div className="mb-3 p-3 bg-stone-50 rounded-xl space-y-2">
                      <div className="flex rounded-lg overflow-hidden border border-stone-200">
                        <button
                          onClick={() => setMovKind('out')}
                          className={`flex-1 py-2 text-xs font-semibold transition-colors ${movKind === 'out' ? 'bg-red-500 text-white' : 'bg-white text-stone-600'}`}
                        >− Məxaric</button>
                        <button
                          onClick={() => setMovKind('in')}
                          className={`flex-1 py-2 text-xs font-semibold transition-colors ${movKind === 'in' ? 'bg-green-500 text-white' : 'bg-white text-stone-600'}`}
                        >+ Mədaxil</button>
                        <button
                          onClick={() => setMovKind('ink')}
                          className={`flex-1 py-2 text-xs font-semibold transition-colors ${movKind === 'ink' ? 'bg-primary-800 text-white' : 'bg-white text-stone-600'}`}
                        >İnkassasiya</button>
                      </div>
                      <input
                        type="number" min="0" step="0.01" placeholder="Məbləğ (₼)"
                        value={movAmount} onChange={e => setMovAmount(e.target.value)}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700"
                      />
                      {movKind === 'ink' ? (
                        <p className="text-xs text-stone-500">Kassadan götürülüb sahibə təhvil verilən pul.</p>
                      ) : (
                        <input
                          type="text" placeholder="Səbəb (məs. su kuryeri)"
                          value={movReason} onChange={e => setMovReason(e.target.value)}
                          className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700"
                        />
                      )}
                      <button
                        onClick={handleAddMovement}
                        disabled={!(parseFloat(movAmount) > 0) || (movKind !== 'ink' && !movReason.trim())}
                        className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white text-sm font-semibold py-2 rounded-lg transition-colors"
                      >Yadda saxla</button>
                    </div>
                  )}
                  {shift.movements.length === 0
                    ? <p className="text-xs text-stone-500">Hərəkət yoxdur</p>
                    : (
                      <ul className="space-y-1.5">
                        {shift.movements.map((m, i) => (
                          <li key={i} className="flex justify-between text-sm">
                            <span className="text-stone-600 truncate mr-3">
                              {m.reason}
                              <span className="text-xs text-stone-500 ml-1.5">
                                {tzTime(m.at, bizSettings.timezone)} · {m.by}
                              </span>
                            </span>
                            <span className={`font-semibold shrink-0 ${m.amount < 0 ? 'text-red-500' : 'text-green-600'}`}>
                              {m.amount > 0 ? '+' : ''}{m.amount.toFixed(2)} ₼
                            </span>
                          </li>
                        ))}
                        <li className="flex justify-between text-sm font-semibold border-t pt-2 mt-1">
                          <span className="text-green-600">Mədaxil: +{movementsIn(shift).toFixed(2)} ₼</span>
                          <span className="text-red-500">Məxaric: {movementsOut(shift).toFixed(2)} ₼</span>
                        </li>
                      </ul>
                    )}
                </div>

                {/* Close shift */}
                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm p-5">
                  <h2 className="font-semibold text-stone-800 text-sm mb-3">Növbəni bağla</h2>
                  <label className="block text-xs font-medium text-stone-600 mb-1.5">Sayılan nağd (₼)</label>
                  <input
                    type="number" min="0" step="0.01" placeholder="0.00"
                    value={countedInput} onChange={e => setCountedInput(e.target.value)}
                    className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-base font-semibold text-center focus:outline-none focus:ring-2 focus:ring-primary-700 mb-3"
                  />
                  {countedInput !== '' && (() => {
                    // Only the cash: "Dəqiq" here read as the whole shift being right.
                    const m = moneyDiff(parseFloat(countedInput) || 0, expectedCash);
                    return (
                      <div className={`flex justify-between items-center px-4 py-2.5 rounded-xl font-semibold text-sm mb-3 ${
                        { exact: 'bg-green-50 text-green-700', short: 'bg-red-50 text-red-600', over: 'bg-primary-50 text-primary-700' }[m.state]
                      }`}>
                        <span>{{ exact: 'Nağd düz gəlir ✓', short: 'Nağd kəsir', over: 'Nağd artıq' }[m.state]}</span>
                        <span>{m.diff.toFixed(2)} ₼</span>
                      </div>
                    );
                  })()}
                  <label className="block text-xs font-medium text-stone-600 mb-1.5">💳 Terminal məbləği (Z-hesabat, ₼)</label>
                  <input
                    type="number" min="0" step="0.01" placeholder="0.00"
                    value={terminalInput} onChange={e => setTerminalInput(e.target.value)}
                    className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-base font-semibold text-center focus:outline-none focus:ring-2 focus:ring-primary-700 mb-3"
                  />
                  {terminalInput !== '' && (() => {
                    const m = moneyDiff(parseFloat(terminalInput) || 0, shiftSales.card);
                    return (
                      <div className={`flex justify-between items-center px-4 py-2.5 rounded-xl font-semibold text-sm mb-3 ${
                        { exact: 'bg-green-50 text-green-700', short: 'bg-red-50 text-red-600', over: 'bg-primary-50 text-primary-700' }[m.state]
                      }`}>
                        <span>{{ exact: 'Terminal düz gəlir ✓', short: 'Terminal kəsir', over: 'Terminal artıq' }[m.state]}</span>
                        <span>{m.diff.toFixed(2)} ₼</span>
                      </div>
                    );
                  })()}
                  <button
                    onClick={handleCloseShift}
                    disabled={shiftBusy || countedInput === ''}
                    className="w-full bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white font-semibold py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
                  >
                    {shiftBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                    Növbəni bağla
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── NEW ORDER ── */}
          {view === 'new-order' && (
            <div className="flex-1 p-5 md:p-8 overflow-y-auto">
              <h1 className="text-lg font-semibold text-stone-900 mb-1">Yeni sifariş</h1>
              {orderType !== 'masa' && orderType !== 'kuryer' && <p className="text-sm text-stone-600 mb-6">Sifariş növünü seçin</p>}

              {/* Masa and Kuryer select — they need a second choice before the
                  menu opens. Takeaway has nothing left to ask, so it starts.
                  Once one is picked the cards shrink to a row, so the table
                  map below gets the screen (lib/floor-plan.ts). */}
              {/* One card per type the owner has on (lib/order-types). The
                  price change is shown small, for the waiter. */}
              {offeredTypes.length === 0 && (
                <p className="text-sm text-stone-500 mt-3">Aktiv sifariş növü yoxdur. Admin panelində Tənzimləmələr → Sifariş növləri.</p>
              )}
              {orderType === 'masa' || orderType === 'kuryer' ? (
                <div className="flex flex-wrap gap-2 mt-3 mb-4">
                  {offeredTypes.map(t => {
                    const on = saleTypeId ? saleTypeId === t.id : typeFlow(t, tablesOn) === orderType && !!t.builtIn;
                    const label = changeLabel(t.change);
                    return (
                      <button
                        key={t.id}
                        onClick={() => void pickSaleType(t)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl border-2 text-sm font-semibold transition-all active:scale-95 ${on ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 bg-white text-stone-600 hover:border-primary-300'}`}
                      >
                        <SaleTypeIcon t={t} small /> {t.name}
                        {label && <span className="text-xs font-semibold text-stone-500">{label}</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 mb-8 max-w-4xl">
                {offeredTypes.map(t => {
                  const label = changeLabel(t.change);
                  const hint = t.builtIn ? SALE_TYPE_HINT[t.builtIn] : undefined;
                  return (
                    <button
                      key={t.id}
                      onClick={() => void pickSaleType(t)}
                      className="relative flex flex-col items-start gap-3 p-5 min-h-36 rounded-2xl border border-stone-200 bg-white text-left shadow-sm transition-all hover:border-primary-400 hover:shadow active:scale-[0.98]"
                    >
                      <SaleTypeIcon t={t} />
                      <span className="mt-auto">
                        <span className="block font-semibold text-base text-stone-900 break-words">{t.name}</span>
                        {hint && <span className="block text-sm text-stone-500 mt-0.5">{hint}</span>}
                      </span>
                      {/* The price change, for the waiter: small, in the corner. */}
                      {label && (
                        <span className="absolute top-4 right-4 px-2 py-0.5 rounded-full bg-amber-50 ring-1 ring-inset ring-amber-200 text-xs font-semibold text-amber-800 tabular-nums">
                          {label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              )}

              {orderType === 'kuryer' && (
                <div className="mb-8">
                  <p className="text-sm font-medium text-stone-700 mb-3">Kuryeri seçin</p>
                  {/* Çatdırılma is on but nobody has been added yet — say so,
                      rather than leaving the seller looking at a blank strip. */}
                  {activeCouriers.length === 0 && (
                    <div className="rounded-2xl border-2 border-dashed border-stone-200 bg-white px-4 py-6 text-center max-w-3xl">
                      <Bike className="w-8 h-8 mx-auto mb-2 text-stone-300" />
                      <p className="text-sm text-stone-500">Aktiv kuryer yoxdur. Admin panelindən kuryer əlavə edin.</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 max-w-3xl">
                    {activeCouriers.map(c => {
                      const owed = c.outstanding ?? 0;
                      return (
                        <button
                          key={c.id}
                          onClick={() => startNewOrder('kuryer', undefined, c.id)}
                          className="flex flex-col items-start gap-1 p-4 rounded-2xl border-2 border-stone-200 bg-white hover:border-primary-300 transition-all active:scale-95 text-left"
                        >
                          <span className="font-semibold text-sm text-stone-800 truncate w-full">{c.name}</span>
                          {/* What they already owe, right where the seller picks
                              them — handing a fourth order to a rider carrying
                              200 ₼ is a decision, and this is where it is made. */}
                          <span className={`text-xs font-semibold tabular-nums ${owed > 0.005 ? 'text-red-600' : 'text-stone-400'}`}>
                            {owed > 0.005 ? `Borc: ${owed.toFixed(2)} ₼` : 'Borcu yoxdur'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {orderType === 'masa' && (
                <div>
                  {/* Hall tabs and the legend share one row: every line here is
                      room the map does not get. */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
                  {halls.length > 1 ? (
                    <div className="flex flex-wrap gap-1 bg-stone-100 rounded-xl p-1 max-w-fit">
                      {halls.map(h => (
                        <button
                          key={h.id}
                          onClick={() => setActiveHallId(h.id)}
                          className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors active:scale-95 ${
                            activeHallId === h.id ? 'bg-white shadow-sm text-stone-800' : 'text-stone-500 hover:text-stone-700'
                          }`}
                        >
                          {h.name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-stone-700">Masanı seçin</p>
                  )}
                  <div className="flex items-center gap-3 text-xs text-stone-600">
                    <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-green-100 border border-green-300 inline-block" /> Boş</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-red-100 border border-red-300 inline-block" /> Dolu</span>
                    {Object.values(tableDrafts).some(d => tableDraftLabel(d)) && (
                      <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-blue-100 border border-blue-300 inline-block" /> Göndərilməyib</span>
                    )}
                  </div>
                  </div>
                  <div
                    ref={setPlanEl}
                    className="relative border border-stone-200 rounded-xl bg-white overflow-hidden"
                    style={{
                      height: plan.height,
                      backgroundImage: 'radial-gradient(circle, #d1d5db 1px, transparent 1px)',
                      backgroundSize: '24px 24px',
                    }}
                  >
                    {hallTables.map((t, i) => {
                      const busy = tableHasActive(t.id, orders);
                      const { x: posX, y: posY, w, h } = plan.place(tableBox(t, i));
                      const busyTotal = tableTotal(orders, t.id);
                      const draftLabel = tableDraftLabel(tableDrafts[String(t.id)]);
                      return (
                        <button
                          key={t.id}
                          onClick={() => tapTable(t.id)}
                          style={{
                            position: 'absolute',
                            left: posX,
                            top: posY,
                            width: w,
                            height: h,
                            borderRadius: tableRadius(t.shape, w, h),
                          }}
                          className={`flex flex-col items-center justify-center border-2 shadow-sm transition-all active:scale-95 hover:shadow-md hover:scale-105 ${
                            busy
                              ? 'bg-red-50 border-red-300 text-red-800 hover:bg-red-100'
                              : draftLabel
                              ? 'bg-blue-50 border-blue-300 text-blue-800 hover:bg-blue-100'
                              : 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                          }`}
                        >
                          <span className="font-bold text-sm leading-tight truncate px-1 max-w-full">{t.name}</span>
                          {busy && busyTotal > 0 && <span className="text-[10px] opacity-80 font-semibold">{tableAmount(busyTotal)}</span>}
                          {draftLabel && (
                            <span className={`text-[10px] font-medium leading-tight truncate px-1 max-w-full ${busy ? 'text-blue-700' : 'opacity-80'}`}>{draftLabel}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── KURYERLƏR ── */}
          {view === 'couriers' && (
            <div className="flex-1 p-5 md:p-8 overflow-y-auto">
              <h1 className="text-lg font-semibold text-stone-900 mb-1">Kuryerlər</h1>
              <p className="text-sm text-stone-600 mb-6">Kuryer pulu gətirəndə adına toxunun</p>

              {courierDebtTotal > 0.005 && (
                <div className="bg-white rounded-2xl border border-stone-100 p-4 mb-4 max-w-md flex items-baseline justify-between">
                  <span className="text-sm text-stone-600">Kuryerlərdə cəmi</span>
                  <span className="text-xl font-bold text-red-600 tabular-nums">{courierDebtTotal.toFixed(2)} ₼</span>
                </div>
              )}

              <div className="space-y-2 max-w-md">
                {/* Whoever owes something first, largest first — the seller is
                    looking for a name they can see, not scrolling a roster. */}
                {[...settleCouriers]
                  .sort((a, b) => Math.abs(b.outstanding ?? 0) - Math.abs(a.outstanding ?? 0))
                  .map(c => {
                    const owed = c.outstanding ?? 0;
                    // Negative means they paid for an order that then came back:
                    // the restaurant owes them, and calling that "debt" would
                    // have a seller collecting money twice.
                    const credit = owed < -0.005;
                    const settled = Math.abs(owed) <= 0.005;
                    return (
                      <button
                        key={c.id}
                        onClick={() => { if (!settled && !credit) openCourierSettle(c); }}
                        disabled={settled || credit}
                        className={`w-full flex items-center justify-between gap-3 p-4 rounded-2xl border bg-white text-left transition-colors ${
                          settled || credit ? 'border-stone-100 cursor-default' : 'border-stone-200 hover:border-primary-300 active:scale-[0.99]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-stone-800 truncate">{c.name}</p>
                          {c.phone && <p className="text-xs text-stone-500">{c.phone}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          {settled ? (
                            <span className="text-sm text-stone-400">Borcu yoxdur</span>
                          ) : credit ? (
                            <>
                              <p className="text-sm font-bold text-blue-600 tabular-nums">{Math.abs(owed).toFixed(2)} ₼</p>
                              <p className="text-[11px] text-blue-500">ona qaytarılmalıdır</p>
                            </>
                          ) : (
                            <>
                              <p className="text-lg font-bold text-red-600 tabular-nums">{owed.toFixed(2)} ₼</p>
                              <p className="text-[11px] text-stone-400">
                                {(courierPendingById[c.id]?.length ?? 0) > 0
                                  ? `${courierPendingById[c.id].length} sifariş gözləyir`
                                  : 'borc'}
                              </p>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                {settleCouriers.length === 0 && (
                  <p className="text-sm text-stone-500">Kuryer yoxdur — admin paneldən əlavə edin.</p>
                )}
              </div>
            </div>
          )}

          {/* ── MENU ── */}
          {view === 'menu' && (
            <div className="flex-1 flex overflow-hidden">
              <div className="flex-1 flex flex-col overflow-hidden">

                {/* Menu toolbar */}
                <div className="relative z-20 px-3 py-2.5 border-b bg-white flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
                  {!(isShop && !appendOrderId) && <button
                    onClick={() => { if (appendOrderId) { cancelAppend(); return; } setView(tablesOn ? 'new-order' : 'orders'); openOnMasa(); setCart([]); setMenuSearch(''); }}
                    aria-label="Geri"
                    className="h-10 shrink-0 flex items-center gap-1 px-2 sm:pr-3 rounded-xl border border-stone-200 text-sm font-semibold text-stone-700 hover:bg-stone-50 active:scale-95 transition-all"
                  >
                    <ChevronLeft className="w-5 h-5" /> <span className="hidden sm:inline">Geri</span>
                  </button>}
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      value={menuSearch}
                      onChange={e => setMenuSearch(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && menuSearch.trim()) { e.preventDefault(); scanned(menuSearch); } }}
                      autoFocus={isShop}
                      placeholder={isShop ? 'Barkod skan et və ya məhsul axtar...' : 'Məhsul axtar...'}
                      className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-9 pr-8 py-2 text-sm text-stone-700 placeholder:text-stone-400 focus:outline-none focus:border-primary-300"
                    />
                    {menuSearch && (
                      <button onClick={() => setMenuSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {/* A shop that delivers: Mağazada or Çatdırılma, without leaving the products. */}
                  {/* On its own row until xl, or it pushes the cart icon off a phone. */}
                  {isShop && !appendOrderId && !returnMode && shopDelivery && (
                    <div className="flex items-center gap-2 order-last w-full xl:order-none xl:w-auto xl:shrink-0">
                      <div className="flex bg-stone-100 rounded-xl p-1">
                        <button
                          onClick={() => { setSaleTypeId(shopType.id); setOrderType('takeaway'); setSelectedCourier(null); }}
                          className={`h-8 px-3 rounded-lg text-sm font-semibold ${orderType !== 'kuryer' ? 'bg-white shadow-sm text-stone-900' : 'text-stone-500'}`}
                        >
                          <ShoppingBag className="w-4 h-4 inline mr-1 -mt-0.5" />Mağazada
                        </button>
                        <button
                          onClick={() => { setSaleTypeId(shopDelivery.id); setOrderType('kuryer'); }}
                          className={`h-8 px-3 rounded-lg text-sm font-semibold ${orderType === 'kuryer' ? 'bg-white shadow-sm text-stone-900' : 'text-stone-500'}`}
                        >
                          <Bike className="w-4 h-4 inline mr-1 -mt-0.5" />Çatdırılma
                        </button>
                      </div>
                      {orderType === 'kuryer' && (
                        <select
                          value={selectedCourier ?? ''}
                          onChange={e => setSelectedCourier(e.target.value || null)}
                          className={`h-10 min-w-0 flex-1 xl:flex-none rounded-xl border px-3 text-sm font-medium bg-white ${selectedCourier ? 'border-stone-200 text-stone-800' : 'border-red-300 text-red-600'}`}
                        >
                          <option value="">Kuryeri seçin</option>
                          {activeCouriers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      )}
                    </div>
                  )}
                  <MenuSizeButton size={menuSize} onChange={s => { setMenuSize(s); saveMenuSize(s); }} />
                  {/* Cart icon — mobile only */}
                  <button
                    onClick={() => setMobileCartOpen(true)}
                    className="lg:hidden relative w-9 h-9 flex items-center justify-center rounded-xl text-stone-600 hover:bg-stone-100 active:scale-95"
                  >
                    <ShoppingCart className="w-5 h-5" />
                    {cartCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-primary-800 text-white text-[10px] rounded-full flex items-center justify-center font-bold">{cartCount}</span>
                    )}
                  </button>
                </div>

                {/* Category tabs */}
                <div className="relative bg-white border-b py-2 shrink-0">
                  <div ref={catScrollRef} onScroll={updateCatMore} className={`${categoryRows(menuSize, categories.length) === 2 ? 'grid grid-rows-2 [@media(max-height:480px)]:grid-rows-1 grid-flow-col auto-cols-max gap-1.5' : 'flex gap-2'} overflow-x-auto scrollbar-none px-3`}>
                    {categories.map(cat => {
                      const count = menu.filter(m => m.category === cat && m.available).length;
                      return (
                        <button
                          key={cat}
                          data-active={activeCategory === cat || undefined}
                          onClick={() => setActiveCategory(cat)}
                          className={`whitespace-nowrap rounded-full font-medium transition-colors shrink-0 flex items-center justify-between ${sizeCls.category} ${activeCategory === cat ? 'bg-primary-800 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}
                        >
                          {cat}
                          <span className={`font-bold rounded-full ${sizeCls.count} ${activeCategory === cat ? 'bg-primary-700 text-primary-100' : 'bg-stone-200 text-stone-600'}`}>{count}</span>
                        </button>
                      );
                    })}
                  </div>
                  {/* "More this way" — round buttons over the strip's edge,
                      only while there is more to scroll to. */}
                  {catMore.left && (
                    <div className="absolute inset-y-0 left-0 flex items-center pl-1 pr-1.5 bg-white">
                      <button
                        onClick={() => catScrollRef.current?.scrollBy({ left: -200, behavior: 'smooth' })}
                        aria-label="Əvvəlki kateqoriyalar"
                        className="w-8 h-8 flex items-center justify-center rounded-full bg-white border border-stone-200 shadow-sm text-stone-700 hover:bg-stone-50"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  {catMore.right && (
                    <div className="absolute inset-y-0 right-0 flex items-center pr-1 pl-1.5 bg-white">
                      <button
                        onClick={() => catScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
                        aria-label="Növbəti kateqoriyalar"
                        className="w-8 h-8 flex items-center justify-center rounded-full bg-white border border-stone-200 shadow-sm text-stone-700 hover:bg-stone-50"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Menu grid */}
                <div
                  ref={menuGridRef}
                  className={`flex-1 min-h-0 overflow-y-auto overscroll-contain grid auto-rows-max content-start bg-stone-50 ${MENU_SHARE_CLASS} ${sizeCls.grid}`}
                  style={{ gridTemplateColumns: menuColumns(menuSize), paddingBottom: cartCount > 0 || appendOrder ? '5.5rem' : '0.75rem' }}
                >
                  {filtered.map(item => {
                    const inCart = countCart(cart.filter(ci => ci.menuItem.id === item.id));
                    return (
                      <div key={item.id} className="flex bg-white rounded-2xl shadow-sm border border-transparent hover:border-primary-200 transition-all relative overflow-hidden">
                        <button
                          onClick={() => handleMenuItemTap(item)}
                          className={`w-full flex text-left active:scale-95 ${sizeCls.card}`}
                        >
                          {inCart > 0 && (
                            <span className={`absolute z-10 ring-2 ring-white bg-primary-800 text-white text-xs rounded-full min-w-5 h-5 px-1 ${sizeCls.badge} flex items-center justify-center font-bold`}>{inCart}</span>
                          )}
                          {/* Every card in a size is built the same, or one photo leaves its
                              whole row tall and empty. A missing photo is its first letter;
                              Kiçik keeps the photo small, beside the name. */}
                          <div className={`relative shrink-0 overflow-hidden ${sizeCls.picture}`}>
                            {item.image
                              ? <img src={tillImage(item.image)} alt={item.name} className={`absolute inset-0 w-full h-full ${isShop ? 'object-contain bg-white p-1' : 'object-cover'}`} />
                              : <div aria-hidden className={`absolute inset-0 bg-primary-50 flex items-center justify-center font-semibold text-primary-700/60 ${sizeCls.letter}`}>{firstLetter(item.name)}</div>}
                          </div>
                          <div className={`min-w-0 flex-1 ${sizeCls.body}`}>
                            <p className={`${sizeCls.name} font-medium text-stone-800 leading-tight break-words`}>{item.name}</p>
                            <p className={`text-primary-700 font-bold ${sizeCls.price} mt-0.5`}>{typedPrice(item.price, activeChange).toFixed(2)} ₼{item.byWeight && <span className="font-medium text-primary-600"> / kq</span>}</p>
                            {/* Below the owner's limit: a warning, never a block. A product
                                with sizes says which one is low. */}
                            {(() => {
                              const own = lowLeft[lowKey(item.id)];
                              const sizes = (item.variants ?? []).filter(v => lowLeft[lowKey(item.id, v.id)] !== undefined);
                              const text = own !== undefined ? leftLabel(own, item.byWeight)
                                : sizes.length ? sizes.map(v => `${v.name}: ${leftLabel(lowLeft[lowKey(item.id, v.id)], item.byWeight)}`).join(' · ') : null;
                              return text ? <p className="text-[11px] font-semibold text-red-600 mt-0.5 leading-tight">{text}</p> : null;
                            })()}
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Desktop cart sidebar */}
              <div className="hidden lg:flex w-72 shrink-0 bg-white border-l flex-col overflow-y-auto">
                <div className="px-4 py-3 border-b shrink-0">
                  {clearConfirm ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-stone-700 flex-1">Səbəti təmizlə?</span>
                      <button onClick={() => { setCart([]); setNote(''); setClearConfirm(false); }} className="text-xs font-semibold text-white bg-red-500 hover:bg-red-600 px-2.5 py-1 rounded-lg transition-colors">Bəli</button>
                      <button onClick={() => setClearConfirm(false)} className="text-xs font-semibold text-stone-600 border border-stone-200 hover:bg-stone-50 px-2.5 py-1 rounded-lg transition-colors">Xeyr</button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className={`font-bold ${returnMode ? 'text-red-600' : 'text-stone-800'}`}>{returnMode ? 'Qaytarma' : appendOrder ? 'Əlavə' : 'Sifariş'} {cartCount > 0 && <span className={returnMode ? 'text-red-600' : 'text-primary-700'}>({cartCount})</span>}</h2>
                        <p className="text-xs text-stone-500">{cartHeading()}</p>
                      </div>
                      {cart.length > 0 && (
                        <button onClick={() => setClearConfirm(true)} className="w-7 h-7 flex items-center justify-center rounded-lg text-stone-400 hover:text-red-500 hover:bg-red-50 transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {/* Sized to its items, not to the panel, so the footer rides right under the
                    last line; once the list reaches the bottom it scrolls and the footer stays put. */}
                <div className="min-h-24 overflow-y-auto px-4 py-3">
                  {appendOrder
                    ? <CartItems cart={cart} existingItems={appendOrder.items} removedItems={appendOrder.removedItems} addToCart={addCartLineAgain} removeFromCart={removeFromCart} onSetNote={lineNote} onSetQty={setCartLineQty} weighLine={weighLine} onWeighed={() => setWeighLine(null)} onScan={code => scannedRef.current(code)} onDecrementExisting={oi => handleDecrementItem(appendOrder, oi)} addAgain={addAgainFor} onTakeBackOne={takeBackOneRemoval} pendingRemovals={pendingRemovals} removing={removing} />
                    : cart.length === 0
                    ? <p className="text-center text-stone-500 text-sm py-8">Boşdur</p>
                    : <CartItems cart={cart} addToCart={addCartLineAgain} removeFromCart={removeFromCart} onSetNote={lineNote} onSetQty={setCartLineQty} weighLine={weighLine} onWeighed={() => setWeighLine(null)} onScan={code => scannedRef.current(code)} />
                  }
                </div>
                <div className="px-4 py-3 border-t space-y-3 shrink-0">
                  {takesNotes(kind) && !shopSale && <textarea
                    placeholder="Qeyd..."
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    rows={2}
                    className="w-full text-sm border border-stone-200 rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-primary-400"
                  />}
                  {printsKitchen(kind) && !shopSale && <PrintKitchenToggle on={printKitchen} onChange={setPrintKitchen} />}
                  {returnMode && returnPanel()}
                  <CartTotal dishes={cartTotal} percent={returnMode ? 0 : cartPercent} charge={returnMode ? 0 : cartCharge} />
                  <button
                    onClick={returnMode ? () => void submitReturn() : submitOrder}
                    disabled={returnMode ? cart.length === 0 || returnBusy : submit.disabled}
                    className={`w-full ${returnMode ? 'bg-red-600 hover:bg-red-700' : 'bg-primary-800 hover:bg-primary-900'} disabled:bg-stone-300 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2`}
                  >
                    {(submitting || removing || returnBusy) && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                    {returnMode ? `Qaytar · −${requestTotal(cartToReturnLines(cart)).toFixed(2)} ₼` : shopSale ? `Ödə · ${cartToPayNow.toFixed(2)} ₼` : submit.label}
                  </button>
                </div>
              </div>

              {/* Mobile floating cart bar. Stays visible throughout append mode (even with an empty
                  cart) so it's always the way into the panel; falls back to the existing order's
                  count/total until new items are added. */}
              {(cartCount > 0 || appendOrder) && (
                <div className={`lg:hidden [@media(max-height:480px)]:hidden fixed bottom-16 md:bottom-0 inset-x-0 z-30 px-4 pb-2 pointer-events-none ${collapsed ? 'md:left-14' : 'md:left-56'}`}>
                  <button
                    onClick={() => setMobileCartOpen(true)}
                    className="pointer-events-auto w-full bg-primary-800 text-white rounded-2xl py-3.5 flex items-center justify-between px-5 shadow-lg active:scale-95 transition-transform"
                  >
                    {(() => {
                      const barCount = cartCount > 0 ? cartCount : appendOrder ? countCart(appendOrder.items) : 0;
                      const barTotal = cartCount > 0 ? cartToPay(cartTotal, cartCharge) : appendOrder ? cartToPay(dishesTotal(appendOrder.items), orderServiceCharge(appendOrder)) : 0;
                      return (
                        <>
                          <span className="bg-white/20 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[1.5rem] text-center">{barCount}</span>
                          <span className="font-semibold text-sm">Sifarişi gör</span>
                          <span className="font-bold">{barTotal.toFixed(2)} ₼</span>
                        </>
                      );
                    })()}
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile bottom navigation. Hidden from md, where the side menu shows —
          between md and lg both used to show, the same menu twice (2026-11-03). */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-stone-200 flex safe-area-inset-bottom">
        {navTabs.map(n => {
          const Icon = n.icon;
          const isActive = n.id === 'qaytarma' ? returnMode && view === 'menu' : view === n.id || (n.id === 'new-order' && view === 'menu' && !returnMode);
          const badge = n.id === 'orders' && active.length > 0 ? active.length : null;
          return (
            <button
              key={n.id}
              onClick={() => handleNav(n.id)}
              className={`flex-1 flex flex-col items-center gap-1 py-2.5 relative transition-colors active:opacity-70 ${isActive ? 'text-primary-800' : 'text-stone-500'}`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {badge && (
                  <span className="absolute -top-1.5 -right-2 w-4 h-4 bg-primary-800 text-white text-[9px] rounded-full flex items-center justify-center font-bold">{badge}</span>
                )}
              </div>
              <span className="text-[10px] font-medium">{n.label}</span>
              {isActive && <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-primary-800 rounded-full" />}
            </button>
          );
        })}
      </nav>

      {/* PIN lock screen — covers everything until a staff member unlocks */}

      {/* Mobile cart bottom sheet */}
      {mobileCartOpen && (
        <>
          <div className="fixed inset-0 bg-black/40 z-50 lg:hidden" onClick={() => setMobileCartOpen(false)} />
          <div className="fixed bottom-0 inset-x-0 z-[60] bg-white rounded-t-2xl shadow-2xl lg:hidden flex flex-col max-h-[85vh]">
            <div className="px-4 pt-4 pb-3 border-b shrink-0">
              {clearConfirm ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-stone-700 flex-1">Səbəti təmizlə?</span>
                  <button onClick={() => { setCart([]); setNote(''); setClearConfirm(false); }} className="text-xs font-semibold text-white bg-red-500 hover:bg-red-600 px-2.5 py-1 rounded-lg transition-colors">Bəli</button>
                  <button onClick={() => setClearConfirm(false)} className="text-xs font-semibold text-stone-600 border border-stone-200 hover:bg-stone-50 px-2.5 py-1 rounded-lg transition-colors">Xeyr</button>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-bold text-stone-800">
                      {returnMode ? 'Qaytarma' : appendOrder ? 'Əlavə' : 'Sifariş'} {cartCount > 0 && <span className={returnMode ? 'text-red-600' : 'text-primary-700'}>({cartCount})</span>}
                    </h2>
                    <p className="text-xs text-stone-500">{cartHeading()}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {cart.length > 0 && (
                      <button onClick={() => setClearConfirm(true)} className="w-8 h-8 flex items-center justify-center rounded-xl text-stone-400 hover:text-red-500 hover:bg-red-50 transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    <button onClick={() => { setMobileCartOpen(false); setClearConfirm(false); }} className="w-8 h-8 flex items-center justify-center rounded-xl bg-stone-100 text-stone-600">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3">
              {appendOrder
                ? <CartItems cart={cart} existingItems={appendOrder.items} removedItems={appendOrder.removedItems} addToCart={addCartLineAgain} removeFromCart={removeFromCart} onSetNote={lineNote} onSetQty={setCartLineQty} weighLine={weighLine} onWeighed={() => setWeighLine(null)} onScan={code => scannedRef.current(code)} onDecrementExisting={oi => handleDecrementItem(appendOrder, oi)} addAgain={addAgainFor} onTakeBackOne={takeBackOneRemoval} pendingRemovals={pendingRemovals} removing={removing} />
                : cart.length === 0
                ? <p className="text-center text-stone-500 text-sm py-8">Boşdur</p>
                : <CartItems cart={cart} addToCart={addCartLineAgain} removeFromCart={removeFromCart} onSetNote={lineNote} onSetQty={setCartLineQty} weighLine={weighLine} onWeighed={() => setWeighLine(null)} onScan={code => scannedRef.current(code)} />
              }
            </div>
            <div className="px-4 py-4 border-t space-y-3 bg-white shrink-0">
              {takesNotes(kind) && !shopSale && <textarea
                placeholder="Qeyd..."
                value={note}
                onChange={e => setNote(e.target.value)}
                rows={2}
                className="w-full text-sm border border-stone-200 rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-primary-400"
              />}
              {printsKitchen(kind) && !shopSale && <PrintKitchenToggle on={printKitchen} onChange={setPrintKitchen} />}
                  {returnMode && returnPanel()}
              <CartTotal dishes={cartTotal} percent={returnMode ? 0 : cartPercent} charge={returnMode ? 0 : cartCharge} big />
              <button
                onClick={returnMode ? () => void submitReturn() : submitOrder}
                disabled={returnMode ? cart.length === 0 || returnBusy : submit.disabled}
                className={`w-full ${returnMode ? 'bg-red-600 hover:bg-red-700' : 'bg-primary-800 hover:bg-primary-900'} disabled:bg-stone-300 text-white font-semibold py-4 rounded-2xl transition-colors text-base active:scale-95 flex items-center justify-center gap-2`}
              >
                {(submitting || removing || returnBusy) && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                {returnMode ? `Qaytar · −${requestTotal(cartToReturnLines(cart)).toFixed(2)} ₼` : shopSale ? `Ödə · ${cartToPayNow.toFixed(2)} ₼` : submit.label}
              </button>
            </div>
          </div>
        </>
      )}

      {/* A manager's PIN for an action the rules hold back — above every sheet */}
      {approval && (
        <ApprovalPad
          action={approval.label}
          mode={approvalMode}
          pin={approvalPin}
          msg={approvalMsg}
          busy={approvalBusy}
          onDigit={d => void pressApprovalPin(d)}
          onCard={c => void tapApprovalCard(c)}
          onBack={() => setApprovalPin(p => p.slice(0, -1))}
          onCancel={() => closeApproval(null)}
        />
      )}

      {/* Cancel order modal — bottom sheet on mobile */}
      {cancellingOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 w-full sm:max-w-sm">
            <h3 className="font-bold text-lg text-stone-800 mb-1">Sifarişi ödənişsiz bağla</h3>
            <p className="text-sm text-stone-600 mb-4">
              №{orderLabel(cancellingOrder)}{tableName(cancellingOrder.tableNumber) && ` · ${tableName(cancellingOrder.tableNumber)}`} · {orderTotal(cancellingOrder).toFixed(2)} ₼
            </p>
            <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">Səbəb</p>
            <div className="flex flex-wrap gap-2 mb-4">
              {CANCEL_REASONS.map(r => (
                <button
                  key={r}
                  onClick={() => setCancelReason(r)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium border-2 transition-colors active:scale-95 ${cancelReason === r ? 'border-red-400 bg-red-50 text-red-600' : 'border-stone-200 text-stone-600 hover:border-stone-300'}`}
                >
                  {r}
                </button>
              ))}
            </div>
            {cancelReason === 'Digər' && (
              <input
                type="text" placeholder="Səbəbi yazın..."
                value={cancelOtherText}
                onChange={e => setCancelOtherText(e.target.value)}
                className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 mb-4"
                autoFocus
              />
            )}
            <div className="flex gap-2">
              <button onClick={() => setCancellingOrder(null)} className="flex-1 py-3 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">İmtina</button>
              <button
                onClick={confirmCancel}
                disabled={cancelBusy || !cancelReason || (cancelReason === 'Digər' && !cancelOtherText.trim())}
                className="flex-1 py-3 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-40 text-white font-semibold text-sm active:scale-95 transition-colors flex items-center justify-center gap-2"
              >
                {cancelBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Ödənişsiz bağla
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tarixçə's Məhsullar: what each item sold in the day or shift in view.
          Counted by lib/item-sales, as admin's Analiz is. */}
      {itemsOpen && view === 'history' && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50" onClick={() => setItemsOpen(false)}>
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full sm:max-w-md max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 pt-5 pb-3">
              <div>
                <h3 className="font-bold text-lg text-stone-800">Məhsullar</h3>
                <p className="text-sm text-stone-500">
                  {(() => { const i = historyShifts.findIndex(s => s.id === historyShiftId); return i >= 0 ? `Növbə ${i + 1}` : 'Bütün gün'; })()}
                </p>
              </div>
              <button onClick={() => setItemsOpen(false)} className="p-2 rounded-lg text-stone-400 hover:bg-stone-100" aria-label="Bağla">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5">
              {historyItems.items.length === 0 ? (
                <p className="text-sm text-stone-500 py-6 text-center">Satılan məhsul yoxdur</p>
              ) : historyItems.items.map(s => (
                <div key={s.id} className="py-2 border-b border-stone-100 last:border-0">
                  <div className="flex items-baseline gap-3">
                    <span className="flex-1 min-w-0 break-words text-sm text-stone-800">{s.name}</span>
                    <span className="text-sm text-stone-600 whitespace-nowrap">{soldLabel(s.qty, weighedItem(menu, s.id))}</span>
                    <span className="w-20 text-right text-sm font-semibold text-stone-800 whitespace-nowrap">{s.rev.toFixed(2)} ₼</span>
                  </div>
                  {shownSizes(menu, s).map(z => (
                    <div key={z.name} className="flex items-baseline gap-3 pl-3 text-xs text-stone-500">
                      <span className="flex-1 min-w-0 break-words">{z.name}</span>
                      <span className="whitespace-nowrap">{soldLabel(z.qty, weighedItem(menu, s.id))}</span>
                      <span className="w-20 text-right whitespace-nowrap">{z.rev.toFixed(2)} ₼</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="px-5 pt-3 pb-5 border-t border-stone-100">
              {historyItems.service > 0.005 && (
                <div className="flex justify-between text-sm text-stone-600 mb-1">
                  <span>Xidmət haqqı</span><span>{historyItems.service.toFixed(2)} ₼</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-stone-900 mb-3">
                <span>Cəmi</span><span>{historyItems.total.toFixed(2)} ₼</span>
              </div>
              <button
                onClick={handlePrintItems}
                disabled={itemsBusy || historyItems.items.length === 0}
                className="w-full py-3 rounded-xl bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                <Printer className="w-4 h-4" />
                {itemsBusy ? 'Çap olunur...' : 'Çap et'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move-table modal — bottom sheet on mobile */}
      {movingOrder && (() => {
        const targetBusy = moveTarget !== null && tableHasActive(moveTarget, orders);
        return (
          <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 w-full sm:max-w-md">
              <h3 className="font-bold text-lg text-stone-800 mb-1">Masanı dəyiş</h3>
              <p className="text-sm text-stone-600 mb-4">
                №{orderLabel(movingOrder)} · {tableName(movingOrder.tableNumber)} · {orderTotal(movingOrder).toFixed(2)} ₼
              </p>
              <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">Yeni masa</p>
              <div className="flex flex-wrap gap-2 mb-4 max-h-56 overflow-y-auto">
                {tables.map(t => {
                  const busy = tableHasActive(t.id, orders);
                  const current = t.id === movingOrder.tableNumber;
                  const picked = moveTarget === t.id;
                  return (
                    <button
                      key={t.id}
                      disabled={current}
                      onClick={() => setMoveTarget(t.id)}
                      className={`px-4 py-2 rounded-xl text-sm font-medium border-2 transition-colors active:scale-95 disabled:opacity-40 disabled:active:scale-100 ${
                        picked
                          ? 'border-primary-500 bg-primary-50 text-primary-800'
                          : busy
                            ? 'border-red-200 bg-red-50 text-red-700 hover:border-red-300'
                            : 'border-stone-200 text-stone-600 hover:border-stone-300'
                      }`}
                    >
                      {t.name}
                      {halls.length > 1 && <span className="text-[10px] ml-1 text-stone-400">{hallName(t.hallId)}</span>}
                      {current && <span className="text-[10px] ml-1 opacity-70">(hazırkı)</span>}
                    </button>
                  );
                })}
              </div>
              {/* Two parties on one table is allowed — the floor plan already counts
                  open orders per table — but it should never happen by accident. */}
              {targetBusy && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-4">
                  {tableName(moveTarget)} məşğuldur — orada artıq açıq sifariş var. Yenə də köçürülsün?
                </p>
              )}
              <div className="flex gap-2">
                <button onClick={() => setMovingOrder(null)} className="flex-1 py-3 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">İmtina</button>
                <button
                  onClick={confirmMove}
                  disabled={moveBusy || !moveTarget}
                  className={`flex-1 py-3 rounded-xl disabled:opacity-40 text-white font-semibold text-sm active:scale-95 transition-colors flex items-center justify-center gap-2 ${targetBusy ? 'bg-red-500 hover:bg-red-600' : 'bg-primary-800 hover:bg-primary-900'}`}
                >
                  {moveBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                  {targetBusy ? 'Yenə də köçür' : 'Köçür'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {splittingOrder && (
        <SplitBill
          order={splittingOrder}
          tableLabel={tableName(splittingOrder.tableNumber)}
          onCancel={() => setSplittingOrder(null)}
          busy={splitBusy}
          onConfirm={parts => void confirmSplit(splittingOrder, parts)}
        />
      )}

      {/* Reassign-courier modal. Deliberately the same sheet as the move above:
          the seller is answering the same kind of question, and the two orders
          types never both offer it — one has a table, the other a rider. */}
      {reassigningOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 w-full sm:max-w-md">
            <h3 className="font-bold text-lg text-stone-800 mb-1">
              {reassigningOrder.courierId ? 'Kuryeri dəyiş' : 'Kuryer təyin et'}
            </h3>
            <p className="text-sm text-stone-600 mb-4">
              №{orderLabel(reassigningOrder)} · {courierNames[reassigningOrder.courierId ?? ''] ?? '—'} · {orderTotal(reassigningOrder).toFixed(2)} ₼
            </p>
            <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">Yeni kuryer</p>
            <div className="flex flex-wrap gap-2 mb-4 max-h-56 overflow-y-auto">
              {activeCouriers.map(c => {
                const current = c.id === reassigningOrder.courierId;
                const picked = reassignTarget === c.id;
                return (
                  <button
                    key={c.id}
                    disabled={current}
                    onClick={() => setReassignTarget(c.id)}
                    className={`px-4 py-2 rounded-xl text-sm font-medium border-2 transition-colors active:scale-95 disabled:opacity-40 disabled:active:scale-100 ${
                      picked
                        ? 'border-primary-500 bg-primary-50 text-primary-800'
                        : 'border-stone-200 text-stone-600 hover:border-stone-300'
                    }`}
                  >
                    {c.name}
                    {current && <span className="text-[10px] ml-1 opacity-70">(hazırkı)</span>}
                  </button>
                );
              })}
            </div>
            {/* The kitchen slip is already on the pass with the old name on it —
                nothing reprints, so say so rather than let the paper lie quietly. */}
            <p className="text-xs text-stone-500 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 mb-4">
              Mətbəxə çıxan çekdə əvvəlki kuryerin adı qalır.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setReassigningOrder(null)} className="flex-1 py-3 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">İmtina</button>
              <button
                onClick={confirmReassign}
                disabled={reassignBusy || !reassignTarget}
                className="flex-1 py-3 rounded-xl disabled:opacity-40 bg-primary-800 hover:bg-primary-900 text-white font-semibold text-sm active:scale-95 transition-colors flex items-center justify-center gap-2"
              >
                {reassignBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Dəyiş
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Courier settlement. The seller ticks the orders the rider is paying
          for, and says how that total came back — cash over the counter, a card
          the guest tapped on the rider's terminal, or some of each. Only the
          cash is in this drawer at close. */}
      {payingCourier && (() => {
        const owed = payingCourier.outstanding ?? 0;
        const list = courierPendingById[payingCourier.id] ?? [];
        const picked = list.filter(p => courierPick.includes(p.id));
        const total = Math.round(picked.reduce((s, p) => s + p.owed, 0) * 100) / 100;
        const cashAmt = Math.min(total, Math.max(0, parseFloat(courierCashInput) || 0));
        const cardAmt = Math.max(0, total - cashAmt);
        const allPicked = list.length > 0 && picked.length === list.length;
        // Cash and card split only on a single order — see confirmCourierPayment.
        const single = picked.length === 1;
        const mixed = cashAmt > 0.005 && cardAmt > 0.005;
        const canTake = total > 0 && total <= owed + 0.005 && (single || !mixed);
        const setCash = (v: number) => setCourierCashInput(String(Math.round(v * 100) / 100));
        const toggle = (id: string) => {
          const next = courierPick.includes(id) ? courierPick.filter(x => x !== id) : [...courierPick, id];
          setCourierPick(next);
          // A new total starts as all cash — still most of what a rider brings back.
          setCash(list.filter(p => next.includes(p.id)).reduce((s, p) => s + p.owed, 0));
        };
        const pickAll = () => {
          const next = allPicked ? [] : list.map(p => p.id);
          setCourierPick(next);
          setCash(list.filter(p => next.includes(p.id)).reduce((s, p) => s + p.owed, 0));
        };
        return (
          <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 w-full sm:max-w-md max-h-[92vh] flex flex-col">
              <div className="flex items-baseline justify-between gap-3 mb-1">
                <h3 className="font-bold text-lg text-stone-800">{payingCourier.name}</h3>
                <span className="text-sm text-stone-500">Borcu: <b className="text-red-600 tabular-nums">{owed.toFixed(2)} ₼</b></span>
              </div>
              <p className="text-sm text-stone-600 mb-3">Hansı sifarişlərin pulunu gətirdi?</p>

              {list.length === 0 ? (
                <p className="text-sm text-stone-500 bg-stone-50 rounded-xl px-4 py-6 text-center mb-4">
                  Gözləyən sifariş tapılmadı. Bir az sonra yenidən açın.
                </p>
              ) : (
                <>
                  <button
                    onClick={pickAll}
                    className="self-start text-xs font-semibold text-primary-800 hover:underline mb-2"
                  >
                    {allPicked ? 'Seçimi təmizlə' : `Hamısını seç (${list.length})`}
                  </button>
                  <div className="overflow-y-auto border border-stone-100 rounded-xl divide-y divide-stone-100 mb-4 min-h-0">
                    {list.map(p => {
                      const on = courierPick.includes(p.id);
                      return (
                        <label key={p.id} className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer ${on ? 'bg-primary-50' : 'hover:bg-stone-50'}`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(p.id)} className="w-4 h-4 accent-[var(--color-primary-800,#115e59)]" />
                          <span className="text-sm font-bold text-primary-900 w-14">№{p.orderNumber}</span>
                          <span className="flex-1 text-xs text-stone-500">
                            {formatDayMonthTime(p.createdAt, bizSettings.timezone)}
                          </span>
                          <span className="text-sm font-semibold tabular-nums text-stone-800">{p.owed.toFixed(2)} ₼</span>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}

              {picked.length > 0 && (
                <>
                  <div className="flex justify-between items-center px-4 py-3 rounded-xl bg-stone-50 mb-3">
                    <span className="text-sm text-stone-600">{picked.length} sifariş</span>
                    <span className="font-bold text-lg text-stone-800 tabular-nums">{total.toFixed(2)} ₼</span>
                  </div>

                  {/* Cash is typed; card is the rest of the total. Two quick
                      buttons for the common cases, where nothing is typed at all.
                      With several orders the buttons are the only choice. */}
                  <div className={`grid grid-cols-2 gap-2 ${single ? 'mb-2' : 'mb-3'}`}>
                    <button
                      onClick={() => setCash(total)}
                      className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${cardAmt <= 0.005 ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 text-stone-600 hover:border-primary-300'}`}
                    >
                      Hamısı nağd
                    </button>
                    <button
                      onClick={() => setCash(0)}
                      className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${cashAmt <= 0.005 ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 text-stone-600 hover:border-primary-300'}`}
                    >
                      Hamısı kart
                    </button>
                  </div>
                  {single && <div className="grid grid-cols-2 gap-2 mb-3">
                    <label className="block">
                      <span className="text-xs text-stone-500">Nağd</span>
                      <input
                        type="number" min="0" step="0.01"
                        value={courierCashInput}
                        onChange={e => setCourierCashInput(e.target.value)}
                        onFocus={e => e.target.select()}
                        className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700 text-center"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs text-stone-500">Kart</span>
                      <input
                        type="number" min="0" step="0.01"
                        value={(Math.round(cardAmt * 100) / 100).toString()}
                        onChange={e => setCash(total - Math.min(total, Math.max(0, parseFloat(e.target.value) || 0)))}
                        onFocus={e => e.target.select()}
                        className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700 text-center"
                      />
                    </label>
                  </div>}
                  {cardAmt > 0.005 && (
                    <p className="text-xs text-stone-500 bg-stone-50 border border-stone-100 rounded-lg px-3 py-2 mb-3">
                      Kartla gələn {cardAmt.toFixed(2)} ₼ kassaya düşmür — Terminala yazılır.
                    </p>
                  )}
                </>
              )}

              <div className="flex gap-2 mt-auto">
                <button
                  onClick={() => { setPayingCourier(null); setCourierPick([]); setCourierCashInput(''); }}
                  className="py-3 px-5 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50"
                >
                  İmtina
                </button>
                <button
                  onClick={confirmCourierPayment}
                  disabled={!canTake || courierBusy}
                  className="flex-1 py-3 rounded-xl bg-green-500 hover:bg-green-600 disabled:opacity-40 text-white font-semibold text-sm active:scale-95 transition-colors flex items-center justify-center gap-2"
                >
                  {courierBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                  {picked.length ? `Aldım ✓ · ${total.toFixed(2)} ₼` : 'Aldım ✓'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Payment modal — bottom sheet on mobile */}
      {payingOrder && (() => {
        const fullTotal = orderTotal(payingOrder);
        const discountAmt = calcDiscount(fullTotal);
        const total = round2(fullTotal - discountAmt);
        const cash = round2(parseFloat(cashInput) || 0);
        const card = round2(parseFloat(cardInput) || 0);
        // Each box follows the other until typed into (lib/pay-split); it has to
        // follow the bill too, or a discount given after one box was typed leaves
        // the other sized for the old total.
        const followCard = (cashStr: string, billTotal: number) => {
          if (!cardTyped) setCardInput(otherPart(cashStr, billTotal));
        };
        const followCash = (cardStr: string, billTotal: number) => {
          if (!cashTyped) setCashInput(otherPart(cardStr, billTotal));
        };
        const followDiscount = (raw: string, type: '%' | '₼') => {
          const r = parseFloat(raw) || 0;
          const d = type === '%' ? round2(Math.min(fullTotal, (fullTotal * r) / 100)) : round2(Math.min(fullTotal, r));
          const billTotal = round2(fullTotal - d);
          if (cardTyped && !cashTyped) followCash(cardInput, billTotal);
          else followCard(cashInput, billTotal);
        };
        const paid = round2(cash + card);
        const missing = round2(total - paid);
        const overpay = round2(Math.max(0, paid - total));
        const change = Math.min(overpay, cash);
        const isCourier = !!payingOrder.courierId;
        const onDebt = isCourier && courierMode === 'debt';
        // A link order arrives with nobody assigned — the guest ordered, no
        // seller was involved, and it still has to be carried out. Without this
        // the sheet offered a walk-in's two boxes and the money went in the
        // drawer, which is the one thing a delivery does not do.
        const needsCourier = !isCourier && payingOrder.online && deliveryOn && activeCouriers.length > 0;
        // The cash/card gate is what stops an order closing for nothing, so it
        // is bypassed here and nowhere else: on the debt path there is genuinely
        // nothing to tender, and the total goes on the rider's balance instead.
        const cardTooMuch = !onDebt && cardOverBill(card, total);
        const canPay = onDebt ? total > 0 : paid >= total && !cardTooMuch;
        return (
          <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
            <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 w-full sm:max-w-sm">
              <h3 className="font-bold text-lg text-stone-800 mb-1">Ödəniş</h3>
              <p className="text-sm text-stone-600 mb-4">
                №{orderLabel(payingOrder)}
                {isCourier
                  ? ` · Kuryer: ${courierNames[payingOrder.courierId!] ?? '—'}`
                  : orderPlace(payingOrder) && ` · ${orderPlace(payingOrder)}`}
              </p>

              {needsCourier && (
                <div className="mb-4">
                  <p className="text-xs font-medium text-stone-600 mb-1.5">Kuryeri seçin</p>
                  <div className="flex flex-wrap gap-2">
                    {activeCouriers.map(c => (
                      <button
                        key={c.id}
                        onClick={() => pickPayingCourier(c.id)}
                        disabled={!!payCourierBusy}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold border-2 border-stone-200 bg-white text-stone-600 hover:border-primary-800 hover:text-primary-800 disabled:opacity-50 transition-colors"
                      >
                        {payCourierBusy === c.id
                          ? <span className="w-3.5 h-3.5 border-2 border-stone-300 border-t-primary-800 rounded-full animate-spin" />
                          : <Bike className="w-3.5 h-3.5 text-stone-400" />}
                        {c.name}
                      </button>
                    ))}
                  </div>
                  {/* Not every link order is delivered — someone may be coming
                      to collect it — so the sheet stays payable without one. */}
                  <p className="text-[11px] text-stone-400 mt-1.5">Kuryer olmadan da ödəniş edilə bilər.</p>
                </div>
              )}

              {/* The only question a courier order asks: is the money here, or
                  is the rider bringing it back? */}
              {isCourier && (
                <div className="grid grid-cols-2 gap-2 mb-4">
                  <button
                    onClick={() => { setCourierMode('paid'); setCashInput(total.toFixed(2)); setCardInput(''); setCardTyped(false); setCashTyped(false); }}
                    className={`px-3 py-3 rounded-xl text-sm font-semibold border-2 transition-colors ${courierMode === 'paid' ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 bg-white text-stone-600'}`}
                  >
                    Ödənilib
                  </button>
                  <button
                    onClick={() => setCourierMode('debt')}
                    className={`px-3 py-3 rounded-xl text-sm font-semibold border-2 transition-colors ${courierMode === 'debt' ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 bg-white text-stone-600'}`}
                  >
                    Kuryer yığacaq
                  </button>
                </div>
              )}
              <ul className="text-sm space-y-2 mb-4 border-t pt-3 max-h-40 overflow-y-auto">
                {payingOrder.items.map((oi, i) => (
                  <li key={i} className="flex justify-between text-stone-700">
                    <div>
                      <span>{oi.menuItem.name} × {isByWeight(oi) ? qtyLabel(oi.quantity, true) : oi.quantity}</span>
                      {oi.modifiers && <p className="text-xs text-primary-600 wrap-anywhere">{oi.modifiers}</p>}
                    </div>
                    <span className="shrink-0 ml-2">{lineMoney(oi.menuItem.price, oi.quantity).toFixed(2)} ₼</span>
                  </li>
                ))}
              </ul>
              {orderServiceCharge(payingOrder) > 0 && (
                <div className="flex justify-between text-sm text-stone-600 -mt-2 mb-3">
                  <span>Xidmət haqqı ({payingOrder.serviceChargePercent}%)</span>
                  <span>{orderServiceCharge(payingOrder).toFixed(2)} ₼</span>
                </div>
              )}
              {/* Discount row */}
              <div className="flex items-center gap-2 mb-3">
                <div className="flex rounded-lg overflow-hidden border border-stone-200 shrink-0">
                  <button
                    onClick={() => { setDiscountType('₼'); followDiscount(discountInput, '₼'); }}
                    className={`px-3 py-1.5 text-sm font-semibold transition-colors ${discountType === '₼' ? 'bg-primary-800 text-white' : 'bg-white text-stone-600'}`}
                  >₼</button>
                  <button
                    onClick={() => { setDiscountType('%'); followDiscount(discountInput, '%'); }}
                    className={`px-3 py-1.5 text-sm font-semibold transition-colors ${discountType === '%' ? 'bg-primary-800 text-white' : 'bg-white text-stone-600'}`}
                  >%</button>
                </div>
                <input
                  type="number" min="0" step="0.01" placeholder="Endirim..."
                  value={discountInput}
                  onChange={e => { setDiscountInput(e.target.value); followDiscount(e.target.value, discountType); }}
                  onFocus={e => e.target.select()}
                  className="flex-1 border border-stone-200 rounded-xl px-3 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700 text-center"
                />
                {discountAmt > 0 && (
                  <span className="text-sm font-bold text-green-600 shrink-0">-{discountAmt.toFixed(2)} ₼</span>
                )}
              </div>
              <div className="flex justify-between items-center font-bold text-xl border-t pt-3 mb-5">
                <span>Cəmi</span>
                <div className="text-right">
                  {discountAmt > 0 && <p className="text-xs text-stone-400 line-through font-normal">{fullTotal.toFixed(2)} ₼</p>}
                  <span className="text-primary-700">{total.toFixed(2)} ₼</span>
                </div>
              </div>
              {onDebt ? (
                <div className="flex justify-between items-center px-4 py-3 rounded-xl font-semibold text-base mb-4 bg-primary-50 text-primary-800">
                  <span>{courierNames[payingOrder.courierId!] ?? 'Kuryer'} yığacaq</span>
                  <span className="tabular-nums">{total.toFixed(2)} ₼</span>
                </div>
              ) : (
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1 block">💵 Nağd (₼)</label>
                  <input
                    type="number" min="0" step="0.01" placeholder="0.00"
                    value={cashInput}
                    onChange={e => { setCashInput(e.target.value); setCashTyped(true); followCard(e.target.value, total); }}
                    onFocus={e => {
                      const el = e.target;
                      if (!(parseFloat(cashInput) || 0) && (parseFloat(cardInput) || 0) === total) {
                        setCardInput('');
                        setCashInput(total.toFixed(2));
                      }
                      requestAnimationFrame(() => el.select());
                    }}
                    className="w-full border border-stone-200 rounded-xl px-3 py-3 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700 text-center"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-stone-600 mb-1.5 flex items-center gap-1 block">💳 Kart (₼)</label>
                  <input
                    type="number" min="0" step="0.01" placeholder="0.00"
                    value={cardInput}
                    onChange={e => { setCardInput(e.target.value); setCardTyped(true); followCash(e.target.value, total); }}
                    onFocus={e => {
                      const el = e.target;
                      if (!(parseFloat(cardInput) || 0) && (parseFloat(cashInput) || 0) === total) {
                        setCashInput('');
                        setCardInput(total.toFixed(2));
                      }
                      requestAnimationFrame(() => el.select());
                    }}
                    className="w-full border border-stone-200 rounded-xl px-3 py-3 text-base font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700 text-center"
                  />
                </div>
              </div>
              )}
              {!onDebt && paid > 0 && missing > 0 && (
                <div className="flex justify-between items-center px-4 py-3 rounded-xl font-semibold text-base mb-4 bg-red-50 text-red-600">
                  <span>Çatışmır</span>
                  <span>{missing.toFixed(2)} ₼</span>
                </div>
              )}
              {cardTooMuch && (
                <div className="flex justify-between items-center px-4 py-3 rounded-xl font-semibold text-base mb-4 bg-red-50 text-red-600">
                  <span>Kart hesabdan çox ola bilməz</span>
                  <span>{total.toFixed(2)} ₼</span>
                </div>
              )}
              {!onDebt && paid > 0 && change > 0 && !cardTooMuch && (
                <div className="flex justify-between items-center px-4 py-3 rounded-xl font-semibold text-base mb-4 bg-green-50 text-green-700">
                  <span>💸 Qaytarılacaq</span>
                  <span>{change.toFixed(2)} ₼</span>
                </div>
              )}
              {!onDebt && paid > 0 && missing === 0 && overpay === 0 && (
                <div className="flex justify-between items-center px-4 py-3 rounded-xl font-semibold text-base mb-4 bg-green-50 text-green-700">
                  <span>Dəqiq ödəniş</span>
                  <span>✓</span>
                </div>
              )}
              {printerConnected ? (
                <button
                  onClick={() => { const next = !shouldPrintReceipt; setShouldPrintReceipt(next); setPrintReceiptEnabled(next); }}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl mb-3 text-sm font-semibold transition-colors ${shouldPrintReceipt ? 'bg-green-50 text-green-700' : 'bg-stone-100 text-stone-500'}`}
                >
                  <span>🖨️ Çek çap et</span>
                  <span>{shouldPrintReceipt ? '✓' : '—'}</span>
                </button>
              ) : (
                // Without this the toggle simply isn't there and the receipt never
                // comes out, with nothing on screen saying why. The cashier is the
                // one standing at the machine, so the pairing offer belongs here
                // rather than behind the admin panel.
                <button
                  onClick={async () => { setPrinterConnected(await selectPrinter()); }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl mb-3 text-sm font-semibold bg-stone-100 text-stone-500 hover:bg-stone-200 transition-colors"
                >
                  <Printer className="w-4 h-4" />Yazıcı seç
                </button>
              )}
              <div className="flex gap-2">
                <button onClick={() => setPayingOrder(null)} className="py-3 px-5 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">Ləğv et</button>
                <button
                  onClick={confirmPayment}
                  disabled={!canPay}
                  className="flex-1 py-3 rounded-xl bg-green-500 hover:bg-green-600 disabled:opacity-40 text-white font-semibold text-sm active:scale-95 transition-colors"
                >
                  {onDebt ? 'Kuryerə ver ✓' : 'Ödənildi ✓'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modifier modal — bottom sheet on mobile */}
      {modifierItem && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl p-6 w-full sm:max-w-sm">
            <h3 className="font-bold text-lg text-stone-800 mb-1">{modifierItem.name}</h3>
            <p className="text-sm text-stone-500 mb-4">Seçimləri edin</p>
            <div className="space-y-4 max-h-[55vh] overflow-y-auto">
              {(modifierItem.variants?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">Variant</p>
                  <div className="flex flex-wrap gap-2">
                    {modifierItem.variants!.map(v => (
                      <button
                        key={v.id}
                        onClick={() => setSelectedVariant({ id: v.id, name: v.name, price: v.price })}
                        className={`px-4 py-2 rounded-xl text-sm font-medium border-2 transition-colors active:scale-95 ${selectedVariant?.id === v.id ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 text-stone-600 hover:border-stone-300'}`}
                      >
                        {v.name} — {typedPrice(v.price, activeChange).toFixed(2)} ₼
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {groupsForItem(modifierItem).map(group => {
                const picked = selectedMods[group.id] ?? [];
                return (
                  <div key={group.id}>
                    <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">
                      {group.name}
                      {group.minSelect > 0 && <span className="text-red-500 ml-1">*</span>}
                      {group.maxSelect !== 1 && <span className="text-stone-400 font-normal normal-case ml-1.5">(bir neçə seçim)</span>}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {group.options.map(opt => {
                        const on = picked.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            onClick={() => toggleModOption(group, opt.id)}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium border-2 transition-colors active:scale-95 ${on ? 'border-primary-800 bg-primary-50 text-primary-800' : 'border-stone-200 text-stone-600 hover:border-stone-300'}`}
                          >
                            {opt.image && <img src={tillImage(opt.image)} alt="" className="w-6 h-6 rounded object-cover" />}
                            <span>{opt.name}</span>
                            {/* A 0 price is a free choice — showing "+0.00 ₼" would only add noise. */}
                            {opt.price > 0 && (
                              <span className={on ? 'text-primary-700' : 'text-stone-400'}>+{opt.price.toFixed(2)} ₼</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            {modifierDraft && (
              <p className="mt-4 text-sm text-stone-600 flex items-baseline justify-between">
                <span>Qiymət</span>
                <span className="text-lg font-bold text-stone-800">{typedPrice(modifierDraft.price, activeChange).toFixed(2)} ₼</span>
              </p>
            )}
            <div className="flex gap-2 mt-4">
              <button onClick={() => { setModifierItem(null); setSelectedMods({}); }} className="flex-1 py-3 rounded-xl border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">Ləğv et</button>
              <button
                onClick={confirmModifiers}
                disabled={modifierDraft?.missing}
                className="flex-1 py-3 rounded-xl bg-primary-800 hover:bg-primary-900 disabled:bg-stone-200 disabled:text-stone-400 text-white font-semibold text-sm active:scale-95 disabled:active:scale-100"
              >
                {modifierDraft?.missing ? 'Seçim edin' : 'Əlavə et'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
