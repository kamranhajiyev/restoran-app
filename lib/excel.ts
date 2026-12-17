import * as XLSX from 'xlsx';
import { cleanBarcode } from './barcode';
import { orderTotal } from '@/components/seller/order-format';
import { orderServiceCharge } from './service-charge';
import { Category, MenuItem, MenuItemVariant, Order } from '@/types';
import { orderClosedAt } from '@/lib/order-items';
import { orderLabel } from './order-label';
import { itemKind, KIND_LABEL, withSets, type ItemKind } from './set-items';
import { formatDate, formatDateTime } from './dates';
import { isByWeight, weightText } from './weight';

// ─── Export ───────────────────────────────────────────────────────────────────

// The menu file's column headers. lib/menu-text.ts writes the same ones.
export const COL = {
  category: 'Kateqoriya',
  name: 'Məhsul',
  price: 'Qiymət (₼)',
  cost: 'Maya dəyəri (₼)',
  available: 'Mövcud',
  kind: 'Növ',
  variants: 'Variantlar',
  barcode: 'Barkod',
} as const;

function serializeVariants(variants?: MenuItemVariant[]): string {
  if (!variants?.length) return '';
  return variants
    .map(v => `${v.name}=${v.price}${v.costPrice ? `(${v.costPrice})` : ''}`)
    .join(' | ');
}

export function exportMenuExcel(menu: MenuItem[], categories: Category[]): void {
  // Keep category order in the file
  const order = new Map(categories.map((c, i) => [c.name, i]));
  const sorted = [...menu].sort((a, b) => (order.get(a.category) ?? 999) - (order.get(b.category) ?? 999));

  const menuRows = sorted.map(m => ({
    [COL.category]: m.category,
    [COL.name]: m.name,
    [COL.price]: m.price,
    [COL.cost]: m.costPrice ?? '',
    [COL.available]: m.available ? 'Bəli' : 'Xeyr',
    [COL.kind]: KIND_LABEL[itemKind(m)],
    [COL.variants]: serializeVariants(m.variants),
    // A size's barcode is not in the file (only in admin): this is the product's own.
    [COL.barcode]: m.barcode ?? '',
  }));
  const catRows = categories.map(c => ({ 'Ad': c.name, 'Aktiv': c.available ? 'Bəli' : 'Xeyr' }));

  const wb = XLSX.utils.book_new();
  const menuSheet = XLSX.utils.json_to_sheet(menuRows.length ? menuRows : [{ [COL.category]: '', [COL.name]: '', [COL.price]: '', [COL.cost]: '', [COL.available]: '', [COL.kind]: '', [COL.variants]: '', [COL.barcode]: '' }]);
  menuSheet['!cols'] = [{ wch: 18 }, { wch: 30 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, menuSheet, 'Menyu');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(catRows), 'Kateqoriyalar');
  XLSX.writeFile(wb, `menyu-${formatDate(new Date())}.xlsx`);
}

/** What one order puts in the money columns of the orders export. */
export function excelMoney(o: Order): { cash: number; card: number; counted: boolean } {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    cash: r2((o.cashAmount ?? 0) + (o.courierCash ?? 0)),
    card: r2((o.cardAmount ?? 0) + (o.courierCard ?? 0)),
    counted: o.status !== 'ləğv edildi' && o.status !== 'silinib',
  };
}

