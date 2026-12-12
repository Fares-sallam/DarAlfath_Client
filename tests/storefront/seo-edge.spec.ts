import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../fixtures';
import pageHandler from '../../api/page';
import sitemapHandler from '../../api/sitemap';
import robotsHandler from '../../api/robots';
import llmsHandler from '../../api/llms';
import { heroImageSources, sizedHeroImage } from '../../src/lib/heroImage';
import { bookDescriptionFor, bookSeo, bookTitleFor, bookInitialHtml, injectSeo, jsonLdText, physicalOfferFromVariants, previewImage, shorten, staticSeo, validIsbn13 } from '../../src/lib/seo';

// The edge functions in /api, run here with a made-up database and index.html (no network, nothing real is read):
// what a search engine or a link preview is sent for a book, a category and the main pages.

const SUPABASE = 'https://example.supabase.co';
const INDEX_HTML = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../index.html'), 'utf8');
const ID = '0b617ab5-2d5a-4915-82bb-0f911a2ca678';
const OTHER_ID = '11111111-2222-4333-8444-555555555555';

const BOOK = {
  product_id: ID,
  title: 'فتح الرحمن في تعليم كلمات القرآن إصدار 2026',
  author: 'أكاديمية الفتح العالمية',
  description: 'هذا الإصدار مصمم بعناية ليمنح القارئ تجربة قراءة مريحة، مع عرض واضح ونسخ متعددة تناسب الاستخدامات المختلفة، ويصلح للمعلمين والطلاب على حد سواء في الدورات الصيفية.',
  cover_url: `${SUPABASE}/storage/v1/object/public/book-covers/abc.jpg`,
  isbn: '9781234567897',
  category_name: 'منهج الدورة الصيفية ',
  category_slug: 'منهج-الدورة-الصيفية',
  min_price: 35,
  max_price: 35,
  currency: 'EGP',
  country_code: 'EG',
  created_at: '2026-10-03T10:00:00Z',
};

type Rows = Record<string, unknown[] | 'fail'>;

/**
 * Replaces fetch: the app's HTML from disk (as app.html, where the production build keeps it, and as index.html, where an older deployment
 * does; `shell` switches either off), the database from `rows` (keyed by table name).
 */
function mockWorld(rows: Rows, env: Record<string, string | undefined> = {}, shell: { app?: boolean; legacy?: boolean } = {}) {
  const saved = { fetch: globalThis.fetch, env: { ...process.env } };
  process.env.VITE_SUPABASE_URL = SUPABASE;
  process.env.VITE_SUPABASE_ANON_KEY = 'anon-key';
  delete process.env.VITE_SITE_URL;
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const queries: string[] = [];
  const shellFetches: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/app.html' || url.pathname === '/index.html') {
      shellFetches.push(url.pathname);
      const present = url.pathname === '/app.html' ? shell.app !== false : shell.legacy !== false;
      return present ? new Response(INDEX_HTML, { headers: { 'content-type': 'text/html' } }) : new Response('not found', { status: 404 });
    }
    if (url.origin === SUPABASE) {
      queries.push(decodeURIComponent(url.pathname + url.search));
      const table = url.pathname.replace('/rest/v1/', '');
      const data = rows[table];
      if (data === 'fail' || data === undefined) return new Response('nope', { status: 500 });
      const id = /product_id=eq\.([^&]+)/.exec(url.search)?.[1];
      return Response.json(id ? (data as { product_id?: string }[]).filter((r) => r.product_id === id) : data);
    }
    throw new Error(`unexpected fetch ${url.href}`);
  }) as typeof fetch;
  return {
    queries,
    shellFetches,
    restore() {
      globalThis.fetch = saved.fetch;
      for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
      Object.assign(process.env, saved.env);
    },
  };
}

const request = (pathAndQuery: string, host = 'dar-alfath-client.vercel.app') => new Request(`https://${host}${pathAndQuery}`);
const meta = (html: string, attr: 'name' | 'property', key: string) => new RegExp(`<meta[^>]*?${attr}="${key}"[^>]*?content="([^"]*)"`).exec(html)?.[1];
const jsonLd = (html: string): Record<string, unknown>[] =>
  [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('كتاب: عنوان ووصف وصورة مصغّرة ورابط أساسي وبيانات منظمة، وكلها في الـ HTML نفسه', async () => {
  const world = mockWorld({ products_public_catalog: [BOOK, { ...BOOK, country_code: 'SA', min_price: 40 }], product_variants_public: [{ product_id: ID, is_available: true, available_stock: 5, is_digital: false, country_code: 'EG', currency: 'EGP', price: 40, new_price: 35 }] });
  try {
    const response = await pageHandler(request(`/api/page?kind=book&id=${ID}`));
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('s-maxage');

    expect(html.match(/<title>/g)).toHaveLength(1);
    const titleTag = html.match(/<title>([^<]*)<\/title>/)![1];
    expect(titleTag).toContain(BOOK.title);
    expect(titleTag.startsWith('كتاب ')).toBe(true);
    expect(titleTag.length).toBeLessThanOrEqual(68);
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(meta(html, 'name', 'description')).toContain('هذا الإصدار مصمم بعناية');
    expect(meta(html, 'name', 'description')!.length).toBeLessThanOrEqual(160);
    expect(meta(html, 'property', 'og:title')).toBe(titleTag);
    expect(meta(html, 'property', 'og:type')).toBe('book');
    expect(meta(html, 'property', 'og:url')).toBe(`https://darolfath.com/store/book/${ID}`);
    // A cover is a megabyte or more: the preview asks storage for a small one.
    expect(meta(html, 'property', 'og:image')).toBe(`${SUPABASE}/storage/v1/render/image/public/book-covers/abc.jpg?width=600&amp;height=600&amp;resize=contain&amp;quality=75`);
    expect(html).toContain(`<link data-seo="1" rel="canonical" href="https://darolfath.com/store/book/${ID}" />`);
    expect(meta(html, 'name', 'robots')).toContain('index');
    expect(html).toContain('<meta name="apple-itunes-app" content="app-id=6822302210" />');
    expect(html).toContain(`<div id="root"><main lang="ar" dir="rtl"`);
    expect(html).toContain(`<h1>${BOOK.title}</h1>`);
    expect(html).toContain(`<p>المؤلف: ${BOOK.author}</p>`);
    expect(html).toContain(`<p>الرقم الدولي للكتاب: ${BOOK.isbn}</p>`);
    expect(html).toContain('هذا الإصدار مصمم بعناية');
    expect(html).toContain(`href="https://darolfath.com/store/books?category=${encodeURIComponent(BOOK.category_slug)}"`);

    const [product, crumbs] = jsonLd(html) as [Record<string, any>, Record<string, any>];
    expect(product['@type']).toEqual(['Product', 'Book']);
    expect(product.name).toBe(BOOK.title);
    expect(product.author).toEqual({ '@type': 'Person', name: BOOK.author });
    expect(product.isbn).toBe(BOOK.isbn); // already digits only and valid
    // Prices differ by country: the home market's row is the one used.
    expect(product.offers).toMatchObject({ '@type': 'Offer', price: 35, priceCurrency: 'EGP', availability: 'https://schema.org/InStock' });
    expect(crumbs.itemListElement.map((i: any) => i.name)).toEqual(['الرئيسية', 'المتجر', 'الكتب', 'منهج الدورة الصيفية', BOOK.title]);
  } finally {
    world.restore();
  }
});

test('GEO: الزائر بدون JavaScript يرى روابط الكتب والتصنيفات في HTML الأولي', async () => {
  const world = mockWorld({
    products_public_catalog: [BOOK],
    categories: [{ slug: BOOK.category_slug, name: BOOK.category_name }],
  });
  try {
    const home = await (await pageHandler(request('/api/page?kind=home'))).text();
    const books = await (await pageHandler(request('/api/page?kind=books'))).text();
    const category = await (await pageHandler(request(`/api/page?kind=books&category=${encodeURIComponent(BOOK.category_slug)}`))).text();
    const categories = await (await pageHandler(request('/api/page?kind=categories'))).text();
    for (const html of [home, books, category]) {
      expect(html).toContain(`<a href="https://darolfath.com/store/book/${ID}">${BOOK.title}</a>`);
      expect(html).toContain('<main lang="ar" dir="rtl"');
    }
    expect(categories).toContain(`href="https://darolfath.com/store/books?category=${encodeURIComponent(BOOK.category_slug)}"`);
    expect(categories).toContain(BOOK.category_name.trim());
    expect(home).toContain('دار الفتح للنشر والتوزيع');
  } finally {
    world.restore();
  }
});

test('الرئيسية تحمّل أول بانر للهاتف والكمبيوتر مسبقًا بنفس أبعاد الواجهة', async () => {
  const desktop = `${SUPABASE}/storage/v1/object/public/hero-images/desktop.png`;
  const mobile = `${SUPABASE}/storage/v1/object/public/hero-images/mobile.jpg`;
  const dark = `${SUPABASE}/storage/v1/object/public/hero-images/dark.png`;
  const mobileDark = `${SUPABASE}/storage/v1/object/public/hero-images/mobile-dark.jpg`;
  const world = mockWorld({
    products_public_catalog: [BOOK],
    home_hero_slides: [{ image_url: desktop, image_url_mobile: mobile, image_url_dark: dark, image_url_mobile_dark: mobileDark, sort_order: 0 }],
  });
  try {
    const html = await (await pageHandler(request('/api/page?kind=home'))).text();
    expect(html).toContain(`href="${SUPABASE}/storage/v1/render/image/public/hero-images/desktop.png?width=1920&amp;height=823&amp;resize=contain&amp;quality=80" media="(min-width: 641px) and (prefers-color-scheme: light)"`);
    expect(html).toContain(`href="${SUPABASE}/storage/v1/render/image/public/hero-images/mobile.jpg?width=1200&amp;height=1200&amp;resize=contain&amp;quality=80" media="(max-width: 640px) and (prefers-color-scheme: light)"`);
    expect(html).toContain(`href="${SUPABASE}/storage/v1/render/image/public/hero-images/dark.png?width=1920&amp;height=823&amp;resize=contain&amp;quality=80" media="(min-width: 641px) and (prefers-color-scheme: dark)"`);
    expect(html).toContain(`href="${SUPABASE}/storage/v1/render/image/public/hero-images/mobile-dark.jpg?width=1200&amp;height=1200&amp;resize=contain&amp;quality=80" media="(max-width: 640px) and (prefers-color-scheme: dark)"`);
    expect(html.match(/rel="preload" as="image"/g)).toHaveLength(4);
  } finally {
    world.restore();
  }
});

// ── hero preload: the hard cases (what the page sends crawlers and browsers before any script runs) ─────────────────────────────
const HERO = `${SUPABASE}/storage/v1/object/public/hero-images`;
const heroSlide = (over: Record<string, unknown> = {}) => ({ image_url: `${HERO}/d.png`, image_url_mobile: null, image_url_dark: null, image_url_mobile_dark: null, sort_order: 0, ...over });
const preloadTags = (html: string) => [...html.matchAll(/<link rel="preload" as="image"[^>]*>/g)].map((m) => m[0]);
const hrefOf = (tag: string) => /href="([^"]*)"/.exec(tag)?.[1]?.replace(/&amp;/g, '&') ?? '';
async function homeWith(rows: Rows) {
  const world = mockWorld(rows);
  try {
    const response = await pageHandler(request('/api/page?kind=home'));
    return { status: response.status, html: await response.text(), queries: world.queries };
  } finally {
    world.restore();
  }
}

