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
  get_discount?: number | string | null;
  same_product_only: boolean;
  include_digital: boolean;
  allow_coupon?: boolean;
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
  /** buy-and-get: the percentage off the copies after the bought ones (100 = free) */
  getDiscount: number;
  sameProductOnly: boolean;
  includeDigital: boolean;
  /** may a coupon code be used with this offer */
  allowCoupon: boolean;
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
      getDiscount: r.get_discount == null ? 100 : Number(r.get_discount),
      sameProductOnly: !!r.same_product_only,
      includeDigital: !!r.include_digital,
      allowCoupon: r.allow_coupon !== false,
      endsAt: r.ends_at,
    });
    out.set(r.product_id, list);
  }
  return out;
}

/** 20 -> «20», 12.5 -> «12.5» (the same digits the rest of the labels use) */
const num = (n: number) => String(Math.round(n * 100) / 100);

/** «اشتري 2 وخذ 1 مجانًا» or, when the next copies are only discounted, «اشتري 2 وخذ 1 بخصم 20٪» */
export const buyGetLabel = (o: Pick<ProductOffer, 'buyQty' | 'getQty'> & { getDiscount?: number }): string =>
  (o.getDiscount ?? 100) >= 100 ? `اشتري ${o.buyQty} وخذ ${o.getQty} مجانًا` : `اشتري ${o.buyQty} وخذ ${o.getQty} بخصم ${num(o.getDiscount as number)}٪`;

/** What an offer does, in one line («خصم 20٪», «خصم 10 ج.م», «اشتري 2 وخذ 1 مجانًا»). */
export function offerHeadline(o: ProductOffer, currency = 'ج.م'): string {
  if (o.kind === 'percent') return `خصم ${num(Number(o.value))}٪`;
  if (o.kind === 'amount') return `خصم ${num(Number(o.value))} ${currency} على كل نسخة`;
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

/**
 * The line a book's card shows when one of its offers is about to end: «ينتهي اليوم» / «ينتهي غدًا» / «ينتهي بعد يومين» / «ينتهي بعد 3 أيام»
 * (the offer that ends first; nothing for an offer with no end, one further than `withinDays` days away, or one that has ended).
 * `urgent` is true for today and tomorrow.
 */
export function endingSoon(
  offers: readonly Pick<ProductOffer, 'endsAt'>[] | undefined,
  now: Date = new Date(),
  withinDays = 3,
): { text: string; urgent: boolean } | null {
  let soonest: Date | null = null;
  for (const o of offers ?? []) {
    if (!o.endsAt) continue;
    const end = new Date(o.endsAt);
    if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) continue;
    if (!soonest || end.getTime() < soonest.getTime()) soonest = end;
  }
  if (!soonest || soonest.getTime() - now.getTime() > withinDays * 86_400_000) return null;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(soonest) - startOfDay(now)) / 86_400_000);
  if (days <= 0) return { text: 'ينتهي اليوم', urgent: true };
  if (days === 1) return { text: 'ينتهي غدًا', urgent: true };
  return { text: days === 2 ? 'ينتهي بعد يومين' : `ينتهي بعد ${days} أيام`, urgent: false };
}

// ── the cart ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface CartOffers {
  /** what the offers take off the cart (the free and discounted copies), in the shop's currency */
  savings: number;
  /** the copies an offer made free or cheaper, per edition (variant id): how many, and the percentage off */
  offerUnits: Record<string, { qty: number; percent: number }[]>;
  applied: { name: string; savings: number }[];
  /** names of the offers in this cart that do not allow a coupon code with them */
  couponBlockedBy: string[];
}

export const NO_CART_OFFERS: CartOffers = { savings: 0, offerUnits: {}, applied: [], couponBlockedBy: [] };

/** What `apply_offers` answered, read safely (anything unexpected counts as no offers: the order functions price the order anyway). */
export function parseCartOffers(data: unknown): CartOffers {
  const d = data as { lines?: unknown; applied?: unknown; coupon_blocked_by?: unknown } | null;
  if (!d || !Array.isArray(d.lines)) return NO_CART_OFFERS;
  const offerUnits: Record<string, { qty: number; percent: number }[]> = {};
  let savings = 0;
  for (const raw of d.lines) {
    const l = raw as { variant_id?: unknown; quantity?: unknown; price_per_item?: unknown; list_price?: unknown };
    if (typeof l.variant_id !== 'string' || l.list_price == null) continue;
    const qty = Math.floor(Number(l.quantity));
    const list = Number(l.list_price);
    const paid = Number(l.price_per_item);
    if (!Number.isFinite(qty) || qty < 1 || !Number.isFinite(list) || list <= 0 || !Number.isFinite(paid) || paid < 0 || paid >= list) continue;
    (offerUnits[l.variant_id] ??= []).push({ qty, percent: Math.round(((list - paid) / list) * 100) });
    savings += qty * (list - paid);
  }
  const applied = Array.isArray(d.applied)
    ? (d.applied as { name?: unknown; savings?: unknown }[])
        .filter((a) => typeof a.name === 'string' && Number(a.savings) > 0)
        .map((a) => ({ name: a.name as string, savings: Number(a.savings) }))
    : [];
  const couponBlockedBy = Array.isArray(d.coupon_blocked_by)
    ? (d.coupon_blocked_by as unknown[]).filter((n): n is string => typeof n === 'string' && n.length > 0)
    : [];
  return { savings: Math.round(savings * 100) / 100, offerUnits, applied, couponBlockedBy };
}

/** «نسخة مجانًا» / «2 نسخ بخصم 20٪» for one edition's row in the cart. */
export function offerUnitsText(units: readonly { qty: number; percent: number }[] | undefined): string {
  if (!units?.length) return '';
  return units
    .map(({ qty, percent }) => {
      const copies = qty === 1 ? 'نسخة' : qty === 2 ? 'نسختان' : `${qty} نسخ`;
      return percent >= 100 ? `${copies} مجانًا` : `${copies} بخصم ${percent}٪`;
    })
    .join('، ');
}

/**
 * What checkout tells the customer while a «no coupon» offer is in the cart. The coupon box stays usable: a coupon for one
 * particular book still works on other books, and the server decides for the code that is typed (see validate-coupon).
 */
export function couponBlockedHint(names: readonly string[]): string {
  return `في سلتك ${names.length > 1 ? 'العروض' : 'العرض'} ${names.map((n) => `«${n}»`).join('، ')}، وده لا يُجمع مع كود خصم على الطلب كله. تقدر تشيل كتب العرض وتستخدم الكود، أو تستخدم كود خاص بكتاب تاني.`;
}
