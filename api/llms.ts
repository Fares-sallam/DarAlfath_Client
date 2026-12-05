/**
 * /llms.txt — the store explained for AI assistants (who we are, where things are, every book as a link),
 * written from the live catalog so it never goes stale.
 */
import { llmsTxt, type LlmsBook, type LlmsGroup } from '../src/lib/seo';
import { rest, siteOrigin } from './_shared';

export const config = { runtime: 'edge' };

interface Row { product_id: string; title: string; author: string | null; category_name: string | null; country_code: string | null }

export default async function handler(request: Request): Promise<Response> {
  const origin = siteOrigin(request);
  const [rows, nodes, digital] = await Promise.all([
    rest<Row>('products_public_catalog?select=product_id,title,author,category_name,country_code&order=title.asc&limit=3000', 6000),
    rest<{ id: string; name_ar: string; type: string; slug: string | null }>('catalog_nodes?select=id,name_ar,type,slug&show_web=eq.true&limit=500', 6000),
    // The books that have an e-book copy on sale (any country).
    rest<{ product_id: string }>('product_variants_public?select=product_id&is_digital=eq.true&is_available=eq.true&limit=3000', 6000),
  ]);
  const ebookIds = new Set((digital ?? []).map((v) => v.product_id));

  // One row per book and country: the home market's (Egypt) first.
  const seen = new Set<string>();
  const books: LlmsBook[] = [];
  for (const r of [...(rows ?? [])].sort((a, b) => Number(b.country_code === 'EG') - Number(a.country_code === 'EG'))) {
    if (seen.has(r.product_id) || !r.title?.trim()) continue;
    seen.add(r.product_id);
    books.push({ id: r.product_id, title: r.title, author: r.author, category: r.category_name, ebook: ebookIds.has(r.product_id) });
  }
  books.sort((a, b) => a.title.localeCompare(b.title, 'ar'));

  const groups: LlmsGroup[] = (nodes ?? [])
    .map((n): LlmsGroup | null => {
      if ((n.type === 'category' || n.type === 'collection') && n.slug) return { name: n.name_ar, path: `/store/books?category=${encodeURIComponent(n.slug)}` };
      if (n.type === 'series') return { name: n.name_ar, path: `/store/books?series=${encodeURIComponent(n.id)}` };
      if (n.type === 'section') return { name: n.name_ar, path: `/store/books?node=${encodeURIComponent(n.id)}` };
      return null;
    })
    .filter((g): g is LlmsGroup => g !== null);

  return new Response(llmsTxt(origin, { books, groups }), {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
  });
}
