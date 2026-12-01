// The copy of a signed-in customer's cart that the shop keeps on their account (table saved_carts), so it can remind them once, by email,
// if they leave books in it («تذكير السلة المتروكة», switched on in the dashboard). Pure: no React, no Supabase.
import type { CartItem } from '@/contexts/CartContext';

export interface SavedCartLine {
  product_id: string;
  variant_id: string;
  title: string;
  quantity: number;
  price: number;
  image: string | null;
}

export interface SavedCartRow {
  items: SavedCartLine[];
  item_count: number;
  subtotal: number;
  currency: string | null;
  country_code: string | null;
}

const MAX_LINES = 200;

/** What the account keeps of a cart: only what the email and the reminder need. Null for an empty cart (the saved copy is then removed). */
export function savedCartOf(items: readonly CartItem[], countryCode: string | null): SavedCartRow | null {
  if (items.length === 0) return null;
  const lines: SavedCartLine[] = items.slice(0, MAX_LINES).map((i) => ({
    product_id: i.product_id,
    variant_id: i.variant_id,
    title: i.title,
    quantity: i.quantity,
    price: i.price,
    image: typeof i.image === 'string' && /^https:\/\//.test(i.image) ? i.image : null,
  }));
  const subtotal = Math.round(lines.reduce((sum, l) => sum + l.price * l.quantity, 0) * 100) / 100;
  return {
    items: lines,
    item_count: lines.reduce((sum, l) => sum + l.quantity, 0),
    subtotal,
    currency: items[0]?.currency_symbol ?? null,
    country_code: countryCode,
  };
}

/** Changes whenever the books, their copies, quantities or prices do (and only then). */
export const savedCartKey = (items: readonly CartItem[]): string => JSON.stringify(items.map((i) => [i.variant_id, i.quantity, i.price]));
