'use client';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
// One order total for the till, admin and Excel — rounded the same everywhere.
import { orderTotal } from '@/components/seller/order-format';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  LayoutDashboard,
  PanelLeftClose, PanelLeftOpen, LogOut, Menu, X,
  TrendingUp, TrendingDown, Receipt, Star, ChevronDown, Percent,
  Coffee, BarChart2, Package, Bike, Wallet, ImageIcon, Trash2, RotateCcw,
  Users, EyeOff, Eye, Plus, Pencil, QrCode, UserCircle, Lock, MapPin, Phone, User, Search, Download, Upload, Clock,
  GripVertical, Globe, KeyRound, Tablet, Copy, RefreshCw, Link, Printer, Check, ArrowUp, ArrowDown, ChefHat,
  Building2, AtSign, Landmark, ChevronLeft, ChevronRight, Settings, CreditCard, ShieldAlert, LayoutGrid,
} from 'lucide-react';
import { hallsMoved, nextHallPosition } from '@/lib/hall-order';
import {
  DndContext, DragEndEvent, PointerSensor, useSensor, useSensors,
  closestCenter, pointerWithin, useDroppable,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { subscriptionBanner, SUPPORT_URL } from '@/lib/subscription';
import { getSession, logout, validateSession, loginAfterCheck, clearLocalSession, updateSession, lockAdmin, unlockAdmin, isAdminLocked, rememberTill, forgetTill } from '@/lib/auth';
import {
  fetchMenu, fetchMenuOrNull, fetchCategoriesOrNull, saveMenu, fetchOrders, fetchOrdersOrNull, fetchOrdersCount, fetchStatsReportOrNull, updateOrderStatus, cancelOrder, editOrderPayment, editCourierOrderSplit, deleteOrder, restoreOrder,
  fetchShifts, fetchShiftSales, closeShift, fetchOpenShift, addShiftMovement,
  updateShiftMovement, deleteShiftMovement, correctShiftTotals,
  fetchCategories, saveCategories,
  fetchTrash, moveToTrash, restoreFromTrash, permanentlyDeleteFromTrash, emptyTrash,
  trashMenuItems, trashedMenuItem, restoreRecipe, trashPhotoPaths, imagePath,
  setCompanyContext, updateUser,
  fetchTables, createTable, updateTable, updateTableLayout, deleteTable, moveTableToHall, fetchCompanySlug,
  fetchHalls, createHall, renameHall, deleteHall, saveHallOrder, adoptOrphanTables, fetchTablesOrNull, fetchHallsOrNull,
  fetchTablesEnabled, setTablesEnabled,
  fetchDeliveryEnabled, setDeliveryEnabled, fetchCompanyKind, menuHasBarcode, menuHasIngredients, menuHasByWeight, fetchStockLimits, fetchBalances, fetchReturnsOrNull, fetchFinanceExpense, fetchSaleLabelsOrNull,
  fetchQrEnabled, setQrEnabled, fetchMenuOnly, setMenuOnly,
  fetchKassaEnabled, setKassaEnabled,
  fetchCompanyProfile, updateMyCompanyProfile, fetchMyUsername, updateOwnerAccount, verifyPassword,
  fetchCompanySettings, updateCompanyHours,
  fetchLoginEvents, LoginEvent,
  fetchStaff, createStaff, updateStaff, setStaffPin, setStaffCard, deleteStaff,
  fetchSellerToken, linkProductStock, fetchRecipeForm, saveRecipe, fetchProductStockLeft, settleProductStock, restoreStockItem,
  fetchBranding, setLogoUrl as saveLogoUrl, setBrandColor as saveBrandColor,
  fetchStations, fetchModifierGroupsOrNull,
  fetchAllUsers, createEmployee, updateEmployee, deleteUser, toggleUserActive,
  fetchCouriers, fetchCourierCollections, fetchCourierCollectionsOrNull,
} from '@/lib/store';
import { applyBrand, BRAND_PRESETS, DEFAULT_BRAND, rememberLogo, rememberedLogo } from '@/lib/branding';
import { orderClosedAt, orderSuspicion, isSuspiciousOrder } from '@/lib/order-items';
import { historyTotals, shiftLoadWindow, shiftTotals } from '@/lib/history-shifts';
import { type Collections, type ShiftSales } from '@/lib/courier-pending';
import { orderTotal as saleTotal } from '@/components/seller/order-format';
import {
  CompanySettings, DEFAULT_SETTINGS, businessDay, businessToday, businessDayStartUtc,
  addDays, dayDiff, dayOfWeek, dayToDate, tzTime, cutoffMinutes,
} from '@/lib/business-day';
import { supabase } from '@/lib/supabase';
import { PICTURE_CACHE, shrinkPicture } from '@/lib/shrink-picture';
import { CashShift, Category, Hall, MenuItem, MenuItemVariant, ModifierGroup, Order, OrderStatus, RestaurantTable, ShiftEdit, ShiftMovement, Staff, Station, StockItem, TrashItem, isOrderOpen } from '@/types';
import AppDialog, { DialogState } from '@/components/AppDialog';
import DialogHost from '@/components/DialogHost';
import AnbarPanel from '@/components/AnbarPanel';
import CourierPanel from '@/components/CourierPanel';
import FinancePanel from '@/components/FinancePanel';
import StationsPanel from '@/components/StationsPanel';
import ModifiersPanel from '@/components/ModifiersPanel';
import OrderItemHistory from '@/components/OrderItemHistory';
import TillRulesPanel from '@/components/TillRulesPanel';
import OrderTypesPanel from '@/components/OrderTypesPanel';
import ServiceChargePanel from '@/components/ServiceChargePanel';
import { orderServiceCharge } from '@/lib/service-charge';
import { itemSalesAfterReturns } from '@/lib/item-sales';
import { isByWeight, qtyLabel, roundQty, soldLabel, weighedItem } from '@/lib/weight';
import { costMap, ordersInDays, payAfterReturns, placesAfterReturns } from '@/lib/statistics';
import {
  EMPTY_STATS_REPORT, reportByHour, reportByWeekday, reportCategories, reportItemSales, reportPay, reportPlaces,
  reportRevenueInDays, reportSellers, reportSummary, reportTables, type StatsReport,
} from '@/lib/stats-report';
import { cardSalesToSave, expectedCash, movementsIn, movementsOut, movementsTotal, paymentTooMuch } from '@/lib/shift-cash';
import { ROLE_NAMES } from '@/lib/till-rules';
import { cardNumber } from '@/lib/card-reader';
import type { StaffRole } from '@/types';
import PasswordField from '@/components/PasswordField';
import { validatePassword } from '@/lib/password';
import { exportMenuExcel, exportOrdersExcel, exportAnalizExcel, parseMenuFile, ImportPreview, AnalizRow } from '@/lib/excel';
import { cleanSetItems, GONE_PART, itemKind, KIND_LABEL, partVariant, setChoices, setLine, setNeedsFix, setSplit, soldInSets, soldInSetSizes, withSets, type ItemKind } from '@/lib/set-items';
import { formRecipeLines, kindChangeStock, leftStockMessage, recipeLostMessage } from '@/lib/kind-change';
import { cleanRecipe } from '@/lib/recipes';
import { azNormalize } from '@/lib/az-text';
import SearchAdd from '@/components/SearchAdd';
import QRCode from 'react-qr-code';
import InstallPWA from '@/components/InstallPWA';
import { connectPrinter, disconnectPrinter, selectPrinter, printReceipt } from '@/lib/printer';
import { cashGiven } from '@/lib/cash-given';
import { isDesktop } from '@/lib/desktopPrint';
import { orderLabel, orderSearchText } from '@/lib/order-label';
import { copySpot, copyTableName, keepLocalTables, nextTableName, resizeTable, tableBox, tableRadius, tablesInHall, toggleShape } from '@/lib/floor-plan';
import { orderPlace, orderPlaceKind, PlaceKind, tableTitle } from '@/lib/order-place';
import { placeWithType, typeExtra } from '@/lib/order-types';
import { insertCopyAfter } from '@/lib/menu-copy';
import { moneyDiff, shiftCheck } from '@/lib/shift-check';
import { coalesce, REFRESH_GATHER_MS } from '@/lib/coalesce';
import { KASSA_GATHER_MS, KASSA_TICK_MS, kassaTickDue } from '@/lib/kassa-refresh';
import { focusRefreshDue } from '@/lib/focus-refresh';
import { changedOrderId, gatherOrderIds, patchOrders } from '@/lib/order-patch';
import { onCompanyChange } from '@/lib/company-changes';
import { DATA_TABLES, gatherParts, type Part } from '@/lib/data-refresh';
import OrderNote from '@/components/OrderNote';
import VenueSwitcher from '@/components/VenueSwitcher';
import { isSwitching } from '@/lib/switch-company-session';
import { formatDayMonth, formatDayMonthTime, formatTime } from '@/lib/dates';
import { STATUS_COLORS, STATUS_DOTS } from '@/components/seller/order-format';
import { card as cardCls, Tag, Segmented, FilterSelect, DateRange, SearchBox, toolBtn } from '@/components/panel-ui';
import { groupByDay, dayHeading } from '@/lib/group-by-day';
import type { CompanyKind } from '@/lib/company-kind';
import { paidHow, quickAddPlaceholder, SHOP_ADMIN } from '@/lib/shop-mode';
import { INGREDIENTS_MAX, takesIngredients } from '@/lib/ingredients';
import { lowStock } from '@/lib/low-stock';
import { afterReturns, filterReturnList, netOfReturns, returnReceipt, returnTotals, type SaleReturn } from '@/lib/returns';
import { barcodeOwner, cleanBarcode } from '@/lib/barcode';
import { addWindowCategory, newMenuItem, typedPrice } from '@/lib/menu-add';

// RPC raise messages are machine codes — translated here for display
const STAFF_ERRORS: Record<string, string> = {
  pin_taken: 'Bu PIN artıq başqa əməkdaşda istifadə olunur',
  bad_pin: 'PIN 4 rəqəmdən ibarət olmalıdır',
  bad_name: 'Ad boş ola bilməz',
  bad_role: 'Vəzifə seçilməyib',
  bad_card: 'Kart nömrəsi düzgün deyil',
  card_taken: 'Bu kart artıq başqa əməkdaşa verilib',
  not_owner: 'Bu əməliyyat üçün icazəniz yoxdur',
};
function staffErrorText(err: string): string {
  const code = Object.keys(STAFF_ERRORS).find(c => err.includes(c));
  return code ? STAFF_ERRORS[code] : 'Xəta baş verdi, yenidən cəhd edin';
}
const WEAK_PINS = new Set([
  '0000','1111','2222','3333','4444','5555','6666','7777','8888','9999',
  '0123','1234','2345','3456','4567','5678','6789','7890',
  '9876','8765','7654','6543','5432','4321','3210','0987',
  '1212','2121','1122','2211','0101','1010','1100','0011','1221','2112','0110','1001',
  '0852','1357','2580','1470','7410',
]);

const CANCEL_REASONS = ['Müştəri imtina etdi', 'Səhv sifariş', 'Məhsul yoxdur', 'Digər'];

const STATUS_LABELS: Record<OrderStatus, string> = {
  'gözləyir':   'gözləyir',
  'hazırlanır': 'hazırlanır',
  'hazırdır':   'hazırdır',
  'ödənilib':   'ödənilib',
  'ləğv edildi':'ödənişsiz bağlandı',
  'silinib':    'silinib',
};
const STATUS_OPTIONS: OrderStatus[] = ['gözləyir', 'hazırlanır', 'hazırdır', 'ödənilib'];

type Tab = 'stats' | 'orders' | 'kassa' | 'maliyye' | 'menu' | 'users' | 'tables' | 'anbar' | 'couriers' | 'settings';

type ChartPreset = 'bugün' | '7g' | '30g' | 'ay' | '6ay' | '1il';
type FormVariant = { id: string; name: string; price: string; costPrice: string; barcode: string };

function emptyForm(cat: string) {
  return { name: '', price: '', costPrice: '', barcode: '', ingredients: '', byWeight: false, category: cat, image: '', stationId: '', kind: 'meal' as ItemKind, hasVariants: false, variants: [] as FormVariant[], modifierGroupIds: [] as string[], modifiersKnown: true, setItems: [] as { id: string; qty: string; variantId: string }[], setKnown: true };
}

const AZ_MON_SHORT = ['Yan','Fev','Mar','Apr','May','İyn','İyl','Avq','Sen','Okt','Noy','Dek'];
const AZ_MON_LONG  = ['Yanvar','Fevral','Mart','Aprel','May','İyun','İyul','Avqust','Sentyabr','Oktyabr','Noyabr','Dekabr'];


// A courier order is paid by the rider, so its cash/card split is over what
// they have handed back so far, not over the order's total.
const isCourierOrder = (order: Order) => (order.courierDebt ?? 0) > 0;
function editableTotal(order: Order) {
  return isCourierOrder(order)
    ? Math.round(((order.courierCash ?? 0) + (order.courierCard ?? 0)) * 100) / 100
    : orderTotal(order);
}

// Ranges are expressed in *business days* (company timezone + working-hours
// cutoff) — `today` is the company's current business day, not the device date.
function presetRange(p: ChartPreset, today: string): [string, string] {
  const toStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const from = dayToDate(today);
  if (p === '7g') from.setDate(from.getDate() - 6);
  else if (p === '30g') from.setDate(from.getDate() - 29);
  else if (p === 'ay') from.setDate(1);
  else if (p === '6ay') { from.setMonth(from.getMonth() - 6); from.setDate(from.getDate() + 1); }
  else if (p === '1il') { from.setFullYear(from.getFullYear() - 1); from.setDate(from.getDate() + 1); }
  return [toStr(from), today];
}

// The UTC window a business-day range covers: the cutoff on the first day, to an
// instant before the cutoff on the day after the last. Every read that feeds the
// statistics derives its boundaries here — orders and courier settlements have to
// land on the same business day, and a settlement taken at 01:00 would otherwise
// be counted against the following one.
function statsRangeUtc(from: string, to: string, s: CompanySettings): [string, string] {
  return [
    businessDayStartUtc(from, s).toISOString(),
    new Date(businessDayStartUtc(addDays(to, 1), s).getTime() - 1).toISOString(),
  ];
}

// Human-readable device summary; raw user agents are unreadable in a table.
function deviceLabel(ua: string | null): string {
  if (!ua) return '—';
  const os = /Windows/.test(ua) ? 'Windows'
    : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, browser].filter(Boolean).join(' · ') || ua.slice(0, 40);
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Admin', seller: 'Satıcı', waiter: 'Ofisiant', superadmin: 'Superadmin',
};

function calcMargin(price: string, cost: string): string {
  const p = parseFloat(price), c = parseFloat(cost);
  if (!p || !c || c >= p) return '';
  return `${Math.round((1 - c / p) * 100)}%`;
}

const NAV_ITEMS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'stats',      label: 'Statistika',    icon: BarChart2 },
  { id: 'orders',     label: 'Sifarişlər',    icon: Receipt },
  { id: 'kassa',      label: 'Kassa',         icon: Wallet },
  { id: 'maliyye',    label: 'Maliyyə',       icon: Landmark },
  { id: 'menu',       label: 'Menyu',         icon: Coffee },
  { id: 'users',      label: 'Əməkdaşlar', icon: Users },
  { id: 'tables',     label: 'Masalar',     icon: LayoutDashboard },
  { id: 'anbar',     label: 'Anbar',       icon: Package },
  { id: 'couriers',   label: 'Kuryerlər',   icon: Bike },
  { id: 'settings',   label: 'Tənzimləmələr', icon: Settings },
];

const PAGE_META: Record<Tab, { title: string; subtitle: string }> = {
  stats:      { title: 'Statistika & Hesabatlar', subtitle: 'Satış analitikası' },
  orders:     { title: 'Sifarişlər',              subtitle: 'Aktiv sifarişlər' },
  kassa:      { title: 'Kassa',                   subtitle: 'Növbələr və nağd pul nəzarəti' },
  maliyye:    { title: 'Maliyyə',                 subtitle: 'Hesablar, gəlir, xərc və inkassasiya' },
  menu:       { title: 'Menyu',                    subtitle: 'Kateqoriyalar və məhsullar' },
  users:      { title: 'Əməkdaşlar',              subtitle: 'Satıcıları idarə et' },
  tables:     { title: 'Masalar',                 subtitle: 'Restoran masalarını idarə et' },
  anbar:      { title: 'Anbar',                   subtitle: 'Anbarlar, qalıqlar, tədarükçülər və bazarlıqlar' },
  couriers:   { title: 'Kuryerlər',               subtitle: 'Kuryerlər, borclar və ödənişlər' },
  settings:   { title: 'Tənzimləmələr',           subtitle: 'Sifariş növləri, xidmət haqqı və girişlər' },
};