test('بانر الرئيسية: من غير أي بانر الصفحة 200 من غير preload والكتب لسه ظاهرة', async () => {
  const { status, html } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: [] });
  expect(status).toBe(200);
  expect(preloadTags(html)).toHaveLength(0);
  expect(html).toContain(BOOK.title);
});

test('بانر الرئيسية: لو طلب البانرات فشل الصفحة 200 والكتب ظاهرة من غير preload', async () => {
  const { status, html } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: 'fail' });
  expect(status).toBe(200);
  expect(preloadTags(html)).toHaveLength(0);
  expect(html).toContain(BOOK.title);
});

test('بانر الرئيسية: أول بانر بس بحسب الترتيب (الطلب مرتّب وبحد 1) ومفيش preload للتاني', async () => {
  const { html, queries } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: [heroSlide(), heroSlide({ image_url: `${HERO}/second.png`, sort_order: 1 })] });
  const query = queries.find((q) => q.includes('home_hero_slides')) ?? '';
  expect(query).toContain('order=sort_order.asc');
  expect(query).toContain('limit=1');
  expect(html).not.toContain('second.png');
  expect(preloadTags(html)).toHaveLength(4);
});

test('بانر الرئيسية: رابط فيه رموز استبدال أو محاولة حقن بيتهرّب والـHTML يفضل سليم', async () => {
  const hostile = `https://cdn.example.com/a$&b$'c$1$\`d.png?x="><script>alert(1)</script>`;
  const { html } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: [heroSlide({ image_url: hostile })] });
  expect(html.match(/<\/head>/g)).toHaveLength(1); // "$&" in a replacement string would paste the matched "</head>" into the page
  expect(html.match(/<head>/g)).toHaveLength(1);
  expect(html).not.toContain('<script>alert(1)');
  expect(html.indexOf('rel="preload" as="image"')).toBeLessThan(html.indexOf('</head>'));
  expect(html.indexOf('</head>')).toBeLessThan(html.indexOf('<body'));
});

test('بانر الرئيسية: رابط مش https أو مش رابط أصلًا مبيتحمّلش مسبقًا ومبيكسرش الصفحة', async () => {
  for (const bad of ['http://stub.supabase.co/storage/v1/object/public/hero-images/a.png', 'not a url', 'javascript:alert(1)', '//cdn.example.com/a.png', '']) {
    const { status, html } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: [heroSlide({ image_url: bad, image_url_mobile: bad })] });
    expect(status, bad).toBe(200);
    expect(preloadTags(html), bad).toHaveLength(0);
    expect(html, bad).toContain(BOOK.title);
  }
});

test('بانر الرئيسية: من غير نسخة داكنة أو موبايل الداكن بنفس رابط الفاتح والموبايل بصورة الكمبيوتر', async () => {
  const { html } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: [heroSlide()] });
  const tags = preloadTags(html);
  expect(tags).toHaveLength(4);
  const by = (media: string) => hrefOf(tags.find((t) => t.includes(`media="${media}"`)) ?? '');
  const desktop = by('(min-width: 641px) and (prefers-color-scheme: light)');
  expect(desktop).toBe(sizedHeroImage(`${HERO}/d.png`, 1920, 823));
  expect(by('(min-width: 641px) and (prefers-color-scheme: dark)')).toBe(desktop);
  expect(by('(max-width: 640px) and (prefers-color-scheme: light)')).toBe(desktop);
  expect(by('(max-width: 640px) and (prefers-color-scheme: dark)')).toBe(desktop);
});

test('بانر الرئيسية: الـpreload مطابق حرفيًا لما تحسبه الواجهة (heroImageSources) في الأربع حالات', async () => {
  const slide = heroSlide({ image_url_mobile: `${HERO}/m.jpg`, image_url_dark: `${HERO}/dd.png`, image_url_mobile_dark: `${HERO}/md.jpg` });
  const { html } = await homeWith({ products_public_catalog: [BOOK], home_hero_slides: [slide] });
  const tags = preloadTags(html);
  for (const dark of [false, true]) {
    const sources = heroImageSources(slide as never, dark);
    const scheme = dark ? 'dark' : 'light';
    expect(hrefOf(tags.find((t) => t.includes(`(min-width: 641px) and (prefers-color-scheme: ${scheme})`)) ?? '')).toBe(sources.desktop);
    expect(hrefOf(tags.find((t) => t.includes(`(max-width: 640px) and (prefers-color-scheme: ${scheme})`)) ?? '')).toBe(sources.mobile);
  }
  for (const tag of tags) expect(tag).toContain('fetchpriority="high"');
});

test('بانر الرئيسية: اسم ملف عربي أو باراميتر قديم بيتحافظ عليه، والرابط المحوّل أصلًا أو الخارجي مبيتحوّلش', () => {
  const arabic = `${HERO}/%D8%A8%D8%A7%D9%86%D8%B1.png?t=123`;
  const out = new URL(sizedHeroImage(arabic, 1920, 823));
  expect(out.pathname).toBe('/storage/v1/render/image/public/hero-images/%D8%A8%D8%A7%D9%86%D8%B1.png');
  expect(out.searchParams.get('t')).toBe('123');
  expect(out.searchParams.get('width')).toBe('1920');
  expect(out.searchParams.get('resize')).toBe('contain');
  const once = sizedHeroImage(arabic, 1920, 823);
  expect(sizedHeroImage(once, 1920, 823)).toBe(once); // already a render URL: left alone
  for (const same of [
    'https://cdn.example.com/storage/v1/object/public/hero-images/a.png',
    'https://x.supabase.co.attacker.com/storage/v1/object/public/hero-images/a.png',
    'https://attacker-supabase.co/storage/v1/object/public/hero-images/a.png',
    'http://x.supabase.co/storage/v1/object/public/hero-images/a.png',
    'https://x.supabase.co/storage/v1/object/sign/hero-images/a.png?token=1',
  ]) expect(sizedHeroImage(same, 1920, 823)).toBe(same);
});

test('بانر الرئيسية: مفيش preload للبانر في الصفحات التانية', async () => {
  for (const kind of ['books', 'categories', 'contact', 'policies', 'departments', 'links']) {
    const world = mockWorld({ products_public_catalog: [BOOK], home_hero_slides: [heroSlide()] });
    try {
      const html = await (await pageHandler(request(`/api/page?kind=${kind}`))).text();
      expect(preloadTags(html), kind).toHaveLength(0);
    } finally {
      world.restore();
    }
  }
});

test('GEO: أسماء الكتالوج المعطوبة لا تحقن HTML أو روابط غير صالحة', async () => {
  const world = mockWorld({
    products_public_catalog: [
      { ...BOOK, title: '<img src=x onerror=alert(1)>', author: '<script>alert(2)</script>', category_slug: 'bad&slug', category_name: 'x' },
      { ...BOOK, product_id: 'not-an-id', category_slug: 'safe-slug', category_name: '<script>alert(3)</script>' },
    ],
  });
  try {
    const books = await (await pageHandler(request('/api/page?kind=books'))).text();
    const categories = await (await pageHandler(request('/api/page?kind=categories'))).text();
    expect(books).not.toContain('<img src=x onerror=alert(1)>');
    expect(books).not.toContain('<script>alert(2)</script>');
    expect(books).not.toContain('/store/book/not-an-id');
    expect(categories).not.toContain('bad%26slug');
    expect(categories).toContain('&lt;script&gt;alert(3)&lt;/script&gt;');
  } finally {
    world.restore();
  }
});

test('GEO: llms.txt يتكتب من الكتالوج الحي: الجهة، الصفحات الرسمية، التصنيفات، وكل كتاب مرة واحدة', async () => {
  const world = mockWorld({
    products_public_catalog: [BOOK, { ...BOOK, country_code: 'SA' }, { ...BOOK, product_id: OTHER_ID, title: 'كتاب ثاني', author: null }],
    catalog_nodes: [
      { id: 'n1', name_ar: 'منهج الدورة الصيفية', type: 'category', slug: BOOK.category_slug },
      { id: 'n2', name_ar: 'سلسلة الأنشطة', type: 'series', slug: null },
      { id: 'n3', name_ar: 'قسم بلا نوع معروف', type: 'other', slug: null },
    ],
  });
  try {
    const response = await llmsHandler(request('/api/llms', 'darolfath.com'));
    expect(response.headers.get('content-type')).toContain('text/plain');
    const text = await response.text();
    expect(text.startsWith('# دار الفتح للنشر والتوزيع')).toBe(true);
    for (const url of ['https://darolfath.com/sitemap.xml', 'https://darolfath.com/store/books', 'https://apps.apple.com/app/dar-al-fath/id6822302210', 'https://www.facebook.com/darolfath']) {
      expect(text).toContain(url);
    }
    expect(text).toContain('بنها');
    expect(text).toContain(`[${BOOK.title}](https://darolfath.com/store/book/${ID}): ${BOOK.author} — ${BOOK.category_name.trim()}`);
    expect(text).toContain(`[كتاب ثاني](https://darolfath.com/store/book/${OTHER_ID})`);
    expect(text.split(`/store/book/${ID})`).length - 1).toBe(1);
    expect(text).toContain(`[منهج الدورة الصيفية](https://darolfath.com/store/books?category=${encodeURIComponent(BOOK.category_slug)})`);
    expect(text).toContain('[سلسلة الأنشطة](https://darolfath.com/store/books?series=n2)');
    expect(text).not.toContain('قسم بلا نوع معروف');
  } finally {
    world.restore();
  }
});

