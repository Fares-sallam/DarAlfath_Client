/**
 * /llms.txt — the store explained for AI assistants (who we are, where things are, every book as a link),
 * written from the live catalog so it never goes stale.
 */
import { llmsTxt, nodePagePath, type LlmsBook, type LlmsGroup } from '../src/lib/seo';
import { rest, siteOrigin } from './_shared';

export const config = { runtime: 'edge' };

interface Row { product_id: string; title: string; author: string | null; category_name: string | null; country_code: string | null }

export default async function handler(request: Request): Promise<Response> {
  const origin = siteOrigin(request);
  const [rows, nodes, digital, links] = await Promise.all([
    rest<Row>('products_public_catalog?select=product_id,title,author,category_name,country_code&order=title.asc&limit=3000', 6000),
    rest<{ id: string; parent_id: string | null; name_ar: string; type: string; slug: string | null; description_ar?: string | null }>('catalog_nodes?select=id,parent_id,name_ar,type,slug,description_ar&show_web=eq.true&order=sort_web.asc&limit=500', 6000),
    // The books that have an e-book copy on sale (any country).
    rest<{ product_id: string }>('product_variants_public?select=product_id&is_digital=eq.true&is_available=eq.true&limit=3000', 6000),
    // Which books sit under which page of the tree.
    rest<{ product_id: string; node_id: string }>('product_nodes?select=product_id,node_id&limit=10000', 6000),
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

  // Each page of the tree with the books under it (its own and its sub-pages'), so a question about a topic finds the books.
  const byId = new Map(books.map((b) => [b.id, b]));
  const children = new Map<string, string[]>();
  for (const n of nodes ?? []) if (n.parent_id) children.set(n.parent_id, [...(children.get(n.parent_id) ?? []), n.id]);
  const booksUnder = (id: string, seenNodes = new Set<string>()): Set<string> => {
    const out = new Set<string>();
    if (seenNodes.has(id)) return out;
    seenNodes.add(id);
    for (const l of links ?? []) if (l.node_id === id) out.add(l.product_id);
    for (const child of children.get(id) ?? []) for (const b of booksUnder(child, seenNodes)) out.add(b);
    return out;
  };
  const groups: LlmsGroup[] = (nodes ?? [])
    .map((n): LlmsGroup | null => {
      const path = nodePagePath(n);
      if (!path) return null;
      const under = [...booksUnder(n.id)].map((id) => byId.get(id)).filter((b): b is LlmsBook => !!b).sort((a, b) => a.title.localeCompare(b.title, 'ar')).slice(0, 60);
      // A whole section would repeat most of the catalog: it points to its pages, which hold the books.
      return { name: n.name_ar, path, description: n.description_ar, books: n.type === 'section' ? [] : under };
    })
    .filter((g): g is LlmsGroup => g !== null);

  return new Response(llmsTxt(origin, { books, groups }), {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
  });
}
