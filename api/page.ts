/**
 * The store's pages with their own <head>: a book, a category, the main pages. The response
 * includes page metadata and, for public catalog pages, readable body content before the app
 * takes over. Link previews and crawlers that do not run JavaScript can still find the books.
 *
 * Anything that goes wrong falls back to the plain app HTML, so a page never breaks because of this.
 */
import { booksListSeo, bookSeo, catalogInitialHtml, itemListLd, injectBookInitialHtml, injectInitialHtml, injectSeo, linksPageSeo, staticSeo, titleFor, type CatalogPreviewBook, type CatalogPreviewCategory, type LinksPageSeoSource, type Seo, type SeoBook } from '../src/lib/seo';
import { APP_SHELL, LEGACY_APP_SHELL, UUID, rest, safeFilterValue, siteOrigin } from './_shared';

export const config = { runtime: 'edge' };

const CACHE = 'public, s-maxage=300, stale-while-revalidate=3600';

interface CatalogRow {
  product_id: string;
  title: string;
  author: string | null;
  description: string | null;
  cover_url: string | null;
  isbn: string | null;
  category_name: string | null;
  category_slug: string | null;
  min_price: number | null;
  max_price: number | null;
  currency: string | null;
  country_code: string | null;
}

/** The book; null when there is no such book; undefined when the database did not answer. */
async function loadBook(id: string): Promise<SeoBook | null | undefined> {
  const [rows, variants] = await Promise.all([
    rest<CatalogRow>(
      `products_public_catalog?select=product_id,title,author,description,cover_url,isbn,category_name,category_slug,min_price,max_price,currency,country_code&product_id=eq.${id}&limit=20`,
    ),
    rest<{ is_available: boolean | null; country_code: string | null; is_digital: boolean | null }>(
      `product_variants_public?select=is_available,country_code,is_digital&product_id=eq.${id}&limit=50`,
    ),
  ]);
  if (rows === null) return undefined;
  if (rows.length === 0) return null;
  // The store's home market first (prices differ by country); any other country otherwise.
  const row = rows.find((r) => r.country_code === 'EG') ?? rows[0];
  const sameCountry = (variants ?? []).filter((v) => v.country_code === row.country_code);
  return {
    id: row.product_id,
    title: row.title,
    author: row.author,
    description: row.description,
    coverUrl: row.cover_url,
    isbn: row.isbn,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    minPrice: row.min_price == null ? null : Number(row.min_price),
    maxPrice: row.max_price == null ? null : Number(row.max_price),
    currency: row.currency,
    inStock: variants ? sameCountry.some((v) => v.is_available) : null,
    hasEbook: variants ? sameCountry.some((v) => v.is_digital && v.is_available) : null,
  };
}

/** A book that doesn't exist: titled as such, kept out of search results, no structured data. */
const notFound = (origin: string): Seo => ({ ...staticSeo('home', origin), title: titleFor('الكتاب غير موجود'), path: '/books', noindex: true, jsonLd: undefined });

async function catalogPreview(category?: string | null, onlyIds?: string[]): Promise<CatalogPreviewBook[]> {
  if (onlyIds && onlyIds.length === 0) return [];
  const filter = (category ? `&category_slug=eq.${encodeURIComponent(category)}` : '') + (onlyIds ? `&product_id=in.(${onlyIds.join(',')})` : '');
  const rows = await rest<{ product_id: string; title: string; author: string | null }>(
    `products_public_catalog?select=product_id,title,author&country_code=eq.EG${filter}&order=title.asc&limit=36`, 1500,
  );
  return (rows ?? [])
    .filter((row) => UUID.test(row.product_id) && typeof row.title === 'string' && row.title.trim())
    .map((row) => ({ id: row.product_id, title: row.title, author: row.author }));
}

/** The books that have an e-book copy on sale in the home market (ids checked as UUIDs, since they go into a query). */
async function ebookIds(): Promise<string[] | null> {
  const rows = await rest<{ product_id: string }>('product_variants_public?select=product_id&is_digital=eq.true&is_available=eq.true&country_code=eq.EG&limit=500', 1500);
  if (rows === null) return null;
  return [...new Set(rows.map((r) => r.product_id).filter((id) => UUID.test(id)))].slice(0, 36);
}

