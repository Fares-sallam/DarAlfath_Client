// The offers that are on now, as the home banner and the offers page show them: one entry per offer (not per book), with what it
// does, when it ends and the books it covers. Pure (the offers come from the `discount_offers_live` view, see hooks/useOffers).
import { buyGetLabel, type LiveOfferRow, type ProductOffer } from '@/lib/offers';
import { MAX_BANNER_OFFERS, OFFERS_BANNER_DEFAULT_LIMIT, type OffersBannerSettings } from '@/lib/homeBlocks';
import type { ProductItem } from '@/types/store';

export interface OfferGroup {
  id: string;
  name: string;
  offer: ProductOffer;
  productIds: string[];
}

/** One group per live offer that applies to the website (and this country), the ones ending soonest first. */
export function groupLiveOffers(rows: readonly LiveOfferRow[], countryId: string | null): OfferGroup[] {
  const groups = new Map<string, OfferGroup>();
  for (const r of rows) {
    if (r.channel === 'app') continue;
    if (r.country_id && countryId && r.country_id !== countryId) continue;
    let g = groups.get(r.offer_id);
    if (!g) {
      g = {
        id: r.offer_id,
        name: r.name,
        offer: {
          id: r.offer_id, name: r.name, kind: r.kind, value: r.value == null ? null : Number(r.value), buyQty: r.buy_qty, getQty: r.get_qty,
          getDiscount: r.get_discount == null ? 100 : Number(r.get_discount), sameProductOnly: !!r.same_product_only,
          includeDigital: !!r.include_digital, allowCoupon: r.allow_coupon !== false, endsAt: r.ends_at,
        },
        productIds: [],
      };
      groups.set(r.offer_id, g);
    }
    if (!g.productIds.includes(r.product_id)) g.productIds.push(r.product_id);
  }
  const endsAt = (g: OfferGroup) => (g.offer.endsAt ? Date.parse(g.offer.endsAt) : Number.POSITIVE_INFINITY);
  return [...groups.values()].sort((a, b) => endsAt(a) - endsAt(b) || a.name.localeCompare(b.name, 'ar'));
}

/** An offer with the books of it this visitor can see (the catalog is per country, so an offer may reach fewer books than it names). */
export interface OfferCard extends OfferGroup {
  books: ProductItem[];
}

/** Each offer with its visible books; an offer with none of them is left out (there would be nothing to open). */
export function withBooks(groups: readonly OfferGroup[], byProduct: ReadonlyMap<string, ProductItem>): OfferCard[] {
  const out: OfferCard[] = [];
  for (const g of groups) {
    const books = g.productIds.map((id) => byProduct.get(id)).filter((p): p is ProductItem => Boolean(p));
    if (books.length > 0) out.push({ ...g, books });
  }
  return out;
}

/** The cards a banner draws: its picked offers in the picked order, or every live one; never one that has ended, at most `limit`. */
export function pickBannerOffers<G extends OfferGroup>(
  groups: readonly G[],
  settings: Pick<OffersBannerSettings, 'source' | 'offerIds'>,
  limit: number | null,
  now: Date,
): G[] {
  const live = groups.filter((g) => !g.offer.endsAt || Date.parse(g.offer.endsAt) > now.getTime());
  const chosen = settings.source === 'picked'
    ? settings.offerIds.map((id) => live.find((g) => g.id === id)).filter((g): g is G => Boolean(g))
    : live;
  const max = Math.min(MAX_BANNER_OFFERS, Math.max(1, limit ?? OFFERS_BANNER_DEFAULT_LIMIT));
  return chosen.slice(0, max);
}

export interface Countdown {
  text: string;
  /** less than a day is left */
  urgent: boolean;
}

/** Arabic counting: one and two have their own words, 3 to 10 take the plural, 11 and more take the singular («30 دقيقة»). */
const plural = (n: number, one: string, two: string, few: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${one}`);

/** «ينتهي بعد يومين و5 ساعات» / «ينتهي بعد 3 ساعات و12 دقيقة» / «ينتهي بعد 14 دقيقة»; null for an offer with no end or one that has ended. */
export function countdown(endsAt: string | null, now: Date): Countdown | null {
  if (!endsAt) return null;
  const left = Date.parse(endsAt) - now.getTime();
  if (!Number.isFinite(left) || left <= 0) return null;
  const minutes = Math.max(1, Math.floor(left / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days >= 1) {
    const d = plural(days, 'يوم', 'يومين', 'أيام');
    return { text: hours > 0 ? `ينتهي بعد ${d} و${plural(hours, 'ساعة', 'ساعتين', 'ساعات')}` : `ينتهي بعد ${d}`, urgent: false };
  }
  if (hours >= 1) {
    const h = plural(hours, 'ساعة', 'ساعتين', 'ساعات');
    return { text: mins > 0 ? `ينتهي بعد ${h} و${plural(mins, 'دقيقة', 'دقيقتين', 'دقائق')}` : `ينتهي بعد ${h}`, urgent: true };
  }
  return { text: `ينتهي بعد ${plural(mins, 'دقيقة', 'دقيقتين', 'دقائق')}`, urgent: true };
}

/** What an offer does, in one line («خصم 20٪», «اشتري 2 وخذ 1 مجانًا»). */
export function offerLine(o: ProductOffer, currency = 'ج.م'): string {
  const n = (v: number | null) => String(Math.round(Number(v) * 100) / 100);
  if (o.kind === 'percent') return `خصم ${n(o.value)}٪`;
  if (o.kind === 'amount') return `خصم ${n(o.value)} ${currency} على كل نسخة`;
  return buyGetLabel(o);
}

export const offerAnchor = (id: string) => `o-${id}`;

/**
 * Two made-up offers, drawn only on the dashboard's preview when no real offer is on, so the owner sees what the block looks like
 * before there is something to put in it (they are never served to customers).
 */
export function sampleCards(now: Date, books: readonly ProductItem[]): OfferCard[] {
  const pick = (from: number) => books.slice(from, from + 3);
  const hours = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const base = { sameProductOnly: true, includeDigital: false, allowCoupon: true, value: null, buyQty: null, getQty: null, getDiscount: 100 } as const;
  return [
    {
      id: 'sample-1', name: 'عرض تجريبي: خصم نهاية الأسبوع', productIds: [], books: pick(0),
      offer: { ...base, id: 'sample-1', name: 'عرض تجريبي: خصم نهاية الأسبوع', kind: 'percent', value: 20, endsAt: hours(52) },
    },
    {
      id: 'sample-2', name: 'عرض تجريبي: اشتري واحصل على نسخة مجانًا', productIds: [], books: pick(3),
      offer: { ...base, id: 'sample-2', name: 'عرض تجريبي: اشتري واحصل على نسخة مجانًا', kind: 'buy_get', buyQty: 2, getQty: 1, endsAt: hours(7) },
    },
  ];
}
