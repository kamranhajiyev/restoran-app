// 'employee' works one sex (station) and sees only what that sex prepares. Their
// profiles.station_id says which; every other role leaves it null.
export type Role = 'superadmin' | 'owner' | 'seller' | 'employee';

// A named floor plan. Tables belong to exactly one hall; the plan is drawn one
// hall at a time in both the admin and the seller panel.
export interface Hall {
  id: string;
  name: string;
  position: number;
}

export interface RestaurantTable {
  id: number;
  name: string;
  capacity: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  shape?: 'rect' | 'round' | 'rect-v';
  hallId?: string;
}

export interface TrashItem {
  id: string;
  type: string;
  data: Record<string, unknown>;
  deletedAt: string;
}

export interface Category {
  name: string;
  available: boolean;
  qrVisible?: boolean;  // absent = visible. Read only by the QR menu, never the POS.
}

// A prep station ("sex"): where an item is made, and which printer its ticket
// comes out of. printerIp is null until the venue puts a printer on that station.
export interface Station {
  id: string;
  name: string;
  printerIp?: string | null;
  printerPort?: number;
}

export interface MenuItemVariant {
  id: string;
  name: string;
  price: number;
  costPrice?: number;
  /** This size's own barcode (lib/barcode). */
  barcode?: string;
}

// A reusable set of options ("Şuruplar", "Ölçü"). Built once, attached to as many
// menu items as the owner likes. Each selected option's price is ADDED on top of
// the item's base (or variant) price; an option priced 0 is a free choice.
export interface ModifierOption {
  id: string;
  name: string;
  price: number;      // 0 = no effect on the line price
  image?: string;
  position: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  minSelect: number;          // 1 = the seller must pick before the item can be added
  maxSelect: number | null;   // 1 = pick one; null = pick any number
  position: number;
  options: ModifierOption[];
}

// What the seller actually chose, snapshotted onto the order line. Display only —
// the money is already folded into OrderItem.menuItem.price.
export interface SelectedModifier {
  groupName: string;
  optionName: string;
  price: number;
}

// One product inside a set, and how many of it.
export interface SetPart {
  id: string;   // the menu item inside
  qty: number;
  variantId?: string;   // which size of it, when it has sizes ("Fanta · 0.5L")
}

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  category: string;
  available: boolean;
  qrVisible?: boolean;         // absent = visible. QR menu only; the POS ignores it.
  barcode?: string | null;     // lib/barcode. Undefined = not read (an older database): saves leave it alone.
  ingredients?: string | null; // Yeməyin tərkibi (lib/ingredients), QR menu only. Undefined = not read: saves leave it alone.
  variants?: MenuItemVariant[];
  costPrice?: number;
  image?: string;
  stationId?: string | null;   // which sex prepares it; null = unassigned
  kind?: 'product' | 'meal' | 'set';   // absent = treat as 'product'; read it with itemKind (lib/set-items)
  modifierGroupIds?: string[]; // which reusable sets this item offers
  // The products inside, when this item is a set. [] = not a set; absent = not
  // loaded (a database without the column, the exe's own menu copy), and a save
  // leaves it alone.
  setItems?: SetPart[];
  // "Çəki ilə satılır" (lib/weight): the price is per 1 kq and a line's quantity
  // is a weight such as 0.350. On an order line it is the tick as it was when
  // sold (order_items.by_weight). Undefined = not loaded: a save leaves it alone.
  byWeight?: boolean;
}

export interface OrderItem {
  id?: string;          // order_items row id — present on fetched orders, absent for cart items
  menuItem: MenuItem;
  quantity: number;
  modifiers?: string;
  // The per-option breakdown behind `modifiers`. Absent on rows written before
  // modifier sets existed, and on lines with no modifiers. menuItem.price already
  // includes these prices, so no total needs to read this.
  modifiersDetail?: SelectedModifier[];
  variantId?: string;   // which variant was chosen — drives per-variant stock deduction
  // The menu price before the order type's change (lib/order-types), when the
  // type changed it. menuItem.price is what was charged and what every total
  // reads; this is only for showing what the type added or took off.
  menuPrice?: number;
  noPrint?: boolean;    // "Mətbəxə çap et" was unticked — no kitchen slip for this line
  printedStationId?: string; // the desktop till already printed this line's ticket there itself
  printedStationIds?: string[]; // every sex it printed at — a set goes to more than one
  // Only on a set's part as lib/stations prepLines hands it to a ticket or a sex
  // screen: the set it belongs to, how many of the set, and the order line.
  inSet?: { name: string; qty: number; key: string };
  createdAt?: string;   // groups the item into a batch: the original order, or a later "Əlavə et"
  removedAt?: string;   // set = struck through on the order card, and excluded from every total
  removedBy?: string;
}

export type OrderStatus = 'gözləyir' | 'hazırlanır' | 'hazırdır' | 'ödənilib' | 'ləğv edildi' | 'silinib';