test('GEO: llms.txt لما قاعدة البيانات واقفة بيرجّع التعريف الأساسي بدل ما يفشل', async () => {
  const world = mockWorld({ products_public_catalog: 'fail', catalog_nodes: 'fail' });
  try {
    const response = await llmsHandler(request('/api/llms', 'darolfath.com'));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('https://darolfath.com/store');
  } finally {
    world.restore();
  }
});

test('GEO: بيانات الجهة في الصفحة الرئيسية: عنوان وتواصل وحسابات رسمية، وصفحة الكتاب فيها السعر والناشر نصًا', async () => {
  const world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [{ product_id: ID, is_available: true, available_stock: 1, is_digital: false, country_code: 'EG', currency: 'EGP', price: 35, new_price: 35 }] });
  try {
    const home = jsonLd(await (await pageHandler(request('/api/page?kind=home'))).text());
    const org = home.find((x) => x['@type'] === 'Organization') as Record<string, any>;
    expect(org.sameAs).toEqual(expect.arrayContaining(['https://www.instagram.com/darolfath', 'https://www.youtube.com/@darolfath']));
    expect(org.address.addressLocality).toBe('بنها');
    expect(org.contactPoint[0].telephone).toBe('+201010848033');
    expect(org.description.length).toBeGreaterThan(60);
    const book = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    expect(book).toContain('سعر النسخة الورقية: 35 EGP — متاح');
    expect(book).toContain('الناشر: دار الفتح للنشر والتوزيع');
  } finally {
    world.restore();
  }
});

test('SEO: مسار التنقل (breadcrumb) لكل صفحة داخلية، وقائمة الكتب منظّمة، وبطاقة المشاركة، وتاريخ الـsitemap للصفحات اللي بتتغيّر', async () => {
  const world = mockWorld({
    products_public_catalog: [BOOK, { ...BOOK, product_id: OTHER_ID, title: 'كتاب ثانٍ', created_at: '2026-11-20T10:00:00Z' }],
    categories: [{ slug: BOOK.category_slug, name: BOOK.category_name }],
    links_page_settings: [{ is_enabled: true, share_image_url: `${SUPABASE}/storage/v1/object/public/site-assets/links-page/share.webp` }],
  });
  try {
    const trail = (html: string) => (jsonLd(html).find((d) => d['@type'] === 'BreadcrumbList')?.itemListElement as { name: string; item: string }[] | undefined)?.map((i) => i.name);

    const books = await (await pageHandler(request('/api/page?kind=books'))).text();
    expect(trail(books)).toEqual(['المتجر', 'كل الكتب']);
    const list = jsonLd(books).find((d) => d['@type'] === 'ItemList') as { numberOfItems: number; itemListElement: { url: string; name: string }[] };
    expect(list.numberOfItems).toBe(2);
    expect(list.itemListElement[0].url).toMatch(/^https:\/\/darolfath\.com\/store\/book\/[0-9a-f-]{36}$/);

    const contact = await (await pageHandler(request('/api/page?kind=contact'))).text();
    expect(trail(contact)).toEqual(['المتجر', 'تواصل معنا']);

    // searches are noindex and carry no list; the links page and the home page carry no trail
    const searched = await (await pageHandler(request('/api/page?kind=books&q=x'))).text();
    expect(jsonLd(searched).find((d) => d['@type'] === 'ItemList')).toBeUndefined();
    expect(trail(await (await pageHandler(request('/api/page?kind=links'))).text())).toBeUndefined();
    expect(trail(await (await pageHandler(request('/api/page?kind=home'))).text())).toBeUndefined();

    // a wide share picture set in the dashboard is shared large; the logo and the covers stay small
    const links = await (await pageHandler(request('/api/page?kind=links'))).text();
    expect(meta(links, 'name', 'twitter:card')).toBe('summary_large_image');
    expect(meta(books, 'name', 'twitter:card')).toBe('summary');
    expect(meta(books, 'property', 'og:image:alt')).toBe('كل الكتب — دار الفتح للنشر والتوزيع');

    // the catalog pages are dated by the newest book; contact and policies are left undated
    const xml = await (await sitemapHandler(request('/sitemap.xml', 'darolfath.com'))).text();
    const entry = (loc: string) => new RegExp(`<loc>${loc}</loc>([\\s\\S]*?)</url>`).exec(xml)?.[1] ?? '';
    expect(entry('https://darolfath.com/store/books')).toContain('<lastmod>2026-11-20</lastmod>');
    expect(entry('https://darolfath.com/store')).toContain('<lastmod>2026-11-20</lastmod>');
    expect(entry('https://darolfath.com/store/contact')).not.toContain('lastmod');
  } finally {
    world.restore();
  }
});

test('الكتب الإلكترونية: صفحتها وllms.txt والـsitemap وصفحة الكتاب كلهم بيذكروها لما يكون فيه نسخة إلكترونية متاحة', async () => {
  const digital = [{ product_id: ID, is_digital: true, is_available: true, country_code: 'EG' }];
  const paper = { product_id: ID, is_digital: false, is_available: true, country_code: 'EG' };
  const catalog = [BOOK, { ...BOOK, product_id: OTHER_ID, title: 'كتاب ورقي فقط' }];

  // the e-books page: its own address, title, list and trail, asked of the database by the books' ids
  let world = mockWorld({ products_public_catalog: catalog, product_variants_public: digital });
  try {
    const response = await pageHandler(request('/api/page?kind=books&ebook=1'));
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<title>الكتب الإلكترونية — دار الفتح للنشر والتوزيع</title>');
    expect(html).toContain('<link data-seo="1" rel="canonical" href="https://darolfath.com/store/books?ebook=1" />');
    expect(meta(html, 'name', 'robots')).toContain('index, follow');
    expect(html).toContain('<h1>الكتب الإلكترونية</h1>');
    expect(html).toContain(`href="https://darolfath.com/store/book/${ID}"`);
    expect(world.queries.join(' ')).toContain(`product_id=in.(${ID})`);
    expect(jsonLd(html).some((d) => d['@type'] === 'ItemList')).toBe(true);
    // every page links to it
    const books = await (await pageHandler(request('/api/page?kind=books'))).text();
    expect(books).toContain('href="https://darolfath.com/store/books?ebook=1">الكتب الإلكترونية</a>');
  } finally {
    world.restore();
  }

  // no e-book on sale: the page stays out of search results; the database not answering: the plain app page
  world = mockWorld({ products_public_catalog: catalog, product_variants_public: [] });
  try {
    expect(meta(await (await pageHandler(request('/api/page?kind=books&ebook=1'))).text(), 'name', 'robots')).toContain('noindex');
  } finally {
    world.restore();
  }
  world = mockWorld({ products_public_catalog: catalog, product_variants_public: 'fail' });
  try {
    const html = await (await pageHandler(request('/api/page?kind=books&ebook=1'))).text();
    expect(html).not.toContain('الكتب الإلكترونية — دار الفتح');
  } finally {
    world.restore();
  }

  // a book with an e-book copy says so, in the words and in the structured data; a paper-only book claims nothing
  world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [paper, ...digital] });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    expect(html).toContain('متوفر أيضًا كتابًا إلكترونيًا');
    const book = jsonLd(html).find((d) => d['@type'] === 'Book' || (Array.isArray(d['@type']) && d['@type'].includes('Book'))) as { workExample?: { bookFormat: string }[] };
    expect(book.workExample?.[0].bookFormat).toBe('https://schema.org/EBook');
  } finally {
    world.restore();
  }
  world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [paper] });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    expect(html).not.toContain('كتابًا إلكترونيًا');
    expect(html).not.toContain('workExample');
  } finally {
    world.restore();
  }

  // llms.txt lists the e-books in a section of their own and marks them in the full list
  world = mockWorld({ products_public_catalog: catalog, catalog_nodes: [], product_variants_public: digital });
  try {
    const text = await (await llmsHandler(request('/api/llms', 'darolfath.com'))).text();
    expect(text).toContain('## الكتب الإلكترونية');
    expect(text).toContain('https://darolfath.com/store/books?ebook=1');
    expect(text).toContain(`${BOOK.title}](https://darolfath.com/store/book/${ID}): ${BOOK.author} — ${BOOK.category_name.trim()} (متوفر إلكترونيًا)`);
    expect(text).not.toContain('كتاب ورقي فقط](https://darolfath.com/store/book/' + OTHER_ID + '): ' + BOOK.author + ' — ' + BOOK.category_name.trim() + ' (متوفر');
  } finally {
    world.restore();
  }

  // sitemap: the e-books page only when there is one
  for (const [variants, listed] of [[digital, true], [[], false]] as const) {
    world = mockWorld({ products_public_catalog: [{ product_id: ID, created_at: '2026-10-03T10:00:00Z' }], categories: [], product_variants_public: [...variants] });
    try {
      const xml = await (await sitemapHandler(request('/sitemap.xml', 'darolfath.com'))).text();
      expect(xml.includes('<loc>https://darolfath.com/store/books?ebook=1</loc>')).toBe(listed);
    } finally {
      world.restore();
    }
  }
});

