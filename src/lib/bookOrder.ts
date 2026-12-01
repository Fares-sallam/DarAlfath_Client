/**
 * «ترتيب الكتب»: one number per book (1 = first) that decides where the book stands wherever books are listed (a section, a
 * series, a category, the books page). The numbers are for the whole shop, so a category that holds only some of the books
 * simply shows them in the order of their numbers (11, 20, 21, 45 ...), gaps and all. A book without a number comes after
 * every numbered one. Pure functions, kept byte for byte the same in the dashboard and the website (`cmp` them).
 */

export type BookRanks = ReadonlyMap<string, number>;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** A position typed by hand (Arabic-Indic digits too) as a whole number from 1 up, or null when it is not one. */
export function parsePosition(text: string): number | null {
  const latin = text
    .trim()
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  if (!/^\d{1,5}$/.test(latin)) return null;
  const n = Number(latin);
  return n >= 1 ? n : null;
}

/** book id → number, from rows read off the table (a row that is not a whole number from 1 up is ignored). */
export function ranksFromRows(rows: readonly { product_id?: unknown; display_rank?: unknown }[] | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows ?? []) {
    const rank = Number(row.display_rank);
    if (typeof row.product_id === 'string' && Number.isInteger(rank) && rank >= 1) out.set(row.product_id, rank);
  }
  return out;
}

/** Which of two numbers comes first: the smaller one; a missing number comes after every number; two missing ones tie (0). */
export function compareRank(a: number | null | undefined, b: number | null | undefined): number {
  const x = typeof a === 'number' && Number.isFinite(a) ? a : Infinity;
  const y = typeof b === 'number' && Number.isFinite(b) ? b : Infinity;
  return x === y ? 0 : x < y ? -1 : 1;
}

/** Books by their number, smallest first; the ones without a number follow, and books that tie keep the order they came in. */
export function orderByRank<T extends { display_rank?: number | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => compareRank(a.display_rank, b.display_rank));
}

/** Every book as the dashboard draws the list: the numbered ones in number order, then the rest in the order of `ids`. */
export function fullOrder(ids: readonly string[], ranks: BookRanks): string[] {
  const position = new Map(ids.map((id, index) => [id, index]));
  return [...ids].sort((a, b) => compareRank(ranks.get(a), ranks.get(b)) || (position.get(a) ?? 0) - (position.get(b) ?? 0));
}

/** The list with `id` put at `position` (1 = first; past the end = last) and everyone else keeping their order; null when nothing moves. */
export function moveToPosition(order: readonly string[], id: string, position: number): string[] | null {
  const from = order.indexOf(id);
  if (from < 0 || !Number.isFinite(position)) return null;
  const to = Math.min(Math.max(Math.trunc(position), 1), order.length) - 1;
  if (to === from) return null;
  const next = order.filter((item) => item !== id);
  next.splice(to, 0, id);
  return next;
}

/** The numbers a list stands for: 1, 2, 3 ... in the list's order. */
export function ranksOfOrder(order: readonly string[]): Map<string, number> {
  return new Map(order.map((id, index) => [id, index + 1]));
}

/** Is this list exactly what is saved (every book in it numbered by its place, and nothing else numbered)? */
export function sameAsSaved(order: readonly string[], saved: BookRanks): boolean {
  return saved.size === order.length && order.every((id, index) => saved.get(id) === index + 1);
}

/** How many books of the list have no saved number yet (new books added after the last save). */
export function unnumberedCount(order: readonly string[], saved: BookRanks): number {
  return order.reduce((count, id) => count + (saved.has(id) ? 0 : 1), 0);
}
