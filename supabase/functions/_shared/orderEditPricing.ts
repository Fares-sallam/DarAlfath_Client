// Editing the books of an order («تعديل الطلب»): the arithmetic of the new total, kept apart from the edge function so it can be
// tested without a database. edit-storefront-order reads the prices, the offers and the shipping rate from the database exactly as
// create-storefront-order does, then asks this file what the order would cost; the SQL function apply_order_edit writes it.
//
// The rules copy create-storefront-order on purpose (an edited order must cost what the same cart would cost if it were ordered
// now), with one difference: a coupon the order already holds is KEPT while the cart still meets its conditions (its minimum, its
// book, its channel), even if its dates ran out or its uses were used up since, because the customer already claimed it. When the
// new cart no longer meets them the coupon would be lost; the customer is told first and must agree (see `couponLoss`).

export interface PricedLine {
  product_id: string;
  variant_id: string;
  quantity: number;
  price_per_item: number;
  is_digital: boolean;
}

export interface HeldCoupon {
  id: string;
  code: string;
  type: string | null;
  value: number | string | null;
  min_order: number | string | null;
  product_id: string | null;
  channel?: string | null;
  country_id?: string | null;
  user_id?: string | null;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** The price this channel charges for an edition (product_variants.sale_channel): the same function create-storefront-order has. */
export function channelPrice(v: Record<string, unknown>, channel: 'web' | 'app'): number {
  const sale = Number(v.sale_price ?? v.price);
  const base = v.base_price != null ? Number(v.base_price) : null;
  const ch = v.sale_channel;
  const applies = !ch || ch === 'all' || ch === channel;
  return applies || base == null || !Number.isFinite(base) ? sale : Math.max(base, sale);
}

/** What a coupon takes off a cart whose books cost `subtotal`: money off, or the shipping. */
export function couponEffect(
  coupon: Pick<HeldCoupon, 'type' | 'value' | 'product_id'>,
  lines: readonly PricedLine[],
  subtotal: number,
): { discount: number; freeShipping: boolean } {
  const value = Number(coupon.value) || 0;
  switch (coupon.type) {
    case 'نسبة':
      return { discount: round2((subtotal * value) / 100), freeShipping: false };
    case 'مبلغ ثابت':
      return { discount: Math.min(value, subtotal), freeShipping: false };
    case 'شحن مجاني':
      return { discount: 0, freeShipping: true };
    case 'خصم منتج': {
      const match = lines.find((l) => l.product_id === coupon.product_id);
      return { discount: match ? Math.min(value, match.price_per_item * match.quantity) : 0, freeShipping: false };
    }
    default:
      return { discount: 0, freeShipping: false };
  }
}

const channelWords = (channel: 'web' | 'app') => (channel === 'app' ? 'التطبيق' : 'الموقع');

/**
 * Why the coupon the order holds would no longer apply to the new cart, or null when it still does (then it stays, whatever its
 * dates and uses say now). `blockedBy` are the offers in the new cart that do not allow a coupon with them.
 */
export function couponLoss(
  coupon: HeldCoupon,
  lines: readonly PricedLine[],
  subtotal: number,
  ctx: { channel: 'web' | 'app'; countryId: string | null; userId: string; blockedBy: readonly string[] },
): string | null {
  const min = Number(coupon.min_order) || 0;
  if (min > 0 && subtotal < min) return `الكود «${coupon.code}» محتاج طلب بقيمة ${min} على الأقل.`;
  if (coupon.product_id && !lines.some((l) => l.product_id === coupon.product_id)) return `الكود «${coupon.code}» خاص بكتاب مش موجود في الطلب بعد التعديل.`;
  if (coupon.country_id && coupon.country_id !== ctx.countryId) return `الكود «${coupon.code}» مش متاح لبلد الطلب.`;
  if (coupon.user_id && coupon.user_id !== ctx.userId) return `الكود «${coupon.code}» مش متاح لحسابك.`;
  if (coupon.channel && coupon.channel !== 'all' && coupon.channel !== ctx.channel) return `الكود «${coupon.code}» متاح على ${channelWords(coupon.channel === 'app' ? 'app' : 'web')} فقط.`;
  if (ctx.blockedBy.length > 0) {
    const names = ctx.blockedBy.map((n) => `«${n}»`).join('، ');
    return `الكود «${coupon.code}» لا يُستخدم مع ${ctx.blockedBy.length > 1 ? 'العروض' : 'العرض'} ${names} الموجود في الطلب بعد التعديل.`;
  }
  return null;
}

/** The shipping of the new cart: nothing for a cart with no paper books, free past the live offer (Egypt only), else the rate found. */
export function pickShipping(p: { hasPhysical: boolean; isEgypt: boolean; freeThreshold: number; subtotal: number; rate: number }): number {
  if (!p.hasPhysical) return 0;
  const free = p.isEgypt && p.freeThreshold > 0 && p.subtotal >= p.freeThreshold;
  return free ? 0 : p.rate;
}

export interface EditTotals {
  subtotal: number;
  discount: number;
  shipping: number;
  /** the collection fee of a cash-on-delivery order, already inside `total` */
  cod_fee: number;
  total: number;
  /** the coupon the order holds, and whether it stays on it */
  coupon: { id: string; code: string; kept: boolean; reason: string | null } | null;
}

/** «رسوم تحصيل»: the same rounding (to the piaster) as the database trigger on orders. */
export const collectionFee = (base: number, percent: number): number =>
  percent > 0 && base > 0 ? Math.round(base * percent + 1e-9) / 100 : 0;

/**
 * The new order totals. `shipping` is what the cart costs to ship before any coupon; a kept free-shipping coupon removes it.
 * A coupon that would be lost is dropped from the totals (the caller refuses to save until the customer agrees to that).
 */
export function editTotals(p: {
  lines: readonly PricedLine[];
  shipping: number;
  coupon: HeldCoupon | null;
  loss: string | null;
  /** the percentage the order was placed with (0 = no collection fee) */
  codFeePercent?: number;
}): EditTotals {
  const subtotal = round2(p.lines.reduce((s, l) => s + l.price_per_item * l.quantity, 0));
  let discount = 0;
  let shipping = p.shipping;
  if (p.coupon && p.loss === null) {
    const effect = couponEffect(p.coupon, p.lines, subtotal);
    discount = effect.discount;
    if (effect.freeShipping) shipping = 0;
  }
  return {
    subtotal,
    discount,
    shipping,
    cod_fee: collectionFee(round2(subtotal - discount + shipping), p.codFeePercent ?? 0),
    total: round2(subtotal - discount + shipping + collectionFee(round2(subtotal - discount + shipping), p.codFeePercent ?? 0)),
    coupon: p.coupon ? { id: p.coupon.id, code: p.coupon.code, kept: p.loss === null, reason: p.loss } : null,
  };
}

/** The cart the customer sent, cleaned: one entry per edition, quantities 1..99. Anything else is refused by the caller. */
export function mergeRequested(items: unknown): { variant_id: string; quantity: number }[] | null {
  if (!Array.isArray(items) || items.length === 0 || items.length > 60) return null;
  const merged = new Map<string, number>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') return null;
    const id = (raw as { variant_id?: unknown }).variant_id;
    if (typeof id !== 'string' || id.length === 0) return null;
    const qty = Math.floor(Number((raw as { quantity?: unknown }).quantity));
    if (!Number.isFinite(qty) || qty < 1) return null;
    merged.set(id, Math.min(99, (merged.get(id) ?? 0) + qty));
  }
  return [...merged].map(([variant_id, quantity]) => ({ variant_id, quantity }));
}