test('المواضيع: صفحة السلسلة أو التصنيف فيها كتبها كلها (وكتب اللي تحتها)، ووصفها، والصفحات اللي تحتها؛ وllms.txt بيجمّع الكتب تحت كل موضوع', async () => {
  const SERIES = '0b617ab5-2d5a-4915-82bb-0f911a2ca678';
  const CHILD = '3c3c3c3c-2222-4333-8444-555555555555';
  const SECTION = '4d4d4d4d-2222-4333-8444-555555555555';
  const nodes = [
    { id: SERIES, parent_id: null, type: 'series', slug: null, name_ar: 'سلسلة قصص الأنبياء', description_ar: 'قصص الأنبياء للأطفال بأسلوب تربوي مبسط.', seo_title: null, seo_description: null },
    { id: CHILD, parent_id: SERIES, type: 'category', slug: 'قصص-الأنبياء', name_ar: 'قصص الأنبياء', description_ar: null, seo_title: null, seo_description: null },
    { id: SECTION, parent_id: null, type: 'section', slug: 'قسم', name_ar: 'القصص والموسوعات', description_ar: null, seo_title: null, seo_description: null },
  ];
  const productNodes = [{ product_id: ID, node_id: CHILD }, { product_id: OTHER_ID, node_id: SERIES }, { product_id: ID, node_id: SECTION }];
  const catalog = [BOOK, { ...BOOK, product_id: OTHER_ID, title: 'كتاب ثاني', author: null }];

  let world = mockWorld({ catalog_nodes: nodes, product_nodes: productNodes, products_public_catalog: catalog });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=books&series=${SERIES}`))).text();
    // the books under the series and under its sub-pages are asked for together
    expect(world.queries.join(' ')).toContain(`product_nodes?select=product_id&node_id=in.(${SERIES},${CHILD})`);
    expect(world.queries.join(' ')).toContain(`product_id=in.(${ID},${OTHER_ID})`);
    expect(html).toContain(`<a href="https://darolfath.com/store/book/${ID}">${BOOK.title}</a>`);
    // the page's own words come first, then the pages under it
    expect(html).toContain('<p>قصص الأنبياء للأطفال بأسلوب تربوي مبسط.</p>');
    expect(meta(html, 'name', 'description')).toBe('قصص الأنبياء للأطفال بأسلوب تربوي مبسط.');
    expect(html).toContain(`<a href="https://darolfath.com/store/books?category=${encodeURIComponent('قصص-الأنبياء')}">قصص الأنبياء</a>`);
    expect(jsonLd(html).some((d) => d['@type'] === 'ItemList')).toBe(true);
    // a search on it stays a plain app page
    const searched = await (await pageHandler(request(`/api/page?kind=books&series=${SERIES}&q=x`))).text();
    expect(searched).toContain('<div id="root"></div>');
  } finally {
    world.restore();
  }

  // no description written: the description names the books instead of a generic sentence
  world = mockWorld({ catalog_nodes: [{ ...nodes[0], description_ar: null }, nodes[1]], product_nodes: productNodes, products_public_catalog: catalog });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=books&series=${SERIES}`))).text();
    expect(meta(html, 'name', 'description')).toContain(BOOK.title.slice(0, 12));
    expect(meta(html, 'name', 'description')).toContain('كتب «سلسلة قصص الأنبياء»');
  } finally {
    world.restore();
  }

  // the tree can't be read: the page goes without a list, as before
  world = mockWorld({ catalog_nodes: [nodes[0]], product_nodes: 'fail', products_public_catalog: catalog });
  try {
    const response = await pageHandler(request(`/api/page?kind=books&series=${SERIES}`));
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain('<ul>');
  } finally {
    world.restore();
  }

  // llms.txt: the books under each topic, a section only points to its pages
  world = mockWorld({ catalog_nodes: nodes, product_nodes: productNodes, products_public_catalog: catalog, product_variants_public: [] });
  try {
    const text = await (await llmsHandler(request('/api/llms', 'darolfath.com'))).text();
    const group = text.split('\n');
    const at = group.findIndex((l) => l.startsWith('- [سلسلة قصص الأنبياء]'));
    expect(group[at]).toContain(': قصص الأنبياء للأطفال بأسلوب تربوي مبسط.');
    expect(group[at + 1]).toContain(`  - [${BOOK.title}](https://darolfath.com/store/book/${ID}): ${BOOK.author}`);
    const sectionAt = group.findIndex((l) => l.startsWith('- [القصص والموسوعات]'));
    expect(group[sectionAt + 1].startsWith('  - ')).toBe(false);
    expect(text).toContain('كتب لتعلم التجويد');
  } finally {
    world.restore();
  }
});

test('GEO: robots.txt يسمح صراحة لزواحف الـAI والبحث ويقفل السلة والدفع والحساب', async () => {
  const open = await robotsHandler(request('/robots.txt', 'darolfath.com')).text();
  for (const bot of ['OAI-SearchBot', 'GPTBot', 'ChatGPT-User', 'PerplexityBot', 'Google-Extended', 'ClaudeBot', 'Bingbot']) expect(open).toContain(`User-agent: ${bot}\nAllow: /`);
  for (const path of ['/store/cart', '/store/checkout', '/store/account', '/store/payment']) expect(open).toContain(`Disallow: ${path}`);
  expect(open.trim().endsWith('Sitemap: https://darolfath.com/sitemap.xml')).toBe(true);
});

test('كتاب: بيانات التاجر كاملة (category صالح + سياسة الإرجاع + الشحن) وكلها من الـoffer الورقي بس', async () => {
  const world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [{ product_id: ID, is_available: true, available_stock: 5, is_digital: false, country_code: 'EG', currency: 'EGP', price: 35, new_price: 35 }] });
  try {
    const product = jsonLd(await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text())[0] as any;
    // Google's own taxonomy value, not the store's category name (that was reported as "invalid value in category").
    expect(product.category).toBe('Media > Books');
    expect(product.offers.hasMerchantReturnPolicy).toEqual({
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'EG',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 14,
      merchantReturnLink: 'https://darolfath.com/store/policies',
    });
    expect(product.offers.shippingDetails).toEqual({
      '@type': 'OfferShippingDetails',
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'EG' },
      shippingRate: { '@type': 'MonetaryAmount', value: 130, currency: 'EGP' },
    });
  } finally {
    world.restore();
  }
});

test('كتاب: مخزون خالص بيتقال في البيانات المنظمة، ومفيش ادعاء لو مش معروف', async () => {
  let world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [{ product_id: ID, is_available: false, available_stock: 0, is_digital: false, country_code: 'EG', currency: 'EGP', price: 35, new_price: 35 }] });
  try {
    const out = jsonLd(await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text())[0] as any;
    expect(out.offers.availability).toBe('https://schema.org/OutOfStock');
  } finally {
    world.restore();
  }
  world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: 'fail' });
  try {
    const out = jsonLd(await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text())[0] as any;
    expect(out['@type']).toBe('Book');
    expect(out.offers).toBeUndefined();
  } finally {
    world.restore();
  }
});

test('بيانات البيع لا تخلط سعر الكتاب الإلكتروني بالورقي ولا تعلن سعرًا رقميًا كشراء مباشر', async () => {
  const variants = [
    { product_id: ID, is_available: true, is_digital: true, country_code: 'EG', currency: 'EGP', price: 9, new_price: 9 },
    { product_id: ID, is_available: false, available_stock: 0, is_digital: false, country_code: 'EG', currency: 'EGP', price: 50, new_price: 50 },
    { product_id: ID, is_available: true, available_stock: 4, is_digital: false, country_code: 'EG', currency: 'EGP', price: 80, new_price: 75 },
    { product_id: ID, is_available: true, available_stock: 3, is_digital: false, country_code: 'SA', currency: 'SAR', price: 12, new_price: 12 },
  ];
  const world = mockWorld({ products_public_catalog: [{ ...BOOK, min_price: 9, max_price: 80 }], product_variants_public: variants });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    const product = jsonLd(html)[0] as any;
    expect(product.offers).toMatchObject({ '@type': 'Offer', price: 75, priceCurrency: 'EGP', availability: 'https://schema.org/InStock' });
    expect(html).toContain('سعر النسخة الورقية: 75 EGP — متاح');
    expect(html).toContain('متوفر أيضًا كتابًا إلكترونيًا');
    expect(html).not.toContain('lowPrice');
    expect(physicalOfferFromVariants(variants, 'SA')).toMatchObject({ price: 12, currency: 'SAR' });
    expect(physicalOfferFromVariants([{ ...variants[2], available_stock: 0 }], 'EG')?.inStock).toBe(false);
  } finally {
    world.restore();
  }

  const digitalOnly = mockWorld({ products_public_catalog: [{ ...BOOK, min_price: 9, max_price: 9 }], product_variants_public: [variants[0]] });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    const book = jsonLd(html)[0] as any;
    expect(book['@type']).toBe('Book');
    expect(book.offers).toBeUndefined();
    expect(html).not.toContain('سعر النسخة الورقية:');
    expect(html).not.toContain('شحن النسخة الورقية');
  } finally {
    digitalOnly.restore();
  }
});

test('أمان: عنوان فيه علامات HTML وسكريبت ما يقدرش يطلع من الـ head', async () => {
  const evil = { ...BOOK, title: 'x"><script>alert(1)</script> & <b>y</b>', description: '</script><img src=x onerror=alert(2)>' };
  const world = mockWorld({ products_public_catalog: [evil], product_variants_public: [] });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x onerror');
    expect(html).not.toContain('<h1>x"><script>');
    expect(html).toContain('<h1>x&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;y&lt;/b&gt;</h1>');
    expect(html).toContain('x&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;y&lt;/b&gt;');
    // Still parseable JSON, and nothing in it can close its own tag.
    const ld = jsonLd(html);
    expect(ld).toHaveLength(2);
    expect(JSON.stringify(ld)).toContain('<script>alert(1)</script>');
    expect(html.split('<script data-seo="1" type="application/ld+json">').slice(1).every((part) => !part.split('</script>')[0].includes('<'))).toBe(true);
  } finally {
    world.restore();
  }
});

