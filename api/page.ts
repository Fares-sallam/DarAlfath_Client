/**
 * The store's pages with their own <head>: a book, a category, the main pages. The response
 * includes page metadata and, for public catalog pages, readable body content before the app
 * takes over. Link previews and crawlers that do not run JavaScript can still find the books.
 *
 * Anything that goes wrong falls back to the plain app HTML, so a page never breaks because of this.
 */
import { booksListSeo, bookSeo, catalogInitialHtml, escapeHtml, itemListLd, injectBookInitialHtml, injectInitialHtml, injectSeo, linksInitialHtml, linksPageSeo, nodePagePath, physicalOfferFromVariants, staticSeo, titleFor, type CatalogPreviewBook, type CatalogPreviewCategory, type LinksPageSeoSource, type Seo, type SeoBook } from '../src/lib/seo';
import { heroImageSources } from '../src/lib/heroImage';
import { APP_SHELL, LEGACY_APP_SHELL, UUID, rest, safeFilterValue, siteOrigin } from './_shared';

export const config = { runtime: 'edge' };

const CACHE = 'public, s-maxage=300, stale-while-revalidate=3600';
/** A page built without something the database should have answered (the book's copies): kept briefly, so a hiccup is not served for an hour. */
const CACHE_DEGRADED = 'public, s-maxage=30';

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
    rest<{ is_available: boolean | null; available_stock: number | null; country_code: string | null; is_digital: boolean | null; price: number | null; new_price: number | null; currency: string | null }>(
      `product_variants_public?select=is_available,available_stock,country_code,is_digital,price,new_price,currency&product_id=eq.${id}&limit=50`,
    ),
  ]);
  if (rows === null) return undefined;
  if (rows.length === 0) return null;
  // The store's home market first (prices differ by country); any other country otherwise.
  const row = rows.find((r) => r.country_code === 'EG') ?? rows[0];
  const sameCountry = (variants ?? []).filter((v) => v.country_code === row.country_code);
  const related = row.category_slug
    ? await rest<{ product_id: string; title: string }>(
        `products_public_catalog?select=product_id,title&category_slug=eq.${encodeURIComponent(row.category_slug)}&country_code=eq.${encodeURIComponent(row.country_code)}&product_id=neq.${id}&order=title.asc&limit=8`,
        1500,
      )
    : null;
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
    physicalOffer: variants ? physicalOfferFromVariants(variants, row.country_code, row.currency) : null,
    related: related?.map((r) => ({ id: r.product_id, title: r.title })) ?? null,
  };
}

/** A book that doesn't exist: titled as such, kept out of search results, no structured data. */
const notFound = (origin: string): Seo => ({ ...staticSeo('home', origin), title: titleFor('الكتاب غير موجود'), path: '/books', noindex: true, jsonLd: undefined });

