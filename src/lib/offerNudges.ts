// Offers as a reason to put one more book in the cart («إدارة الكوبونات والخصم»).
//
// A «buy N, get M at D% off» offer is easy to miss: the customer has two copies and never learns that a third would be free.
// This looks at the cart and, for each buy-and-get offer that covers it, says what ONE more step would bring («أضف نسخة كمان
// وخذها مجانًا — وفّر 30 ج.م») and how many copies that step is, so the cart can offer a button that does it.
//
// Pure (no imports): the same arithmetic the database uses for the groups. Copies come in groups of N+M; in each group the
// first N are full price and the next M get the discount. The cart holds `have` copies of a book: r = have mod (N+M).
//   r < N        N - r more copies reach the discount, and then M discounted copies follow
//   N <= r < N+M the discounted slots of this group are still open: N+M-r of them
// Nothing here prices anything: the discount that is really charged is always the database's (see apply_offers).

export interface NudgeItem {
  key: string;
  product_id: string;
  variant_id: string;
  title: string;
  quantity: number;
  price: number;
  is_digital: boolean;
  available_stock?: number | null;
}

export interface NudgeOffer {
  id: string;
  name: string;
  kind: string;
  buyQty: number | null;
  getQty: number | null;
  /** the percentage off the discounted copies; 100 = free */
  getDiscount: number;
  sameProductOnly: boolean;
  includeDigital?: boolean;
  endsAt: string | null;
}

export interface Nudge {
  offerId: string;
  offerName: string;
  /** the cart row the extra copies are added to */
  itemKey: string;
  text: string;
  /** what the open discounted copies are worth, in the shop's currency */
  saving: number;
  /** how many copies one tap adds */
  addQty: number;
  /** copies of this group already in the cart toward the next discounted copy, out of a full group */
  have: number;
  of: number;
  endsAt: string | null;
}

const money = (n: number) => String(Math.round(n * 100) / 100);

function copies(n: number): string {
  return n === 1 ? 'نسخة' : n === 2 ? 'نسختين' : `${n} نسخ`;
}

/** The nudges for a cart, the most valuable first (at most `limit`). */
export function buildNudges(
  items: readonly NudgeItem[],
  offersByProduct: ReadonlyMap<string, readonly NudgeOffer[]>,
  currency = 'ج.م',
  limit = 2,
): Nudge[] {
  // every buy-and-get offer that covers something in this cart, with the cart rows it covers
  const byOffer = new Map<string, { offer: NudgeOffer; items: NudgeItem[] }>();
  for (const item of items) {
    for (const offer of offersByProduct.get(item.product_id) ?? []) {
      if (offer.kind !== 'buy_get' || !offer.buyQty || !offer.getQty) continue;
      if (item.is_digital && !offer.includeDigital) continue;
      const entry = byOffer.get(offer.id) ?? { offer, items: [] };
      entry.items.push(item);
      byOffer.set(offer.id, entry);
    }
  }

  const out: Nudge[] = [];
  for (const { offer, items: covered } of byOffer.values()) {
    const groups = offer.sameProductOnly
      ? [...new Set(covered.map((i) => i.product_id))].map((id) => covered.filter((i) => i.product_id === id))
      : [covered];
    for (const group of groups) {
      const have = group.reduce((sum, i) => sum + i.quantity, 0);
      if (have < 1) continue;
      const buy = offer.buyQty as number;
      const get = offer.getQty as number;
      const size = buy + get;
      const r = have % size;
      const need = r < buy ? buy - r : 0;
      const slots = r >= buy ? size - r : get;
      const addQty = need + slots;

      // the cheapest row takes the copies (the discounted ones are the cheapest of a group)
      const target = [...group].sort((a, b) => a.price - b.price)[0];
      if (target.available_stock != null && !target.is_digital && addQty > target.available_stock - target.quantity) continue;
      if (target.is_digital) continue; // a digital book is bought once

      const discount = Math.min(100, Math.max(0, offer.getDiscount));
      const saving = Math.round(slots * target.price * (discount / 100) * 100) / 100;
      if (saving <= 0) continue;

      const gift = discount >= 100 ? 'مجانًا' : `بخصم ${money(discount)}٪`;
      const which = offer.sameProductOnly ? ` من «${target.title}»` : '';
      const text = need === 0
        ? `أضف ${copies(slots)} كمان${which} وهتاخد ${slots === 1 ? 'النسخة الجاية' : 'النسخ الجاية'} ${gift}`
        : `اشتري ${copies(need)} كمان${which} وخد ${copies(slots)} ${gift}`;

      out.push({
        offerId: offer.id,
        offerName: offer.name,
        itemKey: target.key,
        text: `${text} — وفّر ${money(saving)} ${currency}`,
        saving,
        addQty,
        have: r,
        of: size,
        endsAt: offer.endsAt,
      });
    }
  }
  return out.sort((a, b) => b.saving - a.saving).slice(0, limit);
}