test('كتاب مش موجود: 404 وnoindex، وid غلط كمان، وقاعدة البيانات واقفة بيرجّع الصفحة العادية', async () => {
  let world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [] });
  try {
    for (const id of [OTHER_ID, 'not-a-uuid', "1' or '1'='1"]) {
      const response = await pageHandler(request(`/api/page?kind=book&id=${encodeURIComponent(id)}`));
      expect(response.status, id).toBe(404);
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
      const body = await response.text();
      expect(meta(body, 'name', 'robots')).toContain('noindex');
      expect(body).not.toContain('application/ld+json');
    }
  } finally {
    world.restore();
  }

  world = mockWorld({ products_public_catalog: 'fail', product_variants_public: 'fail' });
  try {
    const response = await pageHandler(request(`/api/page?kind=book&id=${ID}`));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(INDEX_HTML); // exactly the app's own page: nothing is held up by the database
  } finally {
    world.restore();
  }
});

test('تصنيف وسلسلة والبحث: عنوان التصنيف، ورابطه الأساسي، والبحث noindex', async () => {
  const world = mockWorld({ categories: [{ name: 'سلسلة النحو بين يديك', slug: 'سلسلة-النحو-بين-يديك' }] });
  try {
    const slug = 'سلسلة-النحو-بين-يديك';
    let html = await (await pageHandler(request(`/api/page?kind=books&category=${encodeURIComponent(slug)}`))).text();
    expect(html).toContain('<title>سلسلة النحو بين يديك — دار الفتح للنشر والتوزيع</title>');
    expect(meta(html, 'property', 'og:url')).toBe(`https://darolfath.com/store/books?category=${encodeURIComponent(slug)}`);
    expect(meta(html, 'name', 'robots')).toContain('index');

    html = await (await pageHandler(request(`/api/page?kind=books&category=${encodeURIComponent(slug)}&sort=price-asc`))).text();
    expect(meta(html, 'name', 'robots')).toContain('noindex');
    html = await (await pageHandler(request('/api/page?kind=books&q=%D9%86%D8%AD%D9%88'))).text();
    expect(meta(html, 'name', 'robots')).toContain('noindex');
    expect(html).toContain('<div id="root"></div>');
    // Any other filter makes it a view that doesn't belong in search results either.
    for (const filter of ['author=x', 'min=10', 'max=90', 'available=1', 'sale=1']) {
      html = await (await pageHandler(request(`/api/page?kind=books&${filter}`))).text();
      expect(meta(html, 'name', 'robots'), filter).toContain('noindex');
    }
    expect(html).toContain('<title>كل الكتب — دار الفتح للنشر والتوزيع</title>');

    // A value that isn't a plain slug never reaches the database query.
    world.queries.length = 0;
    await pageHandler(request(`/api/page?kind=books&category=${encodeURIComponent('x&select=*')}`));
    expect(world.queries.filter((q) => q.startsWith('/rest/v1/categories'))).toHaveLength(0);
  } finally {
    world.restore();
  }
});

test('سلسلة وقسم وتصنيف من الشجرة: العنوان والوصف اللي كتبتهم اللوحة، والرابط الأساسي، وlinks view=all مش بتتفهرس', async () => {
  const SERIES = '0b617ab5-2d5a-4915-82bb-0f911a2ca678';
  const world = mockWorld({
    catalog_nodes: [{ name_ar: 'سلسلة الفتح الرباني', seo_title: 'الفتح الرباني: كتب ومناهج', seo_description: 'وصف السلسلة من اللوحة' }],
  });
  try {
    let html = await (await pageHandler(request(`/api/page?kind=books&series=${SERIES}`))).text();
    expect(html).toContain('<title>الفتح الرباني: كتب ومناهج — دار الفتح للنشر والتوزيع</title>');
    expect(meta(html, 'name', 'description')).toContain('وصف السلسلة من اللوحة');
    expect(meta(html, 'property', 'og:url')).toBe(`https://darolfath.com/store/books?series=${SERIES}`);
    expect(meta(html, 'name', 'robots')).toContain('index');

    html = await (await pageHandler(request(`/api/page?kind=books&node=${SERIES}`))).text();
    expect(meta(html, 'property', 'og:url')).toBe(`https://darolfath.com/store/books?node=${SERIES}`);

    // the plain list of everything is a second view of the same page: not for search results
    html = await (await pageHandler(request(`/api/page?kind=books&series=${SERIES}&view=all`))).text();
    expect(meta(html, 'name', 'robots')).toContain('noindex');

    // a node id that isn't a plain value never reaches the database query
    world.queries.length = 0;
    await pageHandler(request(`/api/page?kind=books&node=${encodeURIComponent('x&select=*')}`));
    expect(world.queries.filter((q) => q.startsWith('/rest/v1/catalog_nodes'))).toHaveLength(0);
  } finally {
    world.restore();
  }
});

test('sitemap.xml من الشجرة: تصنيف وسلسلة وقسم فيهم كتب بس، والفاضي والمخفي مش موجودين', async () => {
  const world = mockWorld({
    products_public_catalog: [{ product_id: ID, created_at: '2026-10-03T10:00:00Z' }],
    categories: [{ slug: 'قديم-مش-هيظهر' }],
    catalog_nodes: [
      { id: 'ser', parent_id: null, type: 'series', slug: 'ser' },
      { id: 'cat', parent_id: 'ser', type: 'category', slug: 'كتب-المعلم' },
      { id: 'cat-empty', parent_id: 'ser', type: 'category', slug: 'فاضي' },
      { id: 'sec', parent_id: null, type: 'section', slug: null },
      { id: 'under-sec', parent_id: 'sec', type: 'series', slug: 'under' },
      { id: 'sec-empty', parent_id: null, type: 'section', slug: null },
    ],
    product_nodes: [
      { product_id: ID, node_id: 'cat' },
      { product_id: ID, node_id: 'under-sec' },
    ],
  });
  try {
    const xml = await (await sitemapHandler(request('/sitemap.xml', 'darolfath.com'))).text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const at = (p: string) => `https://darolfath.com${p}`;
    expect(locs).toContain(at(`/store/books?category=${encodeURIComponent('كتب-المعلم')}`));
    expect(locs).toContain(at('/store/books?series=ser'));          // holds the book through its category
    expect(locs).toContain(at('/store/books?node=sec'));            // a section: through the series inside it
    expect(locs).toContain(at('/store/books?series=under-sec'));
    expect(locs).not.toContain(at(`/store/books?category=${encodeURIComponent('فاضي')}`));
    expect(locs).not.toContain(at('/store/books?node=sec-empty'));
    // the tree answered: the older categories table is not consulted for the list
    expect(locs).not.toContain(at(`/store/books?category=${encodeURIComponent('قديم-مش-هيظهر')}`));
  } finally {
    world.restore();
  }
});

test('الصفحات الأساسية: لكل صفحة عنوان ووصف ورابط', async () => {
  const world = mockWorld({});
  try {
    for (const [kind, title, canonicalPath] of [['contact', 'تواصل معنا', '/store/contact'], ['policies', 'سياسة المتجر', '/store/policies'], ['categories', 'التصنيفات', '/store/categories'], ['departments', 'أقسام المتجر', '/store/departments']] as const) {
      const html = await (await pageHandler(request(`/api/page?kind=${kind}`))).text();
      expect(html, kind).toContain(`<title>${title} — دار الفتح للنشر والتوزيع</title>`);
      expect(meta(html, 'property', 'og:url'), kind).toBe(`https://darolfath.com${canonicalPath}`);
      expect(meta(html, 'name', 'description')!.length, kind).toBeGreaterThan(40);
    }
  } finally {
    world.restore();
  }
});

test('الصفحة المجمعة (/): عنوانها ووصفها وصورتها من لوحة التحكم، وبدون إعدادات الافتراضي، ومقفولة = noindex', async () => {
  // as set in the dashboard
  let world = mockWorld({
    links_page_settings: [{ is_enabled: true, seo_title: 'روابط دار الفتح الرسمية', seo_description: 'كل حساباتنا ومتجرنا وتطبيقنا في مكان واحد', share_image_url: `${SUPABASE}/storage/v1/object/public/site-assets/links-page/share.webp` }],
  });
  try {
    const response = await pageHandler(request('/api/page?kind=links'));
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<title>روابط دار الفتح الرسمية</title>');
    expect(meta(html, 'name', 'description')).toBe('كل حساباتنا ومتجرنا وتطبيقنا في مكان واحد');
    expect(meta(html, 'property', 'og:url')).toBe('https://darolfath.com/');
    expect(html).toContain('<link data-seo="1" rel="canonical" href="https://darolfath.com/" />');
    // the share picture is asked of storage at a small size, like a cover
    expect(meta(html, 'property', 'og:image')).toContain('/storage/v1/render/image/public/site-assets/links-page/share.webp');
    expect(meta(html, 'name', 'robots')).toContain('index');
    expect(response.headers.get('x-robots-tag')).toBeNull();
    expect(world.queries.join(' ')).toContain('links_page_settings');
    expect(html).toContain('<div id="root"><main lang="ar" dir="rtl"');
    expect(html).toContain('كل حساباتنا ومتجرنا وتطبيقنا في مكان واحد');
    expect(html).toContain('href="https://darolfath.com/store/books?ebook=1"');
  } finally {
    world.restore();
  }

  // nothing set, or the database does not answer: the page's own words and the house logo
  for (const rows of [
    { links_page_settings: [{ is_enabled: true, seo_title: '', seo_description: '  ', share_image_url: null }] },
    { links_page_settings: 'fail' as const },
    {},
  ]) {
    world = mockWorld(rows);
    try {
      const html = await (await pageHandler(request('/api/page?kind=links'))).text();
      expect(html).toContain('<title>روابط دار الفتح — دار الفتح للنشر والتوزيع</title>');
      expect(meta(html, 'name', 'description')).toContain('كل روابط دار الفتح');
      expect(meta(html, 'property', 'og:image')).toContain('/branding/dar-alfath-logo-2026.jpg');
      expect(meta(html, 'name', 'robots')).toContain('index');
    } finally {
      world.restore();
    }
  }

  // switched off in the dashboard: kept out of search results
  world = mockWorld({ links_page_settings: [{ is_enabled: false }] });
  try {
    const response = await pageHandler(request('/api/page?kind=links'));
    expect(meta(await response.text(), 'name', 'robots')).toContain('noindex');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  } finally {
    world.restore();
  }

  // a title with markup in it cannot get out of the head
  world = mockWorld({ links_page_settings: [{ is_enabled: true, seo_title: 'x"><script>alert(1)</script>', seo_description: '</title><img src=x onerror=alert(2)>' }] });
  try {
    const html = await (await pageHandler(request('/api/page?kind=links'))).text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x onerror');
    expect(html).toContain('&lt;/title&gt;&lt;img src=x onerror=alert(2)&gt;');
  } finally {
    world.restore();
  }
});

