/**
 * Editing the BOOKS of an order («تعديل الطلب»), the pure part. The order is opened again like a cart: its books go into a draft
 * (kept apart from the customer's real cart), he adds, removes or changes quantities, may change the delivery details too, and
 * confirms. The server (edge function edit-storefront-order) prices the new cart, checks stock and saves it; this file only turns an
 * order into a draft, a draft into the request, and reads the server's answer. Nothing here decides who may edit or what it costs.
 */
import type { CartItem } from '@/contexts/CartContext';
import type { StorefrontOrderItem } from '@/lib/storefrontOrders';

/** One edition on an order: its copies added up (a free copy of an offer is its own row on the order), with what it was paid per copy. */
export interface OrderLine {
  variant_id: string;
  product_id: string;
  title: string;
  variant_name: string;
  image: string | null;
  quantity: number;
  /** what the order charged per copy, free copies included (so 3 copies, one of them free, at 100 is 66.67) */
  paid_unit: number;
}

/**
 * The books of an order as lines, one per edition. null when the books of this order cannot be edited from the site: an e-book is in
 * it, or a line has no edition (an old order). The server refuses those too (ITEMS_LOCKED); this only keeps the button away.
 */
export function mergeOrderLines(items: StorefrontOrderItem[] | undefined): OrderLine[] | null {
  if (!items || items.length === 0) return null;
  const byVariant = new Map<string, OrderLine & { total: number }>();
  for (const it of items) {
    if (it.is_digital) return null;
    const variantId = it.variant_id ?? it.product_variants?.id ?? null;
    if (!variantId) return null;
    const unit = Number(it.price_per_item) - Number(it.discount_per_item || 0);
    const qty = Math.max(0, Math.floor(Number(it.quantity) || 0));
    if (qty === 0) continue;
    const have = byVariant.get(variantId);
    if (have) {
      have.quantity += qty;
      have.total += unit * qty;
    } else {
      byVariant.set(variantId, {
        variant_id: variantId,
        product_id: it.product_id,
        title: it.products?.title || 'كتاب',
        variant_name: it.product_variants?.variant_name || 'نسخة',
        image: it.products?.cover_url ?? null,
        quantity: qty,
        paid_unit: 0,
        total: unit * qty,
      });
    }
  }
  if (byVariant.size === 0) return null;
  return [...byVariant.values()].map(({ total, ...line }) => ({ ...line, paid_unit: Math.round((total / line.quantity) * 100) / 100 }));
}

/** A row of product_variants_public, the part the draft needs. */
export interface LiveVariant {
  variant_id: string;
  price: number;
  old_price: number | null;
  available_stock: number | null;
  weight_kg: number | null;
  currency_symbol: string;
  country_code: string | null;
}

const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** One public row, read safely (null when it has no id or no usable price). */
export function readLiveVariant(row: Record<string, unknown>): LiveVariant | null {
  const id = typeof row.variant_id === 'string' ? row.variant_id : null;
  const price = num(row.price);
  if (!id || price == null || price < 0) return null;
  return {
    variant_id: id,
    price,
    old_price: num(row.old_price),
    available_stock: row.available_stock == null ? null : Math.max(0, Math.floor(Number(row.available_stock) || 0)),
    weight_kg: num(row.weight_kg),
    currency_symbol: typeof row.currency_symbol === 'string' && row.currency_symbol ? row.currency_symbol : 'ج.م',
    country_code: typeof row.country_code === 'string' && row.country_code.trim() ? row.country_code.trim() : null,
  };
}

/**
 * The cart this order opens as. Each edition's room is what is free in stock PLUS the copies this very order already holds (they
 * are its own, so keeping or lowering a quantity never fails for stock). An edition the shop no longer sells publicly (a book taken
 * off sale) stays at its quantity and cannot grow, priced at what the order paid.
 */
export function buildDraft(lines: OrderLine[], live: Map<string, LiveVariant>, fallbackSymbol = 'ج.م'): { items: CartItem[]; own: Record<string, number> } {
  const own: Record<string, number> = {};
  const items: CartItem[] = lines.map((line) => {
    own[line.variant_id] = line.quantity;
    const row = live.get(line.variant_id);
    const price = row ? row.price : line.paid_unit;
    const symbol = row?.currency_symbol ?? fallbackSymbol;
    return {
      key: `${line.product_id}:${line.variant_id}:${row?.country_code ?? symbol}`,
      product_id: line.product_id,
      variant_id: line.variant_id,
      title: line.title,
      variant_name: line.variant_name,
      variant_type: 'ورقي',
      price,
      compare_at: row?.old_price != null && row.old_price > price ? row.old_price : null,
      quantity: line.quantity,
      image: line.image,
      is_digital: false,
      available_stock: (row?.available_stock ?? 0) + line.quantity,
      currency_symbol: symbol,
      weight_kg: row?.weight_kg ?? null,
    };
  });
  return { items, own };
}