// Paid and cancelled orders are both closed: they free the table and leave
// every "active" list. Only paid ones count as revenue.
export const CLOSED_STATUSES: readonly OrderStatus[] = ['ödənilib', 'ləğv edildi', 'silinib'];

export function isOrderOpen(o: { status: OrderStatus }): boolean {
  return !CLOSED_STATUSES.includes(o.status);
}

export interface ShiftMovement {
  at: string;
  amount: number; // positive = into drawer, negative = out
  reason: string;
  by: string;
  id?: string; // optional: movements written before the backfill have none, and can't be edited
}

// One admin correction to a shift. Written by the same SQL statement that makes
// the change, so a shift can't be edited without saying who did it and what moved.
export interface ShiftEdit {
  at: string;
  by: string;
  action: 'movement_edit' | 'movement_delete' | 'totals_edit';
  field?: 'countedCash' | 'countedCard'; // totals_edit only
  from?: ShiftMovement | number | null;
  to?: ShiftMovement | number | null;
}

export interface CashShift {
  id: string;
  openedAt: string;
  openedBy: string;
  openingCash: number;
  closedAt?: string;
  closedBy?: string;
  expectedCash?: number; // snapshot at close
  countedCash?: number;
  cardSales?: number;   // card sales recorded in the app, snapshot at close
  countedCard?: number; // terminal Z-report total entered at close
  movements: ShiftMovement[];
  edits: ShiftEdit[];
}

// Poster-style floor staff: identified by a 4-digit PIN on a logged-in
// terminal instead of an auth account. The PIN hash never leaves the database.
export type StaffRole = 'seller' | 'waiter' | 'manager';

export interface Staff {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  role?: StaffRole;        // absent on a till that pulled before roles existed = seller
  approveHash?: string;    // managers only: lets the till check their PIN offline (lib/till-rules)
  cardHash?: string;       // managers only: their approval card, checked offline the same way
}

// ─── Anbar (warehouse / inventory) ────────────────────────────────────────────

export interface Warehouse {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  note?: string;
  active: boolean;
  createdAt: string;
}

export interface StockItem {
  id: string;
  name: string;
  unit: string;
  type?: 'product' | 'ingredient';   // absent = treat as 'ingredient'
  createdAt: string;
}

// A row of the Qalıqlar view: an item's current quantity in one warehouse.
export interface StockBalance {
  warehouseId: string;
  stockItemId: string;
  name: string;
  unit: string;
  qty: number;
}

export interface StockMovement {
  id: string;
  warehouseId: string;
  stockItemId: string;
  qty: number;
  reason: 'receipt' | 'writeoff' | 'recount' | 'sale' | 'sale_void' | 'void'
    | 'transfer_out' | 'transfer_in' | 'transfer_void';
  unitCost?: number;
  receiptId?: string;
  transferId?: string;
  note?: string;
  createdBy?: string;
  createdAt: string;
}

export interface StockReceipt {
  id: string;
  warehouseId: string;
  supplierId?: string;
  total: number;
  paidAmount: number;
  note?: string;
  createdBy?: string;
  createdAt: string;
  voidedAt?: string;
  voidedBy?: string;
}

// One line of an existing goods receipt (reconstructed from stock_movements).
export interface ReceiptLineDetail {
  stockItemId: string;
  name: string;
  unit: string;
  qty: number;
  unitCost?: number;
}

// Anbarlar arası transfer: one move of goods from one warehouse to another.
export interface StockTransfer {
  id: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  note?: string;
  createdBy?: string;
  createdAt: string;
  voidedAt?: string;
  voidedBy?: string;
}

export interface TransferLine {
  stockItemId: string;
  qty: number;
}

// One line of an existing transfer (reconstructed from its transfer_out movements).
export interface TransferLineDetail {
  stockItemId: string;
  name: string;
  unit: string;
  qty: number;          // positive magnitude moved
}

// A write-off entry for the Silinmələr log.
export interface WriteoffEntry {
  id: string;
  warehouseId: string;
  warehouseName: string;
  stockItemId: string;
  name: string;
  unit: string;
  qty: number;          // positive magnitude removed
  reason?: string;      // from stock_movements.note
  createdBy?: string;
  createdAt: string;
}

// Per-supplier money summary for the Tədarükçülər view.
export interface SupplierLedger {
  total: number;   // total purchased (non-voided receipts)
  paid: number;    // paid on receipts + standalone payments
  debt: number;    // total − paid
}

// One standalone payment to a supplier, for the Ödənişlər log.
export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

// ─── Kuryerlər (couriers) ─────────────────────────────────────────────────────

// A rider who takes food out of the building. A name and a phone number, not an
// account: couriers do not log in and have no PIN. `staffId` is where a login
// gets attached the day they need one.
export interface Courier {
  id: string;
  name: string;
  phone?: string;
  active: boolean;
  createdAt: string;
  staffId?: string;
  // Set when the owner deleted a courier who has history: the row stays for the
  // names in reports and old orders, every list leaves it out (lib/couriers).
  deletedAt?: string;
  // What the rider is holding right now. Attached by the reads that compute it;
  // absent from a plain list. Negative means the restaurant owes them — they
  // paid, and an order they had already settled then came back.
  outstanding?: number;
  // The orders whose money has not come back yet, oldest first — what the seller
  // ticks when the rider settles. Attached alongside `outstanding`.
  pending?: CourierPendingOrder[];
}