test('الرابط القديم المؤكد للكتاب يسبق تحويل كل المنتجات إلى الفهرس', () => {
  const config = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../vercel.json'), 'utf8'));
  const old = 'https://darolfath.com/ar/product/all/%E2%81%A8%E2%80%AB%D8%B3%D9%84%D8%B3%D9%84%D8%A9-%D8%A7%D9%84%D9%86%D8%AD%D9%88-%D8%A8%D9%8A%D9%86-%D9%8A%D8%AF%D9%8A%D9%83-%E2%80%AB10-%D9%83%D8%AA%D8%A8%E2%81%A9';
  const exact = config.redirects.findIndex((entry: { source: string }) => entry.source === new URL(old).pathname);
  const generic = config.redirects.findIndex((entry: { source: string }) => entry.source === '/ar/product/all/:slug*');
  expect(exact).toBeGreaterThanOrEqual(0);
  expect(exact).toBeLessThan(generic);
  expect(config.redirects[exact]).toMatchObject({ destination: '/store/book/afc284fe-3cfd-4156-905f-ae6e54bb0b0a', permanent: true });
});

test('الروابط القديمة للكتب: كل كتاب له تحويل دائم لصفحته بالأسلوب الثلاثي (/ar و/en وبدون لغة)، قبل التحويل العام، بدون تكرار', () => {
  const config = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../vercel.json'), 'utf8'));
  const redirects: { source: string; destination: string; permanent: boolean }[] = config.redirects;
  const bookRules = redirects.filter((r) => /^\/store\/book\/[0-9a-f-]{36}$/.test(r.destination) && /\/product\/all\//.test(r.source));
  expect(bookRules.length).toBeGreaterThan(250);
  expect(new Set(redirects.map((r) => r.source)).size).toBe(redirects.length);
  const firstGeneric = Math.min(...['/product/all/:slug*', '/ar/product/all/:slug*', '/en/product/all/:slug*'].map((s) => redirects.findIndex((r) => r.source === s)));
  for (const rule of bookRules) {
    expect(rule.permanent).toBe(true);
    expect(redirects.indexOf(rule)).toBeLessThan(firstGeneric);
  }
  // Every book appears under the three prefixes, always to the same page.
  const bySlug = new Map<string, Set<string>>();
  for (const rule of bookRules) {
    const slug = rule.source.replace(/^(\/ar|\/en)?\/product\/all\//, '');
    bySlug.set(slug, (bySlug.get(slug) ?? new Set()).add(`${rule.source.startsWith('/ar') ? 'ar' : rule.source.startsWith('/en') ? 'en' : ''}>${rule.destination}`));
  }
  for (const [, forms] of bySlug) {
    expect(forms.size).toBe(3);
    expect(new Set([...forms].map((f) => f.split('>')[1])).size).toBe(1);
  }
});

test('الروابط القديمة بشكل /<تصنيف>/<كتاب>: كل كتاب له تحويل دائم لصفحته مهما كان التصنيف، والمجهول يذهب للفهرس لا للرئيسية', () => {
  const config = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../vercel.json'), 'utf8'));
  const redirects: { source: string; destination: string; permanent: boolean }[] = config.redirects;
  const allRules = redirects.filter((r) => /^\/store\/book\/[0-9a-f-]{36}$/.test(r.destination) && /^\/product\/all\//.test(r.source));
  const catRules = redirects.filter((r) => /^(\/ar|\/en)?\/product\/:cat\/%/.test(r.source));
  expect(allRules.length).toBeGreaterThan(80);
  expect(catRules.length).toBe(allRules.length * 3);
  const catchAll = redirects.findIndex((r) => r.source === '/ar/:path*');
  const fallbacks = ['/ar/product/:cat/:slug', '/en/product/:cat/:slug', '/product/:cat/:slug', '/ar/product/:cat', '/en/product/:cat', '/product/:cat'].map((s) => redirects.findIndex((r) => r.source === s));
  for (const i of fallbacks) {
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(catchAll);
    expect(redirects[i]).toMatchObject({ destination: '/store/books', permanent: true });
  }
  // The specific book rules must win over the generic fallbacks.
  for (const rule of catRules) {
    expect(rule.permanent).toBe(true);
    expect(redirects.indexOf(rule)).toBeLessThan(Math.min(...fallbacks));
  }
  // Same slug, same book as the /product/all/ form, under all three prefixes.
  const dest = new Map(allRules.map((r) => [r.source.replace('/product/all/', ''), r.destination]));
  for (const rule of catRules) {
    const slug = rule.source.replace(/^(\/ar|\/en)?\/product\/:cat\//, '');
    expect(dest.get(slug)).toBe(rule.destination);
  }
});

test('عنوان الكتاب: كلمة «كتاب» وقت الحاجة فقط، التصنيف لو بيضيف معلومة، وطوله لا يزيد على 68 حرف', () => {
  const full = ' — دار الفتح للنشر والتوزيع';
  expect(bookTitleFor({ title: 'الهدية الجزء الثاني', categoryName: 'الكتب التربوية' })).toBe(`كتاب الهدية الجزء الثاني (الكتب التربوية)${full}`);
  // Already says what it is: nothing added in front.
  expect(bookTitleFor({ title: 'سلسلة لون مع البيئة ( 6 كتب )', categoryName: null })).toBe(`سلسلة لون مع البيئة ( 6 كتب )${full}`);
  expect(bookTitleFor({ title: 'كروت تعليمية كبيرة', categoryName: 'المجموعات التعليمية' }).startsWith('كروت')).toBe(true);
  // A category that repeats the title's words, or a generic one, adds nothing.
  expect(bookTitleFor({ title: 'النحو بين يديك الجزء الأول', categoryName: 'النحو' })).toBe(`كتاب النحو بين يديك الجزء الأول${full}`);
  expect(bookTitleFor({ title: 'لون وتعلم - الصلاة', categoryName: 'إصدارات متنوعة' })).toBe(`كتاب لون وتعلم - الصلاة${full}`.replace('كتاب ', ''));
  // Stray double spaces in the database never reach the title.
  expect(bookTitleFor({ title: '  فتوحات الرحمن في التجويد  1 ', categoryName: null })).toBe(`كتاب فتوحات الرحمن في التجويد 1${full}`);
  // Long: the short brand, then no category, and never past 68.
  const long = bookTitleFor({ title: 'سلسلة السيرة النبوية تلوين للأطفال ( 10 كتب )', categoryName: 'قصص وحكايات' });
  expect(long.length).toBeLessThanOrEqual(68);
  expect(long.endsWith('— دار الفتح')).toBe(true);
  // So long that nothing fits next to it: the title alone.
  expect(bookTitleFor({ title: 'س'.repeat(80), categoryName: 'ص' })).toBe('س'.repeat(80));
});

test('وصف الكتاب: بدون علامات تنصيص ولا رموز ولا مدّ حروف، وكل كتاب بوصف مختلف، وبدون «…» لو الجملة بتخلص', () => {
  const shared = 'سلسلة النحو بين يديك مكونة من 10 كتب. تدرج منطقي في المحتوى ليتناسب مع مختلف الأعمار ومناسبة للكبار المبتدئين، وكل مستوى يبدأ من حيث انتهى الذي قبله بتدريبات كثيرة.';
  const a = bookDescriptionFor({ title: 'النحو بين يديك الجزء الأول', description: shared });
  const b = bookDescriptionFor({ title: 'النحو بين يديك الجزء الثاني', description: shared });
  expect(a).not.toBe(b);
  expect(a.startsWith('النحو بين يديك الجزء الأول:')).toBe(true);
  expect(a.length).toBeLessThanOrEqual(160);
  const messy = bookDescriptionFor({ title: 'كتاب', description: '"✨ الكتــاب الأول ✅ تدريبــات على الحروف بشكل جميل وممتع للأطفال في تدرج مناسب لمستوياتهم ويسر مع المعلمة يوم بيوم، ثم ينتقل بعدها إلى الكلمات القصيرة."' });
  expect(messy).not.toMatch(/["✨✅ـ]/);
  expect(messy).toContain('الكتاب الأول');
  // Short or missing text: built from what the store knows, and says how much it costs.
  const built = bookDescriptionFor({ title: 'لون وتعلم - الصلاة', description: 'لون وتعلم - الصلاة', author: 'مؤلف', categoryName: 'قصص وحكايات', physicalOffer: { price: 4.99, currency: 'EGP', inStock: true } });
  expect(built).toBe('لون وتعلم - الصلاة من قصص وحكايات، تأليف مؤلف. متوفر بسعر 4.99 جنيه. شحن لجميع المحافظات من دار الفتح للنشر والتوزيع.');
  expect(bookDescriptionFor({ title: 'كتاب تجريبي', description: null }).length).toBeGreaterThan(40);
  // A price is claimed only for a real Egyptian-pound print offer.
  expect(bookDescriptionFor({ title: 'س', description: null, physicalOffer: { price: 10, currency: 'USD', inStock: true } })).not.toContain('بسعر');
  const unavailable = bookDescriptionFor({ title: 'س', description: null, physicalOffer: { price: 10, currency: 'EGP', inStock: false } });
  expect(unavailable).toContain('غير متاحة حاليًا');
  expect(unavailable).not.toContain('متوفر بسعر');
  expect(unavailable).not.toContain('شحن لجميع المحافظات');
  const unconfirmed = bookDescriptionFor({ title: 'س', description: null, physicalOffer: { price: 10, currency: 'EGP', inStock: null } });
  expect(unconfirmed).toContain('سعر النسخة الورقية 10 جنيه');
  expect(unconfirmed).not.toContain('متوفر بسعر');
});

test('الصفحة الأولى للكتاب: جملة تعريف، وروابط لكتب أخرى من نفس التصنيف من غير الكتاب نفسه', () => {
  const html = bookInitialHtml(
    { id: 'a1', title: 'الهدية الجزء الأول', author: 'مؤلف', categoryName: 'الكتب التربوية', categorySlug: 'tarbawi', hasEbook: true, physicalOffer: { price: 17, currency: 'EGP', inStock: true }, related: [{ id: 'a1', title: 'نفسه' }, { id: 'b2', title: 'الهدية الجزء الثاني' }] },
    'https://darolfath.com',
  );
  expect(html).toContain('كتاب الهدية الجزء الأول من الكتب التربوية، تأليف مؤلف، من إصدارات دار الفتح للنشر والتوزيع.');
  expect(html).toContain('متوفر في نسخة ورقية ونسخة إلكترونية تُقرأ داخل تطبيق دار الفتح، مع شحن النسخة الورقية لجميع المحافظات.');
  expect(html).toContain('<a href="https://darolfath.com/store/book/b2">الهدية الجزء الثاني</a>');
  expect(html).not.toContain('store/book/a1"');
  expect(bookInitialHtml({ id: 'c3', title: 'ب', related: [] }, 'https://darolfath.com')).not.toContain('كتب أخرى');
});

test('الصفحة الأولى للكتاب: اللغة والصيغ وأسئلة الشراء، ومش بتدّعي حاجة مش حقيقية للكتاب ده', () => {
  const both = bookInitialHtml(
    { id: 'a1', title: 'الهدية الجزء الأول', hasEbook: true, physicalOffer: { price: 17, currency: 'EGP', inStock: true } },
    'https://darolfath.com',
  );
  expect(both).toContain('<p>اللغة: العربية</p>');
  expect(both).toContain('<p>الصيغ المتاحة: نسخة ورقية، نسخة إلكترونية</p>');
  expect(both).toContain('<h2>أسئلة شائعة عن شراء هذا الكتاب</h2>');
  expect(both).toContain('<dt>كيف أطلب الهدية الجزء الأول؟</dt>');
  expect(both).toContain('يُشحن إلى جميع محافظات مصر');
  expect(both).toContain('الدفع عند الاستلام للنسخ الورقية');
  expect(both).toContain('تُقرأ النسخة الإلكترونية داخل تطبيق دار الفتح');
  expect(both).toContain('خلال 14 يومًا من الاستلام');
  expect(both).toContain('href="https://darolfath.com/store/policies"');

  // An e-book only: no shipping, no cash on delivery, no returns of a print copy.
  const digital = bookInitialHtml({ id: 'd4', title: 'كتاب رقمي', hasEbook: true, physicalOffer: null }, 'https://darolfath.com');
  expect(digital).toContain('<p>الصيغ المتاحة: نسخة إلكترونية</p>');
  expect(digital).toContain('تُقرأ النسخة الإلكترونية داخل تطبيق دار الفتح');
  for (const claim of ['يُشحن إلى جميع محافظات', 'الدفع عند الاستلام', 'يمكن إرجاع']) expect(digital).not.toContain(claim);

  // Print only: no e-book answer.
  const print = bookInitialHtml({ id: 'p5', title: 'كتاب ورقي', hasEbook: false, physicalOffer: { price: 10, currency: 'EGP', inStock: true } }, 'https://darolfath.com');
  expect(print).toContain('<p>الصيغ المتاحة: نسخة ورقية</p>');
  expect(print).not.toContain('كيف أقرأ النسخة الإلكترونية');

  const soldOut = bookInitialHtml({ id: 's7', title: 'كتاب ورقي', physicalOffer: { price: 10, currency: 'EGP', inStock: false } }, 'https://darolfath.com');
  expect(soldOut).toContain('النسخة الورقية غير متاحة حاليًا');
  expect(soldOut).not.toContain('الصيغ المتاحة: نسخة ورقية');
  expect(soldOut).not.toContain('يُشحن إلى جميع محافظات مصر');
  expect(soldOut).not.toContain('الدفع عند الاستلام');

  // Nothing known about the formats: the formats line is left out rather than guessed.
  const unknown = bookInitialHtml({ id: 'u6', title: 'ب' }, 'https://darolfath.com');
  expect(unknown).not.toContain('الصيغ المتاحة');
  expect(unknown).toContain('راجع صفحة الكتاب لمعرفة النسخ والأسعار المتاحة');
  expect(unknown).not.toContain('غير متاحة حاليًا');
  const unknownStock = bookInitialHtml({ id: 'u8', title: 'ب', physicalOffer: { price: 10, currency: 'EGP', inStock: null } }, 'https://darolfath.com');
  expect(unknownStock).not.toContain('الصيغ المتاحة: نسخة ورقية');
  expect(unknownStock).not.toContain('متوفر في نسخة ورقية');
});

test('عنوان مش صفحة من الموقع: 404 وnoindex، وبيرجّع صفحة التطبيق عشان الزائر يشوف «الصفحة غير موجودة»', async () => {
  const world = mockWorld({});
  try {
    const response = await pageHandler(request('/api/page?kind=notfound'));
    expect(response.status).toBe(404);
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('cache-control')).not.toContain('s-maxage=300');
    const html = await response.text();
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain('<title>الصفحة غير موجودة — دار الفتح للنشر والتوزيع</title>');
    expect(meta(html, 'name', 'robots')).toContain('noindex');
    expect(html).toContain('id="root"'); // the app still loads and draws its own "not found" screen
    expect(html).not.toContain('application/ld+json'); // no organisation / website data for a page that does not exist
    expect(html).not.toContain('<main lang="ar"'); // no catalogue text written into it
  } finally {
    world.restore();
  }

  // The database being down changes nothing here: it is never asked.
  const down = mockWorld({ products_public_catalog: 'fail' });
  try {
    expect((await pageHandler(request('/api/page?kind=notfound'))).status).toBe(404);
    expect(down.queries).toEqual([]);
  } finally {
    down.restore();
  }
});

test('الدومين: نسخة Vercel والدومين الرسمي يشيران إلى العنوان الأساسي', async () => {
  let world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [] }, { VERCEL_PROJECT_PRODUCTION_URL: 'darolfath.com' });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    expect(meta(html, 'property', 'og:url')).toBe(`https://darolfath.com/store/book/${ID}`);
    expect(html).toContain(`href="https://darolfath.com/store/book/${ID}"`);
  } finally {
    world.restore();
  }
  world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [] }, { VERCEL_PROJECT_PRODUCTION_URL: 'darolfath.com', VITE_SITE_URL: 'https://www.darolfath.com/' });
  try {
    const html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`, 'www.darolfath.com'))).text();
    expect(meta(html, 'property', 'og:url')).toBe(`https://www.darolfath.com/store/book/${ID}`);
  } finally {
    world.restore();
  }
});

