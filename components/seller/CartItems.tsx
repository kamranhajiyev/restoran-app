'use client';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, MessageSquare, Minus, Plus, X } from 'lucide-react';
import type { MenuItem, OrderItem } from '@/types';
import { mergeLines, rowToGiveBack, rowToTakeFrom } from '@/lib/add-again';
import { dishesTotal } from '@/lib/service-charge';
import { ITEM_NOTE_MAX, splitItemNote } from '@/lib/item-note';
import { cartLineRef, isByWeight, scanInWeightBox, lineMoney, parseWeight, qtyLabel, roundQty, sumQty, weightText } from '@/lib/weight';

// "Şərh" on a line not sent yet: a note for this dish alone, printed under it on
// the kitchen ticket. A round button beside − and + opens a full-width box under
// the line; a saved note shows there as a tag, and tapping it edits it.
function NoteLine({ line, onSetNote, children }: {
  line: OrderItem;
  onSetNote?: (line: OrderItem, note: string) => void;
  children: (noteButton: ReactNode) => ReactNode;
}) {
  const current = splitItemNote(line.modifiers).note ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  if (!onSetNote) return <>{children(null)}</>;
  const save = () => { onSetNote(line, draft ?? ''); setDraft(null); };
  const button = (
    <button
      type="button"
      onClick={() => setDraft(draft === null ? current : null)}
      className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center active:scale-90 ${
        current || draft !== null ? 'bg-note-100 text-note-700 hover:bg-note-200' : 'bg-stone-100 text-stone-500 hover:bg-stone-200'
      }`}
      title="Şərh"
    >
      <MessageSquare className="w-3.5 h-3.5" />
    </button>
  );
  return (
    <>
      {children(button)}
      {draft !== null ? (
        <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-note-300 bg-note-50 pl-3 pr-1 py-1 focus-within:border-note-500">
          <MessageSquare className="w-4 h-4 shrink-0 text-note-600" />
          <input
            autoFocus
            value={draft}
            maxLength={ITEM_NOTE_MAX}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setDraft(null); }}
            placeholder="Şərh, məs. şəkərsiz"
            className="flex-1 min-w-0 h-8 bg-transparent text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none"
          />
          <button type="button" onClick={() => setDraft(null)} title="Bağla"
            className="shrink-0 w-8 h-8 rounded-lg text-stone-500 hover:bg-note-100 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
          <button type="button" onClick={save} title="Yadda saxla"
            className="shrink-0 w-8 h-8 rounded-lg bg-note-500 text-white hover:bg-note-600 flex items-center justify-center">
            <Check className="w-4 h-4" />
          </button>
        </div>
      ) : current ? (
        <button
          type="button"
          onClick={() => setDraft(current)}
          className="mt-1.5 inline-flex max-w-full items-start gap-1.5 rounded-lg border border-note-200 bg-note-50 px-2 py-1 text-left text-sm text-note-800 hover:bg-note-100"
        >
          <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span className="wrap-anywhere">{current}</span>
        </button>
      ) : null}
    </>
  );
}

// The number on a weighed line not sent yet (lib/weight): tap it and type the
// weight, 0,350 or 0.350 — Natiq's "just write it in the box". It opens by
// itself when the dish is added, so the cashier types the scale's figure
// straight away. A figure that is not a weight puts the old one back.
function WeightBox({ line, open, onSetQty, onClosed, onScan, className }: {
  line: OrderItem;
  open: boolean;
  onSetQty?: (line: OrderItem, qty: number) => void;
  onClosed?: () => void;
  // A barcode typed here by the scanner: the next product, not a weight.
  onScan?: (code: string) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(open && onSetQty ? weightText(line.quantity) : null);
  const box = useRef<HTMLInputElement>(null);
  // Opens when it is asked to, not on every new weight: the ask is read as it
  // changes, during render, as React advises over an effect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && onSetQty) setDraft(weightText(line.quantity));
  }
  useEffect(() => { if (draft !== null) box.current?.select(); }, [draft === null]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!onSetQty) return <span className={className}>{qtyLabel(line.quantity, true)}</span>;
  const done = () => {
    const w = draft === null ? null : parseWeight(draft);
    const code = draft === null || w !== null ? null : scanInWeightBox(draft);
    if (w !== null) onSetQty(line, w);
    setDraft(null);
    onClosed?.();
    if (code) onScan?.(code);
  };
  if (draft === null) {
    return (
      <button type="button" onClick={() => setDraft(weightText(line.quantity))} title="Çəkini yaz"
        className={`${className ?? ''} rounded-lg border border-dashed border-primary-300 bg-primary-50 px-1.5 py-0.5 text-primary-800 hover:bg-primary-100 tabular-nums`}>
        {qtyLabel(line.quantity, true)}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <input
        ref={box}
        autoFocus
        inputMode="decimal"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={done}
        onKeyDown={e => { if (e.key === 'Enter') done(); if (e.key === 'Escape') { setDraft(null); onClosed?.(); } }}
        aria-label="Çəki, kq"
        className="w-14 h-7 rounded-lg border border-primary-400 px-1.5 text-right text-base font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary-400"
      />
      <span className="text-sm text-stone-500">kq</span>
    </span>
  );
}

// A saved note on a line already on the order: the same tag, but read-only.
function NoteTag({ modifiers }: { modifiers?: string }) {
  const note = splitItemNote(modifiers).note;
  if (!note) return null;
  return (
    <p className="mt-1 inline-flex max-w-full items-start gap-1.5 rounded-lg border border-note-200 bg-note-50 px-2 py-0.5 text-sm text-note-800">
      <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0" />
      <span className="wrap-anywhere">{note}</span>
    </p>
  );
}

// The picked options without the note, which shows as its own tag.
const options = (oi: OrderItem) => splitItemNote(oi.modifiers).options;

// ── CartItems — shared between desktop sidebar and mobile sheet ───────────

export function CartItems({ cart, existingItems, removedItems, addToCart, removeFromCart, onDecrementExisting, addAgain, onTakeBackOne, pendingRemovals, removing, onSetNote, onSetQty, weighLine, onWeighed, onScan }: {
  cart: OrderItem[];
  existingItems?: OrderItem[];
  removedItems?: OrderItem[];
  // lineId: a weighed line's own id (lib/weight isCartLine); absent for the rest.
  addToCart: (item: MenuItem, mods?: string, lineId?: string) => void;
  // price identifies the line: the same product with the same label can sit in the
  // cart at two prices if its set was re-priced between the two taps.
  removeFromCart: (itemId: string, mods?: string, price?: number, lineId?: string) => void;
  onDecrementExisting?: (oi: OrderItem) => void;
  // One more of a line already on the order, as a new line in the cart. Returns
  // null when it can't be added again (the product is off the menu).
  addAgain?: (oi: OrderItem) => (() => void) | null;
  // "+" on a line with units waiting to come off takes one back instead; that
  // is the only undo, so the row has just − and +.
  onTakeBackOne?: (oi: OrderItem) => void;
  // Units staged for removal but not yet sent, keyed by order_items.id.
  pendingRemovals?: Record<string, number>;
  removing?: boolean;
  // Sets the note on one line not sent yet (lib/item-note setCartLineNote).
  onSetNote?: (line: OrderItem, note: string) => void;
  // A weight typed on a weighed line not sent yet (lib/weight).
  onSetQty?: (line: OrderItem, qty: number) => void;
  // The cart line (lib/weight cartLineRef) whose weight box opens by itself:
  // the weighed dish just added. onWeighed says it was used.
  weighLine?: string | null;
  onWeighed?: () => void;
  // A scan that landed in an open weight box (lib/weight scanInWeightBox).
  onScan?: (code: string) => void;
}) {
  const lineKey = cartLineRef;
  const staged = pendingRemovals ?? {};
  const stagedFor = (oi: OrderItem) => (oi.id ? staged[oi.id] ?? 0 : 0);
  // Active items only — removed lines cost the guest nothing. Staged units are already
  // discounted here so the total on screen is what the guest will actually pay.
  const existingTotal = dishesTotal((existingItems ?? []).map(oi => ({ ...oi, quantity: oi.quantity - stagedFor(oi) })));
  // Adding to an order: a dish already on it shows once, with the new units on
  // the same line; only dishes not on it yet are listed below as new.
  const merged = existingItems ? mergeLines(existingItems, cart, staged) : null;
  const newLines = merged ? merged.extra : cart;
  return (
    <div className="space-y-3">
      {existingItems && existingItems.length > 0 && (
        <div className="pb-3 mb-1 border-b border-stone-200">
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold text-stone-500 uppercase tracking-wide">Mövcud</p>
            <p className="text-sm font-semibold text-stone-500">{existingTotal.toFixed(2)} ₼</p>
          </div>
          <ul className="space-y-1.5">
            {merged!.lines.map((line, j) => {
              const oi = line.item;
              const left = roundQty(line.quantity - line.off);
              const more = sumQty(line.added);
              const lastAdded = line.added[line.added.length - 1];
              const takeFrom = onDecrementExisting ? rowToTakeFrom(line, staged) : null;
              // "−" takes back what this press would add before it touches what the
              // kitchen already has; "+" gives back a waiting removal before it adds
              // anything new. Either way the kitchen never gets a cancel slip and a
              // new ticket for the same dish.
              const minus = lastAdded
                ? () => removeFromCart(lastAdded.menuItem.id, lastAdded.modifiers, lastAdded.menuItem.price, lastAdded.id)
                : takeFrom ? () => onDecrementExisting!(takeFrom) : null;
              const giveBack = line.off > 0 && onTakeBackOne ? rowToGiveBack(line, staged) : null;
              const plus = giveBack ? () => onTakeBackOne!(giveBack)
                : lastAdded ? () => addToCart(lastAdded.menuItem, lastAdded.modifiers, lastAdded.id)
                : addAgain?.(oi) ?? null;
              return (
              <Fragment key={'ex' + j}>
              <li className="flex items-center justify-between gap-2 text-base text-stone-600">
                {/* Name in full, wrapping if it must; the size and the money go on the
                    small line under it, so a narrow panel never cuts the name to "Fan…". */}
                <div className="flex-1 min-w-0">
                  <p className={`break-words leading-tight ${left === 0 && more === 0 ? 'line-through text-stone-400' : ''}`}>
                    {oi.menuItem.name}
                    {line.off > 0 && <span className="text-sm font-semibold text-red-500 ml-1.5 whitespace-nowrap">−{isByWeight(oi) ? qtyLabel(line.off, true) : line.off}</span>}
                    {more > 0 && <span className="text-sm font-semibold text-green-600 ml-1.5 whitespace-nowrap">+{isByWeight(oi) ? qtyLabel(more, true) : more}</span>}
                  </p>
                  <p className="text-sm text-stone-500">
                    {options(oi) && <span className="text-primary-600 wrap-anywhere">{options(oi)} · </span>}
                    {lineMoney(oi.menuItem.price, left).toFixed(2)} ₼
                  </p>
                  <NoteTag modifiers={oi.modifiers} />
                </div>
                {minus && (
                  <button
                    onClick={minus}
                    disabled={removing}
                    className="shrink-0 w-7 h-7 rounded-full bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-stone-600 flex items-center justify-center active:scale-90"
                    title="Bir ədəd azalt"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                )}
                {/* What the order will hold once sent: removals off and additions on,
                    so −2 and +3 both read the same way. */}
                <span className="shrink-0 text-sm min-w-10 text-center whitespace-nowrap">{qtyLabel(left + more, isByWeight(oi))}</span>
                {/* The extra goes into the new batch, not onto these rows: the kitchen
                    already has them, and only the extra should print. */}
                {plus && (
                  <button
                    onClick={plus}
                    disabled={removing}
                    className="shrink-0 w-7 h-7 rounded-full bg-primary-100 hover:bg-primary-200 disabled:opacity-40 text-primary-800 flex items-center justify-center active:scale-90"
                    title="Bir ədəd əlavə et"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                )}
              </li>
              {/* The same product in a size not on the order yet: new, so green, and
                  right here rather than under YENİ, so every Fanta reads together. */}
              {line.newSizes.map(ci => (
                <li key={ci.id ?? 'ns' + ci.menuItem.price + (ci.modifiers ?? '')} className="text-base text-green-700">
                  <NoteLine line={ci} onSetNote={onSetNote}>{noteButton => (
                  <div className="flex items-center justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="break-words leading-tight">
                      {ci.menuItem.name}
                      {!isByWeight(ci) && <span className="text-sm font-semibold ml-1.5 whitespace-nowrap">+{ci.quantity}</span>}
                    </p>
                    <p className="text-sm text-green-600">
                      {options(ci) && <span className="wrap-anywhere">{options(ci)} · </span>}
                      {lineMoney(ci.menuItem.price, ci.quantity).toFixed(2)} ₼
                    </p>
                  </div>
                  {noteButton}
                  <button
                    onClick={() => removeFromCart(ci.menuItem.id, ci.modifiers, ci.menuItem.price, ci.id)}
                    className="shrink-0 w-7 h-7 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center active:scale-90"
                    title="Bir ədəd azalt"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  {isByWeight(ci)
                    ? <WeightBox line={ci} open={weighLine === lineKey(ci)} onSetQty={onSetQty} onClosed={onWeighed} onScan={onScan} className="shrink-0 text-sm text-center whitespace-nowrap" />
                    : <span className="shrink-0 text-sm w-10 text-center">{ci.quantity} əd</span>}
                  <button
                    onClick={() => addToCart(ci.menuItem, ci.modifiers, ci.id)}
                    className="shrink-0 w-7 h-7 rounded-full bg-primary-100 hover:bg-primary-200 text-primary-800 flex items-center justify-center active:scale-90"
                    title="Bir ədəd əlavə et"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  </div>
                  )}</NoteLine>
                </li>
              ))}
              </Fragment>
              );
            })}
            {/* Already taken off the order: shown, not hidden, but with no minus button
                and no price — it costs the guest nothing and isn't in existingTotal. */}
            {(removedItems ?? []).map((oi, j) => (
              <li key={'rm' + j} className="flex items-center justify-between gap-2 text-base text-stone-400">
                <span className="flex-1 min-w-0 truncate line-through">
                  {oi.menuItem.name}
                  {oi.modifiers && <span className="text-sm ml-1">({oi.modifiers})</span>}
                </span>
                <span className="shrink-0 text-sm min-w-10 text-center line-through whitespace-nowrap">{qtyLabel(oi.quantity, isByWeight(oi))}</span>
                <span className="shrink-0 w-14 text-right text-[11px]">silindi</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {existingItems && cart.length === 0 && (
        <p className="text-center text-stone-400 text-xs py-2">Əlavə etmək üçün məhsul seçin</p>
      )}
      {/* Named like Mövcud above, so the seller can tell what the kitchen already
          has from what this press will send. */}
      {existingItems && existingItems.length > 0 && newLines.length > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-green-700 tracking-wide">YENİ</p>
          <p className="text-sm font-semibold text-green-700">{dishesTotal(newLines).toFixed(2)} ₼</p>
        </div>
      )}
    <ul className="space-y-3">
      {newLines.map(ci => (
        <li key={ci.id ?? ci.menuItem.id + (ci.modifiers ?? '') + ci.menuItem.price}>
          <NoteLine line={ci} onSetNote={onSetNote}>{noteButton => (
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-base font-medium text-stone-800 truncate">{ci.menuItem.name}</p>
              {options(ci) && <p className="text-sm text-primary-600 wrap-anywhere">{options(ci)}</p>}
              <p className="text-sm text-stone-500 whitespace-nowrap">{ci.menuItem.price.toFixed(2)} ₼{isByWeight(ci) && ' / kq'}</p>
              {/* What this weight costs, under the price of 1 kq. */}
              {isByWeight(ci) && <p className="text-sm font-semibold text-stone-800 whitespace-nowrap">{lineMoney(ci.menuItem.price, ci.quantity).toFixed(2)} ₼</p>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {noteButton}
              <button
                onClick={() => removeFromCart(ci.menuItem.id, ci.modifiers, ci.menuItem.price, ci.id)}
                className="w-7 h-7 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center active:scale-90"
              >
                <Minus className="w-3 h-3" />
              </button>
              {isByWeight(ci)
                ? <WeightBox line={ci} open={weighLine === lineKey(ci)} onSetQty={onSetQty} onClosed={onWeighed} onScan={onScan} className="text-center text-base font-semibold whitespace-nowrap" />
                : <span className="w-6 text-center text-base font-semibold">{ci.quantity}</span>}
              <button
                onClick={() => addToCart(ci.menuItem, ci.modifiers, ci.id)}
                className="w-7 h-7 rounded-full bg-primary-100 hover:bg-primary-200 text-primary-700 flex items-center justify-center active:scale-90"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </div>
          )}</NoteLine>
        </li>
      ))}
    </ul>
    </div>
  );
}
