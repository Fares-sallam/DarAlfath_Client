// «كتب مناسبة لسلتك»: what the cart page suggests under the books in it. Pure.
//  • A cart that ships paper books and is short of the free-shipping amount gets the paper books that close the gap by themselves,
//    the cheapest way to get there first («زوّد كتاب وخد الشحن مجانًا»).
//  • Otherwise: books from the same series or category as what is in the cart (never an unrelated one: nothing is shown instead).
// Never a book already in the cart; only ones that can be bought now.
import type { CartItem } from '@/contexts/CartContext';
import type { CatalogNode, ProductLink } from '@/lib/catalogTree';
import type { ProductItem } from '@/types/store';

export type SuggestionMode = 'gap' | 'related';
export interface Suggestions {
  mode: SuggestionMode;
  /** the money still missing for free shipping (gap mode) */
  remaining: number;
  books: ProductItem[];
}

export const SUGGESTIONS_LIMIT = 8;

/** What can be bought of one book now: any copy, a paper copy, and the paper copy's lowest price. */
export interface Availability {
  any: boolean;
  paper: boolean;
  paperPrice: number | null;
}

/** One row of the copies view (product_variants_public). */
export interface CopyRow {
  product_id: string;
  is_digital?: boolean | null;
  is_available?: boolean | null;
  available_stock?: number | string | null;
  price?: number | string | null;
}

/** Per book, from all its copies: a copy counts when it is on sale and (for paper) has stock left. */
export function availabilityByBook(rows: readonly CopyRow[]): Map<string, Availability> {
  const out = new Map<string, Availability>();
  for (const r of rows) {
    const stock = r.available_stock == null ? null : Number(r.available_stock);
    const buyable = r.is_available !== false && (r.is_digital === true || stock === null || (Number.isFinite(stock) && stock > 0));
    if (!buyable) continue;
    const cur = out.get(r.product_id) ?? { any: false, paper: false, paperPrice: null };
    cur.any = true;
    if (!r.is_digital) {
      cur.paper = true;
      const p = Number(r.price);
      if (Number.isFinite(p) && p > 0) cur.paperPrice = cur.paperPrice == null ? p : Math.min(cur.paperPrice, p);
    }
    out.set(r.product_id, cur);
  }
  return out;
}

const byRating = (a: ProductItem, b: ProductItem) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title, 'ar');

/** How much a series (3) or a category (2) is worth as «the same kind of book»; the sections above them are too wide to mean anything. */
const WEIGHT: Partial<Record<CatalogNode['type'], number>> = { series: 3, category: 2 };

/** Each series / category a book belongs to, counting the ones above the nodes it is linked to. */
function kindsOf(productId: string, linksByProduct: ReadonlyMap<string, readonly ProductLink[]>, nodes: ReadonlyMap<string, CatalogNode>): Map<string, number> {
  const out = new Map<string, number>();
  for (const link of linksByProduct.get(productId) ?? []) {
    let node = nodes.get(link.node_id);
    for (let hops = 0; node && hops < 12; hops++) {
      const w = WEIGHT[node.type];
      if (w) out.set(node.id, w);
      node = node.parent_id ? nodes.get(node.parent_id) : undefined;
    }
  }
  return out;
}

export function buildSuggestions(input: {
  cart: readonly CartItem[];
  products: readonly ProductItem[];
  nodes: readonly CatalogNode[];
  links: readonly ProductLink[];
  availability: ReadonlyMap<string, Availability>;
  /** free shipping: the money still missing (0 = already free, or no such offer here) */
  remaining: number;
  /** the cart ships something (a paper book is in it) */
  hasPhysical: boolean;
  limit?: number;
}): Suggestions | null {
  const limit = Math.max(1, input.limit ?? SUGGESTIONS_LIMIT);
  if (input.cart.length === 0) return null;
  const inCart = new Set(input.cart.map((i) => i.product_id));
  const seen = new Set<string>();
  const candidates = input.products.filter((p) => {
    if (inCart.has(p.product_id) || seen.has(p.product_id)) return false;
    seen.add(p.product_id);
    return input.availability.get(p.product_id)?.any === true;
  });

  if (input.hasPhysical && input.remaining > 0) {
    const priceOf = (p: ProductItem) => input.availability.get(p.product_id)?.paperPrice ?? 0;
    const closers = candidates
      .filter((p) => input.availability.get(p.product_id)?.paper === true && priceOf(p) >= input.remaining)
      .sort((a, b) => priceOf(a) - priceOf(b) || byRating(a, b));
    if (closers.length > 0) return { mode: 'gap', remaining: input.remaining, books: closers.slice(0, limit) };
  }

  const nodes = new Map(input.nodes.map((n) => [n.id, n]));
  const linksByProduct = new Map<string, ProductLink[]>();
  for (const l of input.links) {
    const list = linksByProduct.get(l.product_id);
    if (list) list.push(l); else linksByProduct.set(l.product_id, [l]);
  }
  const wanted = new Set<string>();
  for (const id of inCart) for (const nodeId of kindsOf(id, linksByProduct, nodes).keys()) wanted.add(nodeId);
  if (wanted.size === 0) return null;
  const scored = candidates
    .map((p) => {
      let score = 0;
      for (const [nodeId, w] of kindsOf(p.product_id, linksByProduct, nodes)) if (wanted.has(nodeId)) score += w;
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || byRating(a.p, b.p));
  if (scored.length === 0) return null;
  return { mode: 'related', remaining: 0, books: scored.slice(0, limit).map((x) => x.p) };
}
