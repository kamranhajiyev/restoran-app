'use client';
import { use, useEffect, useState } from 'react';
import { ShoppingCart, X, Plus, Minus, Coffee } from 'lucide-react';
import { fetchCompanyBySlug, setCompanyContext, fetchTablesEnabled, fetchQrEnabled, fetchMenuOnly, fetchGuestServiceCharge } from '@/lib/store';
import { cartToPay, chargeFor, dishesTotal, NO_SERVICE_CHARGE, serviceAmount, type ServiceCharge } from '@/lib/service-charge';
import { typedPrice, type PriceChange } from '@/lib/order-types';
import { applyBrand } from '@/lib/branding';
import { supabase } from '@/lib/supabase';
import { guestSetLine } from '@/lib/set-items';
import { MenuItem, MenuItemVariant, RestaurantTable, SetPart } from '@/types';
import { lineMoney } from '@/lib/weight';

type Screen = 'menu' | 'confirm';

// The order type this link is for, as /api/guest-order GET tells it.
interface LinkType { id: string; name: string; builtIn: string | null; change: PriceChange }

// Why a link's type takes no orders, in the guest's words.
const TYPE_ERRORS: Record<string, string> = {
  closed: 'QR sifariş hal-hazırda aktiv deyil.',
  bad_type: 'Bu QR artıq aktiv deyil.',
  pick_table: 'Bu QR masaya bağlıdır. Masanın üstündəki QR-ı oxudun.',
};

async function fetchLinkType(companyId: string, typeId: string | undefined, tableId: number | null): Promise<(LinkType & { sets: Record<string, SetPart[]> }) | { error: string }> {
  const q = new URLSearchParams({ companyId });
  if (typeId) q.set('type', typeId);
  if (tableId) q.set('table', String(tableId));
  try {
    const r = await fetch(`/api/guest-order?${q}`, { signal: AbortSignal.timeout(20000) });
    const body = await r.json();
    if (body?.ok && body.type) return { ...(body.type as LinkType), sets: body.sets ?? {} };
    return { error: TYPE_ERRORS[body?.error] ?? 'Menyu yüklənmədi. Səhifəni yeniləyin.' };
  } catch {
    return { error: 'Menyu yüklənmədi. Səhifəni yeniləyin.' };
  }
}

interface CartItem {
  menuItem: MenuItem;
  quantity: number;
  variantName?: string;
  variantId?: string;
}