test('sitemap.xml: الصفحات الأساسية والتصنيفات وكل كتاب مرة واحدة', async () => {
  const world = mockWorld({
    products_public_catalog: [
      { product_id: ID, created_at: '2026-10-03T10:00:00Z' },
      { product_id: ID, created_at: '2026-10-03T10:00:00Z' }, // the same book in another country
      { product_id: OTHER_ID, created_at: null },
    ],
    categories: [{ slug: 'كتب-المعلم' }, { slug: null }],
  });
  try {
    const response = await sitemapHandler(request('/sitemap.xml', 'darolfath.com'));
    const xml = await response.text();
    expect(response.headers.get('content-type')).toContain('xml');
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toContain('https://darolfath.com/');
    expect(locs).toContain('https://darolfath.com/store');
    expect(locs).not.toContain('https://darolfath.com/links');
    expect(locs).toContain(`https://darolfath.com/store/books?category=${encodeURIComponent('كتب-المعلم')}`);
    expect(locs.filter((l) => l.endsWith(`/store/book/${ID}`))).toHaveLength(1);
    expect(locs).toContain(`https://darolfath.com/store/book/${OTHER_ID}`);
    expect(xml).toContain('<lastmod>2026-10-03</lastmod>');
    expect(xml).not.toContain('/cart');
    expect(xml.startsWith('<?xml')).toBe(true);
  } finally {
    world.restore();
  }
});

test('robots.txt: كل عناوين Vercel مقفولة لمنع التكرار، والدومين الرسمي مفتوح', async () => {
  const world = mockWorld({}, { VERCEL_PROJECT_PRODUCTION_URL: 'darolfath.com' });
  try {
    const temporary = await robotsHandler(request('/robots.txt', 'dar-alfath-client.vercel.app')).text();
    expect(temporary).toBe('User-agent: *\nDisallow: /\n');
    expect(await robotsHandler(request('/robots.txt', 'preview-123.vercel.app')).text()).toBe('User-agent: *\nDisallow: /\n');
    const open = await robotsHandler(request('/robots.txt', 'darolfath.com')).text();
    expect(open).toContain('Allow: /');
    expect(open).toContain('Sitemap: https://darolfath.com/sitemap.xml');
    expect(open).not.toContain('Disallow: /\n');
  } finally {
    world.restore();
  }
});

test('أدوات: اختصار الوصف، والصورة المصغّرة، وJSON آمن', () => {
  expect(shorten('كلمة '.repeat(100)).length).toBeLessThanOrEqual(156);
  expect(shorten('  قصير   وواضح  ')).toBe('قصير وواضح');
  expect(shorten(null)).toBe('');
  expect(previewImage(`${SUPABASE}/storage/v1/object/public/book-covers/a b.jpg?v=3`, 'https://x.com')).toBe(`${SUPABASE}/storage/v1/render/image/public/book-covers/a b.jpg?width=600&height=600&resize=contain&quality=75`);
  expect(previewImage('https://cdn.example.com/a.png', 'https://x.com')).toBe('https://cdn.example.com/a.png');
  expect(previewImage(null, 'https://x.com')).toBe('https://x.com/branding/dar-alfath-logo-2026.jpg');
  expect(jsonLdText({ a: '</script><!--' })).not.toMatch(/[<>]/);
});

