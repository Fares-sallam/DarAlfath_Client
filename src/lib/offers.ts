// Discounts and offers («إدارة الكوبونات والخصم» in the dashboard): what the shop shows about them. Pure, no React, no Supabase.
//
// The PRICES never come from here: the percentage and amount offers are already inside the prices the database serves (the
// two public views), and a cart is priced by the database's `apply_offers` (the same function the order functions call). This
// file only turns what the database says into the words and numbers the shop shows.

export type OfferKind = 'percent' | 'amount' | 'buy_get';

/** One row of the `discount_offers_live` view: an offer that is on right now, and one book it covers. */
export interface LiveOfferRow {
  offer_id: string;
  name: string;
  kind: OfferKind;
  value: number | string | null;
  buy_qty: number | null;
  get_qty: number | null;
  same_product_only: boolean;
  include_digital: boolean;
  channel: 'all' | 'web' | 'app';
  country_id: string | null;
  ends_at: string | null;
  product_id: string;
}

export interface ProductOffer {
  id: string;
  name: string;
  kind: OfferKind;
  value: number | null;
  buyQty: number | null;
  getQty: number | null;
  sameProductOnly: boolean;
  endsAt: string | null;
}

/** The offers that apply to the website (and this country), per book. */
export function offersByProduct(rows: readonly LiveOfferRow[], countryId: string | null): Map<string, ProductOffer[]> {
  const out = new Map<string, ProductOffer[]>();
  for (const r of rows) {
    if (r.channel === 'app') continue;
    if (r.country_id && countryId && r.country_id !== countryId) continue;
    const list = out.get(r.product_id) ?? [];
    if (list.some((o) => o.id === r.offer_id)) continue;
    list.push({
      id: r.offer_id,
      name: r.name,
      kind: r.kind,
      value: r.value == null ? null : Number(r.value),
      buyQty: r.buy_qty,
      getQty: r.get_qty,
      sameProductOnly: !!r.same_product_only,
      endsAt: r.ends_at,
    });
    out.set(r.product_id, list);
  }
  return out;
}

/** «اشتري 2 وخذ 1 مجانًا» */
export const buyGetLabel = (o: Pick<ProductOffer, 'buyQty' | 'getQty'>): string => `اشتري ${o.buyQty} وخذ ${o.getQty} مجانًا`;

/** What an offer does, in one line («خصم 20٪», «خصم 10 ج.م», «اشتري 2 وخذ 1 مجانًا»). */
export function offerHeadline(o: ProductOffer, currency = 'ج.م'): string {
  const n = (v: number | null) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(v));
  if (o.kind === 'percent') return `خصم ${n(o.value)}٪`;
  if (o.kind === 'amount') return `خصم ${n(o.value)} ${currency} على كل نسخة`;
  return buyGetLabel(o) + (o.sameProductOnly ? ' (على نفس الكتاب)' : '');
}

/** The buy-and-get offer to advertise on a book (the first one), if any. */
export function buyGetOf(offers: readonly ProductOffer[] | undefined): ProductOffer | null {
  return offers?.find((o) => o.kind === 'buy_get' && o.buyQty && o.getQty) ?? null;
}

/** «ينتهي اليوم» / «ينتهي غدًا» / «ينتهي 25 ديسمبر», or null when it has no end (or has ended). */
export function endsText(endsAt: string | null, now: Date = new Date()): string | null {
  if (!endsAt) return null;
  const end = new Date(endsAt);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return null;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(end) - startOfDay(now)) / 86_400_000);
  if (days <= 0) return 'ينتهي اليوم';
  if (days === 1) return 'ينتهي غدًا';
  return `ينتهي ${end.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })}`;
}

// ── the cart ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CartOffers {
  /** what the offers take off the cart (the free copies), in the shop's currency */
  savings: number;
  /** free copies per edition (variant id) */
  freeUnits: Record<string, number>;
  applied: { name: string; savings: number }[];
}

export const NO_CART_OFFERS: CartOffers = { savings: 0, freeUnits: {}, applied: [] };

/** What `apply_offers` answered, read safely (anything unexpected counts as no offers: the order functions price the order anyway). */
export function parseCartOffers(data: unknown): CartOffers {
  const d = data as { lines?: unknown; applied?: unknown } | null;
  if (!d || !Array.isArray(d.lines)) return NO_CART_OFFERS;
  const freeUnits: Record<string, number> = {};
  let savings = 0;
  for (const raw of d.lines) {
    const l = raw as { variant_id?: unknown; quantity?: unknown; free?: unknown; list_price?: unknown };
    if (l.free !== true || typeof l.variant_id !== 'string') continue;
    const qty = Math.floor(Number(l.quantity));
    const list = Number(l.list_price);
    if (!Number.isFinite(qty) || qty < 1 || !Number.isFinite(list) || list < 0) continue;
    freeUnits[l.variant_id] = (freeUnits[l.variant_id] ?? 0) + qty;
    savings += qty * list;
  }
  const applied = Array.isArray(d.applied)
    ? (d.applied as { name?: unknown; savings?: unknown }[])
        .filter((a) => typeof a.name === 'string' && Number(a.savings) > 0)
        .map((a) => ({ name: a.name as string, savings: Number(a.savings) }))
    : [];
  return { savings: Math.round(savings * 100) / 100, freeUnits, applied };
}