async function categoryPreview(): Promise<CatalogPreviewCategory[]> {
  const rows = await rest<{ category_slug: string | null; category_name: string | null }>(
    'products_public_catalog?select=category_slug,category_name&country_code=eq.EG&limit=1000', 1500,
  );
  const categories = new Map<string, string>();
  for (const row of rows ?? []) {
    const slug = safeFilterValue(row.category_slug);
    if (slug && typeof row.category_name === 'string' && row.category_name.trim()) {
      categories.set(slug, row.category_name.trim());
    }
  }
  return [...categories].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

async function seoFor(kind: string, params: URLSearchParams, origin: string): Promise<{ seo: Seo; status: number; book?: SeoBook; initialHtml?: string } | null> {
  if (kind === 'book') {
    const id = params.get('id') ?? '';
    if (!UUID.test(id)) return { seo: notFound(origin), status: 404 };
    const book = await loadBook(id);
    // The database didn't answer: leave the app to show the book as it always did.
    if (book === undefined) return null;
    if (book === null) return { seo: notFound(origin), status: 404 };
    return { seo: bookSeo(book, origin), status: 200, book };
  }

  if (kind === 'books' && params.get('ebook') === '1' && !['category', 'series', 'node', 'q', 'sort', 'type', 'author', 'min', 'max', 'available', 'sale', 'view'].some((key) => (params.get(key) ?? '') !== '')) {
    // The e-books page: its own address, title and list (an empty shelf is kept out of search results).
    const ids = await ebookIds();
    if (ids === null) return null;
    const books = await catalogPreview(null, ids);
    const seo = { ...staticSeo('ebooks', origin), noindex: books.length === 0 || undefined };
    if (books.length > 0) seo.jsonLd = [...(seo.jsonLd ?? []), itemListLd(origin, 'الكتب الإلكترونية', books)];
    return { seo, status: 200, initialHtml: catalogInitialHtml('books', origin, { books, ebooksOnly: true }) };
  }

  if (kind === 'books') {
    const category = safeFilterValue(params.get('category'));
    const series = safeFilterValue(params.get('series'));
    const node = safeFilterValue(params.get('node'));
    const searched = ['q', 'sort', 'type', 'author', 'min', 'max', 'available', 'sale', 'view'].some((key) => (params.get(key) ?? '') !== '');
    // The catalog tree first (it carries the title and description the dashboard wrote for the page), then the older tables.
    type TreeRow = { name_ar: string; seo_title: string | null; seo_description: string | null };
    const treeSelect = 'catalog_nodes?select=name_ar,seo_title,seo_description';
    let name: string | null = null;
    let tree: TreeRow | undefined;
    if (category) {
      tree = (await rest<TreeRow>(`${treeSelect}&slug=eq.${encodeURIComponent(category)}&limit=1`))?.[0];
      name = tree?.name_ar ?? (await rest<{ name: string }>(`categories?select=name&slug=eq.${encodeURIComponent(category)}&limit=1`))?.[0]?.name ?? null;
    } else if (series) {
      tree = (await rest<TreeRow>(`${treeSelect}&id=eq.${encodeURIComponent(series)}&limit=1`))?.[0];
      name = tree?.name_ar ?? (await rest<{ name: string }>(`book_series?select=name&id=eq.${encodeURIComponent(series)}&limit=1`))?.[0]?.name ?? null;
    } else if (node) {
      tree = (await rest<TreeRow>(`${treeSelect}&id=eq.${encodeURIComponent(node)}&limit=1`))?.[0];
      name = tree?.name_ar ?? null;
    }
    const seo = booksListSeo(origin, {
        categorySlug: category, categoryName: category ? name : null,
        seriesName: series ? name : null, seriesId: series,
        nodeId: node, nodeName: node ? name : null,
        seoTitle: tree?.seo_title, seoDescription: tree?.seo_description,
        searched,
    });
    // The public list pages carry their books as readable links for visitors and crawlers without JavaScript.
    const plainList = !searched && !series && !node;
    const books = plainList ? await catalogPreview(category) : [];
    if (books.length > 0) seo.jsonLd = [...(seo.jsonLd ?? []), itemListLd(origin, category && name ? name : 'كل الكتب', books)];
    return {
      seo, status: 200,
      initialHtml: plainList ? catalogInitialHtml('books', origin, { books, categoryName: category ? name : null }) : undefined,
    };
  }

  if (kind === 'links') {
    // What the dashboard set for the company links page; if the database does not answer, the page's own defaults.
    const rows = await rest<LinksPageSeoSource>('links_page_settings?select=is_enabled,seo_title,seo_description,share_image_url&id=eq.1&limit=1');
    return { seo: linksPageSeo(rows?.[0] ?? {}, origin), status: 200 };
  }

  if (kind === 'home') {
    const books = await catalogPreview();
    return { seo: staticSeo('home', origin), status: 200, initialHtml: catalogInitialHtml('home', origin, { books }) };
  }

  if (kind === 'categories') {
    const categories = await categoryPreview();
    return { seo: staticSeo('categories', origin), status: 200, initialHtml: catalogInitialHtml('categories', origin, { categories }) };
  }

  if (kind === 'contact' || kind === 'policies') {
    return { seo: staticSeo(kind, origin), status: 200 };
  }
  return null;
}

/**
 * The app's own HTML (the same file every route falls back to; `app.html` on Vercel, `index.html` anywhere it was not renamed).
 * The visitor's cookies go along so a protected deployment (a preview behind Vercel login) lets this internal request through too.
 */
const appHtml = async (request: Request) => {
  const cookie = request.headers.get('cookie');
  const init = cookie ? { headers: { cookie } } : undefined;
  const renamed = await fetch(new URL(APP_SHELL, request.url), init);
  if (renamed.ok) return renamed;
  return fetch(new URL(LEGACY_APP_SHELL, request.url), init);
};

const plain = (html: string) =>
  new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, s-maxage=60' } });

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origin = siteOrigin(request);
  try {
    const base = await appHtml(request);
    if (!base.ok) throw new Error(`app shell ${base.status}`);
    const html = await base.text();
    // Something other than the app came back (e.g. a login page in front of a protected deployment):
    // send it on untouched rather than write tags into a page that isn't ours.
    if (!html.includes('id="root"')) return plain(html);

    const found = await seoFor(url.searchParams.get('kind') ?? 'home', url.searchParams, origin);
    if (!found) return plain(html);

    const pageHtml = injectSeo(html, found.seo, origin);
    return new Response(found.book
      ? injectBookInitialHtml(pageHtml, found.book, origin)
      : found.initialHtml ? injectInitialHtml(pageHtml, found.initialHtml) : pageHtml, {
      status: found.status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': found.status === 200 ? CACHE : 'public, s-maxage=60',
        ...(found.seo.noindex ? { 'x-robots-tag': 'noindex' } : {}),
      },
    });
  } catch {
    // Last resort: the app itself.
    return appHtml(request);
  }
}