export default function CustomerMenuPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ table?: string; type?: string }>;
}) {
  const { slug } = use(params);
  const { table: tableParam, type: typeParam } = use(searchParams);
  const tableId = tableParam ? parseInt(tableParam) : null;

  const [screen, setScreen] = useState<Screen>('menu');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [table, setTable] = useState<RestaurantTable | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  // Every item, hidden ones too: a set can hold an ayran that is not on the QR menu.
  const [menuAll, setMenuAll] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<{ name: string }[]>([]);
  const [activeCategory, setActiveCategory] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [noteOpen, setNoteOpen]   = useState(false);
  // Online orders only: the shop has to be able to call back, so the phone is
  // required; the address is optional because some guests come to collect.
  const [phone, setPhone]         = useState('');
  const [address, setAddress]     = useState('');
  const [menuOnly, setMenuOnly] = useState(false);
  const [companyId, setCompanyId] = useState('');
  const [serviceCharge, setServiceCharge] = useState<ServiceCharge>(NO_SERVICE_CHARGE);
  const [linkType, setLinkType] = useState<LinkType | null>(null);
  // One id per order, so pressing again after a lost reply sends the same one.
  const [orderId, setOrderId] = useState(() => crypto.randomUUID());

  // Variant picker state
  const [variantItem, setVariantItem] = useState<MenuItem | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<MenuItemVariant | null>(null);
  // Yeməyin tərkibi (lib/ingredients): which card shows its whole text.
  const [openIngredients, setOpenIngredients] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const company = await fetchCompanyBySlug(slug);
      if (!company) { setError('Restoran tapılmadı.'); setLoading(false); return; }
      setCompanyName(company.name);
      setLogoUrl(company.logoUrl);
      applyBrand(company.brandColor);
      setCompanyContext(company.id);
      setCompanyId(company.id);
      const [menuRes, catRes, tableRes, tablesEnabled, qrEnabled, menuOnlyVal, sc, lt] = await Promise.all([
        supabase.rpc('get_public_menu_items', { p_company_id: company.id }),
        supabase.rpc('get_public_categories', { p_company_id: company.id }),
        tableId ? supabase.rpc('get_public_table', { p_company_id: company.id, p_table_id: tableId }) : Promise.resolve({ data: [], error: null }),
        fetchTablesEnabled(),
        fetchQrEnabled(),
        fetchMenuOnly(),
        fetchGuestServiceCharge(),
        fetchLinkType(company.id, typeParam, tableId),
      ]);

      if (!qrEnabled && !menuOnlyVal || (tableId && !tablesEnabled)) {
        setError('QR sifariş hal-hazırda aktiv deyil.');
        setLoading(false);
        return;
      }

      if ('error' in lt) { setError(lt.error); setLoading(false); return; }
      // Every price the guest sees is already the type's, through the same
      // typedPrice the server charges with.
      const typed = (p: unknown) => typedPrice(Number(p), lt.change);
      const m = (menuRes.data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        name: r.name as string,
        price: typed(r.price),
        category: r.category as string,
        available: r.available as boolean,
        qrVisible: (r.qr_visible as boolean) ?? true,
        variants: (r.variants as MenuItem['variants'])?.map(v => ({ ...v, price: typed(v.price) })) ?? undefined,
        image: (r.image as string) ?? undefined,
        // Yeməyin tərkibi (20261115_menu_ingredients.sql); absent on an older database.
        ingredients: (r.ingredients as string | null) ?? undefined,
        setItems: lt.sets[r.id as string],
        // Çəki ilə satılır (20261127): the price is per kq; absent on an older database.
        ...(r.by_weight ? { byWeight: true } : {}),
      }));
      // Two independent switches, both of which must be on for a customer to see it:
      // `available` (sold at all — shared with the POS) and `qr_visible` (shown on
      // this menu — QR only). Hiding a category from QR hides everything inside it.
      const c: { name: string; available: boolean; qrVisible: boolean }[] = (catRes.data ?? []).map((r: Record<string, unknown>) => ({
        name: r.name as string,
        available: r.available as boolean,
        qrVisible: (r.qr_visible as boolean) ?? true,
      }));
      const availableCats = c.filter(cat => cat.available && cat.qrVisible).map(cat => ({ name: cat.name }));
      const tableRow = tableId ? ((tableRes.data ?? []) as Record<string, unknown>[])[0] ?? null : null;
      if (tableId && !tableRow) { setError('Masa tapılmadı.'); setLoading(false); return; }
      const t: RestaurantTable | null = tableRow ? {
        id: tableRow.id as number,
        name: (tableRow.name as string) ?? `Masa ${tableRow.id}`,
        capacity: (tableRow.capacity as number) ?? 4,
        x: tableRow.x as number | undefined,
        y: tableRow.y as number | undefined,
        w: (tableRow.w as number) ?? 100,
        h: (tableRow.h as number) ?? 70,
        shape: ((tableRow.shape as string) ?? 'rect') as RestaurantTable['shape'],
      } : null;

      setTable(t);
      const visible = m.filter((item: MenuItem) => item.available && item.qrVisible !== false);
      setMenu(visible);
      setMenuAll(m);
      setCategories(availableCats);
      const firstCat = availableCats.find((cat: { name: string }) => visible.some((i: MenuItem) => i.category === cat.name));
      if (firstCat) setActiveCategory(firstCat.name);
      setMenuOnly(menuOnlyVal);
      setServiceCharge(sc);
      setLinkType(lt);
      setLoading(false);
    }
    load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, tableId, typeParam]);

  function handleTapItem(item: MenuItem) {
    if ((item.variants?.length ?? 0) > 0) {
      setSelectedVariant(item.variants![0]);
      setVariantItem(item);
    } else {
      addToCart(item);
    }
  }

  function confirmVariant() {
    if (!variantItem || !selectedVariant) return;
    addToCart({ ...variantItem, price: selectedVariant.price }, selectedVariant.name, selectedVariant.id);
    setVariantItem(null);
    setSelectedVariant(null);
  }

  function addToCart(item: MenuItem, variantName?: string, variantId?: string) {
    const key = item.id + (variantName ?? '');
    setCart(prev => {
      const ex = prev.find(c => c.menuItem.id === item.id && (c.variantName ?? '') === (variantName ?? ''));
      if (ex) return prev.map(c =>
        c.menuItem.id === item.id && (c.variantName ?? '') === (variantName ?? '')
          ? { ...c, quantity: c.quantity + 1 } : c
      );
      return [...prev, { menuItem: item, quantity: 1, variantName, variantId }];
    });
    void key;
  }

  function removeFromCart(itemId: string, variantName?: string) {
    setCart(prev => {
      const ex = prev.find(c => c.menuItem.id === itemId && (c.variantName ?? '') === (variantName ?? ''));
      if (!ex) return prev;
      if (ex.quantity === 1) return prev.filter(c => !(c.menuItem.id === itemId && (c.variantName ?? '') === (variantName ?? '')));
      return prev.map(c =>
        c.menuItem.id === itemId && (c.variantName ?? '') === (variantName ?? '')
          ? { ...c, quantity: c.quantity - 1 } : c
      );
    });
  }

  const dishesSum = dishesTotal(cart);
  // Xidmət haqqı as /api/guest-order will put it on the order, so the guest
  // sees the total the bill will say.
  const servicePercent = chargeFor(serviceCharge, linkType?.id ?? '');
  const serviceSum = serviceAmount(dishesSum, servicePercent);
  const cartTotal = cartToPay(dishesSum, serviceSum);
  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const visibleItems = menu.filter(i => i.category === activeCategory);

  const phoneOk = phone.replace(/\D/g, '').length >= 7;

  async function placeOrder() {
    if (cart.length === 0) return;
    if (!table && !phoneOk) return;
    // Phone and address ride in the note: the till already shows it on the
    // order, so the seller sees them without a schema or till change.
    const note = [
      !table && `Tel: ${phone.trim()}`,
      !table && address.trim() && `Ünvan: ${address.trim()}`,
      orderNote.trim(),
    ].filter(Boolean).join(' · ');
    setSubmitting(true);
    // Through the server, which prices the order from the menu: the guest sends
    // only what they picked (app/api/guest-order).
    const ok = await fetch('/api/guest-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: orderId,
        companyId,
        tableId: table?.id ?? null,
        type: typeParam ?? null,
        note: note || undefined,
        lines: cart.map(c => ({ menuItemId: c.menuItem.id, variantId: c.variantId ?? null, quantity: c.quantity })),
      }),
      signal: AbortSignal.timeout(20000),
    }).then(r => r.ok, () => false);
    if (!ok) {
      // Not "accepted": the guest would wait for food nobody saw.
      setSubmitting(false);
      alert('Sifariş göndərilmədi. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
      return;
    }
    setOrderId(crypto.randomUUID());
    setSubmitting(false);
    setCart([]);
    setCartOpen(false);
    setOrderNote('');
    setNoteOpen(false);
    setPhone('');
    setAddress('');
    setScreen('confirm');
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="w-8 h-8 border-2 border-primary-800 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <Coffee className="w-12 h-12 mx-auto mb-3 text-gray-200" />
          <p className="text-gray-500">{error}</p>
        </div>
      </div>
    );
  }

  if (screen === 'confirm') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-6">
        <div className="text-center max-w-xs">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
            <span className="text-3xl">✓</span>
          </div>
          <h1 className="text-xl font-bold text-gray-800 mb-2">Sifarişiniz qəbul edildi!</h1>
          <p className="text-sm text-gray-500 mb-6">
            {table ? `${table.name} üçün sifariş verildi.` : 'Sifariş verildi.'} Tezliklə hazırlanacaq.
          </p>
          <button
            onClick={() => setScreen('menu')}
            className="w-full bg-primary-800 hover:bg-primary-900 text-white font-semibold py-3 rounded-xl text-sm transition-colors"
          >
            Yenidən sifariş ver
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-gray-100 px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          {logoUrl && (
            <img src={logoUrl} alt="" className="w-8 h-8 rounded-lg object-cover border border-gray-100 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-gray-800 text-sm truncate">{companyName}</p>
            {(table || linkType?.builtIn === null) && (
              <p className="text-xs text-gray-400 truncate">
                {[linkType?.builtIn === null && linkType.name, table?.name].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>
        {!menuOnly && (
          <button
            onClick={() => setCartOpen(true)}
            className="relative w-10 h-10 flex items-center justify-center rounded-xl bg-primary-800 text-white"
          >
            <ShoppingCart className="w-5 h-5" />
            {cartCount > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                {cartCount}
              </span>
            )}
          </button>
        )}
      </header>

      {/* Category tabs */}
      <div className="sticky top-14 z-30 bg-white border-b border-gray-100 px-4 overflow-x-auto">
        <div className="flex gap-1 py-2 min-w-max">
          {categories.filter(c => menu.some(i => i.category === c.name)).map(c => (
            <button
              key={c.name}
              onClick={() => setActiveCategory(c.name)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                activeCategory === c.name
                  ? 'bg-primary-800 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Menu items */}
      <main className="flex-1 p-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-2xl mx-auto">
          {visibleItems.map(item => {
            const hasVariants = (item.variants?.length ?? 0) > 0;
            const inCart = cart.filter(c => c.menuItem.id === item.id);
            const totalInCart = inCart.reduce((s, c) => s + c.quantity, 0);
            return (
              <div key={item.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden flex flex-col">
                {item.image
                  ? <img src={item.image} alt={item.name} className="w-full aspect-[4/3] object-cover" />
                  : <div className="w-full aspect-[4/3] bg-primary-50 flex items-center justify-center"><Coffee className="w-8 h-8 text-primary-200" /></div>
                }
                <div className="p-3 flex flex-col flex-1">
                  <p className="text-sm font-semibold text-gray-800">{item.name}</p>
                  {item.setItems && <p className="text-xs text-gray-500 mt-1">{guestSetLine(item.setItems, menuAll)}</p>}
                  {item.ingredients && (
                    <button
                      type="button"
                      onClick={() => setOpenIngredients(o => o === item.id ? null : item.id)}
                      className="text-left mt-1"
                    >
                      <span className={`text-xs text-gray-500 ${openIngredients === item.id ? '' : 'line-clamp-2'}`}>
                        <span className="font-medium text-gray-600">Tərkibi: </span>{item.ingredients}
                      </span>
                    </button>
                  )}
                  <div className="flex-1" />
                  <p className="text-xs text-primary-800 font-bold mt-1">
                    {hasVariants
                      ? `${Math.min(...item.variants!.map(v => v.price)).toFixed(2)} ₼ →`
                      : `${item.price.toFixed(2)} ₼${item.byWeight ? ' / kq' : ''}`}
                  </p>
                  {(hasVariants || !menuOnly) && (
                    <div className="mt-2">
                      {hasVariants ? (
                        <button
                          onClick={() => handleTapItem(item)}
                          className="w-full py-1.5 rounded-lg bg-primary-800 text-white text-xs font-semibold transition-colors hover:bg-primary-900 flex items-center justify-center gap-1"
                        >
                          {totalInCart > 0 && <span className="bg-white/25 px-1.5 rounded-md">{totalInCart}</span>}
                          {menuOnly ? 'Növlər' : 'Seç'}
                        </button>
                      ) : totalInCart > 0 ? (
                        <div className="flex items-center justify-between">
                          <button onClick={() => removeFromCart(item.id)} className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center">
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-sm font-semibold">{totalInCart}</span>
                          <button onClick={() => addToCart(item)} className="w-7 h-7 rounded-lg bg-primary-800 text-white flex items-center justify-center">
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => handleTapItem(item)}
                          className="w-full py-1.5 rounded-lg bg-primary-800 text-white text-xs font-semibold transition-colors hover:bg-primary-900"
                        >
                          Əlavə et
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* Bottom order bar */}
      {!menuOnly && cartCount > 0 && !cartOpen && (
        <div className="sticky bottom-0 p-4 bg-white border-t border-gray-100">
          <button
            onClick={() => setCartOpen(true)}
            className="w-full max-w-2xl mx-auto flex items-center justify-between bg-primary-800 hover:bg-primary-900 text-white px-5 py-3.5 rounded-xl font-semibold transition-colors"
          >
            <span className="bg-white/20 px-2 py-0.5 rounded-lg text-sm">{cartCount}</span>
            <span>Sifarişə bax</span>
            <span className="text-sm">{cartTotal.toFixed(2)} ₼</span>
          </button>
        </div>
      )}

      {/* Cart drawer */}
      {!menuOnly && cartOpen && (
        <>
          <div className="fixed inset-0 bg-black/40 z-50" onClick={() => setCartOpen(false)} />
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-2xl shadow-xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <h3 className="font-bold text-gray-800">Sifariş</h3>
              <button onClick={() => setCartOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-gray-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {cart.map((c, idx) => (
                <div key={`${c.menuItem.id}-${c.variantName ?? ''}-${idx}`} className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <button onClick={() => removeFromCart(c.menuItem.id, c.variantName)} className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="min-w-5 text-center text-sm font-semibold whitespace-nowrap">{c.quantity}{c.menuItem.byWeight ? ' kq' : ''}</span>
                    <button onClick={() => addToCart(c.menuItem, c.variantName)} className="w-7 h-7 rounded-lg bg-primary-800 text-white flex items-center justify-center">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-800">{c.menuItem.name}</p>
                    {c.variantName && <p className="text-xs text-gray-400">{c.variantName}</p>}
                  </div>
                  <span className="text-sm font-semibold text-gray-800">{lineMoney(c.menuItem.price, c.quantity).toFixed(2)} ₼</span>
                </div>
              ))}
            </div>
            <div className="p-5 border-t border-gray-100 space-y-3">
              {serviceSum > 0 && (
                <div className="space-y-1 text-sm text-gray-500">
                  <div className="flex justify-between"><span>Məbləğ</span><span>{dishesSum.toFixed(2)} ₼</span></div>
                  <div className="flex justify-between"><span>Xidmət haqqı ({servicePercent}%)</span><span>{serviceSum.toFixed(2)} ₼</span></div>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-500">Cəmi</span>
                <span className="font-bold text-gray-800">{cartTotal.toFixed(2)} ₼</span>
              </div>
              {!table && (
                <>
                  <input
                    type="tel" inputMode="tel" autoComplete="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="Telefon nömrəsi *"
                    className="w-full text-sm rounded-xl border border-stone-200 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary-400 placeholder:text-stone-300"
                  />
                  <input
                    type="text" autoComplete="street-address"
                    value={address}
                    onChange={e => setAddress(e.target.value)}
                    placeholder="Ünvan (istəyə bağlı)"
                    className="w-full text-sm rounded-xl border border-stone-200 px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary-400 placeholder:text-stone-300"
                  />
                </>
              )}
              {!noteOpen ? (
                <button
                  onClick={() => setNoteOpen(true)}
                  className="text-xs text-stone-400 hover:text-stone-600 flex items-center gap-1 py-1"
                >
                  <span>+</span> Qeyd əlavə et
                </button>
              ) : (
                <textarea
                  autoFocus
                  value={orderNote}
                  onChange={e => setOrderNote(e.target.value)}
                  placeholder="Xüsusi istək və ya qeyd"
                  rows={3}
                  className="w-full text-sm rounded-xl border border-stone-200 px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-primary-400 placeholder:text-stone-300"
                />
              )}
              <button
                onClick={placeOrder}
                disabled={submitting || (!table && !phoneOk)}
                className="w-full bg-primary-800 hover:bg-primary-900 disabled:opacity-60 text-white font-semibold py-3.5 rounded-xl text-sm transition-colors"
              >
                {submitting ? 'Göndərilir...' : 'Sifariş ver'}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Variant picker modal */}
      {variantItem && (
        <>
          <div className="fixed inset-0 bg-black/40 z-50" onClick={() => setVariantItem(null)} />
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-2xl shadow-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-gray-800">{variantItem.name}</h3>
              <button onClick={() => setVariantItem(null)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-gray-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2 mb-5">
              {variantItem.variants!.map(v => (
                <button
                  key={v.id}
                  onClick={() => setSelectedVariant(v)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 text-sm font-medium transition-colors ${
                    selectedVariant?.id === v.id
                      ? 'border-primary-800 bg-primary-50 text-primary-900'
                      : 'border-gray-200 text-gray-700'
                  }`}
                >
                  {v.name}
                  <span className="text-xs opacity-70">{v.price.toFixed(2)} ₼</span>
                </button>
              ))}
            </div>
            {!menuOnly && (
              <button
                onClick={confirmVariant}
                className="w-full bg-primary-800 hover:bg-primary-900 text-white font-semibold py-3.5 rounded-xl text-sm transition-colors"
              >
                Əlavə et · {selectedVariant?.price.toFixed(2)} ₼
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
