// Discounts and offers («إدارة الكوبونات والخصم»): what a cart really costs once the live offers are applied.
//
// The three order functions (create-storefront-order, initiate-paymob-payment, validate-coupon) all price a cart from the
// database, never from what the browser says. They call this right after they have each copy's price, and charge the lines it
// returns: unit prices after the percentage / amount offers, and a copy that a «buy N get M free» offer makes free comes back as
// its own line, priced after its discount (price 0 when the offer makes it free), so the order, its items and the payment amount
// all agree with no change to the order SQL.
// The arithmetic lives in the database (rpc apply_offers) so the card, the cart and these functions can never disagree.

export interface CartLine {
  product_id: string;
  variant_id: string;
  quantity: number;
  price_per_item: number;
  is_digital: boolean;
  /**
   * Only on lines that come back from applyOffers: what ONE copy cost before any offer, and the offers that took money off it
   * (empty when none did). The order functions hand both to the order RPCs, which keep them on the order item so the dashboard
   * can say exactly which offer applied instead of guessing. Absent when the database did not say (an older apply_offers):
   * the order is then made as before, with no snapshot.
   */
  orig_price?: number;
  offers?: LineOffer[];
}

/** One offer that lowered one copy of a line (as apply_offers reports it, cleaned by cleanLineOffers). */
export interface LineOffer {
  offer_id?: string;
  name?: string;
  kind: 'percent' | 'amount' | 'buy_get';
  value?: number;
  get_discount?: number;
  buy_qty?: number;
  get_qty?: number;
  /** How much this offer took off ONE copy. */
  saved_per_item: number;
}

export interface AppliedOffer {
  offer_id: string;
  name: string;
  kind: string;
  savings: number;
}

export interface OfferResult {
  /** The cart as it is charged. Same shape as the lines that came in. */
  lines: CartLine[];
  subtotal: number;
  /** What the offers took off, against the prices that came in. */
  savings: number;
  applied: AppliedOffer[];
  /** Names of the offers in effect in this cart that do not allow a coupon code with them (empty: a coupon may be used). */
  couponBlockedBy: string[];
  /** The same, per book: {product id: offer names}, for a coupon that is only for one book. */
  couponBlockedByProduct: Record<string, string[]>;
}

/**
 * The offers that stop THIS coupon in THIS cart (empty: the coupon may be used).
 *   - a coupon for one particular book («خصم منتج») is stopped only when that book is itself under such an offer;
 *   - any other coupon (a percentage or an amount off the order, free shipping) is for the whole order and is stopped while
 *     the cart holds any book under such an offer; it works again once those books are taken out.
 * A coupon that does not exist is not this function's business (the caller already ignores or refuses it).
 */
export function couponBlockNames(
  result: Pick<OfferResult, 'couponBlockedBy' | 'couponBlockedByProduct'>,
  coupon: { type?: string | null; product_id?: string | null } | null | undefined,
): string[] {
  if (!coupon) return [];
  if (coupon.type === 'خصم منتج' && coupon.product_id) return result.couponBlockedByProduct[coupon.product_id] ?? [];
  return result.couponBlockedBy;
}

/** What a customer is told when a coupon is refused because of an offer in the cart. */
export function couponBlockedMessage(names: readonly string[]): string {
  const list = names.map((n) => `«${n}»`).join('، ');
  return `هذا الكود لا يُستخدم مع ${names.length > 1 ? 'العروض' : 'العرض'} ${list} الموجود في سلتك.`;
}

/** The slice of a Supabase client this needs (kept small so it can be tested with a stand-in). */
export interface RpcClient {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
}

export class OffersError extends Error {}

const round2 = (n: number) => Math.round(n * 100) / 100;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const finiteNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e9 ? v : undefined);

/**
 * The offers of a line, from whatever the database sent. Anything that is not a clean offer is dropped, and a list that does
 * not come out clean (not an array, a bad kind, a missing or negative saving) is rejected as a whole (undefined = no
 * snapshot for this line), so a half-understood list can never be stored as if it were the whole truth.
 */
export function cleanLineOffers(raw: unknown): LineOffer[] | undefined {
  if (!Array.isArray(raw) || raw.length > 5) return undefined;
  const out: LineOffer[] = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return undefined;
    const o = e as Record<string, unknown>;
    if (o.kind !== 'percent' && o.kind !== 'amount' && o.kind !== 'buy_get') return undefined;
    const saved = finiteNum(o.saved_per_item);
    if (saved === undefined || saved < 0) return undefined;
    const item: LineOffer = { kind: o.kind, saved_per_item: round2(saved) };
    if (typeof o.offer_id === 'string' && UUID_RE.test(o.offer_id)) item.offer_id = o.offer_id;
    if (typeof o.name === 'string' && o.name.trim()) item.name = o.name.trim().slice(0, 200);
    for (const k of ['value', 'get_discount', 'buy_qty', 'get_qty'] as const) {
      const n = finiteNum(o[k]);
      if (n !== undefined) item[k] = n;
    }
    out.push(item);
  }
  return out;
}