/** What the server is asked to price: one entry per edition. */
export function requestLines(items: readonly Pick<CartItem, 'variant_id' | 'quantity'>[]): { variant_id: string; quantity: number }[] {
  const merged = new Map<string, number>();
  for (const it of items) merged.set(it.variant_id, (merged.get(it.variant_id) ?? 0) + it.quantity);
  return [...merged].map(([variant_id, quantity]) => ({ variant_id, quantity }));
}

/** Whether the draft's books differ from the order's (editions or quantities), so «nothing changed» can be said before asking the server. */
export function booksChanged(lines: readonly OrderLine[], items: readonly Pick<CartItem, 'variant_id' | 'quantity'>[]): boolean {
  const was = new Map(lines.map((l) => [l.variant_id, l.quantity]));
  const now = new Map(requestLines(items).map((l) => [l.variant_id, l.quantity]));
  if (was.size !== now.size) return true;
  for (const [id, qty] of now) if (was.get(id) !== qty) return true;
  return false;
}

/** A key that changes whenever what would be priced changes (the books and the governorate), to ask the server again only then. */
export function quoteKey(items: readonly Pick<CartItem, 'variant_id' | 'quantity'>[], patch: Record<string, string>): string {
  return JSON.stringify([requestLines(items).sort((a, b) => a.variant_id.localeCompare(b.variant_id)), Object.entries(patch).sort(([a], [b]) => a.localeCompare(b))]);
}

/* ── the server's answer ──────────────────────────────────────────────────── */

export interface EditQuoteLine {
  variant_id: string;
  product_id: string;
  quantity: number;
  price_per_item: number;
}

export interface EditQuote {
  lines: EditQuoteLine[];
  /** what each edition cost on the order now (to show «was → now» when a price moved) */
  previous: Record<string, { quantity: number; unit: number }>;
  offer_savings: number;
  offers: { name: string; savings: number }[];
  subtotal: number;
  discount: number;
  shipping: number;
  /** «رسوم تحصيل» على الإجمالي الجديد (0 لو الطلب من غيرها) */
  cod_fee?: number;
  total: number;
  previous_total: number;
  /** the coupon the order holds: whether it stays on it after the change, and why not */
  coupon: { id: string; code: string; kept: boolean; reason: string | null } | null;
}

const money = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : 0);

/** The quote as the server sent it, or null when it is not one (the page then shows an error, never a made-up price). */
export function readQuote(raw: unknown): EditQuote | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Record<string, unknown>;
  if (!Array.isArray(q.lines) || !Number.isFinite(Number(q.total))) return null;
  const lines: EditQuoteLine[] = [];
  for (const l of q.lines as Record<string, unknown>[]) {
    if (!l || typeof l.variant_id !== 'string') return null;
    lines.push({ variant_id: l.variant_id, product_id: String(l.product_id ?? ''), quantity: Math.floor(Number(l.quantity) || 0), price_per_item: money(l.price_per_item) });
  }
  const previous: EditQuote['previous'] = {};
  if (q.previous && typeof q.previous === 'object') {
    for (const [id, v] of Object.entries(q.previous as Record<string, { quantity?: unknown; unit?: unknown }>)) {
      previous[id] = { quantity: Math.floor(Number(v?.quantity) || 0), unit: money(v?.unit) };
    }
  }
  const c = q.coupon && typeof q.coupon === 'object' ? (q.coupon as Record<string, unknown>) : null;
  return {
    lines,
    previous,
    offer_savings: money(q.offer_savings),
    offers: Array.isArray(q.offers) ? (q.offers as Record<string, unknown>[]).map((o) => ({ name: String(o?.name ?? ''), savings: money(o?.savings) })) : [],
    subtotal: money(q.subtotal),
    discount: money(q.discount),
    shipping: money(q.shipping),
    cod_fee: money(q.cod_fee),
    total: money(q.total),
    previous_total: money(q.previous_total),
    coupon: c && typeof c.id === 'string' ? { id: c.id, code: String(c.code ?? ''), kept: c.kept === true, reason: typeof c.reason === 'string' ? c.reason : null } : null,
  };
}

/** The price per copy now against what the order paid, for a line whose price moved (null when it did not, or the edition is new). */
export function priceMove(quote: EditQuote, variantId: string): { was: number; now: number } | null {
  const before = quote.previous[variantId];
  const lines = quote.lines.filter((l) => l.variant_id === variantId);
  if (!before || lines.length === 0) return null;
  const copies = lines.reduce((s, l) => s + l.quantity, 0);
  if (copies === 0) return null;
  const now = Math.round((lines.reduce((s, l) => s + l.price_per_item * l.quantity, 0) / copies) * 100) / 100;
  return Math.abs(now - before.unit) >= 0.01 ? { was: before.unit, now } : null;
}