// One delivery still owing, as far as the payments already taken reach — see
// supabase/migrations/20261002_courier_order_settlement.sql.
export interface CourierPendingOrder {
  id: string;
  orderNumber: number;
  createdAt: string;
  owed: number;
}

// Per-courier money summary. `delivered` and `paid` are scoped to whatever range
// the caller asked for; `outstanding` is the all-time running balance and does
// NOT equal delivered − paid for any range shorter than "everything".
//
// It can go negative: a courier who paid 20 against a 30 order that was then
// returned is owed 20 back. The panels read that as a credit, not a debt.
export interface CourierLedger {
  delivered: number;
  paid: number;
  outstanding: number;
  orders: number;
}

// How the money came back off the courier. Only 'nağd' reaches the drawer — a
// card settlement is the guest tapping the rider's terminal, which the shift
// must not count as cash on hand.
export type CourierPayMethod = 'nağd' | 'kart';

// One handover of money from a courier, for the Ödənişlər log. `createdBy` is
// the seller who took it and `shiftId` the drawer it went into — the whole
// reason this row exists rather than just a decremented balance.
export interface CourierPayment {
  id: string;
  courierId: string;
  courierName: string;
  amount: number;
  method: CourierPayMethod;
  note: string | null;
  createdBy: string | null;
  shiftId: string | null;
  createdAt: string;
  // Taken by ticking orders (0.4.0+). Its cash/card is corrected per order, with
  // "Düzəlt" on the order — not on the payment, which may cover several.
  linked: boolean;
}

// One line of a goods receipt, as sent to record_receipt.
export interface ReceiptLine {
  stockItemId: string;
  qty: number;
  unitCost?: number;
}

// One ingredient of a recipe (how much of a stock item a menu item consumes).
export interface RecipeIngredient {
  stockItemId: string;
  qty: number;
}

export interface Order {
  id: string;
  orderNumber: number;
  // Which desktop till issued that number, 1-9. Absent everywhere the server
  // numbered the order — the web till, the QR menu — because a number the
  // counter handed out cannot collide with anything. An offline till numbers
  // its own orders, so two tills in one restaurant can both reach 45; this is
  // what tells them apart. See lib/order-label.ts for how it is shown.
  tillNumber?: number;
  tableNumber: number;
  // The table's name when the order was taken, saved by the database. Shown
  // instead of the table's current name, so a rename or a deleted table does
  // not change history. Absent on an order the server has not seen yet.
  tableName?: string;
  // The order type (lib/order-types) when it is one the owner added or one with
  // a price change, and its name that day. Absent on every other order.
  orderType?: string;
  orderTypeName?: string;
  // Xidmət haqqı percent the order was taken under (lib/service-charge). The
  // amount is not kept: orderTotal works it out from the dishes on it now.
  serviceChargePercent?: number;
  items: OrderItem[];
  // Items the waiter pulled off the order. Kept OUT of `items` on purpose: every
  // total, the Analiz report, the Excel export and the customer receipt all read
  // `items`, and a removed dish appearing in any of them would over-count revenue
  // and over-charge the guest. Only the order cards read this.
  removedItems?: OrderItem[];
  status: OrderStatus;
  createdAt: string;
  sellerName: string;
  staffId?: string;
  // Which courier carried this order out. Absent on masa and takeaway orders —
  // its presence is what makes an order a courier order; there is no order-type
  // column, because a second marker could only ever disagree with this one.
  courierId?: string;
  // The guest placed this through the public link rather than a table's QR code
  // or the till. It carries no table and no courier yet, so without this flag it
  // would read as a takeaway waiting at the counter — see
  // supabase/migrations/20260909_order_online.sql.
  online?: boolean;
  // What the courier is still holding for this order. 0 or absent when the guest
  // paid at the till. Only counts toward a balance while the order is 'ödənilib',
  // which is what makes a returned order drop its debt with no reversal write.
  courierDebt?: number;
  // How much of courierDebt the rider has handed back, and by which road. Worked
  // out on the server from their payments; less than courierDebt means the money
  // is still out — "Kuryer gözlənilir".
  courierCash?: number;
  courierCard?: number;
  note?: string;
  cashAmount?: number;   // money kept in the till (net of change given back)
  cardAmount?: number;
  changeAmount?: number; // returned to the customer — display only, never revenue
  discountAmount?: number;
  discountType?: '%' | '₼';
  paidAt?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
  // When "Hesab" was last printed. Lines on that bill need the after-bill rule
  // to come off, and adding to the order needs it too (lib/till-rules).
  billPrintedAt?: string;
}