test('الصفحة المبنية فيها tags الرئيسية أصلًا: الدالة بتستبدلها من غير تكرار', () => {
  // What the build produces for the home page, then what the function makes of it for a book.
  const built = injectSeo(INDEX_HTML, staticSeo('home', 'https://darolfath.com'), 'https://darolfath.com');
  expect(built.match(/data-seo="1"/g)!.length).toBeGreaterThan(10);
  const html = injectSeo(built, bookSeo({ id: ID, title: BOOK.title, author: BOOK.author, coverUrl: BOOK.cover_url, minPrice: 35, currency: 'EGP' }, 'https://darolfath.com'), 'https://darolfath.com');
  expect(html.match(/<title>/g)).toHaveLength(1);
  for (const tag of ['name="description"', 'name="robots"', 'rel="canonical"', 'property="og:title"', 'property="og:image"', 'property="og:url"', 'name="twitter:card"']) {
    expect(html.split(tag), tag).toHaveLength(2); // exactly one of each
  }
  expect(jsonLd(html).map((d) => d['@type'])).toEqual(['Book', 'BreadcrumbList']); // the home page's two are gone
  expect(meta(html, 'property', 'og:url')).toBe(`https://darolfath.com/store/book/${ID}`);
});

test('لو اللي رجع مش صفحة الموقع (صفحة دخول قدام نسخة محمية): بيتبعت زي ما هو من غير ما نكتب فيه، والكوكيز بتتمرر', async () => {
  const world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: [] });
  const seen: (string | null)[] = [];
  const inner = globalThis.fetch;
  const LOGIN = '<!doctype html><html><head><title>Log in to Vercel</title></head><body>login</body></html>';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === '/app.html') {
      const cookie = new Headers(init?.headers).get('cookie');
      seen.push(cookie);
      return new Response(cookie === '_vercel_jwt=abc' ? INDEX_HTML : LOGIN);
    }
    return inner(input, init);
  }) as typeof fetch;
  try {
    // Without the cookie the protected deployment answers with its login page: passed on as it is.
    let html = await (await pageHandler(request(`/api/page?kind=book&id=${ID}`))).text();
    expect(html).toBe(LOGIN);
    // With it, the app's page comes back and gets the book's tags.
    html = await (await pageHandler(new Request(`https://dar-alfath-client.vercel.app/api/page?kind=book&id=${ID}`, { headers: { cookie: '_vercel_jwt=abc' } }))).text();
    expect(html).toMatch(new RegExp(`<title>كتاب ${BOOK.title} — [^<]*</title>`));
    expect(seen).toEqual([null, '_vercel_jwt=abc']);
  } finally {
    world.restore();
  }
});

test('الدالة بتقرا صفحة التطبيق من app.html (الاسم اللي بيطلع بيه البناء على Vercel)، ومن index.html بس لو app.html مش موجود', async () => {
  // the production build's name
  let world = mockWorld({});
  try {
    const html = await (await pageHandler(request('/api/page?kind=links'))).text();
    expect(html).toContain('<title>روابط دار الفتح — دار الفتح للنشر والتوزيع</title>');
    expect(world.shellFetches).toEqual(['/app.html']);
  } finally {
    world.restore();
  }

  // an older deployment, or a build made elsewhere, still has index.html
  world = mockWorld({}, {}, { app: false });
  try {
    const html = await (await pageHandler(request('/api/page?kind=home'))).text();
    expect(html).toContain('property="og:image"');
    expect(world.shellFetches).toEqual(['/app.html', '/index.html']);
  } finally {
    world.restore();
  }

  // neither there: the function lets the app answer by itself (the plain file), never an error page of its own
  world = mockWorld({}, {}, { app: false, legacy: false });
  try {
    const response = await pageHandler(request('/api/page?kind=links'));
    expect(response.status).toBe(404);
    expect(world.shellFetches).toEqual(['/app.html', '/index.html', '/app.html', '/index.html']);
  } finally {
    world.restore();
  }
});

// ── PR #3 review follow-ups: cache of a page built without the copies, brand/category only on a Product, sold-out print + e-book ──

const PRINT_EG = { product_id: ID, is_available: true, available_stock: 7, is_digital: false, country_code: 'EG', currency: 'EGP', price: 35, new_price: 35 };
const EBOOK_EG = { product_id: ID, is_available: true, available_stock: null, is_digital: true, country_code: 'EG', currency: 'EGP', price: 20, new_price: 20 };

async function bookPage(variants: Rows[string]) {
  const world = mockWorld({ products_public_catalog: [BOOK], product_variants_public: variants });
  try {
    const res = await pageHandler(request(`/api/page?kind=book&id=${ID}`));
    return { status: res.status, cache: res.headers.get('cache-control') ?? '', html: await res.text() };
  } finally {
    world.restore();
  }
}

test('كتاب: لو نسخ الكتاب ما اتقرتش (عطل مؤقت) الصفحة بتتخزن ثواني بس، مش ساعة', async () => {
  const failed = await bookPage('fail');
  expect(failed.status).toBe(200);
  expect(failed.cache).toBe('public, s-maxage=30');
  expect(failed.cache).not.toContain('stale-while-revalidate');
  expect((jsonLd(failed.html)[0] as any).offers).toBeUndefined();

  // answered normally = the long cache, whatever the answer says: in stock, sold out, digital only, or a book with no copies at all
  for (const [label, rows] of [['متوفر', [PRINT_EG]], ['نافد', [{ ...PRINT_EG, is_available: false, available_stock: 0 }]], ['رقمي فقط', [EBOOK_EG]], ['بلا نسخ', []]] as const) {
    const page = await bookPage([...rows]);
    expect(page.cache, label).toBe('public, s-maxage=300, stale-while-revalidate=3600');
  }
});

test('كتاب: brand وcategory (من Product) مش بيطلعوا إلا مع العرض اللي بيخلّيه Product', async () => {
  const withOffer = (jsonLd((await bookPage([PRINT_EG])).html)[0]) as any;
  expect(withOffer['@type']).toEqual(['Product', 'Book']);
  expect(withOffer.brand).toEqual({ '@type': 'Brand', name: 'دار الفتح للنشر والتوزيع' });
  expect(withOffer.category).toBe('Media > Books');

  const soldOut = (jsonLd((await bookPage([{ ...PRINT_EG, is_available: false, available_stock: 0 }])).html)[0]) as any;
  expect(soldOut['@type']).toEqual(['Product', 'Book']); // a sold-out print copy is still a Product with an offer
  expect(soldOut.brand).toBeDefined();

  for (const rows of [[EBOOK_EG], [], 'fail'] as const) {
    const plain = (jsonLd((await bookPage(rows as Rows[string])).html)[0]) as any;
    expect(plain['@type']).toBe('Book');
    expect(Object.keys(plain)).not.toContain('brand');
    expect(Object.keys(plain)).not.toContain('category');
    expect(Object.keys(plain)).not.toContain('offers');
    expect(plain.publisher).toBeDefined(); // what a Book does have stays
  }
});

test('كتاب: الورقي نافد والإلكتروني متاح: عرض OutOfStock، الإلكتروني متاح، ومفيش شحن ولا دفع عند الاستلام', async () => {
  const page = await bookPage([{ ...PRINT_EG, is_available: false, available_stock: 0 }, EBOOK_EG]);
  const ld = jsonLd(page.html)[0] as any;
  expect(ld['@type']).toEqual(['Product', 'Book']);
  expect(ld.offers).toMatchObject({ price: 35, priceCurrency: 'EGP', availability: 'https://schema.org/OutOfStock' });
  expect(ld.workExample?.[0].bookFormat).toBe('https://schema.org/EBook');
  expect(page.html).toContain('النسخة الورقية غير متاحة حاليًا');
  expect(page.html).toContain('متوفر في نسخة إلكترونية');
  expect(page.html).not.toContain('متوفر بسعر');
  expect(page.html).not.toContain('الصيغ المتاحة: نسخة ورقية');
  expect(page.html).not.toContain('يُشحن إلى جميع محافظات مصر');
  expect(page.html).not.toContain('الدفع عند الاستلام');
  expect(page.html).toContain('كيف أقرأ النسخة الإلكترونية');
});


// Search Console: «إنّ قيمة ISBN13 للكتاب "isbn" غير صالحة» for a catalog entry with 12 digits. Only a real ISBN-13 (right length, right check digit) goes into the markup.
test('ISBN: الصحيح بيطلع أرقام بس، والغلط (12 رقم، رقم تحقق غلط، حروف، فاضي) مبيطلعش في البيانات المنظمة', () => {
  expect(validIsbn13('978-977-6824-20-1')).toBe('9789776824201'); // hyphens are removed
  expect(validIsbn13(' 9781234567897 ')).toBe('9781234567897');
  expect(validIsbn13('978-977-8661-0-0')).toBeNull(); // the real catalog entry with only 12 digits
  expect(validIsbn13('978-977-6824-20-2')).toBeNull(); // wrong check digit
  expect(validIsbn13('978977682420')).toBeNull(); // 12 digits
  expect(validIsbn13('97897768242011')).toBeNull(); // 14 digits
  expect(validIsbn13('978-977-6824-2X-1')).toBeNull(); // not digits
  expect(validIsbn13('')).toBeNull();
  expect(validIsbn13(null)).toBeNull();
  expect(validIsbn13(undefined)).toBeNull();
});

test('ISBN: كتاب رقمه غلط يطلع من غير isbn، وباقي بياناته (العرض والتوفر) زي ما هي', () => {
  const base = { id: ID, title: 'كتاب', physicalOffer: { price: 17, currency: 'EGP', inStock: true } };
  const bad = (bookSeo({ ...base, isbn: '978-977-8661-0-0' }, 'https://darolfath.com').jsonLd as Record<string, any>[])[0];
  expect('isbn' in bad).toBe(false);
  expect(bad.offers).toMatchObject({ '@type': 'Offer', price: 17, availability: 'https://schema.org/InStock' });
  const good = (bookSeo({ ...base, isbn: '978-977-6824-20-1' }, 'https://darolfath.com').jsonLd as Record<string, any>[])[0];
  expect(good.isbn).toBe('9789776824201');
});