export function exportOrdersExcel(orders: Order[], timezone: string, courierNames: Record<string, string> = {}): void {
  const rows = orders.map(o => {
    // The till's own total, so a row matches what the seller charged.
    const total = orderTotal(o);
    const closed = orderClosedAt(o);
    return {
      // The label, so two tills' 45s are two rows an owner can tell apart.
      'Sifariş №': orderLabel(o),
      'Satıcı': o.sellerName,
      'Tarix': formatDateTime(o.createdAt, timezone),
      // Blank while the order is still open — an empty cell reads better in Excel
      // than a placeholder, and it keeps the column sortable as a date.
      'Bağlanma': closed ? formatDateTime(closed, timezone) : '',
      'Status': o.status,
      // A weighed line says its weight: "Çipura 0.35 kq", not "x0.35" (lib/weight).
      'Məhsullar': o.items.map(i => isByWeight(i) ? `${i.menuItem.name} ${weightText(i.quantity)} kq` : `${i.menuItem.name} x${i.quantity}`).join(', '),
      'Endirim (₼)': o.discountAmount ?? 0,
      // Already inside Cəmi; its own column so the owner can add it up.
      'Xidmət haqqı (₼)': orderServiceCharge(o),
      // A courier's money is booked on courierCash/courierCard, not the till
      // fields; without it a paid-back delivery read as never paid.
      'Nağd (₼)': excelMoney(o).cash,
      'Kart (₼)': excelMoney(o).card,
      // Blank on every ordinary order. Without these two columns a delivery
      // closed on debt shows 0 nağd, 0 kart and a full total, which reads as a
      // sale that was never paid for.
      'Kuryer': o.courierId ? courierNames[o.courierId] ?? '—' : '',
      'Kuryer borcu (₼)': o.courierDebt ?? 0,
      // Cancelled and deleted orders are not sales; a full total here was added
      // up with the rest when the owner summed the column.
      'Cəmi (₼)': excelMoney(o).counted ? Math.round(total * 100) / 100 : '-',
    };
  });
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ 'Sifariş №': '', 'Satıcı': '', 'Tarix': '', 'Bağlanma': '', 'Status': '', 'Məhsullar': '', 'Endirim (₼)': '', 'Nağd (₼)': '', 'Kart (₼)': '', 'Kuryer': '', 'Kuryer borcu (₼)': '', 'Cəmi (₼)': '' }]);
  ws['!cols'] = [{ wch: 10 }, { wch: 16 }, { wch: 20 }, { wch: 20 }, { wch: 14 }, { wch: 50 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 16 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sifarişlər');
  XLSX.writeFile(wb, `sifarisler-${formatDate(new Date())}.xlsx`);
}

export interface AnalizRow {
  name: string;
  category: string;
  qty: number;
  inSets: number; // how many more went out inside sets; Cəmi = withSets(row)
  rev: number;
  cost: number;
  profit: number;
  margin: number | null;
  share: number;
  hidden: boolean;
  noCost: boolean;
  orphan: boolean;
  /** Çəki ilə satılır: qty is kq, not pieces (lib/weight). */
  kg?: boolean;
  sizes?: AnalizRow[]; // per-variant breakdown; the row itself holds their total
}

export function exportAnalizExcel(rows: AnalizRow[], from: string, to: string): void {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  // A product with sizes is replaced by its sizes: a total row followed by its parts
  // would be counted twice by anyone summing the column.
  // A set part with a size is counted on that size's row. One with no size gets
  // a row of its own: the Cəmi column then adds up to what the screen shows.
  const unsized = (r: AnalizRow) => r.inSets - (r.sizes ?? []).reduce((s, z) => s + z.inSets, 0);
  const inSetsRow = (r: AnalizRow): AnalizRow => ({
    ...r, name: `${r.name} · setlərdə`, qty: 0, inSets: unsized(r), rev: 0, cost: 0, profit: 0, margin: null, share: 0, noCost: false, sizes: undefined,
  });
  const sheet = rows.flatMap(r => (r.sizes?.length ? (unsized(r) > 0 ? [...r.sizes, inSetsRow(r)] : r.sizes) : [r])).map(r => ({
    'Məhsul': r.name,
    'Kateqoriya': r.category,
    'Miqdar': r.qty,
    'Cəmi': withSets(r),
    // Kilos and pieces in one column: the unit beside each, so nobody adds them up blind.
    'Vahid': r.kg ? 'kq' : 'ədəd',
    'Satış (₼)': r2(r.rev),
    'Pay (%)': r2(r.share * 100),
    'Maya (₼)': r.noCost ? '' : r2(r.cost),
    'Mənfəət (₼)': r.noCost ? '' : r2(r.profit),
    'Marja (%)': r.margin === null || r.noCost ? '' : r2(r.margin * 100),
    'Qeyd': [r.hidden && 'Gizli', r.noCost && 'Maya qeyd edilməyib', r.orphan && 'Menyuda yoxdur'].filter(Boolean).join(', '),
  }));
  const ws = XLSX.utils.json_to_sheet(sheet.length ? sheet : [{
    'Məhsul': '', 'Kateqoriya': '', 'Miqdar': '', 'Cəmi': '', 'Vahid': '', 'Satış (₼)': '', 'Pay (%)': '',
    'Maya (₼)': '', 'Mənfəət (₼)': '', 'Marja (%)': '', 'Qeyd': '',
  }]);
  ws['!cols'] = [{ wch: 28 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 26 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Analiz');
  XLSX.writeFile(wb, `analiz-${from}_${to}.xlsx`);
}

// ─── Import ───────────────────────────────────────────────────────────────────

export interface ImportPreview {
  newItems: MenuItem[];      // products not in the current menu
  updatedItems: MenuItem[];  // existing products with fields overwritten from the file
  newCategories: Category[]; // categories mentioned in the file that don't exist yet
  errors: string[];          // human-readable, with row numbers
  totalRows: number;
}

// Header matching is forgiving: case-insensitive, with/without diacritics,
// English synonyms accepted.
function headerKey(raw: string): keyof typeof COL | null {
  const h = raw.trim().toLowerCase();
  if (h.startsWith('kateq') || h === 'category') return 'category';
  if (h.startsWith('məhsul') || h.startsWith('mehsul') || h === 'ad' || h === 'name' || h === 'product') return 'name';
  if (h.startsWith('qiymət') || h.startsWith('qiymet') || h === 'price') return 'price';
  if (h.startsWith('maya') || h === 'cost' || h.startsWith('cost')) return 'cost';
  if (h.startsWith('mövcud') || h.startsWith('movcud') || h === 'available' || h === 'aktiv') return 'available';
  if (h.startsWith('növ') || h.startsWith('nov') || h === 'kind' || h === 'type') return 'kind';
  if (h.startsWith('variant')) return 'variants';
  if (h.startsWith('barkod') || h.startsWith('barcode') || h === 'ean' || h === 'sku') return 'barcode';
  return null;
}

function parseBool(raw: unknown): boolean {
  const s = String(raw ?? '').trim().toLowerCase();
  if (['xeyr', 'no', 'false', '0', 'yox'].includes(s)) return false;
  return true; // default: available
}

function parseKind(raw: unknown): ItemKind | undefined {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (s === 'set') return 'set';
  if (s.startsWith('yem') || s === 'meal') return 'meal';
  if (s.startsWith('məh') || s.startsWith('meh') || s === 'product') return 'product';
  return undefined;
}

function parsePrice(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = parseFloat(String(raw).replace(',', '.').replace('₼', '').trim());
  return isNaN(n) || n < 0 ? null : Math.round(n * 100) / 100;
}

function parseVariants(raw: unknown, rowNum: number, errors: string[]): MenuItemVariant[] | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const variants: MenuItemVariant[] = [];
  for (const part of s.split('|')) {
    const m = part.trim().match(/^(.+?)=([\d.,]+)(?:\(([\d.,]+)\))?$/);
    if (!m) {
      errors.push(`Sətir ${rowNum}: variant formatı yanlışdır — "${part.trim()}" (düzgün: Ad=Qiymət | Ad=Qiymət(Maya))`);
      continue;
    }
    const price = parsePrice(m[2]);
    if (price === null) { errors.push(`Sətir ${rowNum}: variant qiyməti yanlışdır — "${part.trim()}"`); continue; }
    const cost = m[3] ? parsePrice(m[3]) : null;
    variants.push({
      id: crypto.randomUUID(),
      name: m[1].trim(),
      price,
      ...(cost !== null && cost !== undefined ? { costPrice: cost } : {}),
    });
  }
  return variants.length ? variants : undefined;
}

export async function parseMenuFile(
  file: File,
  existingMenu: MenuItem[],
  existingCategories: Category[],
): Promise<ImportPreview> {
  const errors: string[] = [];
  const wb = XLSX.read(await file.arrayBuffer());

  const menuSheetName = wb.SheetNames.find(n => n.trim().toLowerCase() === 'menyu') ?? wb.SheetNames[0];
  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wb.Sheets[menuSheetName], { defval: '' });

  // Category sheet (optional) — provides availability for new categories
  const catSheetName = wb.SheetNames.find(n => n.trim().toLowerCase().startsWith('kateq'));
  const catAvailability = new Map<string, boolean>();
  if (catSheetName) {
    const catRows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wb.Sheets[catSheetName], { defval: '' });
    for (const r of catRows) {
      const name = String(r['Ad'] ?? r['ad'] ?? r['Name'] ?? '').trim();
      if (name) catAvailability.set(name.toLowerCase(), parseBool(r['Aktiv'] ?? r['aktiv'] ?? r['Available'] ?? 'Bəli'));
    }
  }

  // A column the file does not have leaves that field alone on existing products:
  // a short price list must not wipe costs, sizes or hidden dishes.
  const present = new Set(Object.keys(rows[0] ?? {}).map(headerKey).filter(Boolean));

  const byName = new Map(existingMenu.map(m => [m.name.trim().toLowerCase(), m]));
  // Canonical casing: "çay" in the file maps onto the existing "Çay" category
  const existingCatByLower = new Map(existingCategories.map(c => [c.name.trim().toLowerCase(), c.name]));
  const seenInFile = new Set<string>();
  const newItems: MenuItem[] = [];
  const updatedItems: MenuItem[] = [];
  const newCategories: Category[] = [];

  rows.forEach((row, idx) => {
    const rowNum = idx + 2; // 1-based + header row
    const mapped: Partial<Record<keyof typeof COL, unknown>> = {};
    for (const [rawKey, value] of Object.entries(row)) {
      const key = headerKey(rawKey);
      if (key) mapped[key] = value;
    }

    const name = String(mapped.name ?? '').trim();
    const rawCategory = String(mapped.category ?? '').trim();
    const category = existingCatByLower.get(rawCategory.toLowerCase())
      ?? newCategories.find(c => c.name.toLowerCase() === rawCategory.toLowerCase())?.name
      ?? rawCategory;
    if (!name && !category) return; // blank row
    if (!name) { errors.push(`Sətir ${rowNum}: məhsul adı boşdur`); return; }
    if (!category) { errors.push(`Sətir ${rowNum}: "${name}" üçün kateqoriya boşdur`); return; }

    const nameKey = name.toLowerCase();
    if (seenInFile.has(nameKey)) { errors.push(`Sətir ${rowNum}: "${name}" faylda təkrarlanır — yalnız ilk sətir istifadə olunur`); return; }
    seenInFile.add(nameKey);

    const variants = parseVariants(mapped.variants, rowNum, errors);
    let price = parsePrice(mapped.price);
    if (price === null && variants?.length) price = variants[0].price;
    if (price === null) { errors.push(`Sətir ${rowNum}: "${name}" üçün qiymət yanlışdır və ya boşdur`); return; }

    const cost = parsePrice(mapped.cost);
    const available = parseBool(mapped.available);
    const kind = parseKind(mapped.kind);
    // Kept as written (letters, leading zeros): lib/barcode.
    const barcode = cleanBarcode(mapped.barcode);

    if (!existingCatByLower.has(category.toLowerCase()) && !newCategories.some(c => c.name.toLowerCase() === category.toLowerCase())) {
      newCategories.push({ name: category, available: catAvailability.get(category.toLowerCase()) ?? true });
    }

    const existing = byName.get(nameKey);
    if (existing) {
      // Existing product: id, image and cooking station are preserved.
      // Reuse each variant's existing id (matched by name) instead of the fresh UUID parseVariants
      // minted — a variant's id keys its stock item via recipe_lines.variant_id, so regenerating it
      // on every import makes link_product_stock create a duplicate stock item each time.
      const reconciledVariants = variants?.map(v => {
        const prev = existing.variants?.find(
          ev => ev.name.trim().toLowerCase() === v.name.trim().toLowerCase(),
        );
        // A size's barcode is set in admin, not in the file: it stays.
        return prev ? { ...v, id: prev.id, ...(prev.barcode ? { barcode: prev.barcode } : {}) } : v;
      });
      updatedItems.push({
        ...existing,
        category,
        price,
        ...(present.has('available') ? { available } : {}),
        ...(present.has('cost') ? { costPrice: cost ?? undefined } : {}),
        ...(present.has('variants') ? { variants: reconciledVariants } : {}),
        ...(present.has('barcode') ? { barcode: barcode || null } : {}),
        ...(kind ? { kind } : {}),
      });
    } else {
      newItems.push({
        id: crypto.randomUUID(),
        name,
        category,
        price,
        available,
        costPrice: cost ?? undefined,
        variants,
        kind: kind ?? 'product',
        ...(barcode ? { barcode } : {}),
      });
    }
  });

  return { newItems, updatedItems, newCategories, errors, totalRows: rows.length };
}