async function catalogPreview(category?: string | null, onlyIds?: string[], limit = 36): Promise<CatalogPreviewBook[]> {
  if (onlyIds && onlyIds.length === 0) return [];
  const filter = (category ? `&category_slug=eq.${encodeURIComponent(category)}` : '') + (onlyIds ? `&product_id=in.(${onlyIds.join(',')})` : '');
  const rows = await rest<{ product_id: string; title: string; author: string | null }>(
    `products_public_catalog?select=product_id,title,author&country_code=eq.EG${filter}&order=title.asc&limit=${limit}`, 1500,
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

/**
 * A page of the catalog tree: the books under it (itself and everything below it) and the pages directly below it.
 * Null when the tree can't be read: the page then simply goes without a list.
 */
async function subtree(rootId: string): Promise<{ bookIds: string[]; children: { name: string; path: string }[] } | null> {
  if (!UUID.test(rootId)) return null;
  const nodes = await rest<{ id: string; parent_id: string | null; type: string; slug: string | null; name_ar: string }>(
    'catalog_nodes?select=id,parent_id,type,slug,name_ar&show_web=eq.true&order=sort_web.asc&limit=1000', 1500,
  );
  if (!nodes) return null;
  const below = new Set<string>([rootId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of nodes) if (n.parent_id && below.has(n.parent_id) && !below.has(n.id)) { below.add(n.id); grew = true; }
  }
  const ids = [...below].filter((id) => UUID.test(id)).slice(0, 60);
  const rows = await rest<{ product_id: string }>(`product_nodes?select=product_id&node_id=in.(${ids.join(',')})&limit=1000`, 1500);
  if (!rows) return null;
  const children = nodes
    .filter((n) => n.parent_id === rootId && n.name_ar?.trim())
    .map((n) => ({ name: n.name_ar.trim(), path: nodePagePath(n) }))
    .filter((c): c is { name: string; path: string } => c.path !== null);
  return { bookIds: [...new Set(rows.map((r) => r.product_id).filter((id) => UUID.test(id)))].slice(0, 60), children };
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

async function seoFor(kind: string, params: URLSearchParams, origin: string): Promise<{ seo: Seo; status: number; book?: SeoBook; initialHtml?: string; preloadHtml?: string; degraded?: boolean } | null> {
  if (kind === 'book') {
    const id = params.get('id') ?? '';
    if (!UUID.test(id)) return { seo: notFound(origin), status: 404 };
    const book = await loadBook(id);
    // The database didn't answer: leave the app to show the book as it always did.
    if (book === undefined) return null;
    if (book === null) return { seo: notFound(origin), status: 404 };
    // inStock is null only when the copies could not be read (the page then has no price or availability)
    return { seo: bookSeo(book, origin), status: 200, book, degraded: book.inStock === null };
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
    type TreeRow = { id?: string; name_ar: string; intro_ar?: string | null; description_ar?: string | null; seo_title: string | null; seo_description: string | null };
    const treeSelect = 'catalog_nodes?select=id,name_ar,intro_ar,description_ar,seo_title,seo_description';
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
    // The public list pages carry their books as readable links for visitors and crawlers without JavaScript:
    // a page of the tree lists everything under it (its books and its sub-pages'), the older category its own books.
    const plainList = !searched;
    const below = plainList && tree?.id && (category || series || node) ? await subtree(tree.id) : null;
    const books = !plainList
      ? []
      : below
        ? await catalogPreview(null, below.bookIds, 60)
        : series || node ? [] : await catalogPreview(category);
    const seo = booksListSeo(origin, {
        categorySlug: category, categoryName: category ? name : null,
        seriesName: series ? name : null, seriesId: series,
        nodeId: node, nodeName: node ? name : null,
        seoTitle: tree?.seo_title, seoDescription: tree?.seo_description,
        nodeDescription: tree?.description_ar || tree?.intro_ar, sampleTitles: books.slice(0, 3).map((b) => b.title),
        searched,
    });
    if (books.length > 0) seo.jsonLd = [...(seo.jsonLd ?? []), itemListLd(origin, name && (category || series || node) ? name : 'كل الكتب', books)];
    return {
      seo, status: 200,
      initialHtml: plainList
        ? catalogInitialHtml('books', origin, { books, categoryName: name && (category || series || node) ? name : null, intro: tree?.intro_ar || tree?.description_ar, children: below?.children })
        : undefined,
    };
  }

  if (kind === 'links') {
    // What the dashboard set for the company links page; if the database does not answer, the page's own defaults.
    const rows = await rest<LinksPageSeoSource>('links_page_settings?select=is_enabled,seo_title,seo_description,share_image_url&id=eq.1&limit=1');
    const seo = linksPageSeo(rows?.[0] ?? {}, origin);
    return { seo, status: 200, initialHtml: linksInitialHtml(seo, origin) };
  }

  if (kind === 'home') {
    const [books, slides] = await Promise.all([
      catalogPreview(),
      rest<{ image_url: string; image_url_mobile: string | null; image_url_dark: string | null; image_url_mobile_dark: string | null }>(
        'home_hero_slides?select=image_url,image_url_mobile,image_url_dark,image_url_mobile_dark&order=sort_order.asc&limit=1', 1500,
      ),
    ]);
    const first = slides?.[0];
    const preload = (src: string, media: string) => {
      try {
        if (new URL(src).protocol !== 'https:') return '';
        return `<link rel="preload" as="image" href="${escapeHtml(src)}" media="${media}" fetchpriority="high" />`;
      } catch {
        return '';
      }
    };
    const preloads = first?.image_url ? [false, true].flatMap((dark) => {
      const sources = heroImageSources(first, dark);
      const scheme = dark ? 'dark' : 'light';
      return [
        preload(sources.desktop, `(min-width: 641px) and (prefers-color-scheme: ${scheme})`),
        preload(sources.mobile ?? sources.desktop, `(max-width: 640px) and (prefers-color-scheme: ${scheme})`),
      ];
    }) : [];
    return {
      seo: staticSeo('home', origin), status: 200,
      initialHtml: catalogInitialHtml('home', origin, { books }),
      preloadHtml: preloads.filter(Boolean).join('\n    '),
    };
  }

  if (kind === 'categories') {
    const categories = await categoryPreview();
    return { seo: staticSeo('categories', origin), status: 200, initialHtml: catalogInitialHtml('categories', origin, { categories }) };
  }

  if (kind === 'contact' || kind === 'policies' || kind === 'departments') {
    return { seo: staticSeo(kind, origin), status: 200 };
  }

  if (kind === 'notfound') {
    // An address that is not a page of the site: answered with the app (so a visitor sees the "page not found" screen) but with the
    // status and tags that tell a crawler it is not a page, instead of a 200 titled and canonical-ed like the store's home.
    return { seo: { ...staticSeo('home', origin), title: titleFor('الصفحة غير موجودة'), noindex: true, jsonLd: undefined }, status: 404 };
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
    // a function, not a string: in a replacement string "$&" and "$'" are patterns, and an image URL may contain a "$"
    const withPreload = found.preloadHtml ? pageHtml.replace('</head>', () => `    ${found.preloadHtml}\n  </head>`) : pageHtml;
    return new Response(found.book
      ? injectBookInitialHtml(withPreload, found.book, origin)
      : found.initialHtml ? injectInitialHtml(withPreload, found.initialHtml) : withPreload, {
      status: found.status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': found.status !== 200 ? 'public, s-maxage=60' : found.degraded ? CACHE_DEGRADED : CACHE,
        ...(found.seo.noindex ? { 'x-robots-tag': 'noindex' } : {}),
      },
    });
  } catch {
    // Last resort: the app itself.
    return appHtml(request);
  }
}