function LineChartSvg({ data }: { data: { label: string; fullLabel: string; rev: number }[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const W = 800, H = 160, PL = 44, PR = 12, PT = 14, PB = 26;
  const plotW = W - PL - PR, plotH = H - PT - PB;
  const n = data.length;
  const maxV = Math.max(...data.map(d => d.rev), 0.01);
  const px = (i: number) => PL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const py = (v: number) => PT + (1 - v / maxV) * plotH;
  const pts = data.map((d, i) => [px(i), py(d.rev)] as [number, number]);
  const lineStr = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaStr = [`${pts[0][0].toFixed(1)},${(PT + plotH).toFixed(1)}`, ...pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`), `${pts[n - 1][0].toFixed(1)},${(PT + plotH).toFixed(1)}`].join(' ');
  const yTicks = [0, Math.round(maxV / 2), Math.round(maxV)];
  const step = Math.max(1, Math.floor(n / 6));

  function handleMouseMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0, bestDist = Infinity;
    pts.forEach(([x], i) => { const d = Math.abs(x - relX); if (d < bestDist) { bestDist = d; best = i; } });
    setHoveredIdx(best);
  }

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;
  const hx = hoveredIdx !== null ? pts[hoveredIdx][0] : 0;
  const hy = hoveredIdx !== null ? pts[hoveredIdx][1] : 0;
  const tooltipW = 130, tooltipH = 36, tooltipPad = 6;
  const tooltipX = Math.min(Math.max(hx - tooltipW / 2, PL), W - PR - tooltipW);
  const tooltipY = Math.max(hy - tooltipH - tooltipPad, PT);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoveredIdx(null)}
    >
      <defs>
        <linearGradient id="lc-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#92400e" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#92400e" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {yTicks.map((t, i) => (
        <g key={i}>
          <line x1={PL} y1={py(t)} x2={W - PR} y2={py(t)} stroke="#f3f4f6" strokeWidth="1" />
          <text x={PL - 5} y={py(t) + 4} textAnchor="end" fontSize="11" fill="#a8a29e">
            {t === 0 ? '0' : t >= 1000 ? `${(t / 1000).toFixed(1)}k` : t}
          </text>
        </g>
      ))}
      {n > 1 && <polygon points={areaStr} fill="url(#lc-g)" />}
      {n > 1 && <polyline points={lineStr} fill="none" stroke="#92400e" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      {pts.map(([x, y], i) => data[i].rev > 0 && (
        <circle key={i} cx={x} cy={y} r={hoveredIdx === i ? 5 : 3} fill="#92400e" stroke="white" strokeWidth="1.5" />
      ))}
      {data.map((d, i) => (i % step === 0 || i === n - 1) && (
        <text key={i} x={px(i)} y={H - 4} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize="11" fill="#78716c">{d.label}</text>
      ))}
      {hovered && hoveredIdx !== null && (
        <g>
          <line x1={hx} y1={PT} x2={hx} y2={PT + plotH} stroke="#92400e" strokeWidth="1" strokeDasharray="3 3" opacity="0.4" />
          <rect x={tooltipX} y={tooltipY} width={tooltipW} height={tooltipH} rx="5" fill="white" stroke="#e5e7eb" strokeWidth="1" filter="drop-shadow(0 1px 4px rgba(0,0,0,0.10))" />
          <text x={tooltipX + tooltipW / 2} y={tooltipY + 13} textAnchor="middle" fontSize="10" fill="#6b7280">{hovered.fullLabel}</text>
          <text x={tooltipX + tooltipW / 2} y={tooltipY + 28} textAnchor="middle" fontSize="12" fontWeight="700" fill="#92400e">₼ {hovered.rev.toFixed(2)}</text>
        </g>
      )}
    </svg>
  );
}

// ── Statistika → Analiz ──────────────────────────────────────────────────────

const LOW_MARGIN = 0.20;

type AnalizChip = 'hamısı' | 'satılmayan' | 'aşağı marja' | 'mayasız';
type AnalizSortKey = 'name' | 'category' | 'qty' | 'total' | 'rev' | 'share' | 'cost' | 'profit' | 'margin';

// Sold only inside a set is still sold.
const isUnsold    = (r: AnalizRow) => withSets(r) === 0 && !r.hidden;
const isLowMargin = (r: AnalizRow) => r.qty > 0 && !r.noCost && r.margin !== null && r.margin < LOW_MARGIN;
const isNoCost    = (r: AnalizRow) => r.noCost && r.qty > 0;

const money = (n: number) => `${n.toFixed(2)} ₼`;

// The product column stays pinned while the numbers scroll sideways on narrow screens.
const ANALIZ_STICKY = 'sticky left-0 z-10 bg-white';

function AnalizTh({ k, label, right, title, sortKey, sortDir, onSort }: {
  k: AnalizSortKey; label: string; right?: boolean; title?: string;
  sortKey: AnalizSortKey; sortDir: 'asc' | 'desc'; onSort: (k: AnalizSortKey) => void;
}) {
  const on = sortKey === k;
  return (
    <th className={`px-3 py-2.5 font-medium whitespace-nowrap ${right ? 'text-right' : 'text-left'} ${k === 'name' ? ANALIZ_STICKY : ''}`}>
      <button onClick={() => onSort(k)} title={title}
        className={`inline-flex items-center gap-1 transition-colors hover:text-stone-700 ${on ? 'text-stone-800 font-semibold' : ''} ${title ? 'underline decoration-dotted decoration-stone-300 underline-offset-4' : ''}`}>
        {label}
        {on && (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </button>
    </th>
  );
}

// Kept a separate component on purpose: the search/sort state below changes on every
// keystroke, and the parent recomputes every chart aggregate over the full order set on
// each render (a "1 il" range is 10k+ orders). Holding this state here keeps that off the
// typing path — only this subtree, ~one row per product, re-renders.
function AnalizPanel({ rows, from, to }: { rows: AnalizRow[]; from: string; to: string }) {
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('');
  const [chip, setChip] = useState<AnalizChip>('hamısı');
  const [sortKey, setSortKey] = useState<AnalizSortKey>('rev');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  // Which row's Cəmi shows its "tək + setdə" note: a tap, for screens with no cursor.
  const [splitOpen, setSplitOpen] = useState<string | null>(null);

  const chips: [AnalizChip, string, number][] = [
    ['hamısı', 'Hamısı', rows.length],
    ['satılmayan', 'Satılmayan', rows.filter(isUnsold).length],
    ['aşağı marja', 'Aşağı marja', rows.filter(isLowMargin).length],
    ['mayasız', 'Mayasız', rows.filter(isNoCost).length],
  ];
  const catList = [...new Set(rows.map(r => r.category))].sort((a, b) => a.localeCompare(b, 'az'));

  const q = azNormalize(search.trim());
  const filtered = rows.filter(r => {
    if (q && !azNormalize(r.name).includes(q)) return false;
    if (cat && r.category !== cat) return false;
    if (chip === 'satılmayan') return isUnsold(r);
    if (chip === 'aşağı marja') return isLowMargin(r);
    if (chip === 'mayasız') return isNoCost(r);
    return true;
  });
  const compare = (a: AnalizRow, b: AnalizRow) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortKey === 'name') return a.name.localeCompare(b.name, 'az') * dir;
    if (sortKey === 'category') return a.category.localeCompare(b.category, 'az') * dir;
    // Unsold items have no margin — park them at the bottom rather than treating them as 0%.
    if (sortKey === 'margin') return ((a.margin ?? -Infinity) - (b.margin ?? -Infinity)) * dir;
    if (sortKey === 'total') return (withSets(a) - withSets(b)) * dir;
    return (a[sortKey] - b[sortKey]) * dir;
  };
  // Filters, sorting and the footer work on product rows only; sizes ride along under
  // their product (sorted the same way) so nothing is counted twice.
  const visible = [...filtered].sort(compare);

  const tQty    = visible.reduce((s, r) => s + r.qty, 0);
  const tRev    = visible.reduce((s, r) => s + r.rev, 0);
  const tCost   = visible.reduce((s, r) => s + r.cost, 0);
  const tProfit = tRev - tCost;
  const tMargin = tRev > 0 ? tProfit / tRev : null;

  function sortBy(k: AnalizSortKey) {
    if (k === sortKey) { setSortDir(d => (d === 'asc' ? 'desc' : 'asc')); return; }
    setSortKey(k);
    setSortDir(k === 'name' || k === 'category' ? 'asc' : 'desc');
  }

  const th = (k: AnalizSortKey, label: string, right?: boolean, title?: string) => (
    <AnalizTh k={k} label={label} right={right} title={title} sortKey={sortKey} sortDir={sortDir} onSort={sortBy} />
  );

  return (
    <div className="space-y-3">
      {/* controls */}
      <div className={`${cardCls} p-2 flex flex-wrap items-center gap-2`}>
        <Segmented
          options={chips.map(([c, label, n]) => ({ value: c, label, count: n }))}
          value={chip}
          onChange={setChip}
        />
        <SearchBox value={search} onChange={setSearch} placeholder="Məhsul axtar…" />
        <FilterSelect icon={LayoutGrid} active={!!cat} value={cat} onChange={setCat}>
          <option value="">Bütün kateqoriyalar</option>
          {catList.map(c => <option key={c} value={c}>{c}</option>)}
        </FilterSelect>
        <button onClick={() => exportAnalizExcel(visible, from, to)} className={toolBtn}>
          <Upload className="w-3.5 h-3.5" /> İxrac
        </button>
      </div>

      {chip === 'mayasız' && (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
          Bu məhsulların maya dəyəri qeyd edilməyib — sistem onları 100% mənfəətli sayır, ona görə ümumi mənfəət rəqəmi olduğundan yüksək görünür.
        </p>
      )}

      <div className="bg-white rounded-lg border border-stone-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-500 border-b border-stone-100">
                {th('name', 'Məhsul')}
                {th('category', 'Kateqoriya')}
                {th('qty', 'Miqdar', true)}
                {th('total', 'Cəmi', true, 'Təklikdə və setlərin içində satılanların cəmi')}
                {th('rev', 'Satış', true)}
                {th('share', 'Pay', true)}
                {th('cost', 'Maya', true)}
                {th('profit', 'Mənfəət', true)}
                {th('margin', 'Marja', true)}
              </tr>
            </thead>
            <tbody>
              {visible.flatMap(p => [p, ...[...(p.sizes ?? [])].sort(compare)]).map((r, i, all) => {
                const dead = r.qty === 0;
                // Nothing went out at all, not even inside a set.
                const gone = withSets(r) === 0;
                const rowKey = `${r.name}-${i}`;
                const low = isLowMargin(r);
                const isSize = !rows.includes(r);
                const parent = isSize ? all.slice(0, i).reverse().find(x => rows.includes(x)) : undefined;
                const label = parent && r.name.startsWith(`${parent.name} · `) ? r.name.slice(parent.name.length + 3) : r.name;
                return (
                  <tr key={rowKey} className={`border-b border-stone-50 last:border-0 ${gone ? 'text-stone-400' : 'text-stone-600'} ${isSize ? 'text-xs' : ''}`}>
                    <td className={`py-2.5 min-w-[140px] max-w-[260px] ${ANALIZ_STICKY} ${isSize ? 'pl-8 pr-3' : 'px-3'}`}>
                      <span className={gone || isSize ? '' : 'font-medium text-stone-800'}>{label}</span>
                      {r.hidden && !isSize && <span className="ml-1.5 text-[10px] bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded">Gizli</span>}
                      {r.orphan && <span className="ml-1.5 text-[10px] bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded">Menyuda yoxdur</span>}
                    </td>
                    <td className="px-3 py-2.5 min-w-[100px]">{isSize ? '' : r.category}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">{dead ? '—' : r.kg ? qtyLabel(r.qty, true) : r.qty}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {gone ? '—' : r.inSets > 0 ? (
                        <>
                          <button type="button" title={setSplit(r)} onClick={() => setSplitOpen(k => (k === rowKey ? null : rowKey))}
                            className="font-semibold text-stone-800 underline decoration-dotted decoration-stone-300 underline-offset-4">
                            {withSets(r)}
                          </button>
                          {splitOpen === rowKey && <span className="block text-[10px] text-stone-500">{setSplit(r)}</span>}
                        </>
                      ) : r.qty}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">{dead ? '—' : money(r.rev)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {dead ? '—' : (
                        <span className="inline-flex items-center gap-1.5 justify-end">
                          <span className="w-10 h-1 bg-stone-100 rounded-full overflow-hidden">
                            <span className="block h-full bg-primary-800 rounded-full" style={{ width: `${Math.min(r.share * 100, 100)}%` }} />
                          </span>
                          <span className="tabular-nums w-9">{(r.share * 100).toFixed(1)}%</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {dead ? '—' : r.noCost
                        ? <span title="Maya dəyəri qeyd edilməyib" className="text-amber-600">⚠ —</span>
                        : money(r.cost)}
                    </td>
                    <td className={`px-3 py-2.5 text-right whitespace-nowrap ${dead || r.noCost ? '' : r.profit >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                      {dead || r.noCost ? '—' : money(r.profit)}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {dead || r.margin === null ? '—' : r.noCost
                        ? <span title="Maya dəyəri qeyd edilməyib" className="text-amber-600">⚠ 100%</span>
                        : <span className={low ? 'text-amber-600 font-medium' : ''}>
                            {low && '⚠ '}{(r.margin * 100).toFixed(0)}%
                          </span>}
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-sm text-stone-400">Nəticə yoxdur</td></tr>
              )}
            </tbody>
            {visible.length > 0 && (
              <tfoot>
                <tr className="border-t border-stone-100 bg-stone-50/60 text-stone-800 font-semibold">
                  <td className="px-3 py-2.5 whitespace-nowrap sticky left-0 z-10 bg-stone-50">Cəmi</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-stone-500 font-normal">{visible.length} məhsul</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">{tQty}</td>
                  {/* No Cəmi total: a set and the products inside it would both be counted. */}
                  <td className="px-3 py-2.5" />
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">{money(tRev)}</td>
                  <td className="px-3 py-2.5" />
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">{money(tCost)}</td>
                  <td className={`px-3 py-2.5 text-right whitespace-nowrap ${tProfit >= 0 ? 'text-green-600' : 'text-red-500'}`}>{money(tProfit)}</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">{tMargin === null ? '—' : `${(tMargin * 100).toFixed(0)}%`}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Menyu tab drag & drop wrappers ───────────────────────────────────────────

type DragHandle = {
  attributes: ReturnType<typeof useSortable>['attributes'];
  listeners: ReturnType<typeof useSortable>['listeners'];
};

function SortableRow({ id, className, children }: {
  id: string;
  className?: string;
  children: (handle: DragHandle) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${className ?? ''} ${isDragging ? 'opacity-50 relative z-10' : ''}`}
    >
      {children({ attributes, listeners })}
    </div>
  );
}

// Category headers accept product drops — dropping a product here moves it
// into this category.
function CategoryDropTarget({ cat, children }: { cat: string; children: React.ReactNode }) {
  const { setNodeRef, isOver, active } = useDroppable({ id: `into:${cat}` });
  const itemOver = isOver && active != null && String(active.id).startsWith('item:');
  return (
    <div ref={setNodeRef} className={`rounded-lg transition-all ${itemOver ? 'ring-2 ring-primary-500 bg-primary-50' : ''}`}>
      {children}
    </div>
  );
}

function AdminPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  // 'categories' merged into 'menu', 'logins' moved under Tənzimləmələr — keep old links working
  const tab = (rawTab === 'categories' ? 'menu' : rawTab === 'logins' ? 'settings' : rawTab as Tab | null) ?? 'stats';
  // Tənzimləmələr sub-view. Absent ?sub= means Sifariş növləri.
  const settingsSubAsked: 'növlər' | 'xidmət' | 'girişlər' | 'brendinq' = rawTab === 'logins' || searchParams.get('sub') === 'girisler' ? 'girişlər'
    : searchParams.get('sub') === 'xidmet' ? 'xidmət' : searchParams.get('sub') === 'brendinq' ? 'brendinq' : 'növlər';
  // Statistika sub-view. Absent ?sub= means Ümumi, so existing /admin?tab=stats links are unchanged.
  const statsSub: 'ümumi' | 'analiz' = searchParams.get('sub') === 'analiz' ? 'analiz' : 'ümumi';
  const usersSub = searchParams.get('sub');
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>([]);
  // False until the sets have loaded: an empty list from a failed read must not
  // become "this dish has no sets" on the next save.
  const [modifiersLoaded, setModifiersLoaded] = useState(false);
  const [menuView, setMenuView] = useState<'items' | 'stations' | 'modifiers'>('items');
  const [adminName, setAdminName] = useState('Admin');
  const [companyName, setCompanyName] = useState('');
  const [online, setOnline] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // menu form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm(''));
  // Restoran or Mağaza (lib/company-kind, lib/shop-mode).
  const [kind, setKind] = useState<CompanyKind>('restaurant');
  const isShop = kind === 'shop';
  // A shop's Tənzimləmələr is Brendinq and Girişlər only (no order types, no
  // service charge); a restaurant's has all four.
  const settingsSub = isShop
    ? (settingsSubAsked === 'girişlər' ? 'girişlər' : 'brendinq')
    : settingsSubAsked;
  // False on a database without the barcode column: the form neither shows
  // nor saves barcodes (lib/barcode).
  const [barcodesLoaded, setBarcodesLoaded] = useState(false);
  // Yeməyin tərkibi (lib/ingredients): asked of the database, as the barcode is.
  const [ingredientsLoaded, setIngredientsLoaded] = useState(false);
  // Çəki ilə satılır (lib/weight): only where the database has the column.
  const [weightLoaded, setWeightLoaded] = useState(false);
  // Az qalan mal (lib/low-stock): how many of a shop's products are below
  // their limit — the red number on Anbar. Read again on every tab change, so
  // a limit set in Anbar shows as soon as the owner looks elsewhere.
  const [lowCount, setLowCount] = useState(0);
  // A shop's returns in Statistika's range (lib/returns), taken off its
  // income, profit and Top məhsullar. A failed read keeps what it has.
  // Null: could not be read for the days picked, which is not "none".
  const [statsReturns, setStatsReturns] = useState<SaleReturn[] | null>([]);
  const statsReturnsFor = useRef('');
  // Xərc in Statistika's range: Maliyyə's own expense total for the same days
  // (lib/finance expenseBetween), shift Məxaric included. Null: not read.
  const [statsExpense, setStatsExpense] = useState<{ key: string; sum: number | null } | null>(null);
  useEffect(() => {
    if (!isShop) { setLowCount(0); return; }
    Promise.all([fetchStockLimits(), fetchBalances()]).then(([ls, bal]) => setLowCount(lowStock(ls, bal).length));
  }, [isShop, tab]);
  // The recipe of the dish in the form, and the warehouse items to pick from.
  // 'failed': it did not load, so the form says so and saves nothing over it.
  const [recipe, setRecipe] = useState<{ state: 'loading' | 'ready' | 'failed'; rows: { stockItemId: string; qty: string }[]; items: StockItem[] }>({ state: 'loading', rows: [], items: [] });
  const recipeFor = useRef<string | null>(null);
  const imgRef = useRef<HTMLInputElement>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  // cancel order modal
  const [cancellingOrder, setCancellingOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [cancelOtherText, setCancelOtherText] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);

  // edit payment modal
  const [editingPaymentOrder, setEditingPaymentOrder] = useState<Order | null>(null);
  const [editPaymentCash, setEditPaymentCash] = useState('');
  const [editPaymentCard, setEditPaymentCard] = useState('');
  const [editPaymentBusy, setEditPaymentBusy] = useState(false);
  const [editPaymentError, setEditPaymentError] = useState('');

  // printer
  const [printerConnected, setPrinterConnected] = useState(false);
  const [printerError, setPrinterError] = useState<string | null>(null);

  // categories form
  const [newCat, setNewCat] = useState('');
  const [showCatDialog, setShowCatDialog] = useState(false);
  const [editCatTarget, setEditCatTarget] = useState<string | null>(null);
  const [editCatValue, setEditCatValue] = useState('');
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [showTrash, setShowTrash] = useState(false);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);

  // shared confirm/notice dialog
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [myCompanyId, setMyCompanyId] = useState<string | null>(null);

  // Collapsed category sections — persisted so the layout survives reloads.
  // Stores the collapsed ones: new categories default to open.
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try { return new Set<string>(JSON.parse(localStorage.getItem('admin_collapsed_categories') ?? '[]')); } catch { return new Set(); }
  });
  function toggleCatCollapsed(cat: string) {
    setCollapsedCats(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat); else next.add(cat);
      try { localStorage.setItem('admin_collapsed_categories', JSON.stringify([...next])); } catch {}
      return next;
    });
  }
  const [menuSearch, setMenuSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | ItemKind>('all');
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);

  // kassa tab
  const [shifts, setShifts] = useState<CashShift[]>([]);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [openShiftSales, setOpenShiftSales] = useState<ShiftSales>({ cash: 0, card: 0, courierCard: 0, courierSales: 0, courier: 0 });
  // A shift's sales, the same numbers Tarixçə shows for it. Loaded for the open
  // shift and when a closed one is opened; absent while loading.
  // `back`: a shop's returns in the shift; null = could not be read.
  const [closedShiftTotals, setClosedShiftTotals] = useState<Record<string, { nagd: number; kart: number; kuryer: number; cemi: number; back: { total: number } | null }>>({});
  const closedTotalsAsked = useRef(new Set<string>());
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);
  const [adminCountedInput, setAdminCountedInput] = useState('');
  const [adminTerminalInput, setAdminTerminalInput] = useState('');
  const [closingShift, setClosingShift] = useState(false);
  // Inkassasiya from the open shift. One id for one entry: pressed again after a
  // lost reply, it is looked for in the shift before it is sent a second time.
  const [inkInput, setInkInput] = useState('');
  const [inkBusy, setInkBusy] = useState(false);
  const inkId = useRef<string | null>(null);
  // Kassa corrections. No password box: the database writes every correction
  // with the signed-in name and the time, and that history stays on the shift.
  const [editingMovement, setEditingMovement] = useState<{ shiftId: string; movementId: string } | null>(null);
  const [movEditAmount, setMovEditAmount] = useState('');
  const [movEditReason, setMovEditReason] = useState('');
  const [movEditOut, setMovEditOut] = useState(true);
  const [editingTotalsId, setEditingTotalsId] = useState<string | null>(null);
  const [totalsCashInput, setTotalsCashInput] = useState('');
  const [totalsCardInput, setTotalsCardInput] = useState('');
  const [kassaEditBusy, setKassaEditBusy] = useState(false);
  const [kassaEditError, setKassaEditError] = useState<string | null>(null);

  // orders tab
  const [totalOrders, setTotalOrders] = useState(0);
  const [orderSearch, setOrderSearch] = useState('');
  const [ordersPreset, setOrdersPreset] = useState<'all' | 'bugün' | 'bu həftə'>('all');
  // Narrows whatever period is selected down to the receipts an owner audits —
  // removed lines, discounts, free closes. See isSuspiciousOrder.
  const [onlySuspicious, setOnlySuspicious] = useState(false);
  // Where the order went, and who carried it. Both narrow the list that is
  // already loaded — no refetch — and neither touches the statistics tab, which
  // reads its own report and never these.
  const [placeFilter, setPlaceFilter] = useState<PlaceKind | ''>('');
  const [tablesOpen, setTablesOpen] = useState(false);
  const [courierFilter, setCourierFilter] = useState('');
  const [payFilter, setPayFilter] = useState<'' | 'cash' | 'card'>('');
  // Date range for the orders tab. The presets above only filter the loaded page,
  // so a picked range is fetched from the server instead — that's the only way to
  // reach orders older than the last 200.
  const [ordersFrom, setOrdersFrom] = useState('');
  const [ordersTo, setOrdersTo] = useState('');
  // Tagged with the range it was fetched for, so a stale list is never shown
  // under a newly picked range while the new one is still loading.
  const [rangeResult, setRangeResult] = useState<{ key: string; data: Order[] } | null>(null);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [rangeRefreshKey, setRangeRefreshKey] = useState(0);
  // Empty while the range is incomplete or backwards — the presets stay in charge then.
  const ordersRangeKey = ordersFrom && ordersTo && ordersFrom <= ordersTo ? `${ordersFrom}|${ordersTo}` : '';
  const rangeOrders = ordersRangeKey && rangeResult?.key === ordersRangeKey ? rangeResult.data : null;
  // A shop's Qaytarmalar: the returns themselves in place of the sales, for
  // the same days (lib/returns filterReturnList). Tagged with the days they
  // were read for, like rangeResult; null data = the read failed.
  const [onlyReturns, setOnlyReturns] = useState(false);
  const [returnList, setReturnList] = useState<{ key: string; data: SaleReturn[] | null; labels: Record<string, string> } | null>(null);
  const [returnsRefreshKey, setReturnsRefreshKey] = useState(0);
  const [expandedReturnId, setExpandedReturnId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const touchStartY = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const PULL_THRESHOLD = 72;

  // stats chart
  const [topSort, setTopSort] = useState<'rev' | 'profit' | 'qty' | 'margin'>('rev');
  const [bizSettings, setBizSettings] = useState<CompanySettings>(DEFAULT_SETTINGS);
  const [customFrom, setCustomFrom] = useState(() => businessToday(DEFAULT_SETTINGS));
  const [customTo, setCustomTo] = useState(() => businessToday(DEFAULT_SETTINGS));
  // Statistika's sums for the range, added up by the database (lib/stats-report).
  const [statsReport, setStatsReport] = useState<StatsReport>(EMPTY_STATS_REPORT);
  // The company's day and timezone have arrived: a read before that would be
  // for the wrong days and be thrown away.
  const [settingsReady, setSettingsReady] = useState(false);
  // A shop's returns name their sales; those sales, to take a return off the
  // seller and the kind of sale it came from.
  const [returnSales, setReturnSales] = useState<Order[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [statsLoaded, setStatsLoaded] = useState(false);
  // The last stats read failed: show that, not 0 ₼ (lib/keep-on-fail).
  const [statsFailed, setStatsFailed] = useState(false);
  const [statsRefreshKey, setStatsRefreshKey] = useState(0);
  // `live`: the range reaches today, so a new order changes it.
  const statsCache = useRef<Map<string, { at: number; data: StatsReport; live: boolean }>>(new Map());
  const statsShownKey = useRef('');
  // The days on screen now, the reads still running, and a count bumped on
  // every order change (statsGen), so a read can tell it is already behind.
  const statsWantKey = useRef('');
  const statsInFlight = useRef<Set<string>>(new Set());
  const statsGen = useRef(0);
  // What couriers handed over inside the selected range, split by how it arrived.
  // Kept beside the orders rather than derived from them: a settlement is dated by
  // when the money reached the counter, which is rarely the day of the delivery.
  const [courierCollected, setCourierCollected] = useState<Collections>({ nagd: 0, kart: 0 });
  const collectedCache = useRef<Map<string, { at: number; data: { nagd: number; kart: number } }>>(new Map());
  const refreshRef = useRef<() => void>(() => {});
  const refreshAllRef = useRef<() => void>(() => {});
  const refreshPartsRef = useRef<(parts: Set<Part>) => void>(() => {});
  const refreshChangedRef = useRef<(ids: Set<string>) => Promise<void>>(async () => {});
  const [sessionReady, setSessionReady] = useState(false);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  // Coming back up from the till: the panel stays behind the owner's password.
  // Starts false so the server-rendered markup matches the first client paint —
  // sessionStorage only exists once mounted.
  const [locked, setLocked] = useState(false);
  const [unlockPw, setUnlockPw] = useState('');
  const [unlockShow, setUnlockShow] = useState(false);
  const [unlockErr, setUnlockErr] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  // tables tab
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [halls, setHalls] = useState<Hall[]>([]);
  const [activeHallId, setActiveHallId] = useState<string | null>(null);
  const [showHallForm, setShowHallForm] = useState<'create' | 'rename' | null>(null);
  const [hallName, setHallName] = useState('');
  const [hallSaving, setHallSaving] = useState(false);
  const [showTableForm, setShowTableForm] = useState(false);
  const [editingTable, setEditingTable] = useState<RestaurantTable | null>(null);
  const [tName, setTName] = useState('');
  const [tSaving, setTSaving] = useState(false);
  const [qrTable, setQrTable] = useState<RestaurantTable | null>(null);
  const qrRef = useRef<HTMLDivElement>(null);
  const [tableView, setTableView] = useState<'list' | 'floor'>('floor');
  const [tShape, setTShape] = useState<'rect' | 'round' | 'rect-v'>('rect');
  const [tHallId, setTHallId] = useState('');
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [dragging, setDragging] = useState<{ id: number; ox: number; oy: number; mx: number; my: number } | null>(null);
  const [tableSavedToast, setTableSavedToast] = useState(false);
  const [tablesOn, setTablesOn] = useState(true);
  const [tablesToggleBusy, setTablesToggleBusy] = useState(false);
  const [deliveryOn, setDeliveryOn] = useState(true);
  const [deliveryToggleBusy, setDeliveryToggleBusy] = useState(false);
  const [qrOn, setQrOn] = useState(true);
  const [qrToggleBusy, setQrToggleBusy] = useState(false);
  const [menuOnly, setMenuOnlyState] = useState(false);
  const [menuOnlyBusy, setMenuOnlyBusy] = useState(false);
  const [kassaOn, setKassaOn] = useState(true);
  const [kassaToggleBusy, setKassaToggleBusy] = useState(false);
  const [kassaToggleError, setKassaToggleError] = useState<string | null>(null);
  // branding
  // undefined: not known yet — a blank box, not the cup, until it is.
  const [logoUrl, setLogoState] = useState<string | null | undefined>(undefined);
  const [brandColor, setBrandColorState] = useState<string>(DEFAULT_BRAND);
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [alignGuides, setAlignGuides] = useState<{ type: 'h' | 'v'; pos: number }[]>([]);
  const canvasRef = useRef<HTMLDivElement>(null);
  // Tables being dragged or with a save on its way: a reload must not put their
  // old spot or shape back on screen (keepLocalTables, lib/floor-plan.ts).
  const busyTablesRef = useRef(new Map<number, number>());
  // Saves of one table go one after another, so the last one sent is the last
  // one the database keeps.
  const tableSaveChainRef = useRef(new Map<number, Promise<unknown>>());
  const tablesRef = useRef<RestaurantTable[]>([]);
  tablesRef.current = tables;
  // When each table's last save came back: a list asked for before then is older.
  const tableSavedAtRef = useRef(new Map<number, number>());
  const setTablesFromServer = (server: RestaurantTable[], asked = Date.now()) => {
    const busy = new Set(busyTablesRef.current.keys());
    for (const [id, at] of tableSavedAtRef.current) if (at >= asked) busy.add(id);
    setTables(prev => keepLocalTables(server, prev, busy));
  };
  const markTableBusy = (id: number, on: boolean) => {
    const n = (busyTablesRef.current.get(id) ?? 0) + (on ? 1 : -1);
    if (n > 0) busyTablesRef.current.set(id, n); else busyTablesRef.current.delete(id);
  };

  // users tab
  const [companySlug, setCompanySlug] = useState<string | null>(null);
  const [sellerToken, setSellerToken] = useState<string | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [tokenRegenerating, setTokenRegenerating] = useState(false);

  // Courier id → name, for the columns of the orders export. Orders carry only
  // the id, and the export runs from a button that has no panel state behind it.
  const [courierNames, setCourierNames] = useState<Record<string, string>>({});

  // PIN staff (Poster-style sellers — identified by PIN on the terminal)
  const [pinStaff, setPinStaff] = useState<Staff[]>([]);
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [sName, setSName] = useState('');
  const [sPin, setSPin] = useState('');
  const [sRole, setSRole] = useState<StaffRole>('seller');
  // A manager's approval card (lib/card-reader): '' = leave it as it is.
  const [sCard, setSCard] = useState('');
  const [sCardClear, setSCardClear] = useState(false);
  const [sSaving, setSSaving] = useState(false);
  const [sError, setSError] = useState('');

  // Sex employees — full accounts, not PINs. A prep tablet is always on the same
  // wall, so the login is typed once at setup; PIN-switching would buy nothing and
  // every wrong PIN on a greasy screen would lock the till too (staff_pin_state is
  // keyed by company, not by device).
  const [employees, setEmployees] = useState<{ id: string; username: string; name: string; active: boolean; stationId: string | null }[]>([]);
  const [showEmpForm, setShowEmpForm] = useState(false);
  const [editingEmp, setEditingEmp] = useState<{ id: string; username: string; name: string; stationId: string | null } | null>(null);
  const [eName, setEName] = useState('');
  const [eUsername, setEUsername] = useState('');
  const [ePassword, setEPassword] = useState('');
  const [eStationId, setEStationId] = useState('');
  const [eSaving, setESaving] = useState(false);
  const [eError, setEError] = useState('');

  const reloadEmployees = useCallback(async () => {
    const users = await fetchAllUsers();
    if (!users) return; // a failed read keeps the list on screen
    setEmployees(users
      .filter(u => u.role === 'employee')
      .map(u => ({ id: u.id, username: u.username, name: u.name, active: u.active, stationId: u.stationId })));
  }, []);

  // logins tab
  const [loginEvents, setLoginEvents] = useState<LoginEvent[]>([]);
  const [loginsLoaded, setLoginsLoaded] = useState(false);

  // profile modal
  const [showProfile, setShowProfile] = useState(false);
  const [profName, setProfName] = useState('');
  const [profUsername, setProfUsername] = useState('');
  // What the login was when the modal opened, so an unchanged username doesn't
  // hit the users endpoint on every save.
  const [profUsernameSaved, setProfUsernameSaved] = useState('');
  const [profOwner, setProfOwner] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profOpen, setProfOpen] = useState('00:00');
  const [profClose, setProfClose] = useState('00:00');
  const [profSaving, setProfSaving] = useState(false);
  const [profMsg, setProfMsg] = useState('');
  // A rejected username lands in the same slot as "Yadda saxlandı", so the
  // colour has to say which one it is.
  const [profMsgErr, setProfMsgErr] = useState(false);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwShowCurrent, setPwShowCurrent] = useState(false);
  const [userId, setUserId] = useState('');

  async function openProfile() {
    const session = getSession();
    if (!session?.companyId) return;
    const [profile, username] = await Promise.all([
      fetchCompanyProfile(session.companyId),
      fetchMyUsername(session.id),
    ]);
    setProfName(profile?.name ?? '');
    setProfUsername(username);
    setProfUsernameSaved(username);
    setProfOwner(profile?.ownerName ?? '');
    setProfAddress(profile?.address ?? '');
    setProfPhone(profile?.phone ?? '');
    setProfOpen(bizSettings.workOpen);
    setProfClose(bizSettings.workClose);
    setProfMsg(''); setProfMsgErr(false);
    setPwCurrent(''); setPwNew(''); setPwConfirm(''); setPwMsg('');
    setShowProfile(true);
  }

  async function handleSaveProfile() {
    const session = getSession();
    if (!session?.companyId) return;
    const name = profName.trim();
    if (!name) { setProfMsgErr(true); setProfMsg('Müəssisənin adı boş ola bilməz'); return; }
    setProfSaving(true);
    setProfMsgErr(false);

    // The username is the login, so a rejected one (taken, bad format) must not
    // be reported as saved — do it first and bail out before the rest.
    const username = profUsername.trim();
    if (username && username !== profUsernameSaved) {
      const err = await updateOwnerAccount(session.id, session.name, username);
      if (err) { setProfMsgErr(true); setProfMsg(err); setProfSaving(false); return; }
      setProfUsernameSaved(username);
    }

    const open = profOpen || '00:00', close = profClose || '00:00';
    await Promise.all([
      updateMyCompanyProfile(name, profOwner.trim(), profAddress.trim(), profPhone.trim()),
      updateCompanyHours(open, close),
    ]);
    updateSession({ companyName: name });
    setCompanyName(name);
    setBizSettings(prev => ({ ...prev, workOpen: open, workClose: close }));
    setProfMsg('Yadda saxlandı');
    setProfSaving(false);
    setTimeout(() => setProfMsg(''), 2000);
  }

  async function handleChangePassword() {
    if (!pwNew || pwNew !== pwConfirm) { setPwMsg('Yeni şifrələr uyğun deyil'); return; }
    const pwErr = validatePassword(pwNew);
    if (pwErr) { setPwMsg(pwErr); return; }
    const session = getSession();
    if (!session) return;
    setPwSaving(true);
    const ok = await verifyPassword(session.id, pwCurrent);
    if (!ok) { setPwMsg('Cari şifrə səhvdir'); setPwSaving(false); return; }
    await updateUser(session.id, session.name, pwNew);
    setPwMsg('Şifrə dəyişdirildi');
    setPwCurrent(''); setPwNew(''); setPwConfirm('');
    setPwSaving(false);
    setTimeout(() => setPwMsg(''), 2000);
  }

  // Read the lock on mount — this catches every way back into the panel: the
  // till's "Admin" button, Alt+←, a reload, a typed URL.
  useEffect(() => {
    setLocked(isAdminLocked());
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const session = getSession();
    if (!session) { router.replace('/login'); return; }
    setUnlockBusy(true);
    setUnlockErr('');
    const ok = await verifyPassword(session.id, unlockPw);
    setUnlockBusy(false);
    if (!ok) { setUnlockErr('Şifrə səhvdir'); setUnlockPw(''); return; }
    unlockAdmin();
    // The owner has taken the machine back; it is no longer a till that a
    // restart should return to.
    forgetTill();
    setUnlockPw('');
    setLocked(false);
  }

  useEffect(() => {
    if (window.innerWidth < 768) setTableView('list');
    setExpiresAt(getSession()?.expiresAt ?? null);
    connectPrinter().then(setPrinterConnected);
    return () => { disconnectPrinter(); };
  }, []);

  useEffect(() => {
    const session = getSession();
    if (!session || session.role !== 'owner') { router.replace('/login'); return; }
    validateSession(session, 'admin').then(valid => {
      if (!valid) { logout(); router.replace(loginAfterCheck()); return; }
      const exp = getSession()?.expiresAt;
      if (exp) setExpiresAt(exp);
    });
    // If another tab logs into a different account, this tab's company context
    // no longer matches the shared auth token — force re-login instead of
    // firing doomed cross-company requests.
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, s) => {
      // A məkan switch from the header changes the login on purpose and reloads.
      if (isSwitching()) return;
      if (!s || s.user.id !== session.id) { clearLocalSession(); router.replace('/login'); }
    });
    setCompanyContext(session.companyId);
    setMyCompanyId(session.companyId);
    setAdminName(session.name);
    setCompanyName(session.companyName ?? '');
    setUserId(session.id);
    setSessionReady(true);
    fetchOrdersCount().then(setTotalOrders);
    fetchCompanySettings(session.companyId ?? '').then(s => {
      setBizSettings(s);
      // re-anchor the default "bugün" range to the company's business day
      const t = businessToday(s);
      setCustomFrom(t);
      setCustomTo(t);
      setSettingsReady(true);
    });
    fetchStaff().then(setPinStaff);
    fetchCouriers().then(cs => setCourierNames(Object.fromEntries(cs.map(c => [c.id, c.name]))));
    fetchStations().then(setStations);
    fetchModifierGroupsOrNull().then(g => { if (g) { setModifierGroups(g); setModifiersLoaded(true); } });
    fetchHalls().then(setHalls);
    reloadEmployees();
    fetchSellerToken(session.companyId ?? '').then(setSellerToken);
    const cachedLogo = rememberedLogo();
    if (cachedLogo !== undefined) setLogoState(cachedLogo);
    fetchBranding().then(br => {
      if (!br) return;
      setLogoState(br.logoUrl); rememberLogo(br.logoUrl);
      setBrandColorState(br.brandColor ?? DEFAULT_BRAND); applyBrand(br.brandColor);
    });
    Promise.all([fetchMenu(), fetchOrders({ limit: 200 }), fetchCategories(), fetchTrash(), fetchTables(), fetchCompanySlug(session.companyId ?? ''), fetchTablesEnabled(), fetchQrEnabled(), fetchKassaEnabled(), fetchMenuOnly(), fetchDeliveryEnabled()]).then(([m, o, c, t, tb, slug, te, qre, ke, mo, de]) => {
      setMenu(m);
      setOrders(o);
      setCategories(c);
      setTrash(t);
      setOnline(m.length > 0 || o.length > 0);
      setTables(tb);
      setCompanySlug(slug);
      setTablesOn(te);
      setQrOn(qre as boolean);
      setKassaOn(ke);
      setMenuOnlyState(mo as boolean);
      setDeliveryOn(de as boolean);
      // Restoran or Mağaza (lib/company-kind): null = the read failed, keep it.
      fetchCompanyKind().then(k => { if (k) setKind(k); });
      menuHasBarcode().then(setBarcodesLoaded);
      menuHasIngredients().then(setIngredientsLoaded);
      menuHasByWeight().then(setWeightLoaded);
    });
    return () => authSub.subscription.unsubscribe();
  }, [router]);

  // Login history is rarely opened — fetched once, on first visit to the tab.
  useEffect(() => {
    if (tab !== 'settings' || settingsSub !== 'girişlər' || !sessionReady || loginsLoaded) return;
    fetchLoginEvents().then(ev => { if (ev) { setLoginEvents(ev); setLoginsLoaded(true); } });
  }, [tab, settingsSub, sessionReady, loginsLoaded]);

  // Stats orders are fetched per selected range — only the period being viewed is downloaded.
  useEffect(() => {
    if (!sessionReady || !isShop) { setStatsReturns([]); return; }
    const bizT = businessToday(bizSettings);
    const valid = !!(customFrom && customTo && customFrom <= customTo);
    const [f, t] = valid ? [customFrom, customTo] : presetRange('bugün', bizT);
    const [from, to] = statsRangeUtc(f, t, bizSettings);
    let cancelled = false;
    // A failed read keeps these same days' returns, never another range's; a
    // slow answer for days no longer picked is dropped.
    const key = `${from}|${to}`;
    fetchReturnsOrNull(from, to).then(rs => {
      if (cancelled) return;
      if (rs) { statsReturnsFor.current = key; setStatsReturns(rs); }
      else if (statsReturnsFor.current !== key) setStatsReturns(null);
    });
    return () => { cancelled = true; };
  }, [sessionReady, isShop, customFrom, customTo, bizSettings, tab, statsRefreshKey]);

  useEffect(() => {
    if (!sessionReady || tab !== 'stats') return;
    const valid = !!(customFrom && customTo && customFrom <= customTo);
    const [f, t] = valid ? [customFrom, customTo] : presetRange('bugün', businessToday(bizSettings));
    // Maliyyə counts [from, to): to is the start of the day after the last one.
    const from = businessDayStartUtc(f, bizSettings).toISOString();
    const to = businessDayStartUtc(addDays(t, 1), bizSettings).toISOString();
    const key = `${from}|${to}`;
    let cancelled = false;
    // Another range's sum is not shown while this one loads.
    setStatsExpense(prev => prev?.key === key ? prev : null);
    fetchFinanceExpense(from, to).then(sum => {
      if (cancelled) return;
      // A failed read keeps these same days' sum, never another range's.
      setStatsExpense(prev => sum === null && prev?.key === key ? prev : { key, sum });
    });
    return () => { cancelled = true; };
  }, [sessionReady, tab, customFrom, customTo, bizSettings, statsRefreshKey]);

  // Statistika's sums, from the database (lib/stats-report): a few hundred
  // rows whatever the range, not every order with every line (2026-12-12).
  // Read only while Statistika is open, once the company's day is known.
  // Past ranges are kept; one reaching today is read again when an order
  // changes (invalidateTodayStatsCache), with the old numbers left up meanwhile.
  useEffect(() => {
    if (!sessionReady || !settingsReady || tab !== 'stats') return;
    const bizT = businessToday(bizSettings);
    const valid = !!(customFrom && customTo && customFrom <= customTo);
    const [f, t] = valid ? [customFrom, customTo] : presetRange('bugün', bizT);
    // a business day runs from cutoff to cutoff in the company timezone
    const [from, to] = statsRangeUtc(f, t, bizSettings);
    const key = `${from}|${to}`;
    const live = t >= bizT;
    statsWantKey.current = key;
    const cached = statsCache.current.get(key);
    if (cached && (!live || Date.now() - cached.at < 60000)) {
      statsShownKey.current = key;
      setStatsReport(cached.data);
      setStatsFailed(false);
      setDataLoading(false);
      setStatsLoaded(true);
      return;
    }
    // Another range's numbers are not shown under this one while it loads. Before
    // the in-flight check: picking A, then B (cached), then A again while A was
    // still loading left B's numbers under A's dates (review, 2026-12-13).
    if (statsShownKey.current !== key) setDataLoading(true);
    // A read already running for these days is left to finish, not dropped and started again:
    // in a rush an order changes every second or two, and a year's read never
    // finished (review, 2026-12-12). A change meanwhile reads once more after it.
    // It cannot hang for good: every Supabase read gives up after READ_MS.
    if (statsInFlight.current.has(key)) return;
    const gen = statsGen.current;
    statsInFlight.current.add(key);
    // A failed read is not a day with no sales. It used to show 0 ₼ and, for a
    // past day, keep that in the cache until the page reloaded (2026-10-08).
    fetchStatsReportOrNull({ from, to, fromDay: f, toDay: t, settings: bizSettings }).then(r => {
      statsInFlight.current.delete(key);
      const changed = live && statsGen.current !== gen;
      if (r && !changed) statsCache.current.set(key, { at: Date.now(), data: r, live });
      // Days no longer picked: kept above if still current, not shown.
      if (statsWantKey.current !== key) return;
      if (r) {
        statsShownKey.current = key;
        setStatsFailed(false);
        setStatsReport(r);
      } else setStatsFailed(true);
      setDataLoading(false);
      setStatsLoaded(true);
      // Orders changed while it ran: read these days once more, a moment later.
      if (changed) setTimeout(() => setStatsRefreshKey(k => k + 1), 3000);
    });
  }, [sessionReady, settingsReady, tab, customFrom, customTo, bizSettings, statsRefreshKey]);

  // The sales a shop's returns name, for Satıcı statistikası and Satış tipləri.
  useEffect(() => {
    // Only sales not looked up yet, 100 ids a read: hundreds in one URL made it
    // too long and the read failed (review, 2026-12-12). Found sales are kept,
    // so a failed batch leaves the others, and a return only finds its own sale.
    const known = new Set(returnSales.map(o => o.id));
    const ids = [...new Set((statsReturns ?? []).map(r => r.orderId).filter((id): id is string => !!id && !known.has(id)))];
    if (!isShop || ids.length === 0) return;
    let cancelled = false;
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += 100) batches.push(ids.slice(i, i + 100));
    Promise.all(batches.map(b => fetchOrdersOrNull({ ids: b }))).then(found => {
      const add = found.flatMap(o => o ?? []);
      if (cancelled || add.length === 0) return;
      setReturnSales(prev => [...prev.filter(o => !add.some(a => a.id === o.id)), ...add]);
    });
    return () => { cancelled = true; };
    // returnSales is left out on purpose: adding to it must not start a read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShop, statsReturns]);

  // Courier settlements for the same window, cached the same way — the orders
  // they name tell Ödəniş üsulları which deliveries were paid back inside the
  // range. A failure leaves every settlement counted, as offline Tarixçə does.
  useEffect(() => {
    if (!sessionReady) return;
    const bizT = businessToday(bizSettings);
    const valid = !!(customFrom && customTo && customFrom <= customTo);
    const [f, t] = valid ? [customFrom, customTo] : presetRange('bugün', bizT);
    const [from, to] = statsRangeUtc(f, t, bizSettings);
    const key = `${from}|${to}`;
    const cached = collectedCache.current.get(key);
    if (cached && Date.now() - cached.at < (t >= bizT ? 60000 : Infinity)) {
      setCourierCollected(cached.data);
      return;
    }
    let cancelled = false;
    // A failed read keeps what is on screen; it is not 0 ₼.
    fetchCourierCollectionsOrNull(from, to).then(c => {
      if (cancelled || !c) return;
      collectedCache.current.set(key, { at: Date.now(), data: c });
      setCourierCollected(c);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [sessionReady, customFrom, customTo, bizSettings, statsRefreshKey]);

  // Orders tab date range — fetched from the server so it isn't limited to the
  // loaded page. A cleared or invalid range falls back to the preset filters.
  useEffect(() => {
    if (!sessionReady || !ordersRangeKey) return;
    const [from, to] = statsRangeUtc(ordersFrom, ordersTo, bizSettings);
    let cancelled = false;
    const t = setTimeout(() => setRangeLoading(true), 0);
    // Null is a failed read: say so rather than show the range as having no orders.
    fetchOrdersOrNull({ from, to })
      .then(o => {
        if (cancelled) return;
        if (o) setRangeResult({ key: ordersRangeKey, data: o });
        else setDialog({ title: 'Xəta', message: 'Sifarişlər yüklənmədi. Yenidən cəhd edin.' });
      })
      .finally(() => { if (!cancelled) setRangeLoading(false); });
    return () => { cancelled = true; clearTimeout(t); };
  }, [sessionReady, ordersRangeKey, ordersFrom, ordersTo, bizSettings, rangeRefreshKey]);

  // Qaytarmalar: read from the server for the days on screen — a picked range,
  // or the preset (Hamısı = every return; there are few).
  const returnsKey = !isShop || !onlyReturns ? '' : ordersRangeKey || ordersPreset;
  useEffect(() => {
    if (!sessionReady || !returnsKey) return;
    const today = businessToday(bizSettings);
    const [from, to]: [string, string | undefined] = ordersRangeKey
      ? statsRangeUtc(ordersFrom, ordersTo, bizSettings)
      : ordersPreset === 'bugün'
      ? statsRangeUtc(today, today, bizSettings)
      : ordersPreset === 'bu həftə'
      ? statsRangeUtc(addDays(today, -((dayOfWeek(today) + 6) % 7)), today, bizSettings)
      : ['2000-01-01T00:00:00Z', undefined];
    let cancelled = false;
    (async () => {
      const rs = await fetchReturnsOrNull(from, to);
      const labels = rs ? await fetchSaleLabelsOrNull(rs.map(r => r.orderId ?? '')) : null;
      if (cancelled) return;
      setReturnList({ key: returnsKey, data: rs && labels ? rs : null, labels: labels ?? {} });
    })();
    return () => { cancelled = true; };
  }, [sessionReady, returnsKey, ordersRangeKey, ordersPreset, ordersFrom, ordersTo, bizSettings, returnsRefreshKey]);

  // Shifts are counted like Tarixçə counts them (lib/history-shifts), not from
  // the drawer money — that holds courier payments for older shifts.
  const loadShiftTotals = useCallback(async (s: CashShift) => {
    closedTotalsAsked.current.add(s.id);
    const now = new Date().toISOString();
    const win = shiftLoadWindow(s, now);
    const [orders, collected, returns] = await Promise.all([
      fetchOrders({ from: win.from, to: win.to, limit: 1000 }),
      fetchCourierCollections(s.openedAt, s.closedAt ?? now),
      isShop ? fetchReturnsOrNull(s.openedAt, s.closedAt ?? now) : [],
    ]);
    const paid = collected.paidOrderIds ? new Set(collected.paidOrderIds) : undefined;
    setClosedShiftTotals(prev => ({ ...prev, [s.id]: { ...shiftTotals(orders, s, now, saleTotal, paid), back: returns && returnTotals(returns) } }));
  }, [isShop]);

  useEffect(() => {
    if (!sessionReady || tab !== 'kassa') return;
    setShiftsLoading(true);
    fetchShifts().then(async s => {
      setShifts(s);
      const open = s.find(x => !x.closedAt);
      if (open) { void loadShiftTotals(open); const s = await fetchShiftSales(open.openedAt); if (s) setOpenShiftSales(s); }
    }).finally(() => setShiftsLoading(false));
    // An order change brings the news; the timer is only a safety net
    // (lib/kassa-refresh). It used to re-download the shift every 30 s.
    let last = Date.now();
    let realtimeUp = false;
    const reload = async () => {
      last = Date.now();
      const open = await fetchOpenShift();
      if (open) { void loadShiftTotals(open); const s = await fetchShiftSales(open.openedAt); if (s) setOpenShiftSales(s); }
    };
    const reloadSoon = coalesce(() => { void reload(); }, KASSA_GATHER_MS);
    const companyId = getSession()?.companyId;
    const channel = companyId ? onCompanyChange(supabase.channel('admin-kassa-orders'), 'orders', companyId, reloadSoon) : null;
    channel?.subscribe(status => { realtimeUp = status === 'SUBSCRIBED'; });
    const interval = setInterval(() => {
      const visible = document.visibilityState !== 'hidden';
      if (kassaTickDue({ lastRun: last, now: Date.now(), realtimeUp, visible })) void reload();
    }, KASSA_TICK_MS);
    // Switching back to the tab often re-read the shift every time (lib/focus-refresh.ts).
    const onVisible = () => { if (document.visibilityState === 'visible' && focusRefreshDue(last, Date.now())) void reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      reloadSoon.cancel();
      if (channel) supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [sessionReady, tab, loadShiftTotals]);

  useEffect(() => {
    const s = shifts.find(x => x.id === expandedShiftId && x.closedAt);
    if (s && !closedTotalsAsked.current.has(s.id)) void loadShiftTotals(s);
  }, [expandedShiftId, shifts, loadShiftTotals]);

  async function refreshKassa() {
    const s = await fetchShifts();
    setShifts(s);
    closedTotalsAsked.current.clear();
    setClosedShiftTotals({});
    const open = s.find(x => !x.closedAt);
    if (open) { void loadShiftTotals(open); const s = await fetchShiftSales(open.openedAt); if (s) setOpenShiftSales(s); }
  }

  async function handleAdminCloseShift(open: CashShift) {
    if (adminCountedInput === '') return;
    setClosingShift(true);
    try {
      const fresh = await fetchOpenShift();
      if (!fresh) {
        await refreshKassa();
        setClosingShift(false);
        return;
      }
      const sales = await fetchShiftSales(fresh.openedAt);
      // Closing on unread sales would save 0 ₼ as the shift's takings.
      if (!sales) { alert('Satışlar oxunmadı — internet bağlantısını yoxlayıb yenidən cəhd edin.'); return; }
      const expected = expectedCash(fresh, sales.cash);
      const countedCard = adminTerminalInput === '' ? undefined : parseFloat(adminTerminalInput) || 0;
      await closeShift(fresh.id, expected, parseFloat(adminCountedInput) || 0, adminName, cardSalesToSave(sales.card), countedCard);
      setAdminCountedInput(''); setAdminTerminalInput('');
      setShifts(await fetchShifts());
    } finally { setClosingShift(false); }
  }

  // The same entry the till writes (cash out, reason "İnkassasiya"), so Kassa
  // and Maliyyə read it the same way wherever it was written.
  async function handleAdminInkassasiya(open: CashShift) {
    const amount = Math.round((parseFloat(inkInput.replace(',', '.')) || 0) * 100) / 100;
    if (amount <= 0 || inkBusy) return;
    setInkBusy(true); setKassaEditError(null);
    try {
      const id = inkId.current ?? (inkId.current = crypto.randomUUID());
      // A failed read is not "not written": without the shift in hand nothing is sent.
      const before = await fetchOpenShift();
      if (!before || before.id !== open.id) {
        setKassaEditError('Açıq növbə oxunmadı. İnterneti yoxlayıb yenidən cəhd edin.');
        return;
      }
      if (!before.movements.some(m => m.id === id)) {
        await addShiftMovement(open.id, { id, at: new Date().toISOString(), amount: -amount, reason: 'İnkassasiya', by: adminName });
      }
      // Said only once it is read back from the shift.
      const after = await fetchOpenShift();
      if (after?.movements.some(m => m.id === id)) { inkId.current = null; setInkInput(''); }
      else setKassaEditError('İnkassasiya yazılmadı. İnterneti yoxlayıb yenidən cəhd edin.');
      await refreshKassa();
    } finally { setInkBusy(false); }
  }

  // ── Kassa corrections ──────────────────────────────────────────────────────
  // Open straight away, no password (owner's wish, 2026-12-06). Who changed
  // what and when is still written by the database on every correction.
  function startMovementEdit(shiftId: string, m: ShiftMovement) {
    if (!m.id) return;
    setKassaEditError(null);
    setEditingTotalsId(null);
    setEditingMovement({ shiftId, movementId: m.id });
    setMovEditAmount(Math.abs(m.amount).toString());
    setMovEditReason(m.reason);
    setMovEditOut(m.amount < 0);
  }

  // A return's cash line belongs to the return (20261119_return_kassa_line.sql).
  const isReturnLine = (err: string) =>
    /is_return/.test(err) ? 'Bu, Qaytarma qeydidir: məbləği dəyişmək və silmək olmaz.' : null;

  function cancelMovementEdit() {
    setEditingMovement(null);
    setMovEditAmount(''); setMovEditReason('');
    setKassaEditError(null);
  }

  async function saveMovementEdit() {
    if (!editingMovement) return;
    const raw = parseFloat(movEditAmount) || 0;
    if (raw <= 0 || !movEditReason.trim()) return;
    setKassaEditBusy(true); setKassaEditError(null);
    const err = await updateShiftMovement(
      editingMovement.shiftId, editingMovement.movementId,
      movEditOut ? -raw : raw, movEditReason.trim(), adminName,
    );
    setKassaEditBusy(false);
    if (err) { setKassaEditError(isReturnLine(err) ?? 'Düzəliş yadda saxlanılmadı. Yenidən cəhd edin.'); return; }
    cancelMovementEdit();
    await refreshKassa();
  }

  async function handleDeleteMovement(shiftId: string, m: ShiftMovement) {
    if (!m.id) return;
    if (!confirm(`"${m.reason}" (${m.amount.toFixed(2)} ₼) silinsin?\n\nSilinmiş hərəkət düzəliş tarixçəsində qalır.`)) return;
    setKassaEditBusy(true); setKassaEditError(null);
    const err = await deleteShiftMovement(shiftId, m.id, adminName);
    setKassaEditBusy(false);
    if (err) { setKassaEditError(isReturnLine(err) ?? 'Hərəkət silinmədi. Yenidən cəhd edin.'); return; }
    await refreshKassa();
  }

  function startTotalsEdit(s: CashShift) {
    setKassaEditError(null);
    setEditingMovement(null);
    setEditingTotalsId(s.id);
    setTotalsCashInput((s.countedCash ?? 0).toString());
    setTotalsCardInput(s.countedCard !== undefined ? s.countedCard.toString() : '');
  }

  async function saveTotalsEdit(s: CashShift) {
    if (totalsCashInput === '') return;
    setKassaEditBusy(true); setKassaEditError(null);
    const err = await correctShiftTotals(
      s.id,
      parseFloat(totalsCashInput) || 0,
      totalsCardInput === '' ? null : parseFloat(totalsCardInput) || 0,
      adminName,
    );
    setKassaEditBusy(false);
    if (err) { setKassaEditError('Düzəliş yadda saxlanılmadı. Yenidən cəhd edin.'); return; }
    setEditingTotalsId(null);
    await refreshKassa();
  }

  // Movements render identically on an open and a closed shift, so both lists go
  // through here — an edit control that exists in one place and not the other is
  // how the two drift apart.
  function renderMovements(shift: CashShift) {
    if (shift.movements.length === 0) return null;
    return (
      <ul className="border-t pt-2.5 space-y-1">
        {shift.movements.map((m, i) => {
          const isEditing = editingMovement?.shiftId === shift.id && editingMovement.movementId === m.id;
          if (isEditing) {
            return (
              <li key={m.id ?? i} className="bg-stone-50 border border-stone-200 rounded-lg p-2 space-y-2">
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setMovEditOut(true)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${movEditOut ? 'bg-red-500 text-white' : 'bg-white border border-stone-200 text-stone-500'}`}
                  >− Məxaric</button>
                  <button
                    onClick={() => setMovEditOut(false)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${!movEditOut ? 'bg-green-600 text-white' : 'bg-white border border-stone-200 text-stone-500'}`}
                  >+ Mədaxil</button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="number" min="0" step="0.01" placeholder="Məbləğ"
                    value={movEditAmount}
                    onChange={e => setMovEditAmount(e.target.value)}
                    className="w-24 border border-stone-200 rounded-lg px-2 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700"
                  />
                  <input
                    type="text" placeholder="Səbəb"
                    value={movEditReason}
                    onChange={e => setMovEditReason(e.target.value)}
                    className="flex-1 min-w-0 border border-stone-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-primary-700"
                  />
                </div>
                <div className="flex gap-1.5 justify-end">
                  <button onClick={cancelMovementEdit} className="text-xs font-semibold text-stone-500 px-2.5 py-1 rounded-lg hover:bg-stone-100 transition-colors">Ləğv et</button>
                  <button
                    onClick={saveMovementEdit}
                    disabled={kassaEditBusy || movEditAmount === '' || !movEditReason.trim()}
                    className="bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-semibold px-3 py-1 rounded-lg transition-colors"
                  >Saxla</button>
                </div>
              </li>
            );
          }
          return (
            <li key={m.id ?? i} className="group flex items-center justify-between text-xs text-stone-600">
              <span className="truncate mr-3">
                {m.reason}
                <span className="text-stone-500 ml-1.5">{tzTime(m.at, bizSettings.timezone)} · {m.by}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className={`font-semibold ${m.amount < 0 ? 'text-red-500' : 'text-green-600'}`}>
                  {m.amount > 0 ? '+' : ''}{m.amount.toFixed(2)} ₼
                </span>
                {/* Movements written before ids existed can't be addressed, so they stay read-only. */}
                {m.id && (
                  <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      onClick={() => startMovementEdit(shift.id, m)}
                      title="Düzəliş et"
                      className="p-1 rounded hover:bg-stone-100 text-stone-400 hover:text-stone-600 transition-colors"
                    ><Pencil className="w-3 h-3" /></button>
                    <button
                      onClick={() => handleDeleteMovement(shift.id, m)}
                      title="Sil"
                      className="p-1 rounded hover:bg-red-50 text-stone-400 hover:text-red-500 transition-colors"
                    ><Trash2 className="w-3 h-3" /></button>
                  </span>
                )}
              </span>
            </li>
          );
        })}
        <li className="flex justify-between text-xs font-semibold border-t pt-1.5 mt-1">
          <span className="text-green-600">Mədaxil: +{movementsIn(shift).toFixed(2)} ₼</span>
          <span className="text-red-500">Məxaric: {movementsOut(shift).toFixed(2)} ₼</span>
        </li>
      </ul>
    );
  }

  // An edit nobody can see is indistinguishable from theft, so the trail is
  // always on screen next to the numbers it explains.
  function renderEditTrail(shift: CashShift) {
    if (shift.edits.length === 0) return null;
    const money = (v: ShiftEdit['from']) =>
      v === null || v === undefined ? '—'
      : typeof v === 'number' ? `${v.toFixed(2)} ₼`
      : `${v.amount.toFixed(2)} ₼ · ${v.reason}`;
    const label = (e: ShiftEdit) =>
      e.action === 'movement_delete' ? 'Hərəkət silindi'
      : e.action === 'movement_edit' ? 'Hərəkət düzəldildi'
      : e.field === 'countedCard' ? 'Terminal düzəldildi'
      : 'Sayılan nağd düzəldildi';
    return (
      <div className="pt-2.5 border-t border-stone-200 space-y-1">
        <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wide">Düzəliş tarixçəsi</p>
        {shift.edits.map((e, i) => (
          <div key={i} className="text-xs text-stone-500">
            <span className="font-medium text-stone-600">{label(e)}</span>
            {': '}
            <span className="line-through">{money(e.from)}</span>
            {e.action !== 'movement_delete' && <> → <span className="text-stone-700 font-medium">{money(e.to)}</span></>}
            <span className="text-stone-400">
              {' · '}{e.by}{' · '}
              {formatDayMonthTime(e.at, bizSettings.timezone)}
            </span>
          </div>
        ))}
      </div>
    );
  }

  function invalidateTodayStatsCache() {
    const bizT = businessToday(bizSettings);
    const [f, t] = presetRange('bugün', bizT);
    const [from, to] = statsRangeUtc(f, t, bizSettings);
    // Every range reaching today, not only Bu gün: Bu ay has the new order too.
    for (const [key, c] of statsCache.current) if (c.live) statsCache.current.delete(key);
    statsGen.current += 1;
    collectedCache.current.delete(`${from}|${to}`);
    setStatsRefreshKey(k => k + 1);
  }

  // Applies a local edit to both order lists, so a change made while a date range
  // is showing doesn't disappear when the range list is the one on screen.
  function patchOrder(id: string, patch: (o: Order) => Order) {
    setOrders(prev => prev.map(o => o.id === id ? patch(o) : o));
    setRangeResult(prev => prev ? { ...prev, data: prev.data.map(o => o.id === id ? patch(o) : o) } : prev);
  }

  async function refresh() {
    setRefreshing(true);
    try {
      const [o, total] = await Promise.all([fetchOrdersOrNull({ limit: 200 }), fetchOrdersCount()]);
      if (o) setOrders(o);
      setTotalOrders(total);
      invalidateTodayStatsCache();
      // Past ranges never change on their own — only refetch one that reaches today.
      if (rangeOrders && ordersTo >= businessToday(bizSettings)) setRangeRefreshKey(k => k + 1);
      if (onlyReturns) setReturnsRefreshKey(k => k + 1);
    } finally { setRefreshing(false); }
  }

  async function refreshAll() {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    try {
      // Null is a failed read: keep what is on screen. An empty menu here was
      // saved by the next edit, and that deleted every dish (2026-10-08).
      const asked = Date.now();
      const [m, o, c, tb, total, hl] = await Promise.all([
        fetchMenuOrNull(), fetchOrdersOrNull({ limit: 200 }), fetchCategoriesOrNull(), fetchTablesOrNull(), fetchOrdersCount(), fetchHallsOrNull(),
      ]);
      if (m) setMenu(m);
      if (o) setOrders(o);
      if (c) setCategories(c);
      if (tb) setTablesFromServer(tb, asked);
      if (hl) setHalls(hl);
      setTotalOrders(total);
      invalidateTodayStatsCache();
    } catch { /* ignore */ } finally { setPullRefreshing(false); }
  }

  // An edit re-reads only what it touched (lib/data-refresh), not the orders
  // and everything else in refreshAll. A failed read keeps what is on screen.
  async function refreshParts(parts: Set<Part>) {
    try {
      if (parts.has('menu')) {
        const [m, c] = await Promise.all([fetchMenuOrNull(), fetchCategoriesOrNull()]);
        if (m) setMenu(m);
        if (c) setCategories(c);
      }
      if (parts.has('tables')) {
        const asked = Date.now();
        const [tb, hl] = await Promise.all([fetchTablesOrNull(), fetchHallsOrNull()]);
        if (tb) setTablesFromServer(tb, asked);
        if (hl) setHalls(hl);
      }
    } catch { /* ignore */ }
  }

  // A realtime change names its order: download that one and patch the list
  // (lib/order-patch), instead of the last 200 on every change.
  async function refreshChanged(ids: Set<string>) {
    const [fresh, total] = await Promise.all([fetchOrdersOrNull({ ids: [...ids] }), fetchOrdersCount()]);
    if (!fresh) { await refresh(); return; }
    setOrders(prev => patchOrders(prev, ids, fresh));
    setTotalOrders(total);
    invalidateTodayStatsCache();
    if (rangeOrders && ordersTo >= businessToday(bizSettings)) setRangeRefreshKey(k => k + 1);
  }

  refreshRef.current = refresh;
  refreshChangedRef.current = refreshChanged;
  refreshAllRef.current = refreshAll;
  refreshPartsRef.current = refreshParts;

  useEffect(() => {
    const refreshSoon = gatherOrderIds(ids => {
      if (ids) void refreshChangedRef.current(ids);
      else void refreshRef.current();
    }, REFRESH_GATHER_MS);
    const companyId = getSession()?.companyId;
    if (!companyId) return () => refreshSoon.cancel();
    const channel = onCompanyChange(supabase.channel('admin-orders'), 'orders', companyId, p => refreshSoon(changedOrderId('orders', p)));
    channel.subscribe();
    return () => { refreshSoon.cancel(); supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    // The page has just loaded; switching back to the tab re-read everything
    // every time (lib/focus-refresh.ts). Order changes arrive on the signal.
    let last = Date.now();
    function onVisible() {
      if (document.visibilityState !== 'visible' || !focusRefreshDue(last, Date.now())) return;
      last = Date.now();
      refreshAllRef.current();
    }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    const companyId = getSession()?.companyId;
    if (!companyId) return;
    const editsSoon = gatherParts(parts => { void refreshPartsRef.current(parts); });
    let channel = supabase.channel('admin-data');
    for (const table of DATA_TABLES) {
      channel = onCompanyChange(channel, table, companyId, () => editsSoon(table));
    }
    channel = onCompanyChange(channel, 'cash_shifts', companyId, () => refreshKassa());
    channel.subscribe();
    return () => { editsSoon.cancel(); supabase.removeChannel(channel); };
  }, []);

  function onTouchStart(e: React.TouchEvent) {
    touchStartY.current = e.touches[0].clientY;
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

  async function loadMoreOrders() {
    setLoadingMore(true);
    try {
      const more = await fetchOrders({ limit: 200, offset: orders.length });
      setOrders(prev => [...prev, ...more.filter(m => !prev.some(p => p.id === m.id))]);
    } finally { setLoadingMore(false); }
  }
  function navigate(t: Tab) { router.replace(`/admin?tab=${t}`); }
  function setStatsSub(s: 'ümumi' | 'analiz') {
    router.replace(s === 'analiz' ? '/admin?tab=stats&sub=analiz' : '/admin?tab=stats');
  }

  // ── image ──────────────────────────────────────────────────────────────────
  async function handleImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (!picked) return;
    const file = await shrinkPicture(picked);
    const path = imagePath('menu', file.name);
    if (!path) return;
    // Every upload gets a new name, so a copy may be kept for a year.
    const { error } = await supabase.storage.from('menu-images').upload(path, file, { cacheControl: PICTURE_CACHE });
    if (error) { setDialog({ title: 'Xəta', message: 'Şəkil yüklənmədi: ' + error.message }); return; }
    const { data } = supabase.storage.from('menu-images').getPublicUrl(path);
    setForm(f => ({ ...f, image: data.publicUrl }));
  }

  // ── branding: logo + accent color ───────────────────────────────────────────
  async function handleLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoBusy(true);
    const path = imagePath('logo', file.name);
    if (!path) { setLogoBusy(false); return; }
    const { error } = await supabase.storage.from('menu-images').upload(path, file);
    if (error) { setLogoBusy(false); setDialog({ title: 'Xəta', message: 'Loqo yüklənmədi: ' + error.message }); return; }
    const { data } = supabase.storage.from('menu-images').getPublicUrl(path);
    setLogoState(data.publicUrl);
    rememberLogo(data.publicUrl);
    await saveLogoUrl(data.publicUrl);
    setLogoBusy(false);
    if (logoInputRef.current) logoInputRef.current.value = '';
  }

  async function removeLogo() {
    setLogoState(null);
    rememberLogo(null);
    await saveLogoUrl(null);
  }

  async function pickBrandColor(color: string) {
    setBrandColorState(color);
    applyBrand(color);
    await saveBrandColor(color);
  }

  // ── menu form ──────────────────────────────────────────────────────────────
  async function loadRecipe(id: string, kind: ItemKind) {
    recipeFor.current = id;
    setRecipe({ state: 'loading', rows: [], items: [] });
    const r = await fetchRecipeForm(id);
    // Another dish was opened while this one was loading.
    if (recipeFor.current !== id) return;
    setRecipe(r
      ? { state: 'ready', rows: formRecipeLines(kind, r.lines).map(l => ({ stockItemId: l.stockItemId, qty: String(l.qty) })), items: r.items }
      : { state: 'failed', rows: [], items: [] });
  }

  function openEdit(item: MenuItem) {
    setEditingId(item.id);
    loadRecipe(item.id, itemKind(item));
    setForm({
      name: item.name,
      price: item.variants?.length ? '' : String(item.price),
      costPrice: item.costPrice ? String(item.costPrice) : '',
      barcode: item.barcode ?? '',
      ingredients: item.ingredients ?? '',
      byWeight: !!item.byWeight,
      category: item.category,
      image: item.image ?? '',
      stationId: item.stationId ?? '',
      kind: itemKind(item),
      hasVariants: !!item.variants?.length,
      variants: item.variants?.map(v => ({ id: v.id, name: v.name, price: String(v.price), costPrice: v.costPrice ? String(v.costPrice) : '', barcode: v.barcode ?? '' })) ?? [],
      modifierGroupIds: item.modifierGroupIds ?? [],
      // Undefined: this dish's links did not load, so the form must not save them.
      modifiersKnown: item.modifierGroupIds !== undefined,
      // A size deleted since reads as none, so the form asks for it again.
      setItems: (item.setItems ?? []).map(p => ({ id: p.id, qty: String(p.qty), variantId: partVariant(p, menu.find(m => m.id === p.id))?.id ?? '' })),
      // Undefined: this dish's set contents did not load, so the form must not save them.
      setKnown: item.setItems !== undefined,
    });
    setShowForm(false);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  }

  function cancelForm() { setShowForm(false); setEditingId(null); }

  // False on a database that has no set contents yet (the migration is not on
  // it) or a menu that did not come from the server: the form then neither
  // shows nor saves them.
  const setsLoaded = menu.some(m => m.setItems !== undefined);
  // What can go inside the set being edited: not itself, not another set, not twice.
  const setOptions = setChoices(menu, editingId, form.setItems);

  // A Növ change moves stock, so the owner answers before the save
  // (lib/kind-change): a Yemək becoming a Məhsul loses its recipe, and a Məhsul
  // with stock left in Anbar needs to say what happens to it.
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // A deleted part goes to no sex and takes no stock: the set is not saved with one.
    if (form.kind === 'set' && form.setItems.some(p => !menu.some(m => m.id === p.id))) {
      setDialog({ title: GONE_PART, message: 'Setin tərkibində silinmiş məhsul var. Onu × ilə çıxarın, lazımdırsa yenisini əlavə edin.' });
      return;
    }
    const before = editingId ? menu.find(m => m.id === editingId) : undefined;
    const change = kindChangeStock(before ? itemKind(before) : null, form.kind);
    if (change === 'drop-recipe') {
      const rows = recipe.state === 'ready' ? recipe.rows.length : null;
      if (rows !== 0) {
        setDialog({ title: 'Resept silinəcək', message: recipeLostMessage(rows), confirmLabel: 'Davam et', onConfirm: () => { void saveForm(null); } });
        return;
      }
    }
    if (change === 'release' && editingId) {
      setSaving(true);
      const left = await fetchProductStockLeft(editingId);
      setSaving(false);
      if (!left) { setDialog({ title: 'Xəta', message: 'Anbar qalığı oxunmadı — yenidən cəhd edin.' }); return; }
      if (left.length > 0) {
        const ids = left.map(l => l.stockItemId);
        setDialog({
          title: 'Anbarda qalıq var',
          message: leftStockMessage(left),
          confirmLabel: 'Sil',
          onConfirm: () => { void saveForm({ ids, keep: false }); },
          altLabel: 'İnqrediyent kimi saxla',
          onAlt: () => { void saveForm({ ids, keep: true }); },
        });
        return;
      }
    }
    await saveForm(null);
  }

  /** `settle`: the owner's answer for the stock a Məhsul leaves behind. */
  async function saveForm(settle: { ids: string[]; keep: boolean } | null) {
    const variants: MenuItemVariant[] = form.hasVariants
      ? form.variants.map(v => ({ id: v.id || Date.now().toString(), name: v.name, price: parseFloat(v.price) || 0, costPrice: v.costPrice ? parseFloat(v.costPrice) : undefined, ...(cleanBarcode(v.barcode) ? { barcode: cleanBarcode(v.barcode) } : {}) }))
      : [];
    const basePrice = form.hasVariants ? (variants[0]?.price ?? 0) : (parseFloat(form.price) || 0);
    const id = editingId ?? crypto.randomUUID();
    const item: MenuItem = {
      id,
      name: form.name,
      price: basePrice,
      category: form.category,
      available: editingId ? (menu.find(m => m.id === editingId)?.available ?? true) : true,
      qrVisible: editingId ? (menu.find(m => m.id === editingId)?.qrVisible ?? true) : true,
      variants: form.hasVariants ? variants : undefined,
      // Undefined only when this database has no barcode column (the menu was
      // read without it): saveMenu then leaves it alone. With sizes, each size
      // carries its own and the product has none.
      barcode: barcodesLoaded ? (form.hasVariants ? null : (cleanBarcode(form.barcode) || null)) : undefined,
      // Yeməyin tərkibi (lib/ingredients). Undefined when this database has no
      // such column: saveMenu then leaves it alone. A shop has no box, and the
      // form still carries what the dish had, so it is kept as it was.
      // A dish whose text never loaded (undefined) is left alone too, so a save
      // cannot wipe what the database holds.
      ingredients: ingredientsLoaded && (!editingId || menu.find(m => m.id === editingId)?.ingredients !== undefined) ? form.ingredients : undefined,
      costPrice: form.costPrice ? parseFloat(form.costPrice) : undefined,
      image: form.image || undefined,
      stationId: form.stationId || null,
      kind: form.kind,
      // Çəki ilə satılır (lib/weight). Undefined where the database has no such
      // column, or the dish was read without it: saveMenu then leaves it alone.
      // A set is sold by the piece.
      byWeight: weightLoaded && (!editingId || menu.find(m => m.id === editingId)?.byWeight !== undefined)
        ? form.byWeight && form.kind !== 'set' : undefined,
      // Undefined leaves the dish's links alone (saveMenu): what the form shows is
      // only an answer when both the sets and this dish's links loaded. Sets
      // deleted since the form opened are dropped by saveMenu.
      modifierGroupIds: modifiersLoaded && form.modifiersKnown ? form.modifierGroupIds : undefined,
      // Undefined leaves the set's contents alone (saveMenu), the same way.
      // Only a set has parts: switching Növ away from Set empties them.
      setItems: setsLoaded && form.setKnown ? cleanSetItems(id, form.kind === 'set' ? form.setItems.map(p => ({ id: p.id, qty: parseFloat(p.qty), variantId: p.variantId })) : []) : undefined,
    };
    const updated = editingId ? menu.map(m => m.id === editingId ? item : m) : [...menu, item];
    setMenu(updated);
    setSaving(true);
    const saved = await persistMenu(updated);
    // The save let go of the rows (the database does that on the Növ change);
    // now they get the answer.
    if (saved && settle) {
      const err = await settleProductStock(settle.ids, settle.keep);
      if (err) setDialog({ title: 'Diqqət', message: 'Anbar sətri dəyişmədi: ' + err });
    }
    // The recipe goes after the dish it belongs to, and only one this form
    // really loaded. A failed save keeps the form open, with what was typed.
    if (saved && item.kind === 'meal' && recipe.state === 'ready') {
      const err = await saveRecipe(item.id, cleanRecipe(recipe.rows));
      if (err) { setDialog({ title: 'Xəta', message: 'Resept yadda saxlanmadı: ' + err }); setSaving(false); return; }
    }
    // A product is stock-tracked: back it with its own stock item(s) + 0 balance so it
    // shows in Qalıqlar. Idempotent — already-linked products/variants are left untouched.
    // A product with variants links one stock item per variant.
    if (item.kind === 'product') {
      const err = await linkProductStock(item.id);
      if (err) setDialog({ title: 'Diqqət', message: 'Məhsul anbara əlavə olunmadı: ' + err });
    }
    setSaving(false);
    cancelForm();
  }

  // All menu/category saves go through these — a failed save (RLS, constraint,
  // network) must be shown, never swallowed: the delete+insert flow means a
  // silent failure looks like saved data but is actually a wipe.
  async function persistMenu(updated: MenuItem[]): Promise<boolean> {
    const err = await saveMenu(updated);
    if (err) setDialog({ title: 'Xəta', message: 'Menyu yadda saxlanmadı: ' + err });
    return !err;
  }
  async function persistCategories(updated: Category[]): Promise<void> {
    const err = await saveCategories(updated);
    if (err) setDialog({ title: 'Xəta', message: 'Kateqoriyalar yadda saxlanmadı: ' + err });
  }

  // Quick-add row at the bottom of each category: name + price + Enter.
  // One shared state — typing in a category's row claims it and empties the rest.
  const [quickAdd, setQuickAdd] = useState<{ cat: string; name: string; price: string }>({ cat: '', name: '', price: '' });

  function submitQuickAdd(cat: string) {
    if (quickAdd.cat !== cat) return;
    const item = newMenuItem({ name: quickAdd.name, price: quickAdd.price, category: cat, kindFilter, isShop, setsLoaded, modifiersLoaded, barcodesLoaded, weightLoaded, ingredientsLoaded });
    if (!item) return;
    const updated = [...menu, item];
    setMenu(updated);
    setQuickAdd({ cat, name: '', price: '' });
    persistMenu(updated);
  }

  // "Məhsul əlavə et" window (lib/menu-add): the top button or a category's +,
  // so nobody scrolls under a long category to reach its quick-add row. It
  // stays open for the next one; the last added can be opened in Düzəlt.
  const [addWin, setAddWin] = useState<{ cat: string; name: string; price: string; barcode: string; added: MenuItem | null } | null>(null);
  const lastAddCat = useRef<string | null>(null);
  const addWinNameRef = useRef<HTMLInputElement>(null);
  function openAddWindow(pressed: string | null) {
    setAddWin({ cat: addWindowCategory(categories, pressed, lastAddCat.current), name: '', price: '', barcode: '', added: null });
  }
  const addWinBarcodeOwner = addWin && isShop && barcodesLoaded ? barcodeOwner(menu, addWin.barcode, { itemId: null }) : null;
  function submitAddWindow() {
    if (!addWin || addWinBarcodeOwner) return;
    const item = newMenuItem({ name: addWin.name, price: addWin.price, category: addWin.cat, barcode: addWin.barcode, kindFilter, isShop, setsLoaded, modifiersLoaded, barcodesLoaded, weightLoaded, ingredientsLoaded });
    if (!item) return;
    const updated = [...menu, item];
    setMenu(updated);
    persistMenu(updated);
    lastAddCat.current = item.category;
    setAddWin({ cat: item.category, name: '', price: '', barcode: '', added: item });
    addWinNameRef.current?.focus();
  }
  // Opens the item just added in Düzəlt, in its place in the list: its
  // category opened and the search cleared, or the form would not be there.
  function editAddedItem(item: MenuItem) {
    setAddWin(null);
    setMenuSearch('');
    if (collapsedCats.has(item.category)) toggleCatCollapsed(item.category);
    openEdit(item);
  }

  function addVariant() {
    setForm(f => ({ ...f, variants: [...f.variants, { id: Date.now().toString(), name: '', price: '', costPrice: '', barcode: '' }] }));
  }
  function updateVariant(idx: number, field: keyof FormVariant, value: string) {
    setForm(f => ({ ...f, variants: f.variants.map((v, i) => i === idx ? { ...v, [field]: value } : v) }));
  }
  function removeVariant(idx: number) {
    setForm(f => ({ ...f, variants: f.variants.filter((_, i) => i !== idx) }));
  }
  function toggleAvailable(id: string) {
    const updated = menu.map(m => m.id === id ? { ...m, available: !m.available } : m);
    setMenu(updated);
    persistMenu(updated);
  }
  // Separate from `available`: this one hides the item from the customer's QR menu
  // only, leaving the seller free to keep ringing it up.
  function toggleQrVisible(id: string) {
    const updated = menu.map(m => m.id === id ? { ...m, qrVisible: m.qrVisible === false } : m);
    setMenu(updated);
    persistMenu(updated);
  }

  // ── menu import / export ────────────────────────────────────────────────────
  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImportPreview(await parseMenuFile(file, menu, categories));
    } catch {
      setImportPreview({ newItems: [], updatedItems: [], newCategories: [], errors: ['Fayl oxuna bilmədi — .xlsx və ya .csv faylı seçin'], totalRows: 0 });
    }
  }

  async function applyImport() {
    if (!importPreview) return;
    setImporting(true);
    const updatedById = new Map(importPreview.updatedItems.map(u => [u.id, u]));
    const mergedMenu = [...menu.map(m => updatedById.get(m.id) ?? m), ...importPreview.newItems];
    const mergedCats = [...categories, ...importPreview.newCategories];
    setMenu(mergedMenu);
    setCategories(mergedCats);
    const catErr = await saveCategories(mergedCats);
    const menuErr = await saveMenu(mergedMenu);
    setImporting(false);
    setImportPreview(null);
    if (catErr || menuErr) {
      setDialog({ title: 'Xəta', message: 'İdxal yadda saxlanmadı: ' + (catErr ?? menuErr) });
    }
  }
  function duplicateItem(id: string) {
    if (!menu.some(m => m.id === id)) return;
    const updated = insertCopyAfter(menu, id, crypto.randomUUID());
    setMenu(updated);
    persistMenu(updated);
  }
  // The trash copy is written first: if it fails, the dish stays, since deleting
  // it would lose it and its recipe for good.
  async function deleteItem(id: string) {
    const item = menu.find(m => m.id === id);
    if (!item) return;
    const err = await trashMenuItems([item]);
    if (err) { setDialog({ title: 'Xəta', message: 'Silinmədi: ' + err }); return; }
    fetchTrash().then(setTrash);
    const updated = menu.filter(m => m.id !== id);
    setMenu(updated);
    persistMenu(updated);
  }
  // The trash row goes last: until the dish and its recipe are saved back, it is
  // the only copy. Already in the menu (double click / re-restore) is skipped —
  // a duplicate would poison every following save.
  async function restoreTrashItem(item: TrashItem) {
    if (item.type === 'menu') {
      const { item: restored, recipe } = trashedMenuItem(item.data);
      if (!menu.some(m => m.id === restored.id)) {
        // Its category was deleted too: bring it back, or the dish has nowhere to show.
        if (!categories.some(c => c.name === restored.category)) {
          const updatedCats = [...categories, { name: restored.category, available: true }];
          const catErr = await saveCategories(updatedCats);
          if (catErr) { setDialog({ title: 'Xəta', message: 'Bərpa olunmadı: ' + catErr }); return; }
          setCategories(updatedCats);
        }
        const updatedMenu = [...menu, restored];
        const err = await saveMenu(updatedMenu);
        if (err) { setDialog({ title: 'Xəta', message: 'Bərpa olunmadı: ' + err }); return; }
        setMenu(updatedMenu);
      }
      const { error, skipped } = await restoreRecipe(restored.id, recipe);
      if (error) { setDialog({ title: 'Xəta', message: 'Məhsul qayıtdı, resepti yox: ' + error + '. Yenidən "Bərpa et" basın.' }); return; }
      if (skipped > 0) setDialog({ title: 'Diqqət', message: `"${restored.name}" qayıtdı, amma reseptindən ${skipped} inqrediyent artıq anbarda yoxdur. Resepti yoxlayın.` });
    } else if (item.type === 'stock_item') {
      // The database brings it back into Anbar and drops this trash row.
      const err = await restoreStockItem(String(item.data.id ?? ''));
      if (err) { setDialog({ title: 'Xəta', message: 'Bərpa olunmadı: ' + err }); return; }
      setTrash(t => t.filter(x => x.id !== item.id));
      return;
    } else if (item.type === 'category') {
      const restored = item.data as unknown as Category;
      if (!categories.some(c => c.name === restored.name)) {
        const updatedCats = [...categories, restored];
        const err = await saveCategories(updatedCats);
        if (err) { setDialog({ title: 'Xəta', message: 'Bərpa olunmadı: ' + err }); return; }
        setCategories(updatedCats);
      }
    }
    await restoreFromTrash(item.id);
    setTrash(t => t.filter(x => x.id !== item.id));
  }
  async function handleEmptyTrash() {
    setEmptyingTrash(true);
    // Same cleanup the per-item "Sil" does: trashed product images leave storage
    // too, but only once the rows are gone.
    const err = await emptyTrash();
    setEmptyingTrash(false);
    setConfirmEmptyTrash(false);
    if (err) { setDialog({ title: 'Xəta', message: 'Zibil qutusu boşaldılmadı: ' + err }); return; }
    const paths = trashPhotoPaths(trash, menu);
    if (paths.length > 0) await supabase.storage.from('menu-images').remove(paths);
    setTrash([]);
  }

  async function handleStatusChange(orderId: string, status: OrderStatus) {
    const prevStatus = (rangeOrders ?? orders).find(o => o.id === orderId)?.status;
    patchOrder(orderId, o => ({ ...o, status }));
    const ok = await updateOrderStatus(orderId, status);
    if (!ok && prevStatus) {
      patchOrder(orderId, o => ({ ...o, status: prevStatus }));
    }
  }

  function handlePrintQr() {
    const svg = qrRef.current?.querySelector('svg')?.outerHTML;
    if (!svg || !qrTable) return;
    const style = document.createElement('style');
    style.id = '__qr-print-style';
    style.textContent = `@media print { body > * { display: none !important; } #__qr-print-area { display: flex !important; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; font-family: sans-serif; } #__qr-print-area p { margin: 0 0 16px; font-size: 16px; font-weight: 600; } #__qr-print-area svg { width: 220px; height: 220px; } }`;
    document.head.appendChild(style);
    const area = document.createElement('div');
    area.id = '__qr-print-area';
    area.style.display = 'none';
    area.innerHTML = `<p>${qrTable.name}</p>${svg}`;
    document.body.appendChild(area);
    window.print();
    document.head.removeChild(style);
    document.body.removeChild(area);
  }

  async function confirmCancelOrder() {
    if (!cancellingOrder || !cancelReason || cancelBusy) return;
    const cancelling = cancellingOrder;
    const reason = cancelReason === 'Digər' ? cancelOtherText.trim() : cancelReason;
    if (!reason) return;
    setCancelBusy(true);
    // Conditional in the DB — a no-op if the order got paid in the meantime
    const ok = await cancelOrder(cancelling.id, reason, adminName);
    setCancelBusy(false);
    setCancellingOrder(null);
    if (ok) {
      patchOrder(cancelling.id, o => ({ ...o, status: 'ləğv edildi' as OrderStatus, cancelReason: reason, cancelledBy: adminName, cancelledAt: new Date().toISOString() }));
    } else {
      refresh();
    }
  }

  // ── categories ─────────────────────────────────────────────────────────────
  function addCategory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newCat.trim();
    if (!trimmed || categories.some(c => c.name === trimmed)) return;
    const updated = [...categories, { name: trimmed, available: true }];
    setCategories(updated);
    setNewCat('');
    setShowCatDialog(false);
    persistCategories(updated);
    // Drop the cursor straight into the new category's quick-add row, so
    // creating a section flows directly into typing its products
    setQuickAdd({ cat: trimmed, name: '', price: '' });
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-quickadd="${window.CSS.escape(trimmed)}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus();
    });
  }
  async function deleteCategory(cat: string) {
    const catObj = categories.find(c => c.name === cat);
    const itemsInCat = menu.filter(m => m.category === cat);
    const errs = await Promise.all([
      ...(catObj ? [moveToTrash('category', catObj as unknown as Record<string, unknown>)] : []),
      trashMenuItems(itemsInCat),
    ]);
    const err = errs.find(Boolean);
    fetchTrash().then(setTrash);
    if (err) { setDialog({ title: 'Xəta', message: 'Silinmədi: ' + err }); return; }
    const updatedCats = categories.filter(c => c.name !== cat);
    const updatedMenu = menu.filter(m => m.category !== cat);
    setCategories(updatedCats);
    setMenu(updatedMenu);
    persistCategories(updatedCats);
    persistMenu(updatedMenu);
  }
  function renameCategory(oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName || categories.some(c => c.name === trimmed)) return;
    const updated = categories.map(c => c.name === oldName ? { ...c, name: trimmed } : c);
    setCategories(updated);
    persistCategories(updated);
    const updatedMenu = menu.map(m => m.category === oldName ? { ...m, category: trimmed } : m);
    setMenu(updatedMenu);
    persistMenu(updatedMenu);
    setEditCatTarget(null);
  }
  // ── menu drag & drop ────────────────────────────────────────────────────
  // 8px activation distance keeps plain clicks (edit, delete, …) working
  const dndSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  // Category drags only sort against categories; item drags prefer a category
  // header under the pointer (move into it), otherwise sort against items.
  function menuCollision(args: Parameters<typeof closestCenter>[0]) {
    const activeId = String(args.active.id);
    if (activeId.startsWith('cat:')) {
      return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(c => String(c.id).startsWith('cat:')) });
    }
    const intoZones = args.droppableContainers.filter(c => String(c.id).startsWith('into:'));
    const hit = pointerWithin({ ...args, droppableContainers: intoZones });
    if (hit.length > 0) return hit;
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(c => String(c.id).startsWith('item:')) });
  }

  // Reorder one category's items while keeping every other item's slot in the
  // global menu array (array order = saved position).
  function applyItemOrder(cat: string, orderedIds: string[]) {
    const byId = new Map(menu.map(m => [m.id, m]));
    const queue = orderedIds.map(id => byId.get(id)).filter((m): m is MenuItem => !!m);
    let qi = 0;
    const updated = menu.map(m => m.category === cat ? queue[qi++] : m);
    setMenu(updated);
    persistMenu(updated);
  }

  function moveItemToCategory(itemId: string, cat: string) {
    const item = menu.find(m => m.id === itemId);
    if (!item || item.category === cat || !categories.some(c => c.name === cat)) return;
    const updated = [...menu.filter(m => m.id !== itemId), { ...item, category: cat }];
    setMenu(updated);
    persistMenu(updated);
  }

  function handleMenuDragEnd(e: DragEndEvent) {
    const a = String(e.active.id);
    const o = e.over ? String(e.over.id) : null;
    if (!o || a === o) return;
    if (a.startsWith('cat:') && o.startsWith('cat:')) {
      const from = categories.findIndex(c => c.name === a.slice(4));
      const to = categories.findIndex(c => c.name === o.slice(4));
      if (from < 0 || to < 0 || from === to) return;
      const reordered = arrayMove(categories, from, to);
      setCategories(reordered);
      persistCategories(reordered);
    } else if (a.startsWith('item:')) {
      const itemId = a.slice(5);
      const item = menu.find(m => m.id === itemId);
      if (!item) return;
      if (o.startsWith('into:')) {
        moveItemToCategory(itemId, o.slice(5));
      } else if (o.startsWith('item:')) {
        const overItem = menu.find(m => m.id === o.slice(5));
        if (!overItem) return;
        if (overItem.category === item.category) {
          const ids = menu.filter(m => m.category === item.category).map(m => m.id);
          applyItemOrder(item.category, arrayMove(ids, ids.indexOf(itemId), ids.indexOf(overItem.id)));
        } else {
          moveItemToCategory(itemId, overItem.category);
        }
      }
    }
  }
  function toggleCategoryAvailable(name: string) {
    const updated = categories.map(c => c.name === name ? { ...c, available: !c.available } : c);
    setCategories(updated);
    persistCategories(updated);
  }
  // Hiding a category from the QR menu takes its products with it — the customer
  // never sees the category, so per-product QR switches inside it stop mattering.
  function toggleCategoryQrVisible(name: string) {
    const updated = categories.map(c => c.name === name ? { ...c, qrVisible: c.qrVisible === false } : c);
    setCategories(updated);
    persistCategories(updated);
  }

  // ── zallar ────────────────────────────────────────────────────────────────
  const firstHallId = halls[0]?.id ?? null;
  const hallTables = useMemo(
    () => tablesInHall(tables, activeHallId, firstHallId),
    [tables, activeHallId, firstHallId],
  );
  const activeHall = halls.find(h => h.id === activeHallId) ?? null;

  useEffect(() => {
    if (halls.length === 0) { setActiveHallId(null); return; }
    setActiveHallId(prev => (prev && halls.some(h => h.id === prev) ? prev : halls[0].id));
  }, [halls]);

  async function submitHallForm(e: React.FormEvent) {
    e.preventDefault();
    const name = hallName.trim();
    if (!name) return;
    setHallSaving(true);
    if (showHallForm === 'rename' && activeHallId) {
      const err = await renameHall(activeHallId, name);
      if (err) { setDialog({ title: 'Saxlanmadı', message: err }); setHallSaving(false); return; }
      setHalls(prev => prev.map(h => h.id === activeHallId ? { ...h, name } : h));
    } else {
      const { id, error } = await createHall(name, nextHallPosition(halls));
      if (error || !id) { setDialog({ title: 'Yaradılmadı', message: error ?? 'Xəta' }); setHallSaving(false); return; }
      // First hall of the venue: pull in any table still sitting outside a hall.
      if (halls.length === 0) await adoptOrphanTables(id);
      const [hl, tb] = await Promise.all([fetchHallsOrNull(), fetchTablesOrNull()]);
      if (hl) setHalls(hl);
      if (tb) setTables(tb);
      setActiveHallId(id);
    }
    setHallSaving(false);
    setShowHallForm(null);
    setHallName('');
  }

  // Shown at once; a failed save puts the old order back.
  async function moveHall(dir: -1 | 1) {
    if (!activeHall) return;
    const moved = hallsMoved(halls, activeHall.id, dir);
    if (!moved) return;
    const before = halls;
    setHalls(moved);
    const err = await saveHallOrder(moved);
    if (err) { setHalls(before); setDialog({ title: 'Saxlanmadı', message: err }); }
  }

  // Its tables go with it, after the confirm says how many; one with an open
  // order stops the lot.
  function removeHall() {
    if (!activeHall) return;
    const busy = hallTables.find(t => orders.some(o => o.tableNumber === t.id && isOrderOpen(o)));
    if (busy) { setDialog({ title: 'Silinmədi', message: <>&ldquo;{busy.name}&rdquo; masasında aktiv sifariş var.</> }); return; }
    const ids = hallTables.map(t => t.id);
    setDialog({
      title: 'Zalı sil?',
      message: ids.length > 0
        ? <><span className="font-medium text-stone-700">&ldquo;{activeHall.name}&rdquo;</span> və içindəki {ids.length} masa silinəcək.</>
        : <><span className="font-medium text-stone-700">&ldquo;{activeHall.name}&rdquo;</span> silinəcək.</>,
      onConfirm: () => deleteHall(activeHall.id, ids).then(err => {
        if (err) { setDialog({ title: 'Silinmədi', message: err }); return; }
        setTables(prev => prev.filter(t => !ids.includes(t.id)));
        setHalls(prev => prev.filter(h => h.id !== activeHall.id));
      }),
    });
  }

  // ── table canvas drag ─────────────────────────────────────────────────────
  // A table that has never been dragged (x/y still null) gets a fallback slot
  // keyed on its index in its hall — on the hall's length it put every such
  // table on the same spot, so a freshly filled hall looked like one table.
  // tableBox (lib/floor-plan.ts) is shared with the till's map.
  function handleTableDragStart(e: React.MouseEvent, t: typeof tables[0]) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedTableId(t.id);
    // The caller passes the spot as drawn, so a never-dragged table starts from where it is.
    const { x: ox, y: oy } = tableBox(t, 0);
    const dragState = { id: t.id, ox, oy, mx: e.clientX, my: e.clientY };
    setDragging(dragState);
    markTableBusy(t.id, true);

    // Snapshot the other tables once at drag start — they don't move during the
    // drag. Only this hall's: guides must not snap to a table on another plan.
    const otherTables = hallTables.filter(x => x.id !== t.id);
    let rafId: number | null = null;
    let last: { x: number; y: number } | null = null;

    function onMove(ev: MouseEvent) {
      if (!canvasRef.current) return;
      // Throttle to one update per animation frame — mousemove fires at 60+ Hz
      // and two setState calls per event (tables + alignGuides) caused the admin
      // page to re-render 120+ times/second, freezing the browser.
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const w = t.w ?? 100; const h = t.h ?? 70;
        let newX = Math.max(0, Math.min(rect.width - w, dragState.ox + ev.clientX - dragState.mx));
        let newY = Math.max(0, Math.min(rect.height - h, dragState.oy + ev.clientY - dragState.my));

        const SNAP = 8;
        const guides: { type: 'h' | 'v'; pos: number }[] = [];
        const dxPoints = [newX, newX + w / 2, newX + w];
        const dyPoints = [newY, newY + h / 2, newY + h];
        const dxOffsets = [0, w / 2, w];
        const dyOffsets = [0, h / 2, h];

        otherTables.forEach(other => {
          // Where admin draws it, not 20,20: a never-dragged table sits in its row-of-five slot.
          const { x: ox2, y: oy2, w: ow, h: oh } = tableBox(other, hallTables.indexOf(other));
          const oxPoints = [ox2, ox2 + ow / 2, ox2 + ow];
          const oyPoints = [oy2, oy2 + oh / 2, oy2 + oh];

          oxPoints.forEach(op => {
            dxPoints.forEach((dp, di) => {
              if (Math.abs(dp - op) < SNAP) { guides.push({ type: 'v', pos: op }); newX = op - dxOffsets[di]; }
            });
          });
          oyPoints.forEach(op => {
            dyPoints.forEach((dp, di) => {
              if (Math.abs(dp - op) < SNAP) { guides.push({ type: 'h', pos: op }); newY = op - dyOffsets[di]; }
            });
          });
        });

        last = { x: newX, y: newY };
        // Separate state updates — never call setState inside another setState updater
        setAlignGuides(guides);
        setTables(prev => prev.map(x => x.id === dragState.id ? { ...x, x: newX, y: newY } : x));
      });
    }
    function onUp() {
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setAlignGuides([]);
      setDragging(null);
      // A click that did not move the table saves nothing: each click of a
      // double-click used to save the old shape after the double-click's new one.
      const cur = tablesRef.current.find(x => x.id === dragState.id);
      if (cur && last && (last.x !== ox || last.y !== oy)) saveTableLayout({ ...cur, ...last });
      markTableBusy(dragState.id, false);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }
  // Saves the table as given — the caller builds it from the latest state, never
  // from a copy taken earlier — after any save of it still on the way.
  function saveTableLayout(t: typeof tables[0]) {
    const { x, y, w, h } = tableBox(t, hallTables.findIndex(o => o.id === t.id));
    markTableBusy(t.id, true);
    const chain = tableSaveChainRef.current;
    const done = (chain.get(t.id) ?? Promise.resolve())
      .then(() => updateTableLayout(t.id, x, y, w, h, t.shape ?? 'rect'))
      .then(err => {
        if (err) { setDialog({ title: 'Saxlanmadı', message: 'Masanın yeri yadda saxlanmadı: ' + err }); return; }
        setTableSavedToast(true);
        setTimeout(() => setTableSavedToast(false), 2000);
      })
      .finally(() => {
        tableSavedAtRef.current.set(t.id, Date.now());
        markTableBusy(t.id, false);
        if (chain.get(t.id) === done) chain.delete(t.id);
      });
    chain.set(t.id, done);
  }
  // The corner handle, as in Poster: drag it to make the table bigger or smaller.
  function handleTableResizeStart(e: React.MouseEvent, t: typeof tables[0]) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedTableId(t.id);
    markTableBusy(t.id, true);
    const start = { w: t.w ?? 100, h: t.h ?? 70, mx: e.clientX, my: e.clientY };
    let rafId: number | null = null;
    let last: { w: number; h: number } | null = null;
    function onMove(ev: MouseEvent) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const size = resizeTable(start.w, start.h, ev.clientX - start.mx, ev.clientY - start.my);
        last = size;
        setTables(prev => prev.map(x => x.id === t.id ? { ...x, x: t.x, y: t.y, ...size } : x));
      });
    }
    function onUp() {
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const cur = tablesRef.current.find(x => x.id === t.id);
      if (cur && last && (last.w !== start.w || last.h !== start.h)) saveTableLayout({ ...cur, x: t.x, y: t.y, ...last });
      markTableBusy(t.id, false);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }
  // Same shape, size and seats, same word with the next number, just right of the original.
  async function duplicateTable(t: typeof tables[0]) {
    if (tSaving) return;
    setTSaving(true);
    const name = copyTableName(t.name, hallTables.map(x => x.name));
    const err = await createTable(name, t.capacity, t.shape ?? 'rect', t.w, t.h, t.hallId ?? activeHallId);
    if (err) { setDialog({ title: 'Xəta', message: err }); setTSaving(false); return; }
    await placeNewTable(name, copySpot(tableBox(t, hallTables.findIndex(o => o.id === t.id))));
    setTSaving(false);
  }
  // A new table gets its spot saved at once: one left to its row-of-five slot
  // moved whenever a table before it in the list was deleted.
  async function placeNewTable(name: string, at: { x: number; y: number } | null) {
    const fresh = await fetchTablesOrNull();
    if (!fresh) return;
    // Another hall can have a table of the same name: look only in this one.
    const inHall = tablesInHall(fresh, activeHallId, halls[0]?.id ?? null);
    const made = inHall.find(x => x.name === name && x.x == null);
    if (!made) { setTablesFromServer(fresh); return; }
    const spot = at ?? tableBox(made, inHall.findIndex(x => x.id === made.id));
    const placed = { ...made, x: spot.x, y: spot.y };
    setTablesFromServer(fresh.map(x => x.id === made.id ? placed : x));
    setSelectedTableId(made.id);
    saveTableLayout(placed);
  }
  // Double-click, as in Poster: square ↔ round.
  function handleTableToggleShape(t: typeof tables[0]) {
    const cur = tablesRef.current.find(x => x.id === t.id) ?? t;
    const updated = { ...cur, shape: toggleShape(cur.shape, t.w ?? 100, t.h ?? 70) };
    setTables(prev => prev.map(x => x.id === t.id ? updated : x));
    saveTableLayout({ ...updated, x: t.x, y: t.y, w: t.w, h: t.h });
  }
  function handleCanvasMouseMove() {}
  function handleCanvasMouseUp() {}

  // ── item form renderer ────────────────────────────────────────────────────
  function renderItemForm(className: string) {
    return (
      <form ref={formRef} onSubmit={handleSubmit} className={className}>
        <h3 className="font-semibold text-stone-800">{editingId ? 'Məhsulu düzəlt' : 'Yeni Məhsul'}</h3>

        <div>
          <label className="text-xs font-medium text-stone-600 mb-1.5 block">Ad</label>
          <input type="text" placeholder="Məhsulun adı" value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
            required />
        </div>

        {/* Yeməyin tərkibi (lib/ingredients): restaurant only, shown to guests
            on the QR / online menu and nowhere else. */}
        {takesIngredients(kind) && ingredientsLoaded && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">
              Yeməyin tərkibi <span className="text-stone-400 font-normal">— yalnız QR menyuda görünür</span>
            </label>
            <textarea placeholder="Məs: düyü, quzu əti, qaysı, kişmiş" rows={2} maxLength={INGREDIENTS_MAX}
              value={form.ingredients}
              onChange={e => setForm(f => ({ ...f, ingredients: e.target.value }))}
              className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white resize-none" />
          </div>
        )}

        <div>
          <label className="text-xs font-medium text-stone-600 mb-1.5 block">Kateqoriya</label>
          <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
            className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white">
            {categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
        </div>

        {/* A set's parts each go to their own sex (lib/stations prepLines), so
            the set has none to pick. */}
        {!isShop && stations.length > 0 && form.kind === 'set' && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">Sex</label>
            <p className="text-sm text-stone-500 py-2">İçindəkilər öz sexlərinə gedir</p>
          </div>
        )}
        {!isShop && stations.length > 0 && form.kind !== 'set' && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">Sex</label>
            <select value={form.stationId} onChange={e => setForm(f => ({ ...f, stationId: e.target.value }))}
              className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white">
              <option value="">Sex yoxdur</option>
              {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}

        <div>
          <label className="text-xs font-medium text-stone-600 mb-1.5 block">Növ</label>
          <div className="inline-flex rounded-lg border border-stone-200 overflow-hidden">
            {/* Set needs the set contents column: without it (a database the
                migration has not reached) the button is not offered. */}
            {(['product', 'meal', 'set'] as const).filter(val => !(isShop && val === 'meal' && form.kind !== 'meal')).filter(val => val !== 'set' || (setsLoaded && form.setKnown)).map(val => (
              <button
                key={val}
                type="button"
                onClick={() => setForm(f => ({ ...f, kind: val }))}
                className={`px-4 py-2 text-sm font-medium transition-colors ${form.kind === val ? 'bg-primary-700 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}
              >
                {KIND_LABEL[val]}
              </button>
            ))}
          </div>
        </div>

        {/* Barcode (lib/barcode): a shop's product, or each of its sizes below. */}
        {isShop && barcodesLoaded && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">Barkod</label>
            {form.hasVariants
              ? <p className="text-sm text-stone-500 py-2">Hər ölçünün öz barkodu var — aşağıda</p>
              : <input type="text" placeholder="Skan edin və ya yazın" value={form.barcode}
                  onChange={e => setForm(f => ({ ...f, barcode: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white" />}
            {!form.hasVariants && barcodeOwner(menu, form.barcode, { itemId: editingId }) && (
              <p className="text-xs text-red-600 mt-1">Bu barkod artıq var: {barcodeOwner(menu, form.barcode, { itemId: editingId })}</p>
            )}
          </div>
        )}

        <div>
          <label className="text-xs font-medium text-stone-600 mb-1.5 block">Şəkil</label>
          <div className="flex gap-3 items-center">
            <button type="button" onClick={() => imgRef.current?.click()}
              className="w-16 h-16 rounded-lg border-2 border-dashed border-stone-200 hover:border-primary-400 flex items-center justify-center text-stone-400 hover:text-primary-500 transition-colors shrink-0">
              <ImageIcon className="w-6 h-6" />
            </button>
            <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={handleImageFile} />
            {form.image && (
              <div className="relative">
                <img src={form.image} alt="" className="w-16 h-16 rounded-lg object-cover border border-stone-200" />
                <button type="button" onClick={() => setForm(f => ({ ...f, image: '' }))} className="absolute -top-1.5 -right-1.5 bg-red-500 text-white rounded-full w-4 h-4 text-xs flex items-center justify-center">×</button>
              </div>
            )}
          </div>
        </div>

        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input type="checkbox" checked={form.hasVariants}
            onChange={e => setForm(f => ({ ...f, hasVariants: e.target.checked, variants: e.target.checked && f.variants.length === 0 ? [{ id: Date.now().toString(), name: '', price: '', costPrice: '', barcode: '' }] : f.variants }))}
            className="rounded accent-primary-800" />
          <span className="text-sm text-stone-700">Variantlar var (ölçü, növ…)</span>
        </label>

        {/* Çəki ilə satılır (lib/weight): the price is per 1 kq and the till takes
            a weight (0,350). Not for a set, which is sold by the piece. */}
        {weightLoaded && form.kind !== 'set' && (
          <label className="flex items-start gap-2 cursor-pointer select-none">
            <input type="checkbox" checked={form.byWeight}
              onChange={e => setForm(f => ({ ...f, byWeight: e.target.checked }))}
              className="rounded accent-primary-800 mt-0.5" />
            <span className="text-sm text-stone-700">
              Çəki ilə satılır
              <span className="block text-xs text-stone-500">Qiymət 1 kq üçündür. Kassada çəki yazılır, məs. 0,350 kq.</span>
            </span>
          </label>
        )}

        {!form.hasVariants ? (
          <div className="grid grid-cols-3 gap-3 items-end">
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1.5 block">{form.byWeight && form.kind !== 'set' ? 'Qiymət (₼ / 1 kq)' : 'Qiymət (₼)'}</label>
              <input type="number" placeholder="0.00" step="0.01" min="0" value={form.price}
                onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white" required />
            </div>
            <div>
              <label className="text-xs font-medium text-stone-600 mb-1.5 block">{form.byWeight && form.kind !== 'set' ? 'Maya dəyəri (₼ / 1 kq)' : 'Maya dəyəri (₼)'}</label>
              <input type="number" placeholder="0.00" step="0.01" min="0" value={form.costPrice}
                onChange={e => setForm(f => ({ ...f, costPrice: e.target.value }))}
                className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white" />
            </div>
            <div className="pb-2 text-sm font-semibold text-green-600">
              {calcMargin(form.price, form.costPrice) && `Marja: ${calcMargin(form.price, form.costPrice)}`}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className={`grid ${isShop && barcodesLoaded ? 'grid-cols-12' : 'grid-cols-9'} gap-2 text-xs text-stone-500 px-1`}>
              <span className="col-span-3">Variant adı</span>
              {isShop && barcodesLoaded && <span className="col-span-3">Barkod</span>}
              <span className="col-span-2">Qiymət (₼)</span>
              <span className="col-span-2">Maya (₼)</span>
              <span className="col-span-2">Marja</span>
            </div>
            {form.variants.map((v, i) => (
              <div key={v.id} className={`grid ${isShop && barcodesLoaded ? 'grid-cols-12' : 'grid-cols-9'} gap-2 items-center`}>
                <input className="col-span-3 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
                  placeholder={`Variant ${i + 1}`} value={v.name} onChange={e => updateVariant(i, 'name', e.target.value)} required />
                {isShop && barcodesLoaded && (
                  <input type="text" placeholder="Skan edin"
                    title={barcodeOwner(menu, v.barcode, { itemId: editingId, variantId: v.id }) ? `Bu barkod artıq var: ${barcodeOwner(menu, v.barcode, { itemId: editingId, variantId: v.id })}` : undefined}
                    className={`col-span-3 border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white ${barcodeOwner(menu, v.barcode, { itemId: editingId, variantId: v.id }) ? 'border-red-400 text-red-700' : 'border-stone-200'}`}
                    value={v.barcode} onChange={e => updateVariant(i, 'barcode', e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
                )}
                <input type="number" placeholder="0.00" step="0.01" min="0"
                  className="col-span-2 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
                  value={v.price} onChange={e => updateVariant(i, 'price', e.target.value)} required />
                <input type="number" placeholder="0.00" step="0.01" min="0"
                  className="col-span-2 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
                  value={v.costPrice} onChange={e => updateVariant(i, 'costPrice', e.target.value)} />
                <div className="col-span-2 flex items-center gap-1">
                  <span className="text-xs text-green-600 font-medium flex-1">{calcMargin(v.price, v.costPrice)}</span>
                  <button type="button" onClick={() => removeVariant(i)} className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
                </div>
              </div>
            ))}
            <button type="button" onClick={addVariant} className="text-sm text-primary-800 hover:text-primary-950 font-medium">+ Variant əlavə et</button>
          </div>
        )}

        {form.kind === 'set' && setsLoaded && form.setKnown && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">
              Setin tərkibi
              <span className="text-stone-400 font-normal ml-1">— set satılanda içindəkilər anbardan çıxılır və Analizdə “Cəmi”yə əlavə olunur</span>
            </label>
            <div className="space-y-2">
              {form.setItems.map((p, i) => {
                const part = menu.find(m => m.id === p.id);
                // A product with sizes needs one picked: its stock is kept per size.
                // Sizes already used by another row of the same product are left out.
                const sizes = (part?.variants ?? []).filter(v => v.id === p.variantId
                  || !form.setItems.some((x, j) => j !== i && x.id === p.id && x.variantId === v.id));
                return (
                  <div key={`${p.id}-${i}`} className="flex items-center gap-2">
                    <span className={`flex-1 min-w-0 text-sm break-words ${part ? 'text-stone-700' : 'text-red-600 font-medium'}`}>
                      {part?.name ?? `${GONE_PART} — silin`}
                      {part && <span className="text-xs text-stone-400 ml-1.5">{KIND_LABEL[itemKind(part)]}</span>}
                    </span>
                    {part?.variants?.length ? (
                      <select required
                        className={`w-28 border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white ${p.variantId ? 'border-stone-200' : 'border-amber-400'}`}
                        value={p.variantId} onChange={e => setForm(f => ({ ...f, setItems: f.setItems.map((x, j) => (j === i ? { ...x, variantId: e.target.value } : x)) }))}>
                        <option value="">Variant seçin</option>
                        {sizes.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </select>
                    ) : null}
                    <input type="number" min="1" step="1" required
                      className="w-20 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
                      value={p.qty} onChange={e => setForm(f => ({ ...f, setItems: f.setItems.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)) }))} />
                    <span className="text-xs text-stone-400 w-8 shrink-0">ədəd</span>
                    <button type="button" onClick={() => setForm(f => ({ ...f, setItems: f.setItems.filter((_, j) => j !== i) }))} className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
                  </div>
                );
              })}
              <SearchAdd
                options={setOptions.map(m => ({ id: m.id, name: m.name, tag: KIND_LABEL[itemKind(m)] }))}
                placeholder="Yemək və ya məhsul axtar…" none="Tapılmadı"
                onPick={id => setForm(f => ({ ...f, setItems: [...f.setItems, { id, qty: '1', variantId: '' }] }))} />
            </div>
          </div>
        )}

        {form.kind === 'meal' && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">
              Resept
              <span className="text-stone-400 font-normal ml-1">— {form.byWeight ? '1 kq' : '1 ədəd'} satılanda anbardan çıxılır. Boş saxlasanız, anbara təsir etmir</span>
            </label>
            {recipe.state === 'loading' && <p className="text-xs text-stone-400">Yüklənir…</p>}
            {recipe.state === 'failed' && (
              <p className="text-xs text-stone-500">
                Resept yüklənmədi — dəyişməyəcək.{' '}
                {editingId && <button type="button" onClick={() => { const saved = menu.find(m => m.id === editingId); loadRecipe(editingId, saved ? itemKind(saved) : form.kind); }} className="text-primary-800 font-medium hover:underline">Yenidən yüklə</button>}
              </p>
            )}
            {recipe.state === 'ready' && (
              <div className="space-y-2">
                {recipe.rows.map((r, i) => {
                  const it = recipe.items.find(x => x.id === r.stockItemId);
                  return (
                    <div key={r.stockItemId} className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 text-sm text-stone-700 break-words">{it?.name ?? 'Silinmiş inqrediyent'}</span>
                      <input type="number" min="0" step="any" required placeholder="miqdar"
                        className="w-20 border border-stone-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
                        value={r.qty} onChange={e => setRecipe(x => ({ ...x, rows: x.rows.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)) }))} />
                      <span className="text-xs text-stone-400 w-8 shrink-0">{it?.unit ?? ''}</span>
                      <button type="button" onClick={() => setRecipe(x => ({ ...x, rows: x.rows.filter((_, j) => j !== i) }))} className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
                    </div>
                  );
                })}
                {recipe.items.length === 0 ? (
                  <p className="text-xs text-stone-400">Əvvəlcə Anbar → Qalıqlar bölməsində inqrediyent yaradın.</p>
                ) : (
                  <SearchAdd
                    options={recipe.items.filter(it => !recipe.rows.some(r => r.stockItemId === it.id)).map(it => ({ id: it.id, name: it.name, tag: it.unit }))}
                    placeholder="İnqrediyent axtar…" none="Tapılmadı"
                    onPick={id => setRecipe(x => ({ ...x, rows: [...x.rows, { stockItemId: id, qty: '' }] }))} />
                )}
              </div>
            )}
          </div>
        )}

        {(!modifiersLoaded || !form.modifiersKnown) && editingId && (
          <p className="text-xs text-stone-500">Modifikatorlar yüklənmədi — bu məhsulun dəstləri dəyişməyəcək. Səhifəni yeniləyin.</p>
        )}
        {!isShop && modifiersLoaded && form.modifiersKnown && modifierGroups.length > 0 && (
          <div>
            <label className="text-xs font-medium text-stone-600 mb-1.5 block">
              Modifikatorlar
              <span className="text-stone-400 font-normal ml-1">— satarkən bu seçimlər təklif olunur</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {modifierGroups.map(g => {
                const on = form.modifierGroupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setForm(f => ({
                      ...f,
                      modifierGroupIds: on ? f.modifierGroupIds.filter(id => id !== g.id) : [...f.modifierGroupIds, g.id],
                    }))}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${on ? 'border-primary-700 bg-primary-50 text-primary-800' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'}`}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button type="submit" disabled={saving} className="flex items-center gap-2 bg-primary-800 hover:bg-primary-900 disabled:opacity-60 text-white text-sm font-medium px-5 py-2 rounded-lg shadow-sm transition-colors">
            {saving && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
            {saving ? 'Saxlanır…' : editingId ? 'Yadda saxla' : 'Əlavə et'}
          </button>
          <button type="button" onClick={cancelForm} disabled={saving} className="text-sm text-stone-500 hover:text-stone-600 px-4 py-2 rounded-lg hover:bg-stone-100 transition-colors disabled:opacity-40">Ləğv et</button>
        </div>
      </form>
    );
  }

  // ── stats computations ────────────────────────────────────────────────────
  // While a new range is loading, show empty charts — old orders plotted on the new axis would be misleading.
  // The sums come from the database (lib/stats-report); the screen only lays them out.
  const report = dataLoading || statsFailed ? EMPTY_STATS_REPORT : statsReport;
  // A shop's returns in the same days; every sum below takes them off (lib/statistics).
  const backs = dataLoading || statsFailed ? [] : statsReturns ?? [];
  const activeOrders = orders.filter(isOrderOpen);
  const orderQuery = orderSearch.trim().toLowerCase();
  const menuQuery = azNormalize(menuSearch.trim());
  const menuMatchCount = menuQuery
    ? menu.filter(m => categories.some(c => c.name === m.category) && azNormalize(m.name).includes(menuQuery)).length
    : 0;
  const todayStr = businessToday(bizSettings);
  const weekStart = addDays(todayStr, -((dayOfWeek(todayStr) + 6) % 7));
  // A picked date range replaces the loaded page entirely — it was fetched for
  // exactly those days, so the presets don't apply on top of it.
  const ordersDateFiltered = rangeOrders
    ? rangeOrders
    : ordersPreset === 'bugün'
    ? orders.filter(o => businessDay(o.createdAt, bizSettings) === todayStr)
    : ordersPreset === 'bu həftə'
    ? orders.filter(o => businessDay(o.createdAt, bizSettings) >= weekStart)
    : orders;
  // The audit filter sits between the period and the search box, so it narrows
  // whichever period is in charge — preset or fetched range — and the Excel export
  // (which takes visibleOrders) carries it for free.
  const ordersSuspicious = ordersDateFiltered.filter(isSuspiciousOrder);
  const ordersAudited = onlySuspicious ? ordersSuspicious : ordersDateFiltered;
  // Place and courier sit after the audit filter and before the search box, so
  // they narrow whichever period is in charge and the Excel export — which takes
  // visibleOrders — carries them for free.
  const placeCfg = { tables, tablesOn: tablesOn && !isShop, deliveryOn, halls, shop: isShop };
  // Deactivated riders included: their old deliveries are still in the history,
  // and a name missing from the list would make them unfindable.
  const courierOptions = Object.entries(courierNames)
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'az'));
  const ordersPlaced = ordersAudited.filter(o =>
    (!placeFilter || orderPlaceKind(o, placeCfg) === placeFilter) &&
    // A link order with nobody sent yet has no courier id, so filtering by a
    // named rider correctly leaves it out — it is not theirs until it is.
    (!courierFilter || o.courierId === courierFilter) &&
    // A courier's money is booked on courierCash/courierCard, not the till
    // fields, so both roads count. A split payment belongs to both filters.
    (!payFilter || (payFilter === 'cash'
      ? (o.cashAmount ?? 0) > 0 || (o.courierCash ?? 0) > 0
      : (o.cardAmount ?? 0) > 0 || (o.courierCard ?? 0) > 0)));
  const visibleOrders = orderQuery
    ? ordersPlaced.filter(o => orderSearchText(o).includes(orderQuery) || (o.sellerName ?? '').toLowerCase().includes(orderQuery))
    : ordersPlaced;
  // Only the chosen road's money — a split order adds just its cash part to Nağd.
  const payFilterTotal = payFilter
    ? Math.round(visibleOrders.reduce((s, o) => s + (payFilter === 'cash'
        ? (o.cashAmount ?? 0) + (o.courierCash ?? 0)
        : (o.cardAmount ?? 0) + (o.courierCard ?? 0)), 0) * 100) / 100
    : 0;
  // Qaytarmalar in place of the sales (a shop only): same days, cash/card and search.
  const returnsShown = isShop && onlyReturns;
  const returnsLoaded = returnList && returnList.key === returnsKey ? returnList : null;
  const visibleReturns = returnsLoaded?.data
    ? filterReturnList(returnsLoaded.data, returnsLoaded.labels, { pay: payFilter, query: orderSearch })
    : [];
  const visibleReturnsSum = returnTotals(visibleReturns).total;

  const menuCostMap = costMap(menu);

  const isValidRange = !!(customFrom && customTo && customFrom <= customTo);
  const [rangeFrom, rangeTo] = isValidRange ? [customFrom, customTo] : presetRange('bugün', businessToday(bizSettings));

  // Orders are grouped by the company's business day ('YYYY-MM-DD'), not the
  // device's calendar day — night-shift sales stay on the day the shift started
  const chartData: { label: string; fullLabel: string; rev: number }[] = (() => {
    const dayFull = (d: Date) => `${d.getDate()} ${AZ_MON_LONG[d.getMonth()]} ${d.getFullYear()}`;
    const weekFull = (wS: Date, wE: Date) => {
      const eDay = new Date(wE); eDay.setDate(eDay.getDate() - 1);
      return `${wS.getDate()} ${AZ_MON_SHORT[wS.getMonth()]} – ${eDay.getDate()} ${AZ_MON_SHORT[eDay.getMonth()]}`;
    };
    const monthFull = (m: Date) => `${AZ_MON_LONG[m.getMonth()]} ${m.getFullYear()}`;

    const dayCount = dayDiff(rangeTo, rangeFrom) + 1;
    if (dayCount === 1) {
      const byHour = reportByHour(report, bizSettings.timezone);
      return byHour.map((rev, h) => ({
        label: `${String(h).padStart(2, '0')}:00`,
        fullLabel: `${dayFull(dayToDate(rangeFrom))}, ${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00`,
        rev,
      }));
    }
    if (dayCount <= 60) {
      return Array.from({ length: dayCount }, (_, i) => {
        const ds = addDays(rangeFrom, i);
        const d = dayToDate(ds);
        return {
          label: i === 0 || d.getDate() === 1 ? `${d.getDate()} ${AZ_MON_SHORT[d.getMonth()]}` : String(d.getDate()),
          fullLabel: dayFull(d),
          rev: reportRevenueInDays(report, bizSettings, ds, ds, backs),
        };
      });
    }
    if (dayCount <= 200) {
      const weekCount = Math.ceil(dayCount / 7);
      return Array.from({ length: weekCount }, (_, i) => {
        const wS = addDays(rangeFrom, i * 7);
        const wE = addDays(rangeFrom, i * 7 + 7);
        return {
          label: `${dayToDate(wS).getDate()} ${AZ_MON_SHORT[dayToDate(wS).getMonth()]}`,
          fullLabel: weekFull(dayToDate(wS), dayToDate(wE)),
          rev: reportRevenueInDays(report, bizSettings, wS, addDays(wE, -1), backs),
        };
      });
    }
    const monthSet: { year: number; month: number }[] = [];
    const fromD = dayToDate(rangeFrom), toD = dayToDate(rangeTo);
    for (let d = new Date(fromD.getFullYear(), fromD.getMonth(), 1); d <= toD; d.setMonth(d.getMonth() + 1)) {
      monthSet.push({ year: d.getFullYear(), month: d.getMonth() });
    }
    const pad2 = (n: number) => String(n).padStart(2, '0');
    return monthSet.map(({ year, month }) => {
      const mS = `${year}-${pad2(month + 1)}-01`;
      const mE = month === 11 ? `${year + 1}-01-01` : `${year}-${pad2(month + 2)}-01`;
      return {
        label: AZ_MON_SHORT[month],
        fullLabel: monthFull(new Date(year, month, 1)),
        rev: reportRevenueInDays(report, bizSettings, mS, addDays(mE, -1), backs),
      };
    });
  })();

  // The paid sales the returns name, in the range: a return comes off their
  // seller and their kind of sale.
  const soldBack = ordersInDays(returnSales.filter(o => o.status === 'ödənilib'), bizSettings, rangeFrom, rangeTo);
  const grossStats = reportSummary(report, menuCostMap);
  const chartAvg = grossStats.avg;
  // After a shop's returns (lib/returns): what really stayed sold.
  const {
    revenue: chartRevenue, cost: chartCost, profit: chartProfit, marginPct: chartMarginPct, back: chartReturned,
  } = netOfReturns(grossStats, backs, id => menuCostMap[id] ?? 0);

  // Counted like Tarixçə (lib/history-shifts): only the range's own sales. A
  // delivery the rider paid back inside the range is Nağd or Kart, otherwise
  // Kuryer borcu; a rider settling today for last week's order is not today's
  // sale. Test Restoran, 2026-10-06: Kassa kept a paid-back delivery under
  // Kuryer while Tarixçə had it in Nağd. Orders saved before payment tracking
  // (no amounts) count in no bar, so the bars still add up to 100%.
  const payTotals = reportPay(report,
    courierCollected.paidOrderIds ? new Set(courierCollected.paidOrderIds) : undefined);
  const { nagd: cashRev, kart: cardRev, kuryer: courierRev } = payAfterReturns(payTotals, backs);
  const totalPayRev = Math.max(0, cashRev) + Math.max(0, cardRev) + courierRev;
  const sellerStats = reportSellers(report, backs, soldBack);

  const repCategories = reportCategories(report, menu, menuCostMap, backs);
  const maxRepCatProfit = Math.max(...repCategories.map(c => Math.abs(c.profit)), 0.01);

  // Counted by lib/item-sales, the same function Tarixçə's Məhsullar list uses.
  // A unit's cost is fixed per item and per size, so cost is qty × unit cost.
  const soldItems = itemSalesAfterReturns(reportItemSales(report), backs, menu).items;
  const itemMap: Record<string, { name: string; cat: string; qty: number; rev: number; cost: number; kg: boolean }> =
    Object.fromEntries(soldItems.map(s => [s.id, { name: s.name, cat: s.category, qty: roundQty(s.qty), rev: s.rev, cost: (menuCostMap[s.id] ?? 0) * s.qty, kg: weighedItem(menu, s.id) }]));
  // More came back than was sold: in Analiz (it adds up), not a top seller.
  const topItemsSorted = Object.values(itemMap).filter(s => s.qty > 0).sort((a, b) => {
    if (topSort === 'profit') return (b.rev - b.cost) - (a.rev - a.cost);
    if (topSort === 'qty') return b.qty - a.qty;
    if (topSort === 'margin') return (b.cost > 0 ? (b.rev - b.cost) / b.rev : -1) - (a.cost > 0 ? (a.rev - a.cost) / a.rev : -1);
    return b.rev - a.rev;
  }).slice(0, 8);
  const topItems = topItemsSorted;
  const topMetricVal = (item: typeof topItems[0]) => {
    if (topSort === 'profit') return item.rev - item.cost;
    if (topSort === 'qty') return item.qty;
    if (topSort === 'margin') return item.cost > 0 ? (item.rev - item.cost) / item.rev : 0;
    return item.rev;
  };
  const maxItemMetric = Math.max(...topItems.map(topMetricVal), 0.01);

  // Analiz: one row per product, unlike topItems this keeps the whole menu — including
  // items that sold nothing, which never appear in itemMap (it's built from order snapshots)
  // and are therefore invisible everywhere else in the app.
  // Sizes: itemMap lumps every variant into one product, so the same sales are also
  // tallied per variant here. A variant's own costPrice beats the item's averaged one.
  // '' = a line with no variantId (orders written before the item had sizes).
  const sizeMap: Record<string, Record<string, { qty: number; rev: number; cost: number }>> =
    Object.fromEntries(soldItems.map(s => [s.id, Object.fromEntries(Object.entries(s.sizes).map(([vid, z]) =>
      [vid, { ...z, cost: ((vid ? menuCostMap[vid] : undefined) ?? menuCostMap[s.id] ?? 0) * z.qty }]))]));
  const analizRow = (name: string, category: string, s: { qty: number; rev: number; cost: number } | undefined,
    hidden: boolean, noCost: boolean, orphan: boolean, inSets = 0): AnalizRow => {
    const rev = s?.rev ?? 0;
    const cost = s?.cost ?? 0;
    return {
      name, category,
      qty: s?.qty ?? 0,
      inSets,
      rev, cost,
      profit: rev - cost,
      margin: rev > 0 ? (rev - cost) / rev : null,
      share: chartRevenue > 0 ? rev / chartRevenue : 0,
      hidden, noCost, orphan,
    };
  };
  const soldAlone = Object.fromEntries(Object.entries(itemMap).map(([id, s]) => [id, s.qty]));
  const inSets = soldInSets(menu, soldAlone);
  const inSetSizes = soldInSetSizes(menu, soldAlone);
  // Every size the menu lists (sold or not), plus any sold under a variant since deleted
  // or with no variant at all — those are still real revenue.
  // A set part with a size counts under that size too; one with no size only in
  // the product's own total.
  const sizeRows = (itemId: string, itemName: string, category: string, variants: MenuItemVariant[], hidden: boolean) => {
    const sold = sizeMap[itemId] ?? {};
    const setSizes = inSetSizes[itemId] ?? {};
    const itemNoCost = menuCostMap[itemId] === undefined;
    const rows = variants.map(v =>
      analizRow(`${itemName} · ${v.name}`, category, sold[v.id], hidden, menuCostMap[v.id] === undefined && itemNoCost, false, setSizes[v.id] ?? 0));
    Object.entries(sold).forEach(([vid, s]) => {
      if (variants.some(v => v.id === vid)) return;
      rows.push(analizRow(`${itemName} · ${vid ? 'silinmiş ölçü' : 'ölçüsüz'}`, category, s, false,
        (vid ? menuCostMap[vid] : undefined) === undefined && itemNoCost, !!vid));
    });
    return rows;
  };

  const analizRows: AnalizRow[] = [];
  const pushAnaliz = (id: string, name: string, category: string, variants: MenuItemVariant[], hidden: boolean, orphan: boolean) => {
    const s = itemMap[id];
    const sizes = sizeRows(id, name, category, variants, hidden);
    // No costPrice on the item (nor on any variant) → menuCostMap has no key for it and
    // every stats consumer falls back to `?? 0`, so it silently reports 100% margin.
    // With sizes, the total is incomplete as soon as one size that sold has no cost.
    const noCost = sizes.length > 1 || variants.length > 0
      ? (s ? sizes.some(z => z.noCost && z.qty > 0) : sizes.every(z => z.noCost))
      : menuCostMap[id] === undefined;
    const row = analizRow(name, category, s, hidden, noCost, orphan, inSets[id] ?? 0);
    if (variants.length > 0 || sizes.length > 1) row.sizes = sizes;
    // Weighed (lib/weight): the row and its sizes count kq.
    if (itemMap[id]?.kg ?? weighedItem(menu, id)) { row.kg = true; sizes.forEach(z => { z.kg = true; }); }
    analizRows.push(row);
  };
  menu.forEach(m => pushAnaliz(m.id, m.name, m.category || 'Digər', m.variants ?? [], !m.available, false));
  // Sold in this range but no longer on the menu — still real revenue, so don't drop it.
  Object.entries(itemMap).forEach(([id, s]) => {
    if (menu.some(m => m.id === id)) return;
    pushAnaliz(id, s.name, s.cat, [], false, true);
  });

  const hourlyData = reportByHour(report, bizSettings.timezone, backs).map((rev, h) => ({ label: String(h), rev }));
  const maxHourly = Math.max(...hourlyData.map(h => h.rev), 0.01);

  const WEEKDAYS = ['Be', 'Ça', 'Çə', 'Ca', 'Cü', 'Şə', 'Ba'];
  const byWeekday = reportByWeekday(report, bizSettings, backs);
  const weeklyData = WEEKDAYS.map((label, i) => ({ label, rev: byWeekday[i] }));
  const maxWeekly = Math.max(...weeklyData.map(w => w.rev), 0.01);

  // ── sidebar ────────────────────────────────────────────────────────────────
  function SidebarContent({ onNavigate, forceExpanded }: { onNavigate?: () => void; forceExpanded?: boolean }) {
    const isCollapsed = forceExpanded ? false : collapsed;
    return (
      <div className="flex flex-col h-full bg-white min-h-[calc(100vh-4rem)]">
        {/* Logo row */}
        <div className={`flex items-center h-16 border-b border-stone-100/50 ${isCollapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          {!collapsed && (
            <div className="flex items-center gap-2">
              {logoUrl ? (
                <img src={logoUrl} alt="" className="w-7 h-7 rounded-lg object-cover border border-stone-100" />
              ) : logoUrl === undefined ? (
                <div className="w-7 h-7 rounded-lg bg-stone-100" />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-primary-800 flex items-center justify-center">
                  <Coffee className="w-4 h-4 text-white" />
                </div>
              )}
              <span className="font-semibold text-stone-800 text-sm truncate max-w-[140px]">{companyName}</span>
            </div>
          )}
          <button
            onClick={() => setCollapsed(c => !c)}
            className="hidden md:flex w-8 h-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-700 transition-colors"
          >
            {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* Nav */}
        <nav className={`flex flex-col gap-1 p-3 flex-1 ${isCollapsed ? 'items-center' : ''}`}>
          {NAV_ITEMS.map(raw => {
            // A shop's names (lib/shop-mode): Satışlar, Məhsullar, Onlayn.
            const n = isShop ? { ...raw, label: SHOP_ADMIN[raw.id]?.label ?? raw.label, icon: raw.id === 'tables' ? Globe : raw.icon } : raw;
            const Icon = n.icon;
            const isActive = tab === n.id;
            const badge = n.id === 'orders' && activeOrders.length > 0 ? activeOrders.length
              : n.id === 'anbar' && lowCount > 0 ? lowCount : null;

            if (isCollapsed) {
              return (
                <button
                  key={n.id}
                  title={n.label}
                  onClick={() => { navigate(n.id); onNavigate?.(); if (n.id === 'orders') refresh(); }}
                  className={`relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors ${
                    isActive
                      ? 'bg-primary-100 text-primary-800 before:absolute before:left-[-9px] before:top-1/2 before:-translate-y-1/2 before:w-[3px] before:h-4 before:rounded-r-full before:bg-primary-800'
                      : 'text-stone-500 hover:bg-stone-100 hover:text-stone-700'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {badge && <span className={`absolute -top-1 -right-1 w-4 h-4 ${n.id === 'anbar' ? 'bg-red-600' : 'bg-primary-800'} text-white text-[9px] rounded-full flex items-center justify-center font-semibold`}>{badge}</span>}
                </button>
              );
            }

            return (
              <button
                key={n.id}
                onClick={() => { navigate(n.id); onNavigate?.(); if (n.id === 'orders') refresh(); }}
                className={`flex items-center gap-3 h-10 px-3 rounded-lg text-[15px] font-semibold transition-colors w-full ${
                  isActive
                    ? 'bg-primary-800 text-white shadow-sm'
                    : 'text-stone-600 hover:bg-primary-50 hover:text-primary-900'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="flex-1 text-left truncate">{n.label}</span>
                {badge && (
                  <span className={`text-xs rounded-full px-1.5 py-0.5 font-semibold ${n.id === 'anbar' ? 'bg-red-600 text-white' : isActive ? 'bg-white/20 text-white' : 'bg-primary-800 text-white'}`}>
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* User + logout */}
        {!isCollapsed && (
          <div className="px-4 py-4 border-t border-stone-100/50">
            <button
              onClick={openProfile}
              className="flex items-center gap-2 mb-3 w-full hover:opacity-80 transition-opacity text-left"
            >
              <div className="w-7 h-7 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-semibold shrink-0">
                {adminName[0]?.toUpperCase()}
              </div>
              <span className="text-sm font-medium text-stone-700 truncate">{adminName}</span>
              {!online && <span className="ml-auto text-[10px] bg-primary-100 text-primary-700 px-1.5 py-0.5 rounded-full">Oflayn</span>}
            </button>
            <button
              onClick={() => { logout(); router.push('/login'); }}
              className="flex items-center gap-2 text-sm text-stone-600 hover:text-red-500 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Çıxış
            </button>
          </div>
        )}
        {isCollapsed && (
          <div className="py-4 flex flex-col items-center gap-2 border-t border-stone-100/50">
            <button
              onClick={openProfile}
              title="Profil"
              className="w-7 h-7 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-semibold hover:opacity-80 transition-opacity"
            >
              {adminName[0]?.toUpperCase()}
            </button>
            <button onClick={() => { logout(); router.push('/login'); }} title="Çıxış" className="text-stone-500 hover:text-red-500 transition-colors">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── Locked: back from the till, password required ──────────────────────────
  // Returned before the panel so nothing behind it is ever painted. Every hook
  // above still runs, so the panel is already loaded the moment it unlocks.
  if (locked) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlock}
          className="w-full max-w-sm bg-white rounded-xl shadow-sm border border-stone-100 p-6 space-y-4"
        >
          <div className="flex flex-col items-center text-center gap-2">
            <div className="w-12 h-12 rounded-xl bg-primary-100 flex items-center justify-center">
              <Lock className="w-5 h-5 text-primary-800" />
            </div>
            <h1 className="text-base font-semibold text-stone-800">Admin paneli bağlıdır</h1>
            <p className="text-sm text-stone-500">Davam etmək üçün admin şifrəsini daxil edin</p>
          </div>

          <div className="relative">
            <input
              type={unlockShow ? 'text' : 'password'}
              value={unlockPw}
              onChange={e => { setUnlockPw(e.target.value); setUnlockErr(''); }}
              placeholder="Şifrə"
              autoFocus
              className="w-full border border-stone-200 rounded-lg px-3 py-2.5 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <button
              type="button"
              onClick={() => setUnlockShow(v => !v)}
              title={unlockShow ? 'Gizlət' : 'Göstər'}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors"
            >
              {unlockShow ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {unlockErr && <p className="text-sm text-red-500 text-center">{unlockErr}</p>}

          <button
            type="submit"
            disabled={unlockBusy || !unlockPw}
            className="w-full py-2.5 rounded-lg bg-primary-800 hover:bg-primary-900 disabled:opacity-50 text-white text-sm font-medium transition-colors"
          >
            {unlockBusy ? 'Yoxlanılır…' : 'Aç'}
          </button>

          <div className="flex items-center justify-between pt-1">
            {companySlug && sellerToken ? (
              <button
                type="button"
                onClick={() => router.push(`/s/${companySlug}/${sellerToken}`)}
                className="text-xs text-stone-500 hover:text-stone-700 transition-colors"
              >
                Satıcı terminalına qayıt
              </button>
            ) : <span />}
            {/* A forgotten password must not trap the machine on this screen. */}
            <button
              type="button"
              onClick={() => { logout(); router.replace('/login'); }}
              className="text-xs text-stone-500 hover:text-red-500 transition-colors"
            >
              Çıxış
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Logo and colour (Brendinq): its own Tənzimləmələr tab, for a restaurant
  // and a shop alike.
  const brandingBlock = (
    <>
              {/* ── Brendinq ── */}
              <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider px-1">Brendinq</p>

              <div className="bg-white rounded-lg border border-stone-200 p-4 space-y-4">
                {/* Logo */}
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-lg border border-stone-200 bg-stone-50 flex items-center justify-center overflow-hidden shrink-0">
                    {logoUrl
                      ? <img src={logoUrl} alt="" className="w-full h-full object-cover" />
                      : <ImageIcon className="w-6 h-6 text-stone-300" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-stone-800">Loqo</p>
                    <p className="text-xs text-stone-500">Satıcı, QR menyu və admin panelində görünür</p>
                  </div>
                  <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoFile} />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => logoInputRef.current?.click()}
                      disabled={logoBusy}
                      className="px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600 hover:bg-stone-50 transition-colors disabled:opacity-60"
                    >
                      {logoBusy ? 'Yüklənir…' : logoUrl ? 'Dəyiş' : 'Yüklə'}
                    </button>
                    {logoUrl && (
                      <button
                        onClick={removeLogo}
                        disabled={logoBusy}
                        className="px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-semibold text-red-500 hover:bg-red-50 transition-colors disabled:opacity-60"
                      >
                        Sil
                      </button>
                    )}
                  </div>
                </div>

                {/* Accent color */}
                <div className="border-t border-stone-100 pt-4">
                  <p className="text-sm font-semibold text-stone-800">Rəng</p>
                  <p className="text-xs text-stone-500 mb-3">Tətbiqin əsas rəngi</p>
                  <div className="flex flex-wrap gap-2.5">
                    {BRAND_PRESETS.map(p => (
                      <button
                        key={p.key}
                        onClick={() => pickBrandColor(p.key)}
                        title={p.label}
                        className={`w-9 h-9 rounded-full transition-transform hover:scale-105 ring-offset-2 ${brandColor === p.key ? 'ring-2 ring-stone-400' : 'ring-1 ring-stone-200'}`}
                        style={{ backgroundColor: p.swatch }}
                      >
                        {brandColor === p.key && <Check className="w-4 h-4 text-white mx-auto" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

    </>
  );

  const meta = isShop && SHOP_ADMIN[tab] ? { ...PAGE_META[tab], ...SHOP_ADMIN[tab] } : PAGE_META[tab];

  return (
    <div
      className="min-h-screen bg-white"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >

      {/* ── Top header ── */}
      <header className="sticky top-0 z-50 h-16 border-b border-stone-100/60 bg-white/80 backdrop-blur-sm flex items-center gap-2 sm:gap-3 px-3 sm:px-4">
        {/* Mobile menu */}
        <button
          className="md:hidden w-9 h-9 flex items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100"
          onClick={() => setMobileOpen(true)}
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* On a phone the name is what gives way: it shrinks (with "…") so the
            buttons on the right always fit. A fixed width here made the bar
            wider than a 375px screen and slid the whole page sideways. */}
        <div className="flex items-center gap-2 md:hidden min-w-7 flex-1">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="w-7 h-7 shrink-0 rounded-lg object-cover border border-stone-100" />
          ) : logoUrl === undefined ? (
            <div className="w-7 h-7 shrink-0 rounded-lg bg-stone-100" />
          ) : (
            <div className="w-7 h-7 shrink-0 rounded-lg bg-primary-800 flex items-center justify-center">
              <Coffee className="w-4 h-4 text-white" />
            </div>
          )}
          <span className="min-w-0 font-semibold text-stone-800 text-sm truncate">{companyName}</span>
        </div>

        {/* Desktop only: on a phone the name block above takes the free space. */}
        <div className="hidden md:block flex-1" />

        <VenueSwitcher currentId={myCompanyId} onError={msg => setDialog({ title: 'Məkan açılmadı', message: msg })} />

        {companySlug && sellerToken && (
          <a
            href={`/s/${companySlug}/${sellerToken}`}
            target="_blank"
            rel="noopener noreferrer"
            // Inside the desktop shell a new window is handed to the real browser
            // (electron/main.ts denies target="_blank"), which puts the till screen
            // in Chrome — outside the app, where the USB printer is already claimed
            // by this window and kitchen tickets have nothing to carry them. Keep it
            // in the window it was opened from; a browser tab still gets a new tab.
            onClick={e => {
              if (!isDesktop()) return;
              e.preventDefault();
              // Same window, so the way back is the same window too — lock it
              // behind the owner's password before handing the screen over, and
              // remember the till so tomorrow's launch reopens it instead of
              // meeting the staff with that same password box.
              lockAdmin();
              rememberTill(`/s/${companySlug}/${sellerToken}`);
              router.push(`/s/${companySlug}/${sellerToken}`);
            }}
            title="Satıcı terminalını aç"
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-stone-50 border border-stone-100 rounded-lg hover:border-primary-300 hover:bg-primary-50 transition-colors sm:mr-2"
          >
            <Tablet className="w-4 h-4 text-primary-700" />
            <span className="hidden sm:inline text-xs font-semibold text-primary-800">Satıcı terminalı</span>
          </a>
        )}

        <InstallPWA />

        <button
          onClick={openProfile}
          className="flex items-center gap-2 px-1.5 sm:px-3 py-1.5 bg-stone-50 border border-stone-100 rounded-lg hover:border-primary-300 hover:bg-primary-50 transition-colors"
        >
          <div className="w-7 h-7 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-semibold">
            {adminName[0]?.toUpperCase()}
          </div>
          <div className="hidden sm:flex flex-col leading-tight">
            <span className="text-sm font-semibold text-stone-800">{adminName}</span>
            {companyName && (
              <span className="text-xs font-medium text-stone-600">{companyName}</span>
            )}
          </div>
        </button>

        <button
          onClick={() => { logout(); router.push('/login'); }}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-stone-500 hover:text-red-500 hover:bg-red-50 transition-colors"
          title="Çıxış"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </header>

      {(pullDistance > 0 || pullRefreshing) && (
        <div
          className="flex items-center justify-center gap-2 text-sm text-stone-500 overflow-hidden"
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
        // Words and days from lib/subscription, the same as the till's banner.
        const banner = subscriptionBanner(expiresAt, bizSettings);
        if (!banner) return null;
        const expired = banner.expired;
        return (
          <div className={`relative flex items-center justify-between gap-4 px-5 py-3 ${expired ? 'bg-red-600' : 'bg-primary-500'}`}>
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
              className={`shrink-0 text-xs font-semibold px-4 py-1.5 rounded-lg transition-colors ${expired ? 'bg-white text-red-600 hover:bg-red-50' : 'bg-white text-primary-600 hover:bg-primary-50'}`}
            >
              Ödəniş et
            </a>
          </div>
        );
      })()}

      {/* ── Mobile sidebar overlay ── */}
      {mobileOpen && (
        <>
          <div className="fixed inset-0 bg-black/30 z-[60] md:hidden" onClick={() => setMobileOpen(false)} />
          <div className="fixed inset-y-0 left-0 z-[70] w-64 md:hidden shadow-xl overflow-y-auto overscroll-contain bg-white">
            <div className="absolute top-3 right-3 z-10">
              <button onClick={() => setMobileOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100 text-stone-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <SidebarContent onNavigate={() => setMobileOpen(false)} forceExpanded />
          </div>
        </>
      )}

      <div className="flex min-h-[calc(100vh-4rem)] bg-white">

        {/* ── Desktop sidebar ── */}
        <aside className={`hidden md:block flex-shrink-0 sticky top-16 self-start h-[calc(100vh-4rem)] overflow-y-auto transition-all duration-200 border-r border-stone-100/60 ${collapsed ? 'w-14' : 'w-56'}`}>
          <SidebarContent />
        </aside>

        {/* ── Main ── */}
        <main className="flex-1 min-w-0 bg-white rounded-tl-2xl border-l border-t border-stone-200 p-4 md:p-6 lg:p-8 overflow-y-auto">
          <div className="mb-6">
            <h1 className="text-lg font-semibold text-stone-900">{meta.title}</h1>
            <p className="text-sm font-medium text-stone-600 mt-0.5">{meta.subtitle}</p>
          </div>

          {/* ── STATS ─────────────────────────────────────────────────── */}
          {tab === 'stats' && !statsLoaded && (
            <div className="flex flex-col items-center justify-center gap-3 py-24 max-w-5xl">
              <span className="w-8 h-8 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />
              <p className="text-sm text-stone-500">Yüklənir...</p>
            </div>
          )}
          {tab === 'stats' && statsLoaded && (
            <div className={`relative space-y-5 max-w-5xl transition-opacity duration-300 ${dataLoading || statsFailed ? 'opacity-60' : ''}`}>
              {statsFailed && !dataLoading && (
                <div className="absolute inset-x-0 top-32 z-10 flex justify-center">
                  <div className="flex flex-col items-center gap-2 bg-white/95 rounded-lg px-8 py-5 shadow-lg border border-red-100">
                    <p className="text-sm text-red-600">Statistika yüklənmədi</p>
                    <button onClick={() => setStatsRefreshKey(k => k + 1)} className="text-sm font-medium text-primary-800 underline">Yenidən cəhd et</button>
                  </div>
                </div>
              )}
              {dataLoading && (
                <div className="absolute inset-x-0 top-32 z-10 flex justify-center pointer-events-none">
                  <div className="flex flex-col items-center gap-2 bg-white/95 rounded-lg px-8 py-5 shadow-lg border border-stone-100">
                    <span className="w-7 h-7 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />
                    <p className="text-sm text-stone-600">Yüklənir...</p>
                  </div>
                </div>
              )}

              {/* Sub-view switch + the date range, which drives both Ümumi and Analiz */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Segmented
                  options={[{ value: 'ümumi', label: 'Ümumi' }, { value: 'analiz', label: 'Analiz' }]}
                  value={statsSub}
                  onChange={setStatsSub}
                />
                <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                  {(() => {
                    const presets = ([['bugün', 'Bu gün'], ['7g', '7 gün'], ['30g', '30 gün'], ['ay', 'Bu ay'], ['6ay', '6 ay'], ['1il', '1 il']] as [ChartPreset, string][]);
                    const today = businessToday(bizSettings);
                    const picked = presets.find(([p]) => { const [f, t] = presetRange(p, today); return customFrom === f && customTo === t; })?.[0] ?? null;
                    return (
                      <Segmented
                        options={presets.map(([p, l]) => ({ value: p, label: l }))}
                        value={picked}
                        onChange={p => { const [f, t] = presetRange(p, today); setCustomFrom(f); setCustomTo(t); }}
                      />
                    );
                  })()}
                  <DateRange from={customFrom} to={customTo} onFrom={setCustomFrom} onTo={setCustomTo} />
                </div>
              </div>

              {statsSub === 'analiz' && (
                <AnalizPanel rows={analizRows} from={rangeFrom} to={rangeTo} />
              )}

              {statsSub === 'ümumi' && (<>
              {/* Main chart card */}
              <div className="bg-white rounded-lg border border-stone-200 card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-3">
                  <h3 className="font-semibold text-stone-800 flex items-center gap-2">
                    Satış
                    {dataLoading && <span className="w-3.5 h-3.5 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />}
                  </h3>
                </div>
                <div className="px-4 pb-2">
                  <LineChartSvg data={chartData} />
                </div>
                {/* KPI strip */}
                <div className="flex flex-wrap border-t border-stone-100">
                  {[
                    { label: 'Satış',       value: `${chartRevenue.toFixed(2)} ₼`,  icon: Wallet,    color: 'text-stone-800' },
                    { label: 'Maya dəyəri', value: `${chartCost.toFixed(2)} ₼`,     icon: Package,   color: 'text-stone-800' },
                    { label: 'Mənfəət',     value: `${chartProfit.toFixed(2)} ₼`,   icon: TrendingUp,color: chartProfit >= 0 ? 'text-green-600' : 'text-red-500' },
                    { label: 'Mənfəət %',   value: `${chartMarginPct.toFixed(1)}%`, icon: Percent,   color: chartMarginPct >= 0 ? 'text-green-600' : 'text-red-500' },
                    { label: 'Orta çek',    value: `${chartAvg.toFixed(2)} ₼`,      icon: Receipt,   color: 'text-stone-800' },
                    ...(isShop ? [{ label: 'Qaytarma', value: statsReturns === null ? '— (internet)' : `${chartReturned > 0 ? '−' : ''}${chartReturned.toFixed(2)} ₼`, icon: RefreshCw, color: 'text-red-600' }] : []),
                    { label: 'Xərc', value: !statsExpense ? '…' : statsExpense.sum === null ? '— (internet)' : `${statsExpense.sum.toFixed(2)} ₼`, icon: TrendingDown, color: 'text-red-600' },
                    { label: 'Sifarişlər',  value: String(report.orders),         icon: Coffee,    color: 'text-stone-800' },
                  ].map((kpi, i, arr) => {
                    const Icon = kpi.icon;
                    return (
                      <div key={kpi.label} className={`flex-1 min-w-[100px] px-4 py-3 ${i < arr.length - 1 ? 'border-r border-stone-100' : ''}`}>
                        <div className="flex items-center gap-1.5 mb-1">
                          <Icon className="w-3.5 h-3.5 text-stone-500" />
                          <p className="text-xs font-semibold text-stone-600 whitespace-nowrap">{kpi.label}</p>
                        </div>
                        <p className={`font-semibold text-base whitespace-nowrap ${kpi.color}`}>{kpi.value}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Payment + Category */}
              <div className="grid md:grid-cols-2 gap-5">
                <div className="bg-white rounded-lg border border-stone-200 card p-5">
                  <h3 className="font-semibold text-stone-800 text-sm mb-4">Ödəniş üsulları</h3>
                  {totalPayRev === 0 ? (
                    <p className="text-sm text-stone-400 text-center py-4">Məlumat yoxdur</p>
                  ) : (
                    <div className="space-y-3">
                      {/* The courier bar only appears once there is courier debt in the
                          range — a venue without couriers should not read a permanent 0%. */}
                      {[{ label: 'Nağd', rev: cashRev }, { label: 'Kart', rev: cardRev },
                        ...(courierRev > 0 ? [{ label: 'Kuryer borcu', rev: courierRev }] : [])].map(pm => {
                        const pct = totalPayRev > 0 ? Math.max(0, (pm.rev / totalPayRev) * 100) : 0;
                        return (
                          <div key={pm.label}>
                            <div className="flex justify-between items-center mb-1.5">
                              <span className="text-sm text-stone-600">{pm.label}</span>
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-stone-500">{pct.toFixed(0)}%</span>
                                <span className="font-semibold text-stone-800 text-sm">{pm.rev.toFixed(2)} ₼</span>
                              </div>
                            </div>
                            <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                              <div className="h-full bg-primary-700 rounded-full transition-all" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="bg-white rounded-lg border border-stone-200 card p-5">
                  <h3 className="font-semibold text-stone-800 text-sm mb-4">Kateqoriya mənfəəti</h3>
                  {repCategories.length === 0 ? (
                    <p className="text-sm text-stone-400 text-center py-4">Məlumat yoxdur</p>
                  ) : (
                    <div className="space-y-3">
                      {repCategories.slice(0, 5).map(({ cat, rev, profit }) => {
                        const margin = rev > 0 ? Math.round((profit / rev) * 100) : 0;
                        return (
                          <div key={cat}>
                            <div className="flex justify-between items-center mb-1.5">
                              <span className="text-sm text-stone-600 truncate flex-1 mr-3">{cat}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs text-stone-500">{margin}%</span>
                                <span className={`font-semibold text-sm ${profit >= 0 ? 'text-stone-800' : 'text-red-500'}`}>{profit.toFixed(2)} ₼</span>
                              </div>
                            </div>
                            <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full transition-all ${profit >= 0 ? 'bg-green-400' : 'bg-red-400'}`}
                                style={{ width: `${(Math.abs(profit) / maxRepCatProfit) * 100}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* A shop without delivery sells one way only: nothing to split. */}
                <div className={`bg-white rounded-lg border border-stone-200 card p-5 ${isShop && !deliveryOn ? 'hidden' : ''}`}>
                  <h3 className="font-semibold text-stone-800 text-sm mb-4">Satış tipləri</h3>
                  {chartRevenue === 0 ? (
                    <p className="text-sm text-stone-400 text-center py-4">Məlumat yoxdur</p>
                  ) : (
                    <div className="space-y-3">
                      {placesAfterReturns(reportPlaces(report, deliveryOn, isShop), soldBack, backs, deliveryOn).map(ps => {
                        const { pct } = ps;
                        const isMasa = ps.kind === 'masa';
                        return (
                          <div key={ps.kind}>
                            <div
                              className={`flex justify-between items-center mb-1.5 ${isMasa ? 'cursor-pointer select-none' : ''}`}
                              onClick={isMasa ? () => setTablesOpen(v => !v) : undefined}
                            >
                              <span className="text-sm text-stone-600 flex items-center gap-1">
                                {isMasa && <ChevronDown className={`w-3.5 h-3.5 text-stone-400 transition-transform ${tablesOpen ? '' : '-rotate-90'}`} />}
                                {ps.label} <span className="text-xs text-stone-400">({ps.count})</span>
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-stone-500">{pct.toFixed(0)}%</span>
                                <span className="font-semibold text-stone-800 text-sm">{ps.rev.toFixed(2)} ₼</span>
                              </div>
                            </div>
                            <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                              <div className="h-full bg-primary-700 rounded-full transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            {isMasa && tablesOpen && (
                              <div className="mt-2 ml-5 space-y-1">
                                {reportTables(report, tables, halls).map(t => (
                                  <div key={t.name} className="flex justify-between text-xs text-stone-600">
                                    <span>{t.name} <span className="text-stone-400">({t.count})</span></span>
                                    <span className="font-semibold text-stone-700">{t.rev.toFixed(2)} ₼</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Hourly + Weekly */}
              <div className="grid md:grid-cols-2 gap-5">
                <div className="bg-white rounded-lg border border-stone-200 card p-5">
                  <h3 className="font-semibold text-stone-800 text-sm mb-4">Gün saatlarına görə</h3>
                  <div className="flex items-end gap-0.5 h-36 pt-6">
                    {hourlyData.map((d, i) => {
                      const isPeak = d.rev > 0 && d.rev === maxHourly;
                      return (
                        <div key={i}
                          className={`relative flex-1 rounded-t-sm transition-colors cursor-default ${isPeak ? 'bg-primary-800' : 'bg-primary-600 hover:bg-primary-700'}`}
                          style={{ height: `${Math.max((d.rev / maxHourly) * 100, d.rev > 0 ? 3 : 0)}%`, opacity: d.rev > 0 ? 1 : 0.12 }}
                          title={`${i}:00 — ${d.rev.toFixed(2)} ₼`}
                        >
                          {isPeak && (
                            <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[9px] text-primary-800 font-semibold whitespace-nowrap">
                              {d.rev >= 1000 ? `${(d.rev / 1000).toFixed(1)}k` : `${d.rev.toFixed(0)}₼`}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex gap-0.5 mt-1.5">
                    {hourlyData.map((d, i) => (
                      <div key={i} className="flex-1 text-center">
                        {i % 2 === 0 && <span className="text-[9px] text-stone-400">{i}</span>}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white rounded-lg border border-stone-200 card p-5">
                  <h3 className="font-semibold text-stone-800 text-sm mb-4">Həftənin günlərinə görə</h3>
                  <div className="flex items-end gap-2 h-36 pt-6">
                    {weeklyData.map(d => {
                      const isPeak = d.rev > 0 && d.rev === maxWeekly;
                      return (
                        <div key={d.label}
                          className={`relative flex-1 rounded-t-sm transition-colors cursor-default ${isPeak ? 'bg-primary-800' : 'bg-primary-600 hover:bg-primary-700'}`}
                          style={{ height: `${Math.max((d.rev / maxWeekly) * 100, d.rev > 0 ? 3 : 0)}%`, opacity: d.rev > 0 ? 1 : 0.12 }}
                          title={`${d.label} — ${d.rev.toFixed(2)} ₼`}
                        >
                          {d.rev > 0 && (
                            <span className={`absolute -top-5 left-1/2 -translate-x-1/2 text-[9px] font-semibold whitespace-nowrap ${isPeak ? 'text-primary-800' : 'text-stone-600'}`}>
                              {d.rev >= 1000 ? `${(d.rev / 1000).toFixed(1)}k` : `${d.rev.toFixed(0)}₼`}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex mt-1.5">
                    {weeklyData.map(d => (
                      <span key={d.label} className="flex-1 text-center text-xs text-stone-500">{d.label}</span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Top items */}
              {topItems.length > 0 && (
                <div className="bg-white rounded-lg border border-stone-200 card p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <Star className="w-4 h-4 text-primary-700" />
                      <h3 className="font-semibold text-stone-800 text-sm">Top məhsullar</h3>
                    </div>
                    <div className="flex gap-0.5 bg-stone-100 rounded-lg p-0.5">
                      {([['rev','Satış'],['profit','Mənfəət'],['qty','Ədəd'],['margin','Marja']] as const).map(([v, l]) => (
                        <button key={v} onClick={() => setTopSort(v)}
                          className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${topSort === v ? 'bg-white shadow-sm text-stone-800' : 'text-stone-500 hover:text-stone-600'}`}>
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {topItems.map((item, idx) => {
                      const margin = item.cost > 0 ? Math.round((1 - item.cost / item.rev) * 100) : null;
                      const profit = item.rev - item.cost;
                      const metricVal = topMetricVal(item);
                      return (
                        <div key={`${item.name}-${idx}`}>
                          <div className="flex justify-between items-center mb-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[10px] font-semibold text-stone-200 w-4 shrink-0">#{idx + 1}</span>
                              <span className="text-sm text-stone-700 truncate">{item.name}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-3">
                              {topSort === 'margin' && margin !== null && (
                                <span className="text-sm font-semibold text-green-500">{margin}%</span>
                              )}
                              {topSort === 'profit' && (
                                <span className="text-sm font-semibold text-green-600">{profit.toFixed(2)} ₼</span>
                              )}
                              {topSort === 'qty' && (
                                <span className="text-sm font-semibold text-primary-700">{soldLabel(item.qty, item.kg)}</span>
                              )}
                              {topSort === 'rev' && (
                                <span className="font-semibold text-stone-800 text-sm">{item.rev.toFixed(2)} ₼</span>
                              )}
                              <span className="text-xs text-stone-400">
                                {topSort !== 'qty' && soldLabel(item.qty, item.kg)}
                                {topSort !== 'rev' && topSort !== 'qty' && ` · ${item.rev.toFixed(2)} ₼`}
                              </span>
                            </div>
                          </div>
                          <div className="h-1 bg-stone-100 rounded-full overflow-hidden">
                            <div className="h-full bg-primary-700 rounded-full transition-all" style={{ width: `${(metricVal / maxItemMetric) * 100}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Seller stats */}
              <div className="grid md:grid-cols-2 gap-5">
                <div className="bg-white rounded-lg border border-stone-200 card p-5">
                  <h3 className="font-semibold text-stone-800 text-sm mb-4">Satıcı statistikası</h3>
                  {sellerStats.length === 0 ? (
                    <p className="text-sm text-stone-400 text-center py-4">Məlumat yoxdur</p>
                  ) : (
                    <div className="space-y-3">
                      {sellerStats.map((s, i) => (
                        <div key={`${s.name}-${i}`} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-6 h-6 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-semibold shrink-0">
                              {s.name[0]?.toUpperCase()}
                            </div>
                            <span className="text-sm text-stone-700 truncate">{s.name}</span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 text-sm">
                            <span className="text-stone-500">{s.orders} sif.</span>
                            <span className="font-semibold text-stone-800">{s.rev.toFixed(2)} ₼</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>

              {report.orders === 0 && (
                <div className="text-center py-16 text-stone-500">
                  <TrendingUp className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">Hələlik heç bir ödəniş yoxdur</p>
                </div>
              )}
              </>)}
            </div>
          )}

          {/* ── ORDERS ─────────────────────────────────────────────────── */}
          {tab === 'orders' && (
            <div className="max-w-5xl space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {/* The seller page's count pills, same shades. A shop first picks
                    which list: its sales or its returns — a switch with both
                    names on it, so the way back is always in sight. */}
                <div className="flex items-center gap-2 flex-wrap">
                  {isShop && (
                    <Segmented
                      options={[
                        { value: 'sales', label: 'Satışlar' },
                        { value: 'returns', label: 'Qaytarmalar' },
                      ]}
                      value={onlyReturns ? 'returns' : 'sales'}
                      onChange={v => { setOnlyReturns(v === 'returns'); setOnlySuspicious(false); setExpandedReturnId(null); }}
                    />
                  )}
                  {!returnsShown && (<>
                  <span className="px-2.5 py-0.5 rounded-full bg-stone-200/70 text-xs text-stone-700">
                    Cəmi <span className="font-semibold text-stone-900">{rangeOrders ? rangeOrders.length : totalOrders}</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white ring-1 ring-inset ring-stone-300 text-xs text-stone-700">
                    Aktiv <span className="font-semibold">{activeOrders.length}</span>
                  </span>
                  <span className="text-xs text-stone-400">
                    {rangeOrders ? 'seçilmiş tarix' : totalOrders > orders.length ? `son ${orders.length} göstərilir` : ''}
                  </span>
                  </>)}
                </div>
                <div className="flex items-center gap-2">
                  {/* The Excel file is the sales; it would not hold the returns. */}
                  {!returnsShown && (
                  <button
                    onClick={() => exportOrdersExcel(visibleOrders, bizSettings.timezone, courierNames)}
                    title="Excel-ə ixrac et"
                    className={toolBtn}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    İxrac
                  </button>
                  )}
                  <button
                    onClick={refresh}
                    disabled={refreshing}
                    className={toolBtn}
                  >
                    {refreshing
                      ? <span className="w-3.5 h-3.5 border-2 border-stone-200 border-t-primary-800 rounded-full animate-spin" />
                      : <RefreshCw className="w-3.5 h-3.5" />}
                    Yenilə
                  </button>
                </div>
              </div>

              {/* One toolbar: when on the left, which on the right. Loose
                  buttons in two wrapping rows read as clutter. */}
              <div className={`${cardCls} p-2 flex flex-wrap items-center gap-2`}>
                <Segmented
                  options={[
                    { value: 'all', label: 'Hamısı' },
                    { value: 'bugün', label: 'Bugün' },
                    { value: 'bu həftə', label: 'Bu həftə' },
                  ]}
                  value={rangeOrders ? null : ordersPreset}
                  onChange={p => { setOrdersPreset(p); setOrdersFrom(''); setOrdersTo(''); }}
                />

                <DateRange
                  from={ordersFrom} to={ordersTo} onFrom={setOrdersFrom} onTo={setOrdersTo}
                  active={!!rangeOrders} onClear={() => { setOrdersFrom(''); setOrdersTo(''); }}
                />

                {rangeLoading && <span className="w-3.5 h-3.5 border-2 border-primary-200 border-t-primary-800 rounded-full animate-spin" />}

                <div className="hidden sm:block flex-1" />

                {/* Offered only where the answer can differ. A company running
                    neither tables nor delivery has one kind of order and nothing
                    to choose between. */}
                {!returnsShown && (isShop ? deliveryOn : (tablesOn || deliveryOn)) && (
                  <FilterSelect
                    icon={MapPin}
                    active={!!placeFilter}
                    value={placeFilter}
                    // Leaving Çatdırılma takes the courier list with it, so a
                    // rider left selected can never go on narrowing a list of
                    // masa orders he was never part of.
                    onChange={v => {
                      const next = v as PlaceKind | '';
                      setPlaceFilter(next);
                      if (next !== 'delivery' && next !== 'online') setCourierFilter('');
                    }}
                  >
                    <option value="">Bütün yerlər</option>
                    {tablesOn && !isShop && <option value="masa">Masa</option>}
                    {deliveryOn && <option value="delivery">Çatdırılma</option>}
                    {deliveryOn && !isShop && <option value="online">Onlayn sifariş</option>}
                    <option value="takeaway">{isShop ? 'Mağazada' : 'Takeaway'}</option>
                  </FilterSelect>
                )}

                {/* Only once the list is deliveries. Asking "which courier"
                    about masa and takeaway orders is asking about rows that by
                    definition have none. */}
                {!returnsShown && deliveryOn && (placeFilter === 'delivery' || placeFilter === 'online') && courierOptions.length > 0 && (
                  <FilterSelect icon={Bike} active={!!courierFilter} value={courierFilter} onChange={setCourierFilter}>
                    <option value="">Bütün kuryerlər</option>
                    {courierOptions.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </FilterSelect>
                )}

                <FilterSelect icon={CreditCard} active={!!payFilter} value={payFilter} onChange={v => setPayFilter(v as '' | 'cash' | 'card')}>
                  <option value="">Nağd və kart</option>
                  <option value="cash">Nağd</option>
                  <option value="card">Kart</option>
                </FilterSelect>

                {/* Amber only in its count and when on — an audit filter, not
                    another period preset. */}
                {!returnsShown && (
                <button
                  onClick={() => setOnlySuspicious(v => !v)}
                  title="Silinmiş məhsulu olan, endirimli və ödənişsiz bağlanan qəbzlər"
                  className={`h-9 inline-flex items-center gap-2 px-3 rounded-lg border text-xs font-medium transition-colors ${onlySuspicious ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-stone-200 text-stone-700 hover:border-stone-300'}`}
                >
                  <ShieldAlert className={`w-3.5 h-3.5 ${onlySuspicious ? 'text-amber-600' : 'text-stone-400'}`} />
                  Şübhəli
                  {ordersSuspicious.length > 0 && (
                    <span className={`min-w-5 h-5 px-1.5 inline-flex items-center justify-center rounded-full text-[11px] font-semibold ${onlySuspicious ? 'bg-amber-500 text-white' : 'bg-amber-100 text-amber-800'}`}>
                      {ordersSuspicious.length}
                    </span>
                  )}
                </button>
                )}

                {(placeFilter || courierFilter || payFilter) && (
                  <button
                    onClick={() => { setPlaceFilter(''); setCourierFilter(''); setPayFilter(''); }}
                    className="h-9 px-2 text-xs font-medium text-stone-500 hover:text-stone-800"
                  >
                    Sıfırla
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={orderSearch}
                  onChange={e => setOrderSearch(e.target.value)}
                  placeholder={returnsShown ? 'Qəbz №, satıcı və ya məhsul ilə axtar' : isShop ? 'Qəbz № və ya satıcı adı ilə axtar' : 'Sifariş № və ya satıcı adı ilə axtar'}
                  className="w-full bg-white border border-stone-200 rounded-lg pl-9 pr-3 py-2 text-sm text-stone-700 placeholder:text-stone-400 focus:outline-none focus:border-primary-300"
                />
              </div>

              {/* ── Qaytarmalar: the same columns and day rows as the sales. */}
              {returnsShown && (
                !returnsLoaded ? (
                  <div className="bg-white rounded-lg border border-stone-200 card p-16 flex justify-center">
                    <span className="w-5 h-5 border-2 border-primary-200 border-t-primary-800 rounded-full animate-spin" />
                  </div>
                ) : !returnsLoaded.data ? (
                  <div className="bg-white rounded-lg border border-stone-200 card p-10 text-center">
                    <p className="text-sm text-stone-500">Qaytarmalar yüklənmədi — internet bağlantısını yoxlayıb Yenilə basın.</p>
                  </div>
                ) : visibleReturns.length === 0 ? (
                  <div className="bg-white rounded-lg border border-stone-200 card p-10 text-center">
                    <p className="text-sm text-stone-500">
                      {returnsLoaded.data.length === 0
                        ? 'Seçilmiş dövrdə qaytarma yoxdur'
                        : `Seçilmiş filtrə uyğun qaytarma yoxdur (${returnsLoaded.data.length} qaytarma arasında)`}
                    </p>
                  </div>
                ) : (<>
                  <div className="flex items-center justify-between bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
                    <span className="text-sm text-red-900">
                      {payFilter === 'cash' ? '💵 Nağd · ' : payFilter === 'card' ? '💳 Kart · ' : ''}{visibleReturns.length} qaytarma
                    </span>
                    <span className="text-sm font-semibold text-red-700">−{visibleReturnsSum.toFixed(2)} ₼</span>
                  </div>
                  <div className={`${cardCls} overflow-hidden`}>
                    <div className="hidden md:grid grid-cols-[96px_minmax(0,1fr)_150px_96px] gap-4 px-6 py-2.5 text-xs font-semibold text-stone-600 uppercase tracking-wide border-b border-stone-200 bg-stone-50">
                      <span>Vaxt</span><span>Qaytarma</span><span>Ödəniş</span><span className="text-right">Ümumi</span>
                    </div>
                    {groupByDay(visibleReturns, r => businessDay(r.createdAt, bizSettings)).map(g => (
                      <div key={g.day}>
                        <div className="px-4 md:px-6 py-2.5 bg-stone-800 text-sm font-bold text-white uppercase tracking-wide">
                          {dayHeading(g.day, businessToday(bizSettings))} <span className="font-medium text-stone-300">· {g.items.length}</span>
                        </div>
                        {g.items.map(r => {
                          const open = expandedReturnId === r.id;
                          const items = r.lines.reduce((n, l) => n + l.qty, 0);
                          return (
                            <div key={r.id} className="border-b border-stone-200 last:border-b-0">
                              <button
                                onClick={() => setExpandedReturnId(open ? null : r.id)}
                                className="w-full grid grid-cols-[minmax(0,1fr)_auto_auto] md:grid-cols-[96px_minmax(0,1fr)_150px_96px] items-center gap-4 px-4 md:px-6 py-3 transition-colors text-left hover:bg-stone-50"
                              >
                                <span className="hidden md:block text-sm text-stone-900 tabular-nums">{formatTime(r.createdAt, bizSettings.timezone)}</span>
                                <span className="min-w-0 flex items-start gap-2">
                                  <ChevronDown className={`w-4 h-4 mt-0.5 text-stone-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                                  <span className="min-w-0">
                                    <span className="block text-sm font-medium text-stone-900 truncate">{r.sellerName || '—'}</span>
                                    <span className="block text-xs text-stone-500 truncate mt-0.5">
                                      <span className="md:hidden">{formatTime(r.createdAt, bizSettings.timezone)} · </span>
                                      {returnReceipt(r, returnsLoaded.labels)} · {r.lines.map(l => l.name).join(', ')}
                                    </span>
                                  </span>
                                </span>
                                <span>
                                  <span className="inline-block text-xs px-2.5 py-0.5 rounded-full font-medium whitespace-nowrap bg-stone-100 text-stone-700">{r.pay === 'card' ? 'Kart' : 'Nağd'}</span>
                                </span>
                                <span className="text-right tabular-nums">
                                  <span className="block text-sm font-semibold text-red-600">−{r.total.toFixed(2)} ₼</span>
                                  <span className="block text-[11px] text-stone-400">{items} məhsul</span>
                                </span>
                              </button>
                              {open && (
                                <div className="px-4 pb-4 bg-stone-50 border-t border-stone-100">
                                  <div className="pt-3 mb-3">
                                    <div className="hidden sm:grid grid-cols-[1fr_80px_80px] gap-2 text-xs font-medium text-stone-500 uppercase tracking-wide pb-1 border-b border-stone-200 mb-2">
                                      <span>Məhsul</span><span className="text-right">Say</span><span className="text-right">Cəmi</span>
                                    </div>
                                    {r.lines.map((l, i) => (
                                      <div key={i} className="grid grid-cols-[1fr_80px_80px] gap-2 text-sm text-stone-700 py-0.5">
                                        <span className="min-w-0 truncate">{l.name}</span>
                                        <span className="text-right tabular-nums">{weighedItem(menu, l.menuItemId ?? '') ? qtyLabel(l.qty, true) : `×${l.qty}`}</span>
                                        <span className="text-right tabular-nums">{(l.qty * l.price).toFixed(2)} ₼</span>
                                      </div>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200 text-xs text-stone-500">
                                    <span>
                                      {returnReceipt(r, returnsLoaded.labels)} · {formatDayMonthTime(r.createdAt, bizSettings.timezone)} · Satıcı: {r.sellerName || '—'}
                                      {r.approvedBy ? ` · Təsdiq: ${r.approvedBy}` : ''}
                                    </span>
                                    <span className="text-sm font-semibold text-red-600">−{r.total.toFixed(2)} ₼ · {r.pay === 'card' ? '💳 Kart' : '💵 Nağd'}</span>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </>)
              )}

              {!returnsShown && (<>
              {payFilter && visibleOrders.length > 0 && (
                <div className="flex items-center justify-between bg-primary-50 border border-primary-200 rounded-lg px-4 py-2.5">
                  <span className="text-sm text-primary-900">
                    {payFilter === 'cash' ? '💵 Nağd' : '💳 Kart'} · {visibleOrders.length} sifariş
                  </span>
                  <span className="text-sm font-semibold text-primary-950">{payFilterTotal.toFixed(2)} ₼</span>
                </div>
              )}

              {ordersDateFiltered.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 card p-16 text-center">
                  <Coffee className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">{rangeOrders ? 'Seçilmiş tarixdə sifariş yoxdur' : 'Sifariş yoxdur'}</p>
                </div>
              )}

              {/* Nothing suspicious is good news, so it gets its own message rather than
                  reading as a failed search. */}
              {ordersDateFiltered.length > 0 && ordersAudited.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 card p-10 text-center">
                  <p className="text-sm text-stone-500">Seçilmiş dövrdə şübhəli qəbz yoxdur ({ordersDateFiltered.length} sifariş yoxlanıldı)</p>
                </div>
              )}

              {/* Two ways to end up with nothing, and the owner has to be told
                  which one it was — otherwise a stale place filter reads as an
                  empty day. */}
              {ordersAudited.length > 0 && ordersPlaced.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 card p-10 text-center">
                  <p className="text-sm text-stone-500">Seçilmiş filtrə uyğun sifariş yoxdur ({ordersAudited.length} sifariş arasında)</p>
                </div>
              )}

              {ordersPlaced.length > 0 && visibleOrders.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 card p-10 text-center">
                  <p className="text-sm text-stone-500">Axtarışa uyğun sifariş tapılmadı ({ordersPlaced.length} sifariş arasında)</p>
                </div>
              )}

              {/* Laid out as the seller's list (app/seller/page.tsx): the same
                  columns, header and day rows, so the owner reads one list twice. */}
              {visibleOrders.length > 0 && (
              <div className={`${cardCls} overflow-hidden`}>
                <div className="hidden md:grid grid-cols-[96px_minmax(0,1fr)_150px_96px] gap-4 px-6 py-2.5 text-xs font-semibold text-stone-600 uppercase tracking-wide border-b border-stone-200 bg-stone-50">
                  {isShop
                    ? <><span>Vaxt</span><span>Satış</span><span>Ödəniş</span><span className="text-right">Ümumi</span></>
                    : <><span>Vaxt</span><span>Sifariş</span><span>Durum</span><span className="text-right">Ümumi</span></>}
                </div>
                {groupByDay(visibleOrders, o => businessDay(o.createdAt, bizSettings)).map(g => (
                <div key={g.day}>
                <div className="px-4 md:px-6 py-2.5 bg-stone-800 text-sm font-bold text-white uppercase tracking-wide">
                  {dayHeading(g.day, businessToday(bizSettings))} <span className="font-medium text-stone-300">· {g.items.length}</span>
                </div>
                {g.items.map(order => {
                  const isExpanded = expandedOrderId === order.id;
                  const closedAt = orderClosedAt(order);
                  // Yellow marks the one signal that is otherwise invisible from the list:
                  // a line taken off after the order was placed. A discount already shows as
                  // its own badge and a free close as its status pill, so neither is tinted.
                  const removedCount = order.removedItems?.length ?? 0;
                  const flagged = orderSuspicion(order).hasRemovals;
                  // Where it went, and on a delivery who took it. Empty string
                  // for the company that runs neither tables nor delivery, and
                  // then the second line is not drawn at all.
                  const place = placeWithType(orderPlace(order, placeCfg), order);
                  const rider = order.courierId ? courierNames[order.courierId] : undefined;
                  // What the order type added or took off (lib/order-types).
                  const extra = typeExtra(order.items);
                  const service = orderServiceCharge(order);
                  return (
                    <div key={order.id} className={`border-b border-stone-200 last:border-b-0 ${flagged ? 'bg-amber-50' : ''}`}>
                      {/* Row */}
                      <button
                        onClick={() => setExpandedOrderId(isExpanded ? null : order.id)}
                        className={`w-full grid grid-cols-[minmax(0,1fr)_auto_auto] md:grid-cols-[96px_minmax(0,1fr)_150px_96px] items-center gap-4 px-4 md:px-6 py-3 transition-colors text-left ${flagged ? 'hover:bg-amber-100' : 'hover:bg-stone-50'}`}
                      >
                        <span className="hidden md:block tabular-nums">
                          <span className="block text-sm text-stone-900">{formatTime(order.createdAt, bizSettings.timezone)}</span>
                          {!isShop && <span className="block text-xs text-stone-400">→ {closedAt ? formatTime(closedAt, bizSettings.timezone) : '—'}</span>}
                        </span>
                        <span className="min-w-0 flex items-start gap-2">
                          <ChevronDown className={`w-4 h-4 mt-0.5 text-stone-400 flex-shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                          <span className="min-w-0">
                          <span className="block text-sm font-medium text-stone-900 truncate">
                            {isShop
                              ? (order.courierId ? `Çatdırılma${rider ? ` · ${rider}` : ''}` : order.sellerName)
                              : place
                              ? <span className={order.online && !order.tableNumber ? 'text-sky-700' : ''}>{place}{rider ? ` · ${rider}` : ''}</span>
                              : order.sellerName}
                          </span>
                          {/* Number, seller and the money tags share the second
                              line, so the columns stay put whatever a row carries.
                              Grey except Endirim (green, as on the till) and
                              "silinib", the one warning here. */}
                            <span className="flex items-center gap-1.5 mt-0.5 min-w-0">
                              <span className="text-xs text-stone-500 truncate"><span className="md:hidden">{formatTime(order.createdAt, bizSettings.timezone)} · </span>{isShop ? `Qəbz №${orderLabel(order)}${order.courierId ? ` · ${order.sellerName}` : ''}` : `№${orderLabel(order)}${place ? ` · ${order.sellerName}` : ''}`}</span>
                              <span className="hidden sm:contents">
                                {(order.discountAmount ?? 0) > 0 && <Tag tone="good">Endirim −{order.discountAmount!.toFixed(2)} ₼</Tag>}
                                {extra !== 0 && (
                                  <Tag title={order.orderTypeName ? `${order.orderTypeName}: qiymət dəyişikliyi` : 'Qiymət dəyişikliyi'}>
                                    {order.orderTypeName ?? 'Növ'} {extra > 0 ? '+' : '−'}{Math.abs(extra).toFixed(2)} ₼
                                  </Tag>
                                )}
                                {service > 0 && <Tag title={`Xidmət haqqı ${order.serviceChargePercent}%`}>Xidmət +{service.toFixed(2)} ₼</Tag>}
                                {removedCount > 0 && <Tag tone="warn">{removedCount} silinib</Tag>}
                              </span>
                            </span>
                          </span>
                        </span>
                        <span>
                          {/* A shop shows how it was paid (lib/shop-mode paidHow); an open or
                              cancelled sale still shows its status. */}
                          {isShop && paidHow(order)
                            ? <span className={`inline-block text-xs px-2.5 py-0.5 rounded-full font-medium whitespace-nowrap ${paidHow(order) === 'Kuryerdə' ? 'bg-amber-50 text-amber-800' : 'bg-stone-100 text-stone-700'}`}>{paidHow(order)}</span>
                            : <span className={`inline-block text-xs px-2.5 py-0.5 rounded-full font-medium whitespace-nowrap ${STATUS_COLORS[order.status]}`}>{STATUS_LABELS[order.status]}</span>}
                        </span>
                        <span className="text-right tabular-nums">
                          <span className="block text-sm font-semibold text-stone-900">{orderTotal(order).toFixed(2)} ₼</span>
                          {(order.discountAmount ?? 0) > 0 && (
                            <span className="block text-[11px] text-stone-400 line-through">{(orderTotal(order) + order.discountAmount!).toFixed(2)}</span>
                          )}
                        </span>
                      </button>

                      {/* Expanded items */}
                      {isExpanded && (
                        <div className="px-4 pb-4 bg-stone-50 border-t border-stone-100">
                          <div className="pt-3 mb-3">
                            <div className="hidden sm:grid grid-cols-[1fr_80px_80px] gap-2 text-xs font-medium text-stone-500 uppercase tracking-wide pb-1 border-b border-stone-200 mb-2">
                              <span>Məhsul</span><span className="text-right">Say</span><span className="text-right">Cəmi</span>
                            </div>
                            <OrderItemHistory order={order} tz={bizSettings.timezone} showMenuPrice />
                            {service > 0 && (
                              <div className="grid grid-cols-[1fr_80px] gap-2 text-sm text-sky-700 pt-2 mt-1 border-t border-stone-200">
                                <span>Xidmət haqqı ({order.serviceChargePercent}%)</span>
                                <span className="text-right font-medium">{service.toFixed(2)} ₼</span>
                              </div>
                            )}
                          </div>
                          {order.note && <OrderNote note={order.note} className="text-xs text-stone-500 italic mb-3" />}
                          {/* The struck-through lines above already carry who and when; this
                              saves scanning a long receipt to find them. */}
                          {removedCount > 0 && (
                            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">
                              Sifarişdən {removedCount} sətir silinib
                              {(() => {
                                const by = [...new Set(order.removedItems!.map(oi => oi.removedBy).filter(Boolean))];
                                return by.length > 0 ? ` — ${by.join(', ')}` : '';
                              })()}
                              {' · '}
                              {order.removedItems!.map(oi => `${oi.menuItem.name} ${isByWeight(oi) ? qtyLabel(oi.quantity, true) : `×${oi.quantity}`}`).join(', ')}
                            </p>
                          )}
                          {order.status === 'ləğv edildi' && (
                            <p className="text-xs text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-3">
                              Ödənişsiz bağlandı{order.cancelledBy ? ` — ${order.cancelledBy}` : ''}
                              {order.cancelledAt ? `, ${formatDayMonthTime(order.cancelledAt, bizSettings.timezone)}` : ''}
                              {order.cancelReason ? ` · Səbəb: ${order.cancelReason}` : ''}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200">
                            <div className="flex items-center gap-2">
                              {isOrderOpen(order) && (
                                <select
                                  value={order.status}
                                  onChange={e => handleStatusChange(order.id, e.target.value as OrderStatus)}
                                  className="text-xs border border-stone-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
                                >
                                  {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                                </select>
                              )}
                              {isOrderOpen(order) && (
                                <button
                                  onClick={() => { setCancellingOrder(order); setCancelReason(null); setCancelOtherText(''); }}
                                  className="text-xs font-semibold text-red-500 border border-red-200 hover:bg-red-50 rounded-lg px-2.5 py-1 transition-colors"
                                >
                                  Ödənişsiz bağla
                                </button>
                              )}
                              {/* A delivery's money is courier debt, so its own cash/card are
                                  never rewritten. Once the rider has paid, it is the split of
                                  what they paid that can be corrected — not before. */}
                              {order.status === 'ödənilib' && (!isCourierOrder(order) || editableTotal(order) > 0) && (
                                <button
                                  onClick={() => {
                                    const courier = isCourierOrder(order);
                                    setEditingPaymentOrder(order);
                                    setEditPaymentCash(((courier ? order.courierCash : order.cashAmount) ?? 0).toFixed(2));
                                    setEditPaymentCard(((courier ? order.courierCard : order.cardAmount) ?? 0).toFixed(2));
                                  }}
                                  className="text-xs font-semibold text-blue-500 border border-blue-200 hover:bg-blue-50 rounded-lg px-2.5 py-1 transition-colors"
                                >
                                  Düzəlt
                                </button>
                              )}
                              {order.status === 'ödənilib' && printerConnected && (
                                <button
                                  onClick={async () => {
                                    // Admin reads orders from the server: the number is the real one.
                                    const ok = await printReceipt(order, companyName, undefined, tableTitle(tables, order.tableNumber, order.tableName, halls), isShop ? { delivery: deliveryOn } : undefined, isShop);
                                    if (!ok) setPrinterError('Çap alınmadı — yazıcı bağlantısını yoxlayın');
                                  }}
                                  className="text-xs font-semibold text-emerald-600 border border-emerald-200 hover:bg-emerald-50 rounded-lg px-2.5 py-1 transition-colors flex items-center gap-1"
                                >
                                  <Printer className="w-3 h-3" />Çap et
                                </button>
                              )}
                              {order.status !== 'silinib' && (
                                <button
                                  onClick={() => setDialog({ title: 'Sifarişi sil?', message: <>
                                    №{orderLabel(order)} silinib statusuna keçəcək. Bərpa edə bilərsiniz.
                                    {order.status === 'ödənilib' && (order.courierDebt ?? 0) > 0 && (
                                      <> Kuryer bu sifarişin pulunu artıq ödəyibsə, həmin ödəniş də silinəcək və kassadan çıxarılacaq.</>
                                    )}
                                  </>, onConfirm: async () => {
                                    const undone = await deleteOrder(order.id, getSession()?.name ?? '');
                                    if (undone === 'has_returns') { setDialog({ title: 'Silinmədi', message: `№${orderLabel(order)} üzrə mal qaytarılıb. Silinsəydi, mal Anbara ikinci dəfə qayıdar və pul ikinci dəfə çıxılardı.` }); return; }
                                    if (undone !== null) patchOrder(order.id, o => ({ ...o, status: 'silinib' as OrderStatus }));
                                  }})}
                                  className="text-xs font-semibold text-red-400 border border-red-200 hover:bg-red-50 rounded-lg px-2.5 py-1 transition-colors"
                                >
                                  Sil
                                </button>
                              )}
                              {order.status === 'silinib' && (
                                <button
                                  onClick={async () => {
                                    // A courier order on debt has no cash or card on it and was
                                    // still paid — restoring it as cancelled would drop the debt.
                                    const prev = (order.cashAmount || order.cardAmount || order.courierDebt) ? 'ödənilib' : 'ləğv edildi';
                                    const ok = await restoreOrder(order.id, prev);
                                    if (ok) patchOrder(order.id, o => ({ ...o, status: prev as OrderStatus }));
                                  }}
                                  className="text-xs font-semibold text-green-600 border border-green-200 hover:bg-green-50 rounded-lg px-2.5 py-1 transition-colors"
                                >
                                  Bərpa et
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
                              {(order.changeAmount ?? 0) > 0 && (
                                <span className="text-xs text-stone-500">
                                  💸 {cashGiven(order).toFixed(2)} alındı · {order.changeAmount!.toFixed(2)} qaytarıldı
                                </span>
                              )}
                            </div>
                            <span className="font-semibold text-primary-900">{orderTotal(order).toFixed(2)} ₼</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
                ))}
              </div>
              )}

              {/* Paging while the audit filter is on would look like "these are all the
                  suspicious receipts" when it is only the loaded page — point at the date
                  range instead, which fetches from the server. */}
              {onlySuspicious && !rangeOrders && orders.length < totalOrders && (
                <p className="text-xs text-stone-500 text-center px-4">
                  Yalnız son {orders.length} sifariş yoxlanılıb. Daha köhnə qəbzlər üçün yuxarıdan tarix aralığı seçin.
                </p>
              )}

              {!orderQuery && !onlySuspicious && !rangeOrders && orders.length < totalOrders && (
                <button
                  onClick={loadMoreOrders}
                  disabled={loadingMore}
                  className="w-full flex items-center justify-center gap-2 bg-white border border-stone-200 rounded-lg py-2.5 text-sm font-medium text-primary-800 hover:bg-primary-50 transition-colors disabled:opacity-60"
                >
                  {loadingMore && <span className="w-3.5 h-3.5 border-2 border-primary-200 border-t-primary-800 rounded-full animate-spin" />}
                  Daha çox göstər ({totalOrders - orders.length} qalıb)
                </button>
              )}
              </>)}
            </div>
          )}

          {/* ── KASSA ──────────────────────────────────────────────────── */}
          {tab === 'kassa' && (
            <div className="max-w-3xl space-y-4">
              {/* Kassa enable/disable toggle */}
              <div className="bg-white rounded-lg border border-stone-200 card p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-stone-800">Kassa</p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {kassaOn ? 'Satıcılar növbə aça və bağlaya bilər' : 'Deaktivdir — satıcılar kassa tabını görə bilməz'}
                  </p>
                  {kassaToggleError && <p className="text-xs text-red-500 mt-1 font-semibold">{kassaToggleError}</p>}
                </div>
                <button
                  onClick={async () => {
                    const next = !kassaOn;
                    setKassaToggleBusy(true);
                    setKassaToggleError(null);
                    const result = await setKassaEnabled(next);
                    if (result.error) {
                      setKassaToggleError(result.error);
                    } else {
                      setKassaOn(next);
                    }
                    setKassaToggleBusy(false);
                  }}
                  disabled={kassaToggleBusy}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${kassaOn ? 'bg-primary-800' : 'bg-stone-300'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${kassaOn ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              {shiftsLoading ? (
                <div className="flex justify-center py-16">
                  <span className="w-7 h-7 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />
                </div>
              ) : (() => {
                const open = shifts.find(s => !s.closedAt);
                const expected = open ? expectedCash(open, openShiftSales.cash) : 0;
                const closed = shifts.filter(s => s.closedAt);
                // The same boxes as Tarixçə, open shift or closed — Nağd + Kart +
                // Kuryer = Ümumi.
                const renderSales = (t: { nagd: number; kart: number; kuryer: number; total: number; back: { total: number } | null } | null | undefined) => (
                  <div className="border-t pt-2.5 space-y-1 text-sm text-stone-600">
                    {!t ? (
                      <div className="flex justify-center py-1">
                        <span className="w-4 h-4 border-2 border-stone-200 border-t-[#92400e] rounded-full animate-spin" />
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between"><span>Nağd satış</span><span>{t.nagd.toFixed(2)} ₼</span></div>
                        <div className="flex justify-between"><span>Kart satışı</span><span>{t.kart.toFixed(2)} ₼</span></div>
                        {t.kuryer > 0.005 && (
                          <div className="flex justify-between"><span>Kuryer satışı</span><span>{t.kuryer.toFixed(2)} ₼</span></div>
                        )}
                        {(!t.back || t.back.total > 0.005) && (
                          <div className="flex justify-between text-red-600"><span>Qaytarma</span><span>{t.back ? `−${t.back.total.toFixed(2)} ₼` : '— (internet)'}</span></div>
                        )}
                        <div className="flex justify-between font-semibold text-stone-800">
                          <span>{t.back ? 'Ümumi satış' : 'Ümumi satış (qaytarmasız)'}</span><span>{t.total.toFixed(2)} ₼</span>
                        </div>
                      </>
                    )}
                  </div>
                );
                const shiftSalesOf = (s: CashShift) => {
                  const t = closedShiftTotals[s.id];
                  return t && { nagd: t.nagd, kart: t.kart, kuryer: t.kuryer, total: afterReturns(t.cemi, t.back ?? { total: 0 }), back: t.back };
                };
                return (
                  <>
                    {/* Current shift */}
                    {open ? (
                      <div className="bg-white rounded-lg border border-green-200 card p-5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="font-semibold text-stone-800 flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" /> Açıq növbə
                          </h3>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-stone-500">
                              {formatDayMonthTime(open.openedAt, bizSettings.timezone)} · {open.openedBy}
                            </span>
                            <button
                              onClick={refreshKassa}
                              className="text-xs font-semibold text-stone-600 hover:text-stone-700 border border-stone-200 rounded-lg px-2 py-1 flex items-center gap-1 transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" /> Yenilə
                            </button>
                          </div>
                        </div>
                        <div className="flex justify-between text-sm text-stone-600">
                          <span>Başlanğıc məbləğ</span><span className="font-semibold">{open.openingCash.toFixed(2)} ₼</span>
                        </div>
                        <div className="flex justify-between text-sm text-stone-600">
                          <span>Nağd satış</span><span className="font-semibold">{openShiftSales.cash.toFixed(2)} ₼</span>
                        </div>
                        {movementsTotal(open) !== 0 && (
                          <div className="flex justify-between text-sm text-stone-600">
                            <span>Mədaxil / məxaric</span>
                            <span className={`font-semibold ${movementsTotal(open) < 0 ? 'text-red-500' : 'text-green-600'}`}>
                              {movementsTotal(open) > 0 ? '+' : ''}{movementsTotal(open).toFixed(2)} ₼
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between items-center border-t pt-2.5 font-semibold">
                          <span>Kassada olmalıdır</span><span className="text-primary-800 text-lg">{expected.toFixed(2)} ₼</span>
                        </div>
                        <div className="flex justify-between items-center border-t pt-2.5 font-semibold">
                          <span>💳 Terminal (kart məbləği)</span><span className="text-primary-800">{openShiftSales.card.toFixed(2)} ₼</span>
                        </div>
                        <p className="text-xs text-stone-500 -mt-1.5">Kassaya daxil deyil — bank terminalından keçir</p>
                        {renderSales(shiftSalesOf(open))}
                        {renderMovements(open)}
                        <div className="border-t pt-3 flex gap-2">
                          <input
                            type="number" min="0" step="0.01" placeholder="İnkassasiya məbləği (₼)"
                            value={inkInput}
                            onChange={e => setInkInput(e.target.value)}
                            className="flex-1 min-w-0 border border-stone-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700"
                          />
                          <button
                            onClick={() => handleAdminInkassasiya(open)}
                            disabled={inkBusy || !(parseFloat(inkInput) > 0)}
                            className="bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-2"
                          >
                            {inkBusy && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                            İnkassasiya
                          </button>
                        </div>
                        {renderEditTrail(open)}
                        {kassaEditError && (
                          <p className="text-xs font-semibold text-red-500">{kassaEditError}</p>
                        )}
                        {activeOrders.length > 0 && (
                          <p className="text-xs font-semibold text-red-500 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                            {activeOrders.length} açıq sifariş var — növbəni bağlamaq üçün əvvəlcə sifarişləri tamamlayın.
                          </p>
                        )}
                        <div className="border-t pt-3 flex gap-2">
                          <input
                            type="number" min="0" step="0.01" placeholder="Sayılan nağd (₼)"
                            value={adminCountedInput}
                            onChange={e => setAdminCountedInput(e.target.value)}
                            className="flex-1 min-w-0 border border-stone-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700"
                          />
                          <input
                            type="number" min="0" step="0.01" placeholder="Terminal (₼)"
                            value={adminTerminalInput}
                            onChange={e => setAdminTerminalInput(e.target.value)}
                            className="flex-1 min-w-0 border border-stone-200 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-primary-700"
                          />
                          <button
                            onClick={() => handleAdminCloseShift(open)}
                            disabled={closingShift || adminCountedInput === '' || activeOrders.length > 0}
                            className="bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-2"
                          >
                            {closingShift && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                            Bağla
                          </button>
                        </div>
                        {adminCountedInput !== '' && (
                          <p className={`text-xs font-semibold text-right ${{
                            exact: 'text-green-600', short: 'text-red-500', over: 'text-primary-600',
                          }[moneyDiff(parseFloat(adminCountedInput) || 0, expected).state]}`}>
                            Nağd fərq: {moneyDiff(parseFloat(adminCountedInput) || 0, expected).diff.toFixed(2)} ₼
                          </p>
                        )}
                        {adminTerminalInput !== '' && (
                          <p className={`text-xs font-semibold text-right ${{
                            exact: 'text-green-600', short: 'text-red-500', over: 'text-primary-600',
                          }[moneyDiff(parseFloat(adminTerminalInput) || 0, openShiftSales.card).state]}`}>
                            Terminal fərq: {moneyDiff(parseFloat(adminTerminalInput) || 0, openShiftSales.card).diff.toFixed(2)} ₼
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="bg-white rounded-lg border border-stone-200 card p-8 text-center">
                        <Wallet className="w-8 h-8 mx-auto mb-2 text-stone-200" />
                        <p className="text-sm text-stone-500">Hazırda açıq növbə yoxdur — satıcı işə başlayanda açır</p>
                      </div>
                    )}

                    {/* History */}
                    {closed.length > 0 && (
                      <div className="bg-white rounded-lg border border-stone-200 card overflow-hidden">
                        <div className="px-4 py-3 border-b border-stone-50 text-xs font-semibold text-stone-500 uppercase tracking-wide">Bağlanmış növbələr</div>
                        {closed.map((s, i) => {
                          const check = shiftCheck(s);
                          const isExp = expandedShiftId === s.id;
                          return (
                            <div key={s.id} className={i < closed.length - 1 ? 'border-b border-stone-50' : ''}>
                              <button
                                onClick={() => setExpandedShiftId(isExp ? null : s.id)}
                                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-stone-50 transition-colors text-left"
                              >
                                <ChevronDown className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${isExp ? 'rotate-180' : ''}`} />
                                <span className="text-sm text-stone-700 flex-1 truncate">
                                  {formatDayMonth(s.openedAt, bizSettings.timezone)}
                                  <span className="text-xs text-stone-500 ml-2">
                                    {formatTime(s.openedAt, bizSettings.timezone)}
                                    –{s.closedAt ? formatTime(s.closedAt, bizSettings.timezone) : ''}
                                  </span>
                                </span>
                                {s.edits.length > 0 && (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold shrink-0 bg-amber-50 text-amber-700 border border-amber-100">
                                    Düzəliş edilib
                                  </span>
                                )}
                                {closedShiftTotals[s.id] && (
                                  <span className="text-xs text-stone-500 shrink-0">
                                    Satış: {shiftSalesOf(s)!.total.toFixed(2)} ₼
                                  </span>
                                )}
                                <span className="text-sm font-semibold text-stone-700 shrink-0">{(s.countedCash ?? 0).toFixed(2)} ₼</span>
                                <span className={`text-xs px-2 py-0.5 rounded-full font-semibold shrink-0 min-w-20 text-center whitespace-nowrap ${
                                  check.state === 'exact' ? 'bg-green-50 text-green-600'
                                  : check.state === 'short' ? 'bg-red-50 text-red-600' : 'bg-primary-50 text-primary-700'
                                }`}>
                                  {check.label}
                                </span>
                              </button>
                              {isExp && (
                                <div className="px-11 pb-4 text-sm text-stone-600 space-y-1.5 bg-stone-50 pt-3 border-t border-stone-100">
                                  <div className="flex justify-between"><span>Açdı / bağladı</span><span>{s.openedBy} / {s.closedBy}</span></div>
                                  <div className="flex justify-between"><span>Başlanğıc</span><span>{s.openingCash.toFixed(2)} ₼</span></div>
                                  {/* Never editable: it's derived from opening + sales + movements.
                                      If it could be typed, the difference could be made to look clean. */}
                                  <div className="flex justify-between"><span>Olmalı idi</span><span>{(s.expectedCash ?? 0).toFixed(2)} ₼</span></div>
                                  {editingTotalsId === s.id ? (
                                    <>
                                      <div className="flex justify-between items-center gap-3">
                                        <span>Sayıldı</span>
                                        <input
                                          type="number" min="0" step="0.01"
                                          value={totalsCashInput}
                                          onChange={e => setTotalsCashInput(e.target.value)}
                                          className="w-28 border border-stone-200 rounded-lg px-2 py-1 text-sm font-semibold text-right focus:outline-none focus:ring-2 focus:ring-primary-700"
                                        />
                                      </div>
                                      {s.cardSales !== undefined && (
                                        <div className="flex justify-between"><span>💳 Kart məbləği</span><span>{s.cardSales.toFixed(2)} ₼</span></div>
                                      )}
                                      <div className="flex justify-between items-center gap-3">
                                        <span>💳 Terminal (Z-hesabat)</span>
                                        <input
                                          type="number" min="0" step="0.01" placeholder="—"
                                          value={totalsCardInput}
                                          onChange={e => setTotalsCardInput(e.target.value)}
                                          className="w-28 border border-stone-200 rounded-lg px-2 py-1 text-sm font-semibold text-right focus:outline-none focus:ring-2 focus:ring-primary-700"
                                        />
                                      </div>
                                      <div className="flex gap-1.5 justify-end pt-1">
                                        <button onClick={() => setEditingTotalsId(null)} className="text-xs font-semibold text-stone-500 px-2.5 py-1 rounded-lg hover:bg-stone-200 transition-colors">Ləğv et</button>
                                        <button
                                          onClick={() => saveTotalsEdit(s)}
                                          disabled={kassaEditBusy || totalsCashInput === ''}
                                          className="bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-semibold px-3 py-1 rounded-lg transition-colors"
                                        >Saxla</button>
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div className="flex justify-between items-center">
                                        <span>Sayıldı</span>
                                        <span className="flex items-center gap-1.5">
                                          {(s.countedCash ?? 0).toFixed(2)} ₼
                                          <button
                                            onClick={() => startTotalsEdit(s)}
                                            title="Sayılan məbləğlərə düzəliş et"
                                            className="p-1 rounded hover:bg-stone-200 text-stone-400 hover:text-stone-600 transition-colors"
                                          ><Pencil className="w-3 h-3" /></button>
                                        </span>
                                      </div>
                                      {s.cardSales !== undefined && (
                                        <div className="flex justify-between"><span>💳 Kart məbləği</span><span>{s.cardSales.toFixed(2)} ₼</span></div>
                                      )}
                                      {s.countedCard !== undefined && (
                                        <div className="flex justify-between">
                                          <span>💳 Terminal (Z-hesabat)</span>
                                          <span className={{
                                            exact: 'text-green-600', short: 'text-red-500', over: 'text-primary-600',
                                          }[moneyDiff(s.countedCard, s.cardSales ?? 0).state]}>{s.countedCard.toFixed(2)} ₼</span>
                                        </div>
                                      )}
                                    </>
                                  )}
                                  {renderSales(shiftSalesOf(s))}
                                  {renderMovements(s)}
                                  {renderEditTrail(s)}
                                  {kassaEditError && (
                                    <p className="text-xs font-semibold text-red-500">{kassaEditError}</p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* ── MENU ───────────────────────────────────────────────────── */}
          {tab === 'menu' && (
            <div className="max-w-3xl">
              {/* A shop has no kitchen stations and no modifiers: only its products. */}
              <div className={`flex flex-wrap items-center gap-2 mb-5 ${isShop ? 'hidden' : ''}`}>
                {([['items', 'Məhsullar'], ['stations', 'Sexlər'], ['modifiers', 'Modifikatorlar']] as const).map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setMenuView(val)}
                    className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${menuView === val ? 'bg-primary-700 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {menuView === 'stations' && (
                <StationsPanel
                  stations={stations}
                  setStations={setStations}
                  menu={menu}
                  reloadMenu={async () => { const m = await fetchMenuOrNull(); if (m) setMenu(m); }}
                  setDialog={setDialog}
                />
              )}

              {menuView === 'modifiers' && (
                <ModifiersPanel
                  groups={modifierGroups}
                  setGroups={setModifierGroups}
                  menu={menu}
                  setDialog={setDialog}
                />
              )}

              {menuView === 'items' && (<>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <p className="text-sm font-semibold text-stone-600">{menu.filter(m => categories.some(c => c.name === m.category)).length} məhsul</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input ref={importFileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportFile} />
                  <button onClick={() => importFileRef.current?.click()} title="Excel-dən idxal et" className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-600 px-3 py-2 rounded-lg hover:bg-stone-100 transition-colors">
                    <Download className="w-4 h-4" /> <span className="hidden sm:inline">İdxal</span>
                  </button>
                  <button onClick={() => exportMenuExcel(menu, categories)} title="Excel-ə ixrac et" className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-600 px-3 py-2 rounded-lg hover:bg-stone-100 transition-colors">
                    <Upload className="w-4 h-4" /> <span className="hidden sm:inline">İxrac</span>
                  </button>
                  <button onClick={() => { setShowTrash(true); fetchTrash().then(setTrash); }} className="relative flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-600 px-3 py-2 rounded-lg hover:bg-stone-100 transition-colors">
                    <Trash2 className="w-4 h-4" />
                    {trash.length > 0 && <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-400 text-white text-[10px] rounded-full flex items-center justify-center font-semibold">{trash.length}</span>}
                  </button>
                  <button onClick={() => { setNewCat(''); setShowCatDialog(true); }} className="flex items-center gap-2 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-sm font-medium px-3 sm:px-4 py-2 rounded-lg transition-colors">
                    <Plus className="w-4 h-4" /> Kateqoriya<span className="hidden sm:inline"> əlavə et</span>
                  </button>
                  {categories.length > 0 && (
                    <button onClick={() => openAddWindow(null)} className="flex items-center gap-2 bg-primary-800 hover:bg-primary-900 text-white text-sm font-medium px-3 sm:px-4 py-2 rounded-lg transition-colors shadow-sm">
                      <Plus className="w-4 h-4" /> Məhsul<span className="hidden sm:inline"> əlavə et</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 mb-3">
                {([['all', 'Hamısı'], ['meal', 'Yeməklər'], ['product', 'Məhsullar'], ['set', 'Setlər']] as const).filter(([val]) => !(isShop && val === 'meal')).filter(([val]) => val !== 'set' || setsLoaded).map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setKindFilter(val)}
                    className={`px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${kindFilter === val ? 'bg-primary-700 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative mb-5">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={menuSearch}
                  onChange={e => setMenuSearch(e.target.value)}
                  placeholder="Məhsul adı ilə axtar"
                  className="w-full bg-white border border-stone-200 rounded-lg pl-9 pr-9 py-2 text-sm text-stone-700 placeholder:text-stone-400 focus:outline-none focus:border-primary-300"
                />
                {menuSearch && (
                  <button onClick={() => setMenuSearch('')} title="Axtarışı təmizlə" className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-600 hover:bg-stone-100 transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <DndContext sensors={dndSensors} collisionDetection={menuCollision} onDragEnd={handleMenuDragEnd}>
              <SortableContext items={categories.map(c => `cat:${c.name}`)} strategy={verticalListSortingStrategy}>
              {categories.map(({ name: cat, available: catAvailable, qrVisible: catQrVisible }) => {
                const allItems = menu.filter(m => m.category === cat);
                const items = allItems.filter(m =>
                  (kindFilter === 'all' || itemKind(m) === kindFilter) &&
                  (!menuQuery || azNormalize(m.name).includes(menuQuery)));
                if ((menuQuery || kindFilter !== 'all') && items.length === 0) return null;
                const isCollapsed = !menuQuery && kindFilter === 'all' && collapsedCats.has(cat);
                return (
                  <SortableRow key={cat} id={`cat:${cat}`} className="mb-5">
                  {catHandle => (<>
                    <CategoryDropTarget cat={cat}>
                    <div className="flex items-center gap-2 mb-2 px-1 group">
                      <button
                        title="Sürüklə"
                        className="cursor-grab active:cursor-grabbing touch-none text-stone-400 hover:text-stone-600 p-0.5 shrink-0"
                        {...catHandle.attributes} {...catHandle.listeners}
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>
                      <button onClick={() => toggleCatCollapsed(cat)} className="flex items-center gap-2 min-w-0 group/toggle py-1">
                        <ChevronDown className={`w-4 h-4 text-stone-500 group-hover/toggle:text-stone-600 transition-transform shrink-0 ${isCollapsed ? '-rotate-90' : ''}`} />
                        <p className="text-sm font-semibold text-stone-700 group-hover/toggle:text-stone-900 uppercase tracking-wide truncate transition-colors">{cat}</p>
                        <span className="text-xs font-semibold text-stone-500 bg-stone-100 rounded-full px-1.5 py-0.5">{items.length}</span>
                      </button>
                      <button onClick={() => openAddWindow(cat)} title="Bu kateqoriyaya məhsul əlavə et" className="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg text-primary-700 hover:bg-primary-50 transition-colors">
                        <Plus className="w-4 h-4" />
                      </button>
                      {!catAvailable && <span className="text-xs bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded font-medium">Gizli</span>}
                      {catAvailable && catQrVisible === false && <span className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-medium">QR gizli</span>}
                      <div className="flex items-center gap-0.5 ml-auto opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => toggleCategoryAvailable(cat)} title={catAvailable ? 'Kateqoriyanı satışda gizlət — satıcı və QR menyuda görünməyəcək' : 'Kateqoriyanı yenidən satışa aç'} className={`text-xs px-2 py-0.5 rounded-lg font-medium transition-colors ${catAvailable ? 'text-stone-500 hover:bg-stone-100' : 'bg-green-100 text-green-700 hover:bg-green-200'}`}>
                          {catAvailable ? 'Gizlət' : 'Aç'}
                        </button>
                        <button onClick={() => toggleCategoryQrVisible(cat)} title={catQrVisible === false ? 'Kateqoriyanı QR menyuda göstər' : 'Kateqoriyanı yalnız QR menyudan gizlət — satıcıda qalır'} className={`text-xs px-2 py-0.5 rounded-lg font-medium transition-colors ${catQrVisible === false ? 'bg-amber-100 text-amber-700 hover:bg-amber-200' : 'text-stone-500 hover:bg-stone-100'}`}>
                          {catQrVisible === false ? 'QR ✕' : 'QR'}
                        </button>
                        <button onClick={() => { setEditCatTarget(cat); setEditCatValue(cat); }} title="Kateqoriyanın adını dəyiş" className="text-xs text-primary-600 hover:text-primary-800 px-2 py-0.5 rounded-lg hover:bg-primary-50 transition-colors font-medium">Adını dəyiş</button>
                        <button onClick={() => setDialog({ title: 'Kateqoriyanı sil?', message: <><span className="font-medium text-stone-700">&ldquo;{cat}&rdquo;</span> silinəcək. Bu əməliyyat geri qaytarıla bilməz.</>, onConfirm: () => deleteCategory(cat) })} title="Kateqoriyanı və içindəki məhsulları sil (zibil qutusuna gedir)" className="text-xs text-red-400 hover:text-red-600 px-2 py-0.5 rounded-lg hover:bg-red-50 transition-colors font-medium">Sil</button>
                      </div>
                    </div>
                    </CategoryDropTarget>
                    {!isCollapsed && (
                    <div className="bg-white rounded-lg border border-stone-200 card overflow-hidden">
                      {items.length === 0 && (
                        <p className="px-4 py-3 text-xs text-stone-400">Bu kateqoriyada məhsul yoxdur</p>
                      )}
                      <SortableContext items={items.map(m => `item:${m.id}`)} strategy={verticalListSortingStrategy}>
                      {items.map((item, i) => (
                        <React.Fragment key={item.id}>
                        <SortableRow id={`item:${item.id}`}>
                        {handle => (
                        <div className={`flex items-center gap-3 px-4 py-3 hover:bg-stone-50 transition-colors bg-white ${(i < items.length - 1 && editingId !== item.id) ? 'border-b border-stone-50' : ''}`}>
                          <button
                            title="Sürüklə"
                            className="cursor-grab active:cursor-grabbing touch-none text-stone-400 hover:text-stone-600 shrink-0 p-0.5"
                            {...handle.attributes} {...handle.listeners}
                          >
                            <GripVertical className="w-4 h-4" />
                          </button>
                          {item.image
                            ? <img src={item.image} alt={item.name} className="w-10 h-10 rounded-lg object-cover flex-shrink-0 border border-stone-100" />
                            : <div className="w-10 h-10 rounded-lg bg-stone-100 flex items-center justify-center flex-shrink-0"><Coffee className="w-4 h-4 text-stone-400" /></div>
                          }
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${item.available ? 'bg-green-400' : 'bg-stone-300'}`} />
                              <span className={`text-sm font-medium ${item.available ? 'text-stone-800' : 'text-stone-500 line-through'}`}>{item.name}</span>
                            </div>
                            {item.variants?.length ? (
                              <p className="text-xs text-stone-500 mt-0.5">{item.variants.map(v => `${v.name}: ${v.price.toFixed(2)}₼`).join(' · ')}</p>
                            ) : (
                              <p className="text-xs text-stone-500 mt-0.5">
                                {item.price.toFixed(2)} ₼
                                {item.costPrice ? ` · Maya: ${item.costPrice.toFixed(2)}₼ · Marja: ${Math.round((1 - item.costPrice / item.price) * 100)}%` : ''}
                              </p>
                            )}
                            {itemKind(item) === 'set' && (
                              <p className={`text-xs mt-0.5 break-words ${setNeedsFix(item.setItems, menu) ? 'text-red-600 font-medium' : 'text-primary-800'}`}>{setLine(item.setItems, menu) || 'Tərkibi yoxdur — “Düzəlt” ilə əlavə edin'}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <button onClick={() => openEdit(item)} title="Məhsulu düzəlt — qiymət, şəkil, variantlar, maya dəyəri" className="text-xs text-blue-500 hover:text-blue-700 px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors font-medium">Düzəlt</button>
                            <button onClick={() => duplicateItem(item.id)} title="Məhsulun kopyasını yarat" className="text-xs text-purple-500 hover:text-purple-700 px-2 py-1 rounded-lg hover:bg-purple-50 transition-colors font-medium">Kopyala</button>
                            <button onClick={() => toggleAvailable(item.id)} title={item.available ? 'Satışdan götür — satıcı və QR menyuda görünməyəcək' : 'Yenidən satışa qaytar'} className={`text-xs px-2 py-1 rounded-lg font-medium transition-colors ${item.available ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-green-100 text-green-700 hover:bg-green-200'}`}>
                              {item.available ? 'Gizlət' : 'Aç'}
                            </button>
                            <button onClick={() => toggleQrVisible(item.id)} title={item.qrVisible === false ? 'QR menyuda göstər' : 'Yalnız QR menyudan gizlət — satıcı sata bilər'} className={`text-xs px-2 py-1 rounded-lg font-medium transition-colors ${item.qrVisible === false ? 'bg-amber-100 text-amber-700 hover:bg-amber-200' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}>
                              {item.qrVisible === false ? 'QR ✕' : 'QR'}
                            </button>
                            <button onClick={() => setDialog({ title: 'Məhsulu sil?', message: <><span className="font-medium text-stone-700">&ldquo;{item.name}&rdquo;</span> silinəcək. Bu əməliyyat geri qaytarıla bilməz.</>, onConfirm: () => deleteItem(item.id) })} title="Məhsulu sil (zibil qutusuna gedir)" className="text-xs text-red-400 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors font-medium">Sil</button>
                          </div>
                        </div>
                        )}
                        </SortableRow>
                        {editingId === item.id && renderItemForm(`border-t border-primary-100 bg-primary-50 px-5 py-4 space-y-4${i < items.length - 1 ? ' border-b border-stone-50' : ''}`)}
                        </React.Fragment>
                      ))}
                      </SortableContext>
                      {/* Quick add: type name + price, Enter — details via Düzəlt later */}
                      {!menuQuery && (
                      <div className="flex items-center gap-2 px-4 py-2.5 border-t border-stone-100 bg-stone-50/60">
                        <input
                          type="text" placeholder={quickAddPlaceholder(kindFilter, kind)}
                          data-quickadd={cat}
                          value={quickAdd.cat === cat ? quickAdd.name : ''}
                          onChange={e => setQuickAdd({ cat, name: e.target.value, price: quickAdd.cat === cat ? quickAdd.price : '' })}
                          onKeyDown={e => {
                            if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLInputElement)?.focus(); }
                          }}
                          className="flex-1 min-w-0 bg-white border border-stone-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700"
                        />
                        <input
                          type="number" placeholder="₼" step="0.01" min="0"
                          value={quickAdd.cat === cat ? quickAdd.price : ''}
                          onChange={e => setQuickAdd({ cat, name: quickAdd.cat === cat ? quickAdd.name : '', price: e.target.value })}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const nameEl = e.currentTarget.previousElementSibling as HTMLInputElement;
                              submitQuickAdd(cat);
                              nameEl?.focus();
                            }
                          }}
                          className="w-24 bg-white border border-stone-200 rounded-lg px-3 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-primary-700"
                        />
                        <button
                          onClick={() => submitQuickAdd(cat)}
                          disabled={!(quickAdd.cat === cat && quickAdd.name.trim() !== '' && quickAdd.price !== '' && parseFloat(quickAdd.price) >= 0)}
                          title="Əlavə et"
                          className="shrink-0 w-8 h-8 flex items-center justify-center rounded-lg bg-primary-800 hover:bg-primary-900 disabled:opacity-30 text-white transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      )}
                    </div>
                    )}
                  </>)}
                  </SortableRow>
                );
              })}
              </SortableContext>
              </DndContext>

              {menuQuery !== '' && menuMatchCount === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 card p-16 text-center">
                  <Search className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">&ldquo;{menuSearch.trim()}&rdquo; üzrə məhsul tapılmadı</p>
                </div>
              )}

              {menu.length === 0 && categories.length === 0 && !showForm && (
                <div className="bg-white rounded-lg border border-stone-200 card p-16 text-center">
                  <Coffee className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">Məhsul yoxdur</p>
                </div>
              )}
              </>)}

            </div>
          )}

          {/* ── USERS ──────────────────────────────────────────────────── */}
          {tab === 'users' && (
            <div className="flex gap-0.5 bg-stone-100 rounded-lg p-0.5 w-fit mb-4">
              {(['siyahı', 'icazələr'] as const).map(s => (
                <button key={s} onClick={() => router.replace(s === 'icazələr' ? '/admin?tab=users&sub=icazeler' : '/admin?tab=users')}
                  className={`px-4 py-1.5 rounded-md text-sm font-semibold transition-colors ${(usersSub === 'icazeler') === (s === 'icazələr') ? 'bg-white shadow-sm text-stone-800' : 'text-stone-600 hover:text-stone-800'}`}>
                  {s === 'siyahı' ? 'Əməkdaşlar' : 'İcazələr'}
                </button>
              ))}
            </div>
          )}
          {tab === 'users' && usersSub === 'icazeler' && (
            <div className="max-w-2xl"><TillRulesPanel staff={pinStaff} shop={isShop} /></div>
          )}
          {tab === 'users' && usersSub !== 'icazeler' && (
            <div className="max-w-lg space-y-4">

              {/* Seller terminal URL */}
              {companySlug && sellerToken && (() => {
                const terminalUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/s/${companySlug}/${sellerToken}`;
                return (
                  <div className="bg-white rounded-lg border border-stone-200 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <Link className="w-4 h-4 text-primary-700" />
                      <p className="text-sm font-semibold text-stone-700">Satıcı terminal linki</p>
                    </div>
                    <p className="text-xs text-stone-500">Bu linki satıcılara verin. Açdıqda yalnız PIN daxil edirlər — başqa şey lazım deyil.</p>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={terminalUrl}
                        className="flex-1 min-w-0 text-xs bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-stone-700 font-mono truncate focus:outline-none"
                      />
                      <button
                        onClick={() => { navigator.clipboard.writeText(terminalUrl); setTokenCopied(true); setTimeout(() => setTokenCopied(false), 2000); }}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-stone-200 text-xs text-stone-600 hover:bg-stone-50 transition-colors shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {tokenCopied ? 'Kopyalandı!' : 'Kopyala'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <p className="text-xs text-stone-400">Linki dəyişdirmək köhnə linki işdən çıxarır</p>
                      <button
                        disabled={tokenRegenerating}
                        onClick={() => setDialog({
                          title: 'Linki yenilə?',
                          message: 'Köhnə link dərhal işdən çıxacaq. Satıcılar yeni link olmadan daxil ola bilməyəcək.',
                          confirmLabel: 'Yenilə',
                          onConfirm: async () => {
                            setTokenRegenerating(true);
                            try {
                              const { data: { session } } = await supabase.auth.getSession();
                              const r = await fetch('/api/seller-token', {
                                method: 'POST',
                                headers: { Authorization: `Bearer ${session?.access_token}` },
                              });
                              const d = await r.json();
                              if (d.token) setSellerToken(d.token);
                            } finally { setTokenRegenerating(false); }
                          },
                        })}
                        className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-700 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${tokenRegenerating ? 'animate-spin' : ''}`} />
                        Linki yenilə
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-stone-600">PIN ilə satıcılar · {pinStaff.length}</p>
                    <p className="text-xs text-stone-400 mt-0.5">Satıcılar yuxarıdakı linkdən daxil olur, özlərini 4 rəqəmli PIN ilə tanıdır</p>
                  </div>
                  <button
                    onClick={() => { setEditingStaff(null); setSName(''); setSPin(''); setSRole('seller'); setSCard(''); setSCardClear(false); setSError(''); setShowStaffForm(true); }}
                    className="flex items-center gap-2 bg-primary-800 hover:bg-primary-900 text-white text-sm font-medium px-4 py-2 rounded-lg shadow-sm transition-colors shrink-0"
                  >
                    <Plus className="w-4 h-4" /> PIN əməkdaşı
                  </button>
                </div>

                {pinStaff.length === 0 && (
                  <div className="bg-white rounded-lg border border-stone-200 p-10 text-center">
                    <KeyRound className="w-8 h-8 mx-auto mb-3 text-stone-200" />
                    <p className="text-sm text-stone-500">PIN əməkdaşı yoxdur</p>
                    <p className="text-xs text-stone-400 mt-1">Əlavə etdikdən sonra satıcı səhifəsi PIN ekranı ilə açılacaq</p>
                  </div>
                )}

                {pinStaff.map(s => (
                  <div key={s.id} className="bg-white rounded-lg border border-stone-200 px-4 py-3 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-stone-800">{s.name}</p>
                      <p className="text-xs text-stone-500">
                        {ROLE_NAMES[s.role ?? 'seller']} · PIN: ••••
                        {s.role === 'manager' && s.cardHash && ' · Kart'}
                        {/* Staff made before roles: their PIN is unknown until they type it online once. */}
                        {s.role === 'manager' && !s.approveHash && <span className="text-amber-600"> · oflayn təsdiq üçün bir dəfə onlayn daxil olsun</span>}
                      </p>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${s.active ? 'bg-green-100 text-green-700' : 'bg-stone-100 text-stone-600'}`}>
                      {s.active ? 'Aktiv' : 'Deaktiv'}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => { setEditingStaff(s); setSName(s.name); setSPin(''); setSRole(s.role ?? 'seller'); setSCard(''); setSCardClear(false); setSError(''); setShowStaffForm(true); }}
                        title="Düzəlt"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => updateStaff(s.id, s.name, !s.active).then(err => {
                          if (err) setDialog({ title: 'Alınmadı', message: staffErrorText(err) });
                          else setPinStaff(prev => prev.map(x => x.id === s.id ? { ...x, active: !x.active } : x));
                        })}
                        title={s.active ? 'Deaktiv et' : 'Aktiv et'}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 transition-colors"
                      >
                        {s.active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => setDialog({
                          title: 'Əməkdaşı sil?',
                          message: <><span className="font-medium text-stone-700">&ldquo;{s.name}&rdquo;</span> silinəcək. Köhnə sifarişlərdə adı qalacaq.</>,
                          onConfirm: () => deleteStaff(s.id).then(err => {
                            if (err) setDialog({ title: 'Silinmədi', message: staffErrorText(err) });
                            else setPinStaff(prev => prev.filter(x => x.id !== s.id));
                          }),
                        })}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-red-50 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}

                {/* ── Sex employees ──────────────────────────────────────────
                    People, so they live here beside the PIN sellers rather than in
                    Sexlər — that tab is about the sex itself: its name, its printer,
                    what it makes. */}
                {/* A shop has no kitchen, so no kitchen staff. */}
                <div className={`flex items-center justify-between gap-3 pt-6 mt-2 border-t border-stone-200 ${isShop ? 'hidden' : ''}`}>
                  <div>
                    <p className="text-sm font-semibold text-stone-600">Sex əməkdaşları · {employees.length}</p>
                    <p className="text-xs text-stone-400 mt-0.5">Öz hesabı ilə daxil olur, yalnız öz sexinin hazırlayacağı yeməkləri görür</p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingEmp(null);
                      setEName(''); setEUsername(''); setEPassword('');
                      setEStationId(stations[0]?.id ?? '');
                      setEError(''); setShowEmpForm(true);
                    }}
                    disabled={stations.length === 0}
                    title={stations.length === 0 ? 'Əvvəlcə sex əlavə edin' : undefined}
                    className="flex items-center gap-2 bg-primary-800 hover:bg-primary-900 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium px-4 py-2 rounded-lg shadow-sm transition-colors shrink-0"
                  >
                    <Plus className="w-4 h-4" /> Sex əməkdaşı
                  </button>
                </div>

                {isShop ? null : stations.length === 0 ? (
                  // Nothing to attach an employee to. Say so rather than offering a
                  // form whose only dropdown would be empty.
                  <div className="bg-white rounded-lg border border-stone-200 p-10 text-center">
                    <ChefHat className="w-8 h-8 mx-auto mb-3 text-stone-200" />
                    <p className="text-sm text-stone-500">Əvvəlcə sex yaradın</p>
                    <p className="text-xs text-stone-400 mt-1">Menyu → Sexlər bölməsindən Mətbəx, Bar və s. əlavə edin</p>
                  </div>
                ) : employees.length === 0 ? (
                  <div className="bg-white rounded-lg border border-stone-200 p-10 text-center">
                    <ChefHat className="w-8 h-8 mx-auto mb-3 text-stone-200" />
                    <p className="text-sm text-stone-500">Sex əməkdaşı yoxdur</p>
                    <p className="text-xs text-stone-400 mt-1">Əlavə etdikdən sonra öz hesabı ilə daxil olub hazırlanacaqları görəcək</p>
                  </div>
                ) : employees.map(e => {
                  const st = stations.find(s => s.id === e.stationId);
                  return (
                    <div key={e.id} className="bg-white rounded-lg border border-stone-200 px-4 py-3 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-stone-100 flex items-center justify-center text-stone-500 shrink-0">
                        <ChefHat className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-stone-800 truncate">{e.name}</p>
                        <p className="text-xs text-stone-500 truncate">@{e.username}</p>
                      </div>
                      {/* The sex was deleted under them — they can log in but have
                          nothing to prepare, so it can't be left looking normal. */}
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${st ? 'bg-primary-50 text-primary-800' : 'bg-red-50 text-red-600'}`}>
                        {st?.name ?? 'Sex silinib'}
                      </span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${e.active ? 'bg-green-100 text-green-700' : 'bg-stone-100 text-stone-600'}`}>
                        {e.active ? 'Aktiv' : 'Deaktiv'}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => {
                            setEditingEmp(e);
                            setEName(e.name); setEUsername(e.username); setEPassword('');
                            setEStationId(e.stationId ?? stations[0]?.id ?? '');
                            setEError(''); setShowEmpForm(true);
                          }}
                          title="Düzəlt"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={async () => { await toggleUserActive(e.id, !e.active); reloadEmployees(); }}
                          title={e.active ? 'Deaktiv et' : 'Aktiv et'}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 transition-colors"
                        >
                          {e.active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => setDialog({
                            title: 'Əməkdaşı sil?',
                            message: <><span className="font-medium text-stone-700">&ldquo;{e.name}&rdquo;</span> və hesabı silinəcək. Bir daha daxil ola bilməyəcək.</>,
                            onConfirm: async () => {
                              const err = await deleteUser(e.id);
                              if (err) setDialog({ title: 'Silinmədi', message: err });
                              else reloadEmployees();
                            },
                          })}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-red-50 hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          {/* ── ANBAR ──────────────────────────────────────────────────── */}
          {/* ── MALİYYƏ ────────────────────────────────────────────────── */}
          {tab === 'maliyye' && (
            <div className="max-w-6xl">
              <FinancePanel setDialog={setDialog} bizSettings={bizSettings} />
            </div>
          )}

          {tab === 'anbar' && (
            <div className="max-w-3xl">
              <AnbarPanel setDialog={setDialog} shop={isShop} />
            </div>
          )}

          {/* ── TƏNZİMLƏMƏLƏR ──────────────────────────────────────────── */}
          {tab === 'settings' && (
            <div className="flex gap-0.5 bg-stone-100 rounded-lg p-0.5 w-fit max-w-full overflow-x-auto mb-4">
              {(isShop ? ['brendinq', 'girişlər'] as const : ['növlər', 'xidmət', 'brendinq', 'girişlər'] as const).map(s => (
                <button key={s} onClick={() => router.replace(s === 'girişlər' ? '/admin?tab=settings&sub=girisler' : s === 'xidmət' ? '/admin?tab=settings&sub=xidmet' : s === 'brendinq' ? '/admin?tab=settings&sub=brendinq' : '/admin?tab=settings')}
                  className={`shrink-0 whitespace-nowrap px-4 py-1.5 rounded-md text-sm font-semibold transition-colors ${settingsSub === s ? 'bg-white shadow-sm text-stone-800' : 'text-stone-600 hover:text-stone-800'}`}>
                  {s === 'növlər' ? 'Sifariş növləri' : s === 'xidmət' ? 'Xidmət haqqı' : s === 'brendinq' ? 'Brendinq' : 'Girişlər'}
                </button>
              ))}
            </div>
          )}
          {/* Sifariş növləri. Masa and Çatdırılma flip the same flags as the
              Masalar and Kuryerlər switches. */}
          {tab === 'settings' && settingsSub === 'brendinq' && (
            <div className="max-w-3xl space-y-4">{brandingBlock}</div>
          )}
          {tab === 'settings' && settingsSub === 'növlər' && (
            <OrderTypesPanel
              tablesOn={tablesOn}
              deliveryOn={deliveryOn}
              slug={companySlug}
              tables={tables}
              halls={halls}
              onTablesOn={async next => {
                setTablesToggleBusy(true);
                setTablesOn(next);
                await setTablesEnabled(next);
                setTablesToggleBusy(false);
              }}
              onDeliveryOn={async next => {
                setDeliveryToggleBusy(true);
                setDeliveryOn(next);
                await setDeliveryEnabled(next);
                setDeliveryToggleBusy(false);
              }}
            />
          )}

          {tab === 'settings' && settingsSub === 'xidmət' && (
            <ServiceChargePanel tablesOn={tablesOn} deliveryOn={deliveryOn} />
          )}

          {/* ── KURYERLƏR ──────────────────────────────────────────────── */}
          {tab === 'couriers' && (
            <div className="max-w-3xl space-y-4">
              {/* The module switch, same shape as Masa rejimi. Turning it off
                  takes çatdırılma off the seller's screens; the riders, their
                  debts and their history stay exactly where they are. */}
              <div className="bg-white rounded-lg border border-stone-200 px-4 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-stone-800">Çatdırılma</p>
                  <p className="text-xs text-stone-500">
                    {deliveryOn
                      ? 'Satıcılar kuryer sifarişi yarada bilir'
                      : 'Deaktivdir — satıcı panelində çatdırılma görünmür'}
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const next = !deliveryOn;
                    setDeliveryToggleBusy(true);
                    setDeliveryOn(next);
                    await setDeliveryEnabled(next);
                    setDeliveryToggleBusy(false);
                  }}
                  disabled={deliveryToggleBusy}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${deliveryOn ? 'bg-primary-800' : 'bg-stone-300'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${deliveryOn ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              {deliveryOn ? (
                <CourierPanel setDialog={setDialog} bizSettings={bizSettings} />
              ) : (
                <div className="bg-white rounded-lg border border-stone-200 p-12 text-center">
                  <Bike className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">Çatdırılma deaktivdir. Satıcı panelində kuryer sifarişi yaradıla bilmir.</p>
                </div>
              )}
            </div>
          )}

          {/* ── GİRİŞLƏR (under Tənzimləmələr) ─────────────────────────── */}
          {tab === 'settings' && settingsSub === 'girişlər' && (
            <div className="max-w-3xl space-y-4">
              {!loginsLoaded && (
                <div className="bg-white rounded-lg border border-stone-200 p-16 text-center">
                  <p className="text-sm text-stone-500">Yüklənir…</p>
                </div>
              )}

              {loginsLoaded && loginEvents.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 p-16 text-center">
                  <Globe className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">Hələ giriş qeydi yoxdur</p>
                  <p className="text-xs text-stone-400 mt-1">Növbəti girişlərdən etibarən burada görünəcək</p>
                </div>
              )}

              {loginsLoaded && loginEvents.length > 0 && (
                <div className="bg-white rounded-lg border border-stone-200 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs text-stone-500 border-b border-stone-100">
                          <th className="px-4 py-3 font-medium">İstifadəçi</th>
                          <th className="px-4 py-3 font-medium">Vaxt</th>
                          <th className="px-4 py-3 font-medium">IP ünvanı</th>
                          <th className="px-4 py-3 font-medium">Cihaz</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loginEvents.map(e => {
                          const d = new Date(e.createdAt);
                          return (
                            <tr key={e.id} className="border-b border-stone-50 last:border-0">
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-full bg-primary-100 flex items-center justify-center text-primary-900 text-xs font-semibold shrink-0">
                                    {e.name[0]?.toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-semibold text-stone-800 truncate">{e.name}</p>
                                    <p className="text-xs text-stone-500">{ROLE_LABELS[e.role] ?? e.role}{e.username ? ` · @${e.username}` : ''}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-stone-600 whitespace-nowrap">
                                {formatDayMonthTime(d)}
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-stone-600 whitespace-nowrap">{e.ip ?? '—'}</td>
                              <td className="px-4 py-3 text-stone-600 whitespace-nowrap">{deviceLabel(e.userAgent)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {loginsLoaded && loginEvents.length > 0 && (
                <p className="text-xs text-stone-400">Eyni Wi-Fi şəbəkəsindəki bütün cihazlar eyni IP ilə görünür. Son 200 giriş göstərilir.</p>
              )}
            </div>
          )}

          {/* ── TABLES ─────────────────────────────────────────────────── */}
          {tab === 'tables' && (
            <div className="max-w-3xl space-y-4">
              {/* Brendinq is in Tənzimləmələr for everyone. */}
              {/* ── QR & Onlayn ── */}
              <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider px-1">QR &amp; Onlayn</p>

              {(companySlug || tablesOn || isShop) && (
              <div className="bg-white rounded-lg border border-stone-200 divide-y divide-stone-100 overflow-hidden">
              {companySlug && (
                <div className="bg-primary-50 px-4 py-3 flex items-center gap-3">
                  <Globe className="w-4 h-4 text-primary-700 shrink-0" />
                  <p className="text-xs text-primary-800 font-medium truncate flex-1">{typeof window !== 'undefined' ? window.location.origin : ''}/{companySlug}/menu</p>
                  <button
                    onClick={() => navigator.clipboard.writeText(`${window.location.origin}/${companySlug}/menu`)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-primary-200 text-primary-700 transition-colors shrink-0"
                    title="Kopyala"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <a
                    href={`/${companySlug}/menu`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-primary-200 text-primary-700 transition-colors shrink-0"
                    title="Aç"
                  >
                    <Link className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {(tablesOn || isShop) && (
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-stone-800">QR sifariş</p>
                    <p className="text-xs text-stone-500">
                      {qrOn
                        ? 'Müştərilər QR kod ilə sifariş verə bilir'
                        : 'Deaktivdir — QR kodlar işləmir'}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      const next = !qrOn;
                      setQrToggleBusy(true);
                      setQrOn(next);
                      await setQrEnabled(next);
                      if (next && menuOnly) {
                        setMenuOnlyState(false);
                        await setMenuOnly(false);
                      }
                      setQrToggleBusy(false);
                    }}
                    disabled={qrToggleBusy}
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${qrOn ? 'bg-primary-800' : 'bg-stone-300'}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${qrOn ? 'translate-x-5' : ''}`} />
                  </button>
                </div>
              )}

              {(tablesOn || isShop) && (
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-stone-800">Yalnız menyu baxışı</p>
                    <p className="text-xs text-stone-500">
                      {menuOnly
                        ? 'Müştərilər menyuya baxa bilir, sifariş verə bilmir'
                        : 'Deaktivdir — müştərilər sifariş verə bilir'}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      const next = !menuOnly;
                      setMenuOnlyBusy(true);
                      setMenuOnlyState(next);
                      await setMenuOnly(next);
                      if (next && qrOn) {
                        setQrOn(false);
                        await setQrEnabled(false);
                      }
                      setMenuOnlyBusy(false);
                    }}
                    disabled={menuOnlyBusy}
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${menuOnly ? 'bg-primary-800' : 'bg-stone-300'}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${menuOnly ? 'translate-x-5' : ''}`} />
                  </button>
                </div>
              )}
              </div>
              )}

              {/* A shop has no tables: only the online menu is left on this tab. */}
              {!isShop && (<>
              {/* ── Masalar ── */}
              <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider px-1 pt-6">Masalar</p>

              <div className="bg-white rounded-lg border border-stone-200 px-4 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-stone-800">Masa rejimi</p>
                  <p className="text-xs text-stone-500">
                    {tablesOn
                      ? 'Satıcılar sifariş üçün masa seçir'
                      : 'Deaktivdir — satıcılar masa seçmədən birbaşa məhsul seçir'}
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const next = !tablesOn;
                    setTablesToggleBusy(true);
                    setTablesOn(next);
                    await setTablesEnabled(next);
                    setTablesToggleBusy(false);
                  }}
                  disabled={tablesToggleBusy}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${tablesOn ? 'bg-primary-800' : 'bg-stone-300'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${tablesOn ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              {!tablesOn && (
                <div className="bg-white rounded-lg border border-stone-200 p-12 text-center">
                  <LayoutDashboard className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">Masalar deaktivdir. Satıcı panelində sifarişlər masa seçilmədən yaradılır.</p>
                </div>
              )}

              {tablesOn && (<>
              {/* Zal seçici — hər zalın öz planı var */}
              <div className="bg-white rounded-lg border border-stone-200 px-4 py-3 flex items-center gap-2 flex-wrap">
                <select
                  value={activeHallId ?? ''}
                  onChange={e => {
                    if (e.target.value === '__new') { setHallName(''); setShowHallForm('create'); return; }
                    setActiveHallId(e.target.value);
                    setSelectedTableId(null);
                  }}
                  className="border border-stone-200 rounded-lg px-3 py-2 text-sm font-semibold text-stone-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
                >
                  {halls.length === 0 && <option value="">Zal yoxdur</option>}
                  {halls.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
                  <option value="__new">＋ Zal əlavə et</option>
                </select>
                {activeHall && (
                  <>
                    <button
                      onClick={() => moveHall(-1)}
                      disabled={halls[0]?.id === activeHall.id}
                      title="Sola köçür"
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => moveHall(1)}
                      disabled={halls[halls.length - 1]?.id === activeHall.id}
                      title="Sağa köçür"
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => { setHallName(activeHall.name); setShowHallForm('rename'); }}
                      title="Zalın adını dəyiş"
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={removeHall}
                      title="Zalı sil"
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-red-50 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <span className="ml-auto text-xs text-stone-400">{halls.length} zal · {tables.length} masa</span>
              </div>

              {halls.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 p-16 text-center">
                  <LayoutDashboard className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500 mb-4">Zal yoxdur — masaları yerləşdirmək üçün əvvəlcə zal əlavə edin</p>
                  <button
                    onClick={() => { setHallName(''); setShowHallForm('create'); }}
                    className="inline-flex items-center gap-2 bg-primary-800 hover:bg-primary-900 text-white text-sm font-medium px-4 py-2 rounded-lg shadow-sm transition-colors"
                  >
                    <Plus className="w-4 h-4" /> Zal əlavə et
                  </button>
                </div>
              )}

              {halls.length > 0 && (<>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <p className="text-sm font-semibold text-stone-600">{hallTables.length} masa</p>
                  <div className="flex bg-stone-100 rounded-lg p-0.5 gap-0.5">
                    <button onClick={() => setTableView('floor')} className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${tableView === 'floor' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-500 hover:text-stone-600'}`}>Plan</button>
                    <button onClick={() => setTableView('list')} className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${tableView === 'list' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-500 hover:text-stone-600'}`}>Siyahı</button>
                  </div>
                </div>
                {/* One click adds the next number, as in Poster; the ✎ on the
                    table renames it. */}
                <button
                  disabled={tSaving}
                  onClick={async () => {
                    setTSaving(true);
                    // A small square; double-click or the corner handle shapes it after.
                    const name = nextTableName(hallTables.map(t => t.name));
                    const err = await createTable(name, 4, 'rect', 70, 70, activeHallId);
                    if (err) { setDialog({ title: 'Xəta', message: err }); setTSaving(false); return; }
                    // A failed reload keeps the list on screen, not a blank one.
                    await placeNewTable(name, null);
                    setTSaving(false);
                  }}
                  className="flex items-center gap-2 bg-primary-800 hover:bg-primary-900 disabled:opacity-60 text-white text-sm font-medium px-4 py-2 rounded-lg shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4" /> Masa əlavə et
                </button>
              </div>

              {hallTables.length === 0 && (
                <div className="bg-white rounded-lg border border-stone-200 p-16 text-center">
                  <LayoutDashboard className="w-10 h-10 mx-auto mb-3 text-stone-200" />
                  <p className="text-sm text-stone-500">Bu zalda masa yoxdur</p>
                </div>
              )}

              {/* Floor plan / canvas view */}
              {tableView === 'floor' && hallTables.length > 0 && (
                <div className="bg-white rounded-lg border border-stone-200 overflow-hidden">
                  <div className="flex items-center gap-4 px-4 py-3 border-b border-stone-50 text-xs text-stone-500">
                    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-green-400 inline-block" />Boş</span>
                    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-red-400 inline-block" />Dolu</span>
                    <span className="ml-auto text-stone-400">Masaları sürükləyərək yerini dəyiş</span>
                    {tableSavedToast && (
                      <span className="ml-2 text-xs text-green-600 font-medium transition-opacity">✓ Saxlanıldı</span>
                    )}
                  </div>
                  <div className="overflow-auto">
                  <div
                    ref={canvasRef}
                    className="relative bg-[#f9f9f7] select-none"
                    style={{ height: 480, minWidth: 640, backgroundImage: 'radial-gradient(circle, #e5e7eb 1px, transparent 1px)', backgroundSize: '24px 24px' }}
                    onClick={() => setSelectedTableId(null)}
                  >
                    {alignGuides.map((g, i) => (
                      <div key={i} className="absolute pointer-events-none z-10"
                        style={g.type === 'h'
                          ? { left: 0, right: 0, top: g.pos, height: 1, background: '#6366f1', opacity: 0.7 }
                          : { top: 0, bottom: 0, left: g.pos, width: 1, background: '#6366f1', opacity: 0.7 }
                        }
                      />
                    ))}
                    {hallTables.map((t, idx) => {
                      const busy = orders.some(o => o.tableNumber === t.id && isOrderOpen(o));
                      const activeOrder = orders.find(o => o.tableNumber === t.id && isOrderOpen(o));
                      const isSelected = selectedTableId === t.id;
                      const { x, y, w, h } = tableBox(t, idx);
                      const activeStatus = activeOrder?.status;
                      const statusColor = (activeStatus && STATUS_DOTS[activeStatus]) || '';
                      return (
                        <div
                          key={t.id}
                          style={{
                            left: x, top: y, width: w, height: h,
                            borderRadius: tableRadius(t.shape, w, h),
                            cursor: dragging?.id === t.id ? 'grabbing' : 'grab',
                          }}
                          className={`absolute flex flex-col items-center justify-center border-2 transition-shadow ${
                            isSelected ? 'shadow-xl' : 'shadow-sm hover:shadow-md'
                          } ${busy ? 'bg-red-50 border-red-300' : 'bg-white border-stone-200'}`}
                          onMouseDown={e => handleTableDragStart(e, { ...t, x, y, w, h })}
                          onClick={e => { e.stopPropagation(); setSelectedTableId(t.id); }}
                          onDoubleClick={e => { e.stopPropagation(); handleTableToggleShape({ ...t, x, y, w, h }); }}
                          title="İki dəfə klik: dairəvi / dördbucaq"
                        >
                          <div
                            onMouseDown={e => handleTableResizeStart(e, { ...t, x, y, w, h })}
                            onDoubleClick={e => e.stopPropagation()}
                            className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5"
                          >
                            <span className="block w-2 h-2 border-r-2 border-b-2 border-stone-400" />
                          </div>
                          {isSelected && (
                            // Below the table when it sits at the top of the board: above, the board's edge cut the buttons off.
                            <div className={`absolute ${y < 32 ? '-bottom-8' : '-top-7'} left-1/2 -translate-x-1/2 z-20 flex gap-1 bg-white rounded-lg shadow border border-stone-100 px-1.5 py-1`}>
                              <button onClick={e => { e.stopPropagation(); setQrTable(t); }} className="w-5 h-5 flex items-center justify-center text-stone-500 hover:text-primary-700"><QrCode className="w-3 h-3" /></button>
                              <button onClick={e => { e.stopPropagation(); duplicateTable({ ...t, x, y, w, h }); }} onMouseDown={e => e.stopPropagation()} title="Kopyala" className="w-5 h-5 flex items-center justify-center text-stone-500 hover:text-primary-700"><Copy className="w-3 h-3" /></button>
                              <button onClick={e => { e.stopPropagation(); setEditingTable(t); setTName(t.name); setTShape(t.shape ?? 'rect'); setTHallId(t.hallId ?? activeHallId ?? ''); setShowTableForm(true); }} className="w-5 h-5 flex items-center justify-center text-stone-500 hover:text-primary-700"><Pencil className="w-3 h-3" /></button>
                              <button onClick={e => { e.stopPropagation(); if (busy) { setDialog({ title: 'Silinmədi', message: 'Aktiv sifarişi olan masanı silmək olmaz.' }); return; } setDialog({ title: 'Masanı sil?', message: <><span className="font-medium text-stone-700">&ldquo;{t.name}&rdquo;</span> silinəcək.</>, onConfirm: () => deleteTable(t.id).then(err => { if (err) setDialog({ title: 'Silinmədi', message: err }); else setTables(prev => prev.filter(x => x.id !== t.id)); }) }); }} className="w-5 h-5 flex items-center justify-center text-stone-500 hover:text-red-500"><Trash2 className="w-3 h-3" /></button>
                            </div>
                          )}
                          <span className={`text-xs font-semibold ${busy ? 'text-red-600' : 'text-stone-600'}`}>{t.name}</span>
                          {busy && activeOrder && (
                            <>
                              <span className={`text-[9px] font-semibold text-white px-1.5 py-0.5 rounded-full mt-0.5 ${statusColor}`}>{activeOrder.status}</span>
                              <span className="text-[10px] font-semibold text-red-500 mt-0.5">{orderTotal(activeOrder).toFixed(2)} ₼</span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  </div>
                </div>
              )}

              {/* List view */}
              {tableView === 'list' && hallTables.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {hallTables.map(t => {
                    const busy = orders.some(o => o.tableNumber === t.id && isOrderOpen(o));
                    return (
                      <div key={t.id} className="bg-white rounded-lg border border-stone-200 px-4 py-3 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-primary-50 flex items-center justify-center text-primary-800 font-semibold text-sm shrink-0">
                          {t.id}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-stone-800 truncate">{t.name}</p>
                        </div>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${busy ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-700'}`}>
                          {busy ? 'Dolu' : 'Boş'}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button onClick={() => setQrTable(t)} title="QR kod" className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors">
                            <QrCode className="w-4 h-4" />
                          </button>
                          <button onClick={() => { setEditingTable(t); setTName(t.name); setTShape(t.shape ?? 'rect'); setTHallId(t.hallId ?? activeHallId ?? ''); setShowTableForm(true); }} title="Düzəlt" className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-primary-700 transition-colors">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              if (busy) { setDialog({ title: 'Silinmədi', message: 'Aktiv sifarişi olan masanı silmək olmaz.' }); return; }
                              setDialog({
                                title: 'Masanı sil?',
                                message: <><span className="font-medium text-stone-700">&ldquo;{t.name}&rdquo;</span> silinəcək.</>,
                                onConfirm: () => deleteTable(t.id).then(err => {
                                  if (err) setDialog({ title: 'Silinmədi', message: err });
                                  else setTables(prev => prev.filter(x => x.id !== t.id));
                                }),
                              });
                            }}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-stone-500 hover:bg-red-50 hover:text-red-500 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              </>)}
              </>)}
              </>)}
            </div>
          )}

        </main>
      </div>

      {/* ── Edit payment modal ──────────────────────────────────────────── */}
      {editingPaymentOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white rounded-t-2xl sm:rounded-xl shadow-xl p-6 w-full sm:max-w-sm">
            <h3 className="font-semibold text-lg text-stone-800 mb-1">Ödənişi düzəlt</h3>
            <p className="text-sm text-stone-600 mb-4">
              №{orderLabel(editingPaymentOrder)} · {editingPaymentOrder.sellerName} · {editableTotal(editingPaymentOrder).toFixed(2)} ₼
            </p>
            <div className="space-y-3 mb-5">
              <div>
                <label className="text-xs font-semibold text-stone-600 uppercase tracking-wide block mb-1">Nağd ödəniş</label>
                <div className="flex items-center border border-stone-200 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-primary-300">
                  <input
                    type="number" min="0" step="0.01"
                    value={editPaymentCash}
                    onChange={e => {
                      const val = e.target.value;
                      setEditPaymentCash(val);
                      setEditPaymentError('');
                      const cash = parseFloat(val) || 0;
                      const total = editableTotal(editingPaymentOrder);
                      const remaining = Math.max(0, total - cash);
                      setEditPaymentCard(remaining % 1 === 0 ? String(remaining) : remaining.toFixed(2));
                    }}
                    className="flex-1 px-3 py-2.5 text-sm focus:outline-none"
                    autoFocus
                  />
                  <span className="px-3 text-stone-400 text-sm">₼</span>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-stone-600 uppercase tracking-wide block mb-1">Kartla ödəniş</label>
                <div className="flex items-center border border-stone-200 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-primary-300">
                  <input
                    type="number" min="0" step="0.01"
                    value={editPaymentCard}
                    onChange={e => {
                      const val = e.target.value;
                      setEditPaymentCard(val);
                      setEditPaymentError('');
                      const card = parseFloat(val) || 0;
                      const total = editableTotal(editingPaymentOrder);
                      const remaining = Math.max(0, total - card);
                      setEditPaymentCash(remaining % 1 === 0 ? String(remaining) : remaining.toFixed(2));
                    }}
                    className="flex-1 px-3 py-2.5 text-sm focus:outline-none"
                  />
                  <span className="px-3 text-stone-400 text-sm">₼</span>
                </div>
              </div>
            </div>
            {editPaymentError && (
              <p className="text-red-500 text-sm mb-4">{editPaymentError}</p>
            )}
            <div className="flex gap-2">
              <button onClick={() => { setEditingPaymentOrder(null); setEditPaymentError(''); }} className="flex-1 py-3 rounded-lg border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">Ləğv et</button>
              <button
                disabled={editPaymentBusy}
                onClick={async () => {
                  if (!editingPaymentOrder || editPaymentBusy) return;
                  const cash = parseFloat(editPaymentCash) || 0;
                  const card = parseFloat(editPaymentCard) || 0;
                  const total = editableTotal(editingPaymentOrder);
                  if (isCourierOrder(editingPaymentOrder)) {
                    // The rider's money is fixed; only how it is split may change.
                    if (Math.abs(cash + card - total) > 0.005) {
                      setEditPaymentError(`Nəğd + kart ${total.toFixed(2)} ₼ olmalıdır.`);
                      return;
                    }
                    setEditPaymentError('');
                    setEditPaymentBusy(true);
                    const err = await editCourierOrderSplit(editingPaymentOrder.id, cash, card, getSession()?.name ?? '');
                    if (err) {
                      setEditPaymentError(/legacy_payment/.test(err)
                        ? 'Bu sifarişin pulu köhnə qaydada qəbul olunub. Kuryerin ödənişlərindən düzəldin.'
                        : 'Alınmadı. Yenidən cəhd edin.');
                    } else {
                      patchOrder(editingPaymentOrder.id, o => ({ ...o, courierCash: cash || undefined, courierCard: card || undefined }));
                      setEditingPaymentOrder(null);
                    }
                    setEditPaymentBusy(false);
                    return;
                  }
                  if (paymentTooMuch(cash, card, total)) {
                    setEditPaymentError(`Nəğd + kart (${(cash + card).toFixed(2)} ₼) sifarişin məbləğindən (${total.toFixed(2)} ₼) çox ola bilməz.`);
                    return;
                  }
                  setEditPaymentError('');
                  setEditPaymentBusy(true);
                  const ok = await editOrderPayment(editingPaymentOrder.id, cash, card);
                  if (ok) {
                    patchOrder(editingPaymentOrder.id, o => ({ ...o, cashAmount: cash, cardAmount: card, changeAmount: 0 }));
                    setEditingPaymentOrder(null);
                    setEditPaymentError('');
                  }
                  setEditPaymentBusy(false);
                }}
                className="flex-1 py-3 rounded-lg bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white font-semibold text-sm active:scale-95 transition-colors flex items-center justify-center gap-2"
              >
                {editPaymentBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Tətbiq et
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Cancel order modal ──────────────────────────────────────────── */}
      {cancellingOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center z-50">
          <div className="bg-white rounded-t-2xl sm:rounded-xl shadow-xl p-6 w-full sm:max-w-sm">
            <h3 className="font-semibold text-lg text-stone-800 mb-1">Sifarişi ödənişsiz bağla</h3>
            <p className="text-sm text-stone-600 mb-4">
              №{orderLabel(cancellingOrder)} · {cancellingOrder.sellerName} · {orderTotal(cancellingOrder).toFixed(2)} ₼
            </p>
            <p className="text-xs font-semibold text-stone-600 uppercase tracking-wide mb-2">Səbəb</p>
            <div className="flex flex-wrap gap-2 mb-4">
              {CANCEL_REASONS.map(r => (
                <button
                  key={r}
                  onClick={() => setCancelReason(r)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium border-2 transition-colors active:scale-95 ${cancelReason === r ? 'border-red-400 bg-red-50 text-red-600' : 'border-stone-200 text-stone-600 hover:border-stone-300'}`}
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
                className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 mb-4"
                autoFocus
              />
            )}
            <div className="flex gap-2">
              <button onClick={() => setCancellingOrder(null)} className="flex-1 py-3 rounded-lg border border-stone-200 text-sm text-stone-600 hover:bg-stone-50">İmtina</button>
              <button
                onClick={confirmCancelOrder}
                disabled={cancelBusy || !cancelReason || (cancelReason === 'Digər' && !cancelOtherText.trim())}
                className="flex-1 py-3 rounded-lg bg-red-500 hover:bg-red-600 disabled:opacity-40 text-white font-semibold text-sm active:scale-95 transition-colors flex items-center justify-center gap-2"
              >
                {cancelBusy && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Ödənişsiz bağla
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Create / Edit table modal ───────────────────────────────────── */}
      {showTableForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-stone-800">{editingTable ? 'Masanı düzəlt' : 'Yeni masa'}</h3>
              <button onClick={() => setShowTableForm(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async e => {
                e.preventDefault();
                setTSaving(true);
                // Seats are no longer asked (2026-10-25, Natiq: the name is
                // enough); a table keeps what it had, a new one gets 4.
                const cap = editingTable?.capacity ?? 4;
                // A table resized on the board keeps its size when only its name
                // changes; picking another shape here starts it fresh.
                const keepSize = editingTable && editingTable.shape === tShape && editingTable.w && editingTable.h;
                const sw = keepSize ? editingTable.w! : tShape === 'round' ? 90 : tShape === 'rect-v' ? 70 : 100;
                const sh = keepSize ? editingTable.h! : tShape === 'round' ? 90 : tShape === 'rect-v' ? 100 : 70;
                if (editingTable) {
                  const targetHall = tHallId || editingTable.hallId || activeHallId;
                  const err = await updateTable(editingTable.id, tName.trim(), cap)
                    ?? await updateTableLayout(editingTable.id, editingTable.x ?? 20, editingTable.y ?? 20, sw, sh, tShape)
                    ?? (targetHall && targetHall !== editingTable.hallId ? await moveTableToHall(editingTable.id, targetHall) : null);
                  if (err) { setDialog({ title: 'Saxlanmadı', message: err }); setTSaving(false); return; }
                  setTables(prev => prev.map(x => x.id === editingTable.id ? { ...x, name: tName.trim(), capacity: cap, shape: tShape, w: sw, h: sh, hallId: targetHall ?? undefined } : x));
                } else {
                  const err = await createTable(tName.trim(), cap, tShape, sw, sh, activeHallId);
                  if (err) { setDialog({ title: 'Xəta', message: err }); setTSaving(false); return; }
                  // A failed reload keeps the list on screen, not a blank one.
                  const fresh = await fetchTablesOrNull();
                  if (fresh) setTables(fresh);
                }
                setTSaving(false);
                setShowTableForm(false);
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-xs font-medium text-stone-600 block mb-1">Ad</label>
                <input
                  value={tName}
                  onChange={e => setTName(e.target.value)}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="Masa 1"
                  required
                />
              </div>
              {editingTable && halls.length > 1 && (
                <div>
                  <label className="text-xs font-medium text-stone-600 block mb-1">Zal</label>
                  <select
                    value={tHallId}
                    onChange={e => setTHallId(e.target.value)}
                    className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    {halls.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-stone-600 block mb-2">Forma</label>
                <div className="flex gap-2">
                  {([
                    { value: 'rect' as const,   label: 'Üfüqi',   w: 'w-6', h: 'h-4', round: false },
                    { value: 'rect-v' as const, label: 'Şaquli',  w: 'w-4', h: 'h-6', round: false },
                    { value: 'round' as const,  label: 'Dairəvi', w: 'w-5', h: 'h-5', round: true },
                  ]).map(s => (
                    <button key={s.value} type="button" onClick={() => setTShape(s.value)}
                      className={`flex-1 py-2 rounded-lg border-2 text-xs font-medium transition-colors flex flex-col items-center justify-center gap-1.5 ${tShape === s.value ? 'border-primary-600 bg-primary-50 text-primary-800' : 'border-stone-200 text-stone-500 hover:border-stone-300'}`}>
                      <span className={`inline-block border-2 ${s.w} ${s.h} ${s.round ? 'rounded-full' : 'rounded-sm'} ${tShape === s.value ? 'border-primary-600' : 'border-stone-300'}`} />
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="submit"
                disabled={tSaving}
                className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors mt-2"
              >
                {tSaving ? 'Saxlanır...' : editingTable ? 'Yadda saxla' : 'Yarat'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── Create / rename hall modal ──────────────────────────────────── */}
      {showHallForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-stone-800">{showHallForm === 'rename' ? 'Zalın adı' : 'Yeni zal'}</h3>
              <button onClick={() => setShowHallForm(null)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitHallForm} className="space-y-3">
              <div>
                <label className="text-xs font-medium text-stone-600 block mb-1">Zalın adı</label>
                <input
                  value={hallName}
                  onChange={e => setHallName(e.target.value)}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="Əsas zal"
                  autoFocus
                  required
                />
              </div>
              <button
                type="submit"
                disabled={hallSaving}
                className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors mt-2"
              >
                {hallSaving ? 'Saxlanır...' : showHallForm === 'rename' ? 'Yadda saxla' : 'Əlavə et'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── QR code modal ──────────────────────────────────────────────── */}
      {qrTable && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-xs shadow-xl text-center">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-stone-800">{qrTable.name} — QR Kod</h3>
              <div className="flex items-center gap-2">
                <button onClick={handlePrintQr} title="Çap et" className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100 hover:bg-primary-100 hover:text-primary-800 transition-colors">
                  <Printer className="w-4 h-4" />
                </button>
                <button onClick={() => setQrTable(null)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div ref={qrRef} className="flex justify-center p-4 bg-white rounded-lg border border-stone-200">
              <QRCode value={`${typeof window !== 'undefined' ? window.location.origin : ''}/${companySlug}/menu?table=${qrTable.id}`} size={180} />
            </div>
            <p className="text-xs text-stone-500 mt-3">/{companySlug}/menu?table={qrTable.id}</p>
          </div>
        </div>
      )}

      {/* ── Create / Edit user modal ────────────────────────────────────── */}
      {showEmpForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-stone-800">{editingEmp ? 'Sex əməkdaşını düzəlt' : 'Yeni sex əməkdaşı'}</h3>
              <button onClick={() => setShowEmpForm(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async e => {
                e.preventDefault();
                if (eSaving) return;
                const name = eName.trim();
                const username = eUsername.trim();
                if (!name) { setEError('Ad boş ola bilməz'); return; }
                if (!/^[a-z0-9_.-]{2,30}$/i.test(username)) { setEError('İstifadəçi adı 2-30 simvol: hərf, rəqəm, . _ -'); return; }
                if (!editingEmp && ePassword.length < 6) { setEError('Şifrə ən azı 6 simvol olmalıdır'); return; }
                if (ePassword && ePassword.length < 6) { setEError('Şifrə ən azı 6 simvol olmalıdır'); return; }
                if (!eStationId) { setEError('Sex seçin'); return; }
                setESaving(true);
                const err = editingEmp
                  ? await updateEmployee(editingEmp.id, {
                      name, username, stationId: eStationId,
                      ...(ePassword ? { password: ePassword } : {}),   // blank = leave the password alone
                    })
                  : await createEmployee(username, ePassword, name, eStationId);
                setESaving(false);
                if (err) { setEError(err); return; }
                setShowEmpForm(false);
                reloadEmployees();
              }}
              className="space-y-3"
            >
              <input
                value={eName}
                onChange={e => { setEName(e.target.value); setEError(''); }}
                placeholder="Ad, məsələn Rəşad"
                autoFocus
                className="w-full px-4 py-2.5 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-700/20 focus:border-primary-700"
              />
              <input
                value={eUsername}
                onChange={e => { setEUsername(e.target.value); setEError(''); }}
                placeholder="İstifadəçi adı, məsələn resad"
                autoCapitalize="none"
                autoCorrect="off"
                className="w-full px-4 py-2.5 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-700/20 focus:border-primary-700"
              />
              <input
                value={ePassword}
                onChange={e => { setEPassword(e.target.value); setEError(''); }}
                type="password"
                placeholder={editingEmp ? 'Yeni şifrə (boş = dəyişmir)' : 'Şifrə'}
                autoComplete="new-password"
                className="w-full px-4 py-2.5 border border-stone-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-700/20 focus:border-primary-700"
              />
              <div>
                <label className="block text-xs font-medium text-stone-500 mb-1">Sex</label>
                <select
                  value={eStationId}
                  onChange={e => { setEStationId(e.target.value); setEError(''); }}
                  className="w-full px-4 py-2.5 border border-stone-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-700/20 focus:border-primary-700"
                >
                  {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <p className="text-xs text-stone-400 mt-1">Yalnız bu sexin hazırlayacağı yeməkləri görəcək</p>
              </div>
              {eError && <p className="text-xs text-red-600">{eError}</p>}
              <button
                type="submit"
                disabled={eSaving}
                className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg transition-colors"
              >
                {eSaving ? 'Gözləyin…' : editingEmp ? 'Yadda saxla' : 'Əlavə et'}
              </button>
            </form>
          </div>
        </div>
      )}

      {showStaffForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-semibold text-stone-800">{editingStaff ? 'PIN əməkdaşını düzəlt' : 'Yeni PIN əməkdaşı'}</h3>
              <button onClick={() => setShowStaffForm(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async e => {
                e.preventDefault();
                setSError('');
                const name = sName.trim();
                // edit with empty PIN = keep the old one
                if ((sPin || !editingStaff) && !/^\d{4}$/.test(sPin)) { setSError(STAFF_ERRORS.bad_pin); return; }
                if (sPin && WEAK_PINS.has(sPin)) { setSError('Bu PIN çox sadədir, başqa PIN seçin'); return; }
                const card = sRole === 'manager' && sCard.trim() ? cardNumber(sCard) : null;
                if (sRole === 'manager' && sCard.trim() && !card) { setSError(STAFF_ERRORS.bad_card); return; }
                setSSaving(true);
                let err: string | null;
                if (editingStaff) {
                  err = await updateStaff(editingStaff.id, name, editingStaff.active, sRole);
                  if (!err && sPin) err = await setStaffPin(editingStaff.id, sPin);
                  // A card is a manager's: one who stops being a manager loses it.
                  // (Not by cardHash: an inactive manager's is not read, but still saved.)
                  const clear = sCardClear || (sRole !== 'manager' && editingStaff.role === 'manager');
                  if (!err && (card || clear)) err = await setStaffCard(editingStaff.id, card);
                } else {
                  const made = await createStaff(name, sPin, sRole, card ?? undefined);
                  err = made.error;
                  // Made, but the card was refused: keep the form on that person,
                  // so pressing save again fixes the card instead of making them twice.
                  if (err && made.id) {
                    const fresh = await fetchStaff();
                    setPinStaff(fresh);
                    setEditingStaff(fresh.find(x => x.id === made.id) ?? null);
                    setSPin('');
                  }
                }
                setSSaving(false);
                if (err) { setSError(staffErrorText(err)); return; }
                setPinStaff(await fetchStaff());
                setShowStaffForm(false);
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-xs font-medium text-stone-600 block mb-1">Ad</label>
                <input
                  value={sName}
                  onChange={e => setSName(e.target.value)}
                  className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="Tam ad"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600 block mb-1">
                  {editingStaff ? 'Yeni PIN' : 'PIN'}
                </label>
                <input
                  value={sPin}
                  onChange={e => setSPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  inputMode="numeric"
                  className={`w-full border rounded-lg px-3 py-2.5 text-sm tracking-[0.5em] font-mono focus:outline-none focus:ring-2 focus:ring-primary-500 ${sPin.length === 4 && WEAK_PINS.has(sPin) ? 'border-red-400 bg-red-50' : 'border-stone-200'}`}
                  placeholder={editingStaff ? 'Dəyişmək üçün daxil edin' : '4 rəqəm'}
                  required={!editingStaff}
                />
                {sPin.length === 4 && WEAK_PINS.has(sPin) && (
                  <p className="text-xs text-red-500 mt-1">Bu PIN çox sadədir — 1111, 1234 kimi ardıcıl PINlər qəbul edilmir</p>
                )}
              </div>
              <div>
                <label className="text-xs font-medium text-stone-600 block mb-1">Vəzifə</label>
                <div className="flex gap-0.5 bg-stone-100 rounded-lg p-0.5">
                  {/* A shop has no waiters; one already saved as Ofisiant still shows. */}
                  {(['seller', 'waiter', 'manager'] as const).filter(r => !(isShop && r === 'waiter' && sRole !== 'waiter')).map(r => (
                    <button key={r} type="button" onClick={() => setSRole(r)}
                      className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${sRole === r ? 'bg-white shadow-sm text-stone-800' : 'text-stone-600 hover:text-stone-800'}`}>
                      {ROLE_NAMES[r]}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-stone-400 mt-1">Menecer icazə tələb olunan işləri öz PIN-i ilə təsdiqləyir (İcazələr)</p>
              </div>
              {sRole === 'manager' && (
                <div>
                  <label className="text-xs font-medium text-stone-600 block mb-1">Təsdiq kartı</label>
                  {editingStaff?.cardHash && !sCardClear && !sCard ? (
                    <div className="flex items-center justify-between gap-2 border border-stone-200 rounded-lg px-3 py-2.5 text-sm">
                      <span className="flex items-center gap-2 text-stone-700"><CreditCard className="w-4 h-4 text-stone-400" /> Kart saxlanılıb</span>
                      <button type="button" onClick={() => setSCardClear(true)} className="text-xs font-semibold text-red-600 hover:text-red-700">Sil</button>
                    </div>
                  ) : (
                    <input
                      value={sCard}
                      onChange={e => { setSCard(e.target.value.replace(/[^\da-fA-F,.: -]/g, '').slice(0, 32)); setSError(''); }}
                      // The reader ends a tap with Enter: that must not send the form half-filled.
                      onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-500"
                      placeholder="Kartı oxuyucuya toxundurun və ya nömrəni yazın"
                    />
                  )}
                  <p className="text-xs text-stone-400 mt-1">İcazələrdə “Kart” seçilibsə, menecer kartı ilə təsdiqləyir. Kartın üzərindəki nömrə də olar, məsələn 0012677920. NFC kartın nömrəsi də olar, məsələn 04:A2:3B:1C.</p>
                </div>
              )}
              {sError && <p className="text-red-500 text-sm">{sError}</p>}
              <button
                type="submit"
                disabled={sSaving}
                className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-50 text-white font-semibold py-3 rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                {sSaving && <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                {editingStaff ? 'Yadda saxla' : 'Əlavə et'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── New category dialog ─────────────────────────────────────────── */}
      {/* ── Məhsul əlavə et window (lib/menu-add) ─────────────────────────── */}
      {addWin && (() => {
        const priceOk = typedPrice(addWin.price) !== null;
        const canAdd = addWin.name.trim() !== '' && priceOk && addWin.cat !== '' && !addWinBarcodeOwner;
        const withBarcode = isShop && barcodesLoaded;
        const field = 'w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
            <form onSubmit={e => { e.preventDefault(); submitAddWindow(); }} className="bg-white rounded-xl shadow-xl p-6 w-full max-w-sm space-y-3">
              <h3 className="text-base font-semibold text-stone-800">{quickAddPlaceholder(kindFilter, kind).replace(' adı…', '')}</h3>
              <label className="block">
                <span className="text-xs text-stone-500">Kateqoriya</span>
                <select value={addWin.cat} onChange={e => setAddWin(w => w && { ...w, cat: e.target.value })} className={field + ' mt-1'}>
                  {categories.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Ad</span>
                <input
                  ref={addWinNameRef} autoFocus type="text" value={addWin.name}
                  onChange={e => setAddWin(w => w && { ...w, name: e.target.value })}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('add-win-price')?.focus(); } }}
                  className={field + ' mt-1'}
                />
              </label>
              <div className={withBarcode ? 'grid grid-cols-2 gap-2' : ''}>
                <label className="block">
                  <span className="text-xs text-stone-500">Qiymət, ₼</span>
                  <input
                    id="add-win-price" type="text" inputMode="decimal" value={addWin.price}
                    onChange={e => setAddWin(w => w && { ...w, price: e.target.value })}
                    className={`${field} mt-1 text-right ${addWin.price !== '' && !priceOk ? 'border-red-400' : ''}`}
                  />
                </label>
                {withBarcode && (
                  <label className="block">
                    <span className="text-xs text-stone-500">Barkod</span>
                    <input
                      type="text" placeholder="Skan edin" value={addWin.barcode}
                      onChange={e => setAddWin(w => w && { ...w, barcode: e.target.value })}
                      className={`${field} mt-1 ${addWinBarcodeOwner ? 'border-red-400 text-red-700' : ''}`}
                    />
                  </label>
                )}
              </div>
              {addWinBarcodeOwner && <p className="text-xs text-red-600">Bu barkod artıq var: {addWinBarcodeOwner}</p>}
              {addWin.added && (
                <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 flex items-center gap-2">
                  <span className="flex-1 min-w-0 truncate">✓ &ldquo;{addWin.added.name}&rdquo; əlavə olundu</span>
                  <button type="button" onClick={() => editAddedItem(addWin.added!)} className="shrink-0 font-semibold text-blue-600 hover:text-blue-800">Düzəlt</button>
                </p>
              )}
              <div className="flex gap-2 justify-end pt-1">
                <button type="button" onClick={() => setAddWin(null)} className="px-4 py-2 text-sm rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors">Bağla</button>
                <button type="submit" disabled={!canAdd} className="px-4 py-2 text-sm rounded-lg bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white font-medium transition-colors">Əlavə et</button>
              </div>
            </form>
          </div>
        );
      })()}

      {showCatDialog && (() => {
        const dup = categories.some(c => c.name === newCat.trim());
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
            <form onSubmit={addCategory} className="bg-white rounded-xl shadow-xl p-6 w-80 space-y-4">
              <h3 className="text-base font-semibold text-stone-800">Yeni kateqoriya</h3>
              <input
                autoFocus
                type="text"
                placeholder="Kateqoriya adı"
                value={newCat}
                onChange={e => setNewCat(e.target.value)}
                className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
              />
              {dup && newCat.trim() !== '' && <p className="text-xs text-red-500">Bu adda kateqoriya artıq var</p>}
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setShowCatDialog(false)} className="px-4 py-2 text-sm rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors">Ləğv et</button>
                <button type="submit" disabled={!newCat.trim() || dup} className="px-4 py-2 text-sm rounded-lg bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white font-medium transition-colors">Əlavə et</button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* ── Import preview modal ────────────────────────────────────────── */}
      {importPreview && (() => {
        const { newItems, updatedItems, newCategories, errors, totalRows } = importPreview;
        const validCount = newItems.length + updatedItems.length;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
            <div className="bg-white rounded-xl shadow-xl w-full max-w-md flex flex-col max-h-[85vh]">
              <div className="p-6 pb-4">
                <h3 className="text-base font-semibold text-stone-800">Menyu idxalı</h3>
                <p className="text-sm text-stone-600 mt-1">{totalRows} sətir oxundu</p>
              </div>
              <div className="px-6 space-y-2 overflow-y-auto flex-1">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-green-50 rounded-lg py-3">
                    <p className="text-lg font-semibold text-green-700">{newItems.length}</p>
                    <p className="text-xs text-green-600">yeni məhsul</p>
                  </div>
                  <div className="bg-primary-50 rounded-lg py-3">
                    <p className="text-lg font-semibold text-primary-700">{updatedItems.length}</p>
                    <p className="text-xs text-primary-600">yenilənəcək</p>
                  </div>
                  <div className="bg-blue-50 rounded-lg py-3">
                    <p className="text-lg font-semibold text-blue-700">{newCategories.length}</p>
                    <p className="text-xs text-blue-600">yeni kateqoriya</p>
                  </div>
                </div>
                {newCategories.length > 0 && (
                  <p className="text-xs text-stone-600">Yeni kateqoriyalar: {newCategories.map(c => c.name).join(', ')}</p>
                )}
                {errors.length > 0 && (
                  <div className="bg-red-50 border border-red-100 rounded-lg p-3 space-y-1">
                    <p className="text-xs font-semibold text-red-600">{errors.length} xəta — bu sətirlər ötürüləcək:</p>
                    {errors.map((e, i) => <p key={i} className="text-xs text-red-500">{e}</p>)}
                  </div>
                )}
                <p className="text-xs text-stone-500">
                  Mövcud məhsullar ad üzrə tapılıb yenilənir (şəkilləri qalır). Faylda olmayan məhsullara toxunulmur — heç nə silinmir.
                </p>
              </div>
              <div className="flex gap-2 justify-end p-6 pt-4">
                <button onClick={() => setImportPreview(null)} className="px-4 py-2 text-sm rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors">Ləğv et</button>
                <button
                  onClick={applyImport}
                  disabled={importing || validCount === 0}
                  className="flex items-center gap-2 px-4 py-2 text-sm rounded-lg bg-primary-800 hover:bg-primary-900 disabled:opacity-40 text-white font-medium transition-colors"
                >
                  {importing && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                  Tətbiq et ({validCount})
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Trash modal ─────────────────────────────────────────────────── */}
      {showTrash && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-stone-100">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-stone-500" />
                <h3 className="text-base font-semibold text-stone-800">Zibil qutusu</h3>
                <span className="text-xs text-stone-500">(30 gün saxlanılır)</span>
              </div>
              <div className="flex items-center gap-3">
                {trash.length > 0 && (
                  <button
                    onClick={() => setConfirmEmptyTrash(true)}
                    className="text-xs font-medium text-red-400 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors"
                  >
                    Hamısını sil
                  </button>
                )}
                <button onClick={() => setShowTrash(false)} className="text-stone-500 hover:text-stone-600"><X className="w-4 h-4" /></button>
              </div>
            </div>
            <div className="overflow-y-auto flex-1 p-4 space-y-2">
              {trash.length === 0 && (
                <p className="text-sm text-stone-500 text-center py-8">Zibil qutusu boşdur</p>
              )}
              {trash.map(item => {
                const d = item.data as Record<string, unknown>;
                const label = item.type === 'menu' ? String(d.name ?? '') : String(d.name ?? '');
                const sub = item.type === 'menu' ? String(d.category ?? '') : item.type === 'stock_item' ? 'İnqrediyent' : 'Kateqoriya';
                const daysLeft = Math.max(0, 30 - Math.floor((Date.now() - new Date(item.deletedAt).getTime()) / 86400000));
                return (
                  <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-stone-100 hover:bg-stone-50">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-800 truncate">{label}</p>
                      <p className="text-xs text-stone-500">{sub} · {daysLeft} gün qalıb</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => restoreTrashItem(item)}
                        className="flex items-center gap-1 text-xs text-green-600 hover:text-green-800 px-2 py-1 rounded-lg hover:bg-green-50 transition-colors font-medium"
                      >
                        <RotateCcw className="w-3 h-3" /> Bərpa et
                      </button>
                      <button
                        onClick={async () => {
                          const err = await permanentlyDeleteFromTrash(item.id);
                          if (err) { setDialog({ title: 'Xəta', message: 'Silinmədi: ' + err }); return; }
                          const paths = trashPhotoPaths([item], menu);
                          if (paths.length > 0) supabase.storage.from('menu-images').remove(paths);
                          setTrash(t => t.filter(x => x.id !== item.id));
                        }}
                        className="text-xs text-red-400 hover:text-red-600 px-2 py-1 rounded-lg hover:bg-red-50 transition-colors font-medium"
                      >
                        Sil
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Rename category dialog ───────────────────────────────────────── */}
      {editCatTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-xl p-6 w-80 space-y-4">
            <h3 className="text-base font-semibold text-stone-800">Kateqoriyanı dəyiş</h3>
            <input
              autoFocus
              type="text"
              value={editCatValue}
              onChange={e => setEditCatValue(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') renameCategory(editCatTarget, editCatValue); }}
              className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-700 bg-white"
            />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setEditCatTarget(null)} className="px-4 py-2 text-sm rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors">Ləğv et</button>
              <button onClick={() => renameCategory(editCatTarget, editCatValue)} className="px-4 py-2 text-sm rounded-lg bg-primary-800 hover:bg-primary-900 text-white font-medium transition-colors">Yadda saxla</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Empty trash confirmation dialog ─────────────────────────────── */}
      {confirmEmptyTrash && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-xl p-6 w-80 space-y-4">
            <h3 className="text-base font-semibold text-stone-800">Zibil qutusunu boşalt?</h3>
            <p className="text-sm text-stone-600">
              <span className="font-medium text-stone-700">{trash.length} element</span> həmişəlik silinəcək. Bu əməliyyat geri qaytarıla bilməz.
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirmEmptyTrash(false)} className="px-4 py-2 text-sm rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-50 transition-colors">Ləğv et</button>
              <button
                onClick={handleEmptyTrash}
                disabled={emptyingTrash}
                className="flex items-center gap-2 px-4 py-2 text-sm rounded-lg bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white font-medium transition-colors"
              >
                {emptyingTrash && <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />}
                Hamısını sil
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Profile Modal ── */}
      {showProfile && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl w-full max-w-md shadow-xl overflow-y-auto max-h-[90vh]">
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-stone-100">
              <div className="flex items-center gap-2">
                <UserCircle className="w-5 h-5 text-primary-800" />
                <h3 className="font-semibold text-stone-800">Profil</h3>
              </div>
              <button onClick={() => setShowProfile(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-stone-100 hover:bg-stone-200 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* ── Business Info ── */}
              <div>
                <p className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-3">Müəssisə məlumatları</p>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-stone-600 flex items-center gap-1 mb-1"><Building2 className="w-3.5 h-3.5" />Müəssisənin adı</label>
                    <input
                      value={profName}
                      onChange={e => setProfName(e.target.value)}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      placeholder="Məkanın adı"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 flex items-center gap-1 mb-1"><AtSign className="w-3.5 h-3.5" />İstifadəçi adı</label>
                    <input
                      value={profUsername}
                      onChange={e => setProfUsername(e.target.value)}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-400"
                      placeholder="istifadeci"
                    />
                    <p className="text-xs text-stone-500 mt-1">Girişdə bu ad istifadə olunur — dəyişsəniz, növbəti dəfə yeni adla daxil olun</p>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 flex items-center gap-1 mb-1"><User className="w-3.5 h-3.5" />Sahibin adı</label>
                    <input
                      value={profOwner}
                      onChange={e => setProfOwner(e.target.value)}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      placeholder="Ad Soyad"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 flex items-center gap-1 mb-1"><MapPin className="w-3.5 h-3.5" />Ünvan</label>
                    <input
                      value={profAddress}
                      onChange={e => setProfAddress(e.target.value)}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      placeholder="Şəhər, küçə, ev"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 flex items-center gap-1 mb-1"><Phone className="w-3.5 h-3.5" />Mobil nömrə</label>
                    <input
                      value={profPhone}
                      onChange={e => setProfPhone(e.target.value)}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      placeholder="+994 50 000 00 00"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 flex items-center gap-1 mb-1"><Clock className="w-3.5 h-3.5" />İş saatları</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={profOpen}
                        onChange={e => setProfOpen(e.target.value)}
                        className="flex-1 border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                      <span className="text-stone-400 text-sm">—</span>
                      <input
                        type="time"
                        value={profClose}
                        onChange={e => setProfClose(e.target.value)}
                        className="flex-1 border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      />
                    </div>
                    <p className="text-xs text-stone-500 mt-1">
                      {cutoffMinutes({ ...bizSettings, workOpen: profOpen || '00:00', workClose: profClose || '00:00' }) > 0
                        ? `Gecə yarısından sonrakı satışlar (saat ${profClose}-a qədər) əvvəlki günün statistikasına yazılır`
                        : 'Statistika günü gecə yarısında dəyişir'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      onClick={handleSaveProfile}
                      disabled={profSaving}
                      className="flex-1 bg-primary-800 hover:bg-primary-900 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
                    >
                      {profSaving ? 'Saxlanır...' : 'Yadda saxla'}
                    </button>
                    {profMsg && <span className={`text-xs font-medium ${profMsgErr ? 'text-red-600' : 'text-green-600'}`}>{profMsg}</span>}
                  </div>
                </div>
              </div>

              <div className="border-t border-stone-100" />

              {/* ── Password Change ── */}
              <div>
                <p className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-3 flex items-center gap-1"><Lock className="w-3.5 h-3.5" />Şifrəni dəyiş</p>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-stone-600 block mb-1">Cari şifrə</label>
                    <div className="relative">
                      <input
                        type={pwShowCurrent ? 'text' : 'password'}
                        value={pwCurrent}
                        onChange={e => setPwCurrent(e.target.value)}
                        className="w-full border border-stone-200 rounded-lg px-3 py-2.5 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                        placeholder="••••••••"
                      />
                      <button type="button" onClick={() => setPwShowCurrent(v => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500">
                        {pwShowCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 block mb-1">Yeni şifrə</label>
                    <PasswordField value={pwNew} onChange={setPwNew} focusClass="focus:ring-primary-400" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-stone-600 block mb-1">Yeni şifrəni təsdiqlə</label>
                    <input
                      type="password"
                      value={pwConfirm}
                      onChange={e => setPwConfirm(e.target.value)}
                      className="w-full border border-stone-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400"
                      placeholder="••••••••"
                    />
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      onClick={handleChangePassword}
                      disabled={pwSaving}
                      className="flex-1 bg-stone-800 hover:bg-stone-900 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
                    >
                      {pwSaving ? 'Dəyişdirilir...' : 'Şifrəni dəyiş'}
                    </button>
                    {pwMsg && <span className={`text-xs font-medium ${pwMsg.includes('dəyişdirildi') ? 'text-green-600' : 'text-red-500'}`}>{pwMsg}</span>}
                  </div>
                </div>
              </div>

              <div className="border-t border-stone-100" />

              {/* ── Printer Settings ── */}
              <div>
                <p className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-3 flex items-center gap-1"><Printer className="w-3.5 h-3.5" />Printer</p>
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${printerConnected ? 'bg-green-500' : 'bg-stone-300'}`} />
                    <span className="text-xs text-stone-600">{printerConnected ? 'Yazıcı bağlı' : 'Yazıcı tapılmadı'}</span>
                  </div>
                  <button
                    onClick={async () => {
                      setPrinterError(null);
                      const ok = await selectPrinter();
                      setPrinterConnected(ok);
                      if (!ok) setPrinterError('Yazıcı seçilmədi və ya bağlantı alınmadı');
                    }}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
                  >
                    Yazıcı seç
                  </button>
                  {printerError && <p className="text-xs text-red-500">{printerError}</p>}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <AppDialog dialog={dialog} onClose={() => setDialog(null)} />
      {/* "Yazıcı seç" asks USB or IP through the till's popups (lib/printer.ts). */}
      <DialogHost />
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense>
      <AdminPageContent />
    </Suspense>
  );
}