/**
 * The snapshot fields of a line, or {} when there is no usable one: both fields or neither, so a line never carries an offers
 * list without the price it was taken from. Used on what the database sent and again where a line is handed to an order RPC.
 */
export function lineSnapshot(l: { orig_price?: unknown; offers?: unknown }): { orig_price?: number; offers?: LineOffer[] } {
  const orig = finiteNum(l.orig_price);
  const offers = cleanLineOffers(l.offers);
  if (orig === undefined || orig < 0 || offers === undefined) return {};
  return { orig_price: round2(orig), offers };
}

/** The database has no `apply_offers` yet (the migration is not applied): behave as before, with no offers. */
function isMissingFunction(error: { message?: string; code?: string }): boolean {
  const text = `${error.code ?? ''} ${error.message ?? ''}`;
  return /PGRST202|42883|Could not find the function|does not exist/i.test(text);
}

export async function applyOffers(
  sb: RpcClient,
  lines: CartLine[],
  channel: 'web' | 'app',
  countryId: string | null,
): Promise<OfferResult> {
  const plain = (): OfferResult => {
    const subtotal = round2(lines.reduce((s, l) => s + l.price_per_item * l.quantity, 0));
    return { lines, subtotal, savings: 0, applied: [], couponBlockedBy: [], couponBlockedByProduct: {} };
  };
  if (lines.length === 0) return plain();

  const { data, error } = await sb.rpc('apply_offers', {
    p_items: lines.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity, unit_price: l.price_per_item })),
    p_channel: channel,
    p_country: countryId,
  });

  if (error) {
    if (isMissingFunction(error)) return plain();
    throw new OffersError(error.message || 'apply_offers failed');
  }

  const res = data as {
    lines?: { variant_id: string; product_id: string; quantity: number; price_per_item: number; orig_price?: unknown; offers?: unknown }[];
    subtotal?: number;
    savings?: number;
    applied?: AppliedOffer[];
    coupon_blocked_by?: unknown;
    coupon_blocked_products?: unknown;
  } | null;
  if (!res || !Array.isArray(res.lines)) throw new OffersError('apply_offers returned no lines');

  const digitalByVariant = new Map(lines.map((l) => [l.variant_id, l.is_digital]));
  const out: CartLine[] = res.lines.map((l) => {
    const price = Number(l.price_per_item);
    const quantity = Math.floor(Number(l.quantity));
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity < 1 || !digitalByVariant.has(l.variant_id)) {
      throw new OffersError('apply_offers returned a line that does not match the cart');
    }
    return {
      product_id: l.product_id,
      variant_id: l.variant_id,
      quantity,
      price_per_item: price,
      is_digital: digitalByVariant.get(l.variant_id) === true,
      ...lineSnapshot(l),
    };
  });

  // Every copy that went in must come out (paid or free): an offer never adds or drops books.
  const want = new Map<string, number>();
  for (const l of lines) want.set(l.variant_id, (want.get(l.variant_id) ?? 0) + l.quantity);
  const got = new Map<string, number>();
  for (const l of out) got.set(l.variant_id, (got.get(l.variant_id) ?? 0) + l.quantity);
  for (const [variant, qty] of want) {
    if (got.get(variant) !== qty) throw new OffersError('apply_offers changed the quantities of the cart');
  }

  const subtotal = round2(out.reduce((s, l) => s + l.price_per_item * l.quantity, 0));
  const before = lines.reduce((s, l) => s + l.price_per_item * l.quantity, 0);
  const couponBlockedBy = Array.isArray(res.coupon_blocked_by)
    ? (res.coupon_blocked_by as unknown[]).filter((n): n is string => typeof n === 'string' && n.length > 0)
    : [];
  const couponBlockedByProduct: Record<string, string[]> = {};
  if (res.coupon_blocked_products && typeof res.coupon_blocked_products === 'object' && !Array.isArray(res.coupon_blocked_products)) {
    for (const [product, names] of Object.entries(res.coupon_blocked_products as Record<string, unknown>)) {
      if (Array.isArray(names)) couponBlockedByProduct[product] = names.filter((n): n is string => typeof n === 'string' && n.length > 0);
    }
  }
  return {
    lines: out,
    subtotal,
    savings: round2(before - subtotal),
    applied: Array.isArray(res.applied) ? res.applied : [],
    couponBlockedBy,
    couponBlockedByProduct,
  };
}
