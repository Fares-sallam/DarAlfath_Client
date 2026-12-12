/**
 * What search engines and link previews (WhatsApp, Facebook, X…) learn about a page.
 *
 * The store is a single-page app, so a crawler that doesn't run JavaScript — which is what
 * the link previews do — only sees the HTML it is sent. The edge functions in /api send each
 * book (and the other main pages) with its own title, description, image and structured data
 * already in the <head>, and the app keeps them up to date as the visitor moves around. Both
 * sides build the tags from the helpers here, so they always agree.
 *
 * Most helpers receive the origin so local tools still work; production pins
 * it to PRIMARY_SITE_ORIGIN to prevent duplicate canonical pages.
 */

export const SITE_NAME = 'دار الفتح للنشر والتوزيع';
export const PRIMARY_SITE_ORIGIN = 'https://darolfath.com';
export const DEFAULT_DESCRIPTION =
  'المتجر الرسمي لدار الفتح للنشر والتوزيع: كتب تعليمية وإسلامية للأطفال والمعلمين، نسخ ورقية ورقمية، وشحن لجميع المحافظات.';
export const LOGO_PATH = '/branding/dar-alfath-logo-2026.jpg';
export const IOS_APP_URL = 'https://apps.apple.com/app/dar-al-fath/id6822302210';

export interface Seo {
  /** The whole document title. */
  title: string;
  description: string;
  /** Where the page canonically lives: a path with its query, e.g. "/books?category=nahw". */
  path: string;
  /** Preview image: absolute, or a path on the site. */
  image?: string;
  type?: 'website' | 'book';
  /** Keep the page out of search results (private pages, searches, unknown books). */
  noindex?: boolean;
  /** The preview image is a real wide picture (not a logo or a portrait cover): share it large. */
  largeImage?: boolean;
  jsonLd?: object[];
}

/** "page — site", or just the site name for the home page. */
export const titleFor = (page?: string) => (page ? `${page} — ${SITE_NAME}` : `${SITE_NAME} — المتجر الرسمي لكتب دار الفتح`);

export function absoluteUrl(origin: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${origin.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * A small version of a cover for previews. Covers are uploaded at up to 2048px and run past
 * a megabyte, and WhatsApp drops a preview image that large; the storage service can resize
 * on the way out, which brings a cover to a few dozen KB. Anything else is passed through.
 */
export function previewImage(url: string | null | undefined, origin: string): string {
  if (!url) return absoluteUrl(origin, LOGO_PATH);
  const match = /^(https?:\/\/[^/]+)\/storage\/v1\/object\/public\/([^?#]+)/.exec(url);
  if (!match) return absoluteUrl(origin, url);
  return `${match[1]}/storage/v1/render/image/public/${match[2]}?width=600&height=600&resize=contain&quality=75`;
}

/** One line of plain text, cut at a word boundary. */
export function shorten(text: string | null | undefined, max = 155): string {
  const plain = (text ?? '').replace(/\s+/g, ' ').trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s،,.:؛;-]+$/, '')}…`;
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** JSON for a <script type="application/ld+json">: nothing in it can close the tag. */
export const jsonLdText = (data: object) =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/* ── The pages that are the same for everyone ──────────────────────── */

export const STATIC_SEO: Record<string, { title: string; description: string; path: string }> = {
  home: { title: titleFor(), description: DEFAULT_DESCRIPTION, path: '/store' },
  books: {
    title: titleFor('كل الكتب'),
    description: 'تصفّح كتالوج دار الفتح كاملًا: كتب التجويد والنحو والإملاء والقراءة والمناهج، بنسخ ورقية ورقمية وأسعار واضحة.',
    path: '/store/books',
  },
  categories: {
    title: titleFor('التصنيفات'),
    description: 'تصنيفات كتب دار الفتح: منهج الدورة الصيفية، كتب المعلم، كتب القراءة، سلسلة النحو بين يديك وغيرها.',
    path: '/store/categories',
  },
  ebooks: {
    title: titleFor('الكتب الإلكترونية'),
    description: 'الكتب الإلكترونية من دار الفتح: نسخ رقمية من كتب التجويد والنحو والإملاء والقراءة والمناهج، تُقرأ داخل تطبيق دار الفتح.',
    path: '/store/books?ebook=1',
  },
  departments: {
    title: titleFor('أقسام المتجر'),
    description: 'تصفح أقسام دار الفتح واختر القسم المناسب للوصول إلى كتبه.',
    path: '/store/departments',
  },
  contact: {
    title: titleFor('تواصل معنا'),
    description: 'تواصل مع فريق دار الفتح للنشر والتوزيع للاستفسار عن الكتب والطلبات والشحن.',
    path: '/store/contact',
  },
  policies: {
    title: titleFor('سياسة المتجر'),
    description: 'سياسات متجر دار الفتح: الشحن والتوصيل، الاسترجاع والاستبدال، الخصوصية وشروط الاستخدام.',
    path: '/store/policies',
  },
  links: {
    title: titleFor('روابط دار الفتح'),
    description: 'كل روابط دار الفتح للنشر والتوزيع في مكان واحد: المتجر، التطبيق، حساباتنا على وسائل التواصل الاجتماعي وأحدث العروض.',
    path: '/',
  },
};

/** What the company links page (/links) says about itself; the dashboard can override each part (إدارة الصفحة والروابط → إعدادات الصفحة). */
export interface LinksPageSeoSource {
  is_enabled?: boolean | null;
  seo_title?: string | null;
  seo_description?: string | null;
  share_image_url?: string | null;
}

export function linksPageSeo(source: LinksPageSeoSource, origin: string): Seo {
  const page = STATIC_SEO.links;
  const title = source.seo_title?.trim();
  const description = source.seo_description?.trim();
  return {
    title: title || page.title,
    description: description ? shorten(description, 200) : page.description,
    path: page.path,
    image: previewImage(source.share_image_url?.trim() || null, origin),
    largeImage: !!source.share_image_url?.trim() || undefined,
    type: 'website',
    jsonLd: [organizationLd(origin)],
    // A page switched off in the dashboard keeps out of search results.
    noindex: source.is_enabled === false || undefined,
  };
}

export function staticSeo(key: keyof typeof STATIC_SEO, origin: string): Seo {
  const page = STATIC_SEO[key];
  return {
    ...page,
    image: absoluteUrl(origin, LOGO_PATH),
    type: 'website',
    jsonLd:
      key === 'home'
        ? [organizationLd(origin), websiteLd(origin)]
        : key === 'links'
          ? undefined
          : [breadcrumbLd(origin, [{ name: 'المتجر', path: '/store' }, { name: page.title.split(' — ')[0], path: page.path }])],
  };
}

/** The company's public identity: the same facts the footer and the contact page show. */
export const ORG_FACTS = {
  description: 'دار الفتح للنشر والتوزيع دار نشر مصرية رائدة في النشر التعليمي والتربوي للأطفال: كتب دينية وتعليمية وتربوية للأطفال والمعلمين وأولياء الأمور، بنسخ ورقية ورقمية، وشحن لجميع محافظات مصر.',
  phone: '+201010848033',
  email: 'store@darolfath.com',
  locality: 'بنها',
  region: 'القليوبية',
  street: 'كفر الجزار',
  sameAs: [
    'https://www.facebook.com/darolfath',
    'https://www.instagram.com/darolfath',
    'https://www.youtube.com/@darolfath',
    IOS_APP_URL,
  ],
  topics: ['كتب الأطفال', 'النشر التعليمي', 'النشر التربوي', 'الكتب الإسلامية للأطفال', 'المناهج والأنشطة التعليمية', 'الكتب الإلكترونية'],
};

export function organizationLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': absoluteUrl(origin, '/#organization'),
    name: SITE_NAME,
    alternateName: ['دار الفتح', 'Dar Al Fath', 'Dar Alfath Publishing and Distribution'],
    url: absoluteUrl(origin, '/'),
    logo: absoluteUrl(origin, LOGO_PATH),
    description: ORG_FACTS.description,
    knowsAbout: ORG_FACTS.topics,
    areaServed: { '@type': 'Country', name: 'مصر' },
    address: { '@type': 'PostalAddress', streetAddress: ORG_FACTS.street, addressLocality: ORG_FACTS.locality, addressRegion: ORG_FACTS.region, addressCountry: 'EG' },
    contactPoint: [{ '@type': 'ContactPoint', contactType: 'customer service', telephone: ORG_FACTS.phone, email: ORG_FACTS.email, availableLanguage: ['ar'], areaServed: 'EG' }],
    sameAs: ORG_FACTS.sameAs,
  };
}

/** Lets a search engine offer a search box that goes straight to the store's own search. */
export function websiteLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: absoluteUrl(origin, '/store'),
    inLanguage: 'ar',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: absoluteUrl(origin, '/store/books?q={search_term_string}') },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** A page's place in the site, for the trail search engines show under a result. */
export function breadcrumbLd(origin: string, crumbs: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, i) => ({ '@type': 'ListItem', position: i + 1, name: crumb.name, item: absoluteUrl(origin, crumb.path) })),
  };
}

/** The books a list page shows, as a list a search engine or an assistant can read. */
export function itemListLd(origin: string, name: string, books: { id: string; title: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: books.length,
    itemListElement: books.map((book, i) => ({ '@type': 'ListItem', position: i + 1, url: absoluteUrl(origin, `/store/book/${book.id}`), name: book.title.replace(/\s+/g, ' ').trim() })),
  };
}

/** Where a node of the catalog tree lives on the site: a category by its name in the address, a series or a section by id. */
export function nodePagePath(node: { id: string; type: string; slug?: string | null }): string | null {
  if ((node.type === 'category' || node.type === 'collection') && node.slug) return `/store/books?category=${encodeURIComponent(node.slug)}`;
  if (node.type === 'series') return `/store/books?series=${encodeURIComponent(node.id)}`;
  if (node.type === 'section') return `/store/books?node=${encodeURIComponent(node.id)}`;
  return null;
}

/* ── A list of books: all of them, or one category / series ──────── */

export function booksListSeo(
  origin: string,
  opts: {
    categorySlug?: string | null; categoryName?: string | null; seriesName?: string | null; seriesId?: string | null;
    /** A page of the catalog tree opened by its id (a section, a collection…): `name` is its name. */
    nodeId?: string | null; nodeName?: string | null;
    /** What the dashboard wrote for the page's search-result title and description (they replace the standard ones). */
    seoTitle?: string | null; seoDescription?: string | null;
    /** The page's own description (written in the dashboard) and a few of its books' titles: what the description falls back to. */
    nodeDescription?: string | null; sampleTitles?: string[];
    searched?: boolean;
  },
): Seo {
  const base = staticSeo('books', origin);
  const name = opts.categoryName || opts.seriesName || opts.nodeName;
  if (!name) return { ...base, noindex: opts.searched || undefined };
  const path = opts.categorySlug
    ? `/store/books?category=${encodeURIComponent(opts.categorySlug)}`
    : opts.seriesId
      ? `/store/books?series=${encodeURIComponent(opts.seriesId)}`
      : `/store/books?node=${encodeURIComponent(opts.nodeId ?? '')}`;
  const ownTitle = opts.seoTitle?.trim();
  const ownDescription = opts.seoDescription?.trim();
  const titles = (opts.sampleTitles ?? []).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3);
  return {
    ...base,
    title: ownTitle ? titleFor(ownTitle) : titleFor(name.trim()),
    description: ownDescription
      ? shorten(ownDescription)
      : opts.nodeDescription?.trim()
        ? shorten(opts.nodeDescription)
        : titles.length > 0
          ? shorten(`كتب «${name.trim()}» من دار الفتح للنشر والتوزيع: ${titles.join('، ')} وغيرها، مع الأسعار والتوفر.`)
          : shorten(`كتب «${name.trim()}» من دار الفتح للنشر والتوزيع: تصفّح الإصدارات بنسخها الورقية والرقمية وأسعارها.`),
    path,
    noindex: opts.searched || undefined,
    jsonLd: [breadcrumbLd(origin, [{ name: 'المتجر', path: '/store' }, { name: 'الكتب', path: '/store/books' }, { name: name.trim(), path }])],
  };
}

/* ── One book ──────────────────────────────────────────────────────── */

export interface SeoBook {
  id: string;
  title: string;
  author?: string | null;
  description?: string | null;
  coverUrl?: string | null;
  isbn?: string | null;
  categoryName?: string | null;
  categorySlug?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  /** ISO code, e.g. "EGP". */
  currency?: string | null;
  /** Unknown when not checked: no availability is claimed then. */
  inStock?: boolean | null;
  /** The book has an e-book copy on sale in this country (unknown = null: nothing is claimed). */
  hasEbook?: boolean | null;
  /** A purchasable print copy in the canonical market, never a digital in-app price. */
  physicalOffer?: { price: number; currency: string; inStock: boolean | null } | null;
  /** A few other books of the same category (internal links for crawlers and readers). */
  related?: { id: string; title: string }[] | null;
}

export interface SeoVariantPrice {
  is_digital?: boolean | null;
  is_available?: boolean | null;
  available_stock?: number | string | null;
  country_code?: string | null;
  currency?: string | null;
  new_price?: number | string | null;
  display_price?: number | string | null;
  price?: number | string | null;
}

export function physicalOfferFromVariants(
  variants: SeoVariantPrice[],
  countryCode: string,
  fallbackCurrency?: string | null,
): NonNullable<SeoBook['physicalOffer']> | null {
  const copies = variants.flatMap((variant) => {
    if (variant.is_digital !== false || variant.country_code !== countryCode) return [];
    const price = Number(variant.new_price ?? variant.display_price ?? variant.price);
    const currency = variant.currency || fallbackCurrency;
    const stock = Number(variant.available_stock ?? 0);
    const inStock = variant.is_available === true && Number.isFinite(stock) && stock > 0;
    return Number.isFinite(price) && price > 0 && currency
      ? [{ price, currency, inStock }]
      : [];
  });
  copies.sort((a, b) => Number(b.inStock === true) - Number(a.inStock === true) || a.price - b.price);
  return copies[0] ?? null;
}

/* ── Book titles and descriptions: what a searcher reads before clicking ─ */

/** Short brand used when the full site name would push the title past what a result shows. */
const SHORT_BRAND = 'دار الفتح';
const MAX_TITLE = 68;
/** Words that already tell a searcher what the thing is (no "كتاب" is added before them). */
const KIND_WORDS = /(كتاب|كتب|سلسلة|موسوعة|كروت|مجموعة|حقيبة|سجل|دفتر|مطوية|قصص|حكايات|لون|أنشطة|الأنشطة|دليل|معجم|مصحف|تدريبات|أذكار)/;
const norm = (word: string) => word.replace(/^ال/, '');

/** Plain text for a search result: no emoji or bullets, no stretched letters, no wrapping quotes, one space between words. */
export function plainText(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B50}\u{2705}]/gu, ' ')
    .replace(/ـ/g, '')
    .replace(/[\s ]+/g, ' ')
    .replace(/^[\s"'“”«»]+|[\s"'“”«»]+$/g, '')
    .trim();
}

/** Cut at the end of a sentence or clause when there is one in range, otherwise at a word. */
function cutAtClause(text: string, max: number): string {
  if (text.length <= max) return text;
  const window = text.slice(0, max);
  const stop = Math.max(window.lastIndexOf('. '), window.lastIndexOf('، '), window.lastIndexOf('؛ '), window.lastIndexOf(': '), window.lastIndexOf('! '), window.lastIndexOf('؟ '));
  if (stop >= max * 0.6) return `${window.slice(0, stop).replace(/[\s،,.:؛;-]+$/, '')}.`;
  return shorten(text, max);
}

/** A category is worth showing next to a title only when it says something the title doesn't already. */
function categoryAdds(title: string, category: string): boolean {
  if (category === '' || /^(إصدارات|متنوع)/.test(category)) return false;
  const titleWords = new Set(title.split(' ').map(norm));
  return !category.split(' ').some((word) => word.length > 2 && titleWords.has(norm(word)));
}

/** "كتاب X (التصنيف) — دار الفتح للنشر والتوزيع": a descriptive title that still fits in a result. */
export function bookTitleFor(book: Pick<SeoBook, 'title' | 'categoryName'>): string {
  const title = plainText(book.title);
  const kind = KIND_WORDS.test(title) ? '' : 'كتاب ';
  const category = plainText(book.categoryName);
  const addsInfo = categoryAdds(title, category);
  const withCategory = addsInfo ? `${kind}${title} (${category})` : `${kind}${title}`;
  const attempts = [
    `${withCategory} — ${SITE_NAME}`,
    `${withCategory} — ${SHORT_BRAND}`,
    `${kind}${title} — ${SHORT_BRAND}`,
    `${title} — ${SHORT_BRAND}`,
  ];
  return attempts.find((candidate) => candidate.length <= MAX_TITLE) ?? title;
}

/** About 150 characters that say what the book is, who wrote it, where it sits and what it costs, from the facts the store has. */
export function bookDescriptionFor(book: Pick<SeoBook, 'title' | 'author' | 'description' | 'categoryName' | 'physicalOffer'>): string {
  const title = plainText(book.title);
  const own = plainText(book.description);
  const kind = KIND_WORDS.test(title) ? '' : 'كتاب ';
  // A long text of its own: keep it, but open with the title when it doesn't, so volumes that share one text still read differently.
  if (own.length >= 110) return cutAtClause(own.includes(title) ? own : `${title}: ${own}`, 155);
  const category = plainText(book.categoryName);
  const author = plainText(book.author);
  const place = categoryAdds(title, category) ? ` من ${category}` : '';
  // What the owner wrote, minus a repeat of the title it may start with.
  const extra = (own.startsWith(title) ? own.slice(title.length) : own === title ? '' : own).replace(/^[\s\-–—:،.]+|[.\s]+$/g, '');
  const offer = book.physicalOffer;
  const price = offer && offer.currency === 'EGP' && offer.price > 0
    ? `${offer.inStock === true ? 'متوفر بسعر' : 'سعر النسخة الورقية'} ${Number(offer.price).toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه${offer.inStock === false ? ' (غير متاحة حاليًا)' : ''}. `
    : '';
  const ending = offer?.inStock === true ? `شحن لجميع المحافظات من ${SITE_NAME}.` : `من إصدارات ${SITE_NAME}.`;
  return cutAtClause(`${kind}${title}${place}${author ? `، تأليف ${author}` : ''}.${extra ? ` ${extra}.` : ''} ${price}${ending}`.replace(/\s+/g, ' '), 160);
}

/** A readable summary sentence for the first response, built only from facts the store holds. */
export function bookSummaryFor(book: Pick<SeoBook, 'title' | 'author' | 'categoryName' | 'hasEbook' | 'physicalOffer'>): string {
  const title = plainText(book.title);
  const kind = KIND_WORDS.test(title) ? '' : 'كتاب ';
  const category = plainText(book.categoryName);
  const author = plainText(book.author);
  const parts = [`${kind}${title}${category ? ` من ${category}` : ''}${author ? `، تأليف ${author}` : ''}، من إصدارات ${SITE_NAME}.`];
  const formats = [book.physicalOffer?.inStock === true ? 'نسخة ورقية' : '', book.hasEbook ? 'نسخة إلكترونية تُقرأ داخل تطبيق دار الفتح' : ''].filter(Boolean);
  if (formats.length) parts.push(`متوفر في ${formats.join(' و')}${book.physicalOffer?.inStock === true ? '، مع شحن النسخة الورقية لجميع المحافظات' : ''}.`);
  if (book.physicalOffer?.inStock === false) parts.push('النسخة الورقية غير متاحة حاليًا.');
  return parts.join(' ');
}

/**
 * The ISBN-13 in structured data, or nothing: Google validates the check digit and flags a book whose `isbn` is not a real ISBN-13
 * (Search Console: «إنّ قيمة ISBN13 للكتاب "isbn" غير صالحة»; one catalog entry had 12 digits). Digits only, no hyphens.
 * An unreadable value stays on the page as the owner typed it; only the markup leaves it out.
 */
export function validIsbn13(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/[\s-]/g, '');
  if (!/^\d{13}$/.test(digits)) return null;
  const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return sum % 10 === 0 ? digits : null;
}

/** Google's product category for a printed or digital book ("Media > Books", id 784). A store category name is not a valid value there. */
export const GOOGLE_BOOK_CATEGORY = 'Media > Books';
/** Policy page text (src/data/policies.ts, section "returns"): a print book can be returned within 14 days of receiving it. */
export const RETURN_WINDOW_DAYS = 14;
/** Lowest first-weight-tier shipping price in the live `shipping_rates` table (EGP, 2026-12-09). Rates really run from this up to 275 by governorate and weight, so it is a "from" price: re-check when the rates change. */
export const SHIPPING_FROM_EGP = 130;

/** Return policy of a print copy, as written on the policies page. Digital copies are not sold through this offer. */
export function merchantReturnPolicy(origin: string) {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'EG',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: RETURN_WINDOW_DAYS,
    merchantReturnLink: absoluteUrl(origin, '/store/policies'),
  };
}

/** Where a print copy ships and from what price (the exact fee depends on weight and governorate and is shown before the order is placed). */
export function offerShippingDetails() {
  return {
    '@type': 'OfferShippingDetails',
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'EG' },
    shippingRate: { '@type': 'MonetaryAmount', value: SHIPPING_FROM_EGP, currency: 'EGP' },
  };
}

export function bookSeo(book: SeoBook, origin: string): Seo {
  // One space between words, whatever the database has (a stray double space is common in titles).
  const title = book.title.replace(/\s+/g, ' ').trim();
  const author = book.author?.replace(/\s+/g, ' ').trim();
  const url = absoluteUrl(origin, `/store/book/${book.id}`);
  const image = previewImage(book.coverUrl, origin);

  const description = bookDescriptionFor(book);

  const offer = book.physicalOffer;
  const offers = offer ? {
    '@type': 'Offer',
    price: offer.price,
    priceCurrency: offer.currency,
    ...(offer.inStock == null ? {} : { availability: offer.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' }),
    url,
    hasMerchantReturnPolicy: merchantReturnPolicy(origin),
    shippingDetails: offerShippingDetails(),
  } : undefined;

  const product = {
    '@context': 'https://schema.org',
    '@type': offers ? ['Product', 'Book'] : 'Book',
    name: title,
    image: [image],
    description,
    url,
    ...(author ? { author: { '@type': 'Person', name: author } } : {}),
    ...(validIsbn13(book.isbn) ? { isbn: validIsbn13(book.isbn) } : {}),
    publisher: { '@type': 'Organization', name: SITE_NAME },
    // brand and category exist on Product, not on a plain Book (schema.org): they go out only with the offer that makes it a Product
    ...(offers ? { brand: { '@type': 'Brand', name: SITE_NAME }, category: GOOGLE_BOOK_CATEGORY } : {}),
    ...(book.hasEbook ? { workExample: [{ '@type': 'Book', bookFormat: 'https://schema.org/EBook', name: `${title} (نسخة إلكترونية)`, inLanguage: 'ar', url }] } : {}),
    ...(offers ? { offers } : {}),
  };

  const breadcrumbs = breadcrumbLd(origin, [
    { name: 'الرئيسية', path: '/' },
    { name: 'المتجر', path: '/store' },
    { name: 'الكتب', path: '/store/books' },
    ...(book.categorySlug && book.categoryName
      ? [{ name: book.categoryName.trim(), path: `/store/books?category=${encodeURIComponent(book.categorySlug)}` }]
      : []),
    { name: title, path: `/store/book/${book.id}` },
  ]);

  return {
    title: bookTitleFor(book),
    description,
    path: `/store/book/${book.id}`,
    image,
    type: 'book',
    jsonLd: [product, breadcrumbs],
  };
}

/**
 * What a buyer (or an AI assistant that does not run JavaScript) asks about a book before ordering, answered from the store's own
 * policies (src/data/policies.ts: payment, shipping, returns, e-book licence). Shown only where it is true for this book.
 */
export function bookFaqs(book: Pick<SeoBook, 'title' | 'hasEbook' | 'physicalOffer'>): { q: string; a: string }[] {
  const title = plainText(book.title);
  const hasOrderablePrint = book.physicalOffer?.inStock === true;
  const canOrder = hasOrderablePrint || book.hasEbook === true;
  const faqs: { q: string; a: string }[] = canOrder
    ? [{ q: `كيف أطلب ${title}؟`, a: `أضف الكتاب إلى السلة من صفحته وأكمل الطلب بحسابك في متجر دار الفتح؛ يظهر إجمالي الطلب${hasOrderablePrint ? ' مع رسوم الشحن' : ''} قبل التأكيد.` }]
    : book.physicalOffer?.inStock === false
      ? [{ q: `هل ${title} متاح للطلب؟`, a: 'النسخة الورقية غير متاحة حاليًا؛ راجع صفحة الكتاب لمعرفة التوفر.' }]
      : [{ q: `كيف أعرف توفر ${title}؟`, a: 'راجع صفحة الكتاب لمعرفة النسخ والأسعار المتاحة قبل الطلب.' }];
  if (hasOrderablePrint) {
    faqs.push({ q: 'هل يُشحن الكتاب إلى جميع المحافظات؟', a: 'نعم، يُشحن إلى جميع محافظات مصر، وتُحسب رسوم الشحن حسب الوزن والمحافظة وتظهر قبل تأكيد الطلب.' });
  }
  if (canOrder) faqs.push({
    q: 'ما طرق الدفع؟',
    a: `${hasOrderablePrint ? 'الدفع عند الاستلام للنسخ الورقية داخل الدول المتاحة لهذه الخدمة، أو ' : ''}إلكترونيًا ببطاقة بنكية أو Apple Pay أو محفظة إلكترونية.`,
  });
  if (book.hasEbook) {
    faqs.push({ q: 'كيف أقرأ النسخة الإلكترونية؟', a: 'بعد الشراء تُقرأ النسخة الإلكترونية داخل تطبيق دار الفتح بحسابك.' });
  }
  if (hasOrderablePrint) {
    faqs.push({ q: 'هل يمكن إرجاع الكتاب؟', a: `يمكن إرجاع النسخة الورقية خلال ${RETURN_WINDOW_DAYS} يومًا من الاستلام وفق سياسة المتجر.` });
  }
  return faqs;
}

/** A readable first response for visitors and crawlers without JavaScript. React replaces this on load. */
export function bookInitialHtml(book: SeoBook, origin: string): string {
  const title = escapeHtml(book.title.trim());
  const description = escapeHtml(plainText(book.description) || `كتاب ${book.title.trim()} من ${SITE_NAME}.`);
  const summary = escapeHtml(bookSummaryFor(book));
  const related = (book.related ?? []).filter((other) => other.id !== book.id).slice(0, 8);
  const author = book.author?.trim();
  const category = book.categoryName?.trim();
  const cover = previewImage(book.coverUrl, origin);
  const safeCover = cover.startsWith('https://') ? cover : absoluteUrl(origin, LOGO_PATH);
  const formats = [book.physicalOffer?.inStock === true ? 'نسخة ورقية' : '', book.hasEbook ? 'نسخة إلكترونية' : ''].filter(Boolean).join('، ');
  const categoryLink = category && book.categorySlug
    ? `<a href="${escapeHtml(absoluteUrl(origin, `/store/books?category=${encodeURIComponent(book.categorySlug)}`))}">${escapeHtml(category)}</a>`
    : category ? `<span>${escapeHtml(category)}</span>` : '';

  return `<main lang="ar" dir="rtl" style="max-width:760px;margin:2rem auto;padding:1rem;line-height:1.8">
    <nav aria-label="مسار الصفحة"><a href="${escapeHtml(absoluteUrl(origin, '/store'))}">الرئيسية</a> / <a href="${escapeHtml(absoluteUrl(origin, '/store/books'))}">الكتب</a>${categoryLink ? ` / ${categoryLink}` : ''}</nav>
    <article><h1>${title}</h1>
    <img src="${escapeHtml(safeCover)}" alt="غلاف ${title}" width="320" height="320" style="max-width:100%;height:auto;object-fit:contain" />
    ${author ? `<p>المؤلف: ${escapeHtml(author)}</p>` : ''}
    ${book.isbn?.trim() ? `<p>الرقم الدولي للكتاب: ${escapeHtml(book.isbn.trim())}</p>` : ''}
    ${category ? `<p>التصنيف: ${escapeHtml(category)}</p>` : ''}
    ${book.physicalOffer ? `<p>سعر النسخة الورقية: ${escapeHtml(String(book.physicalOffer.price))} ${escapeHtml(book.physicalOffer.currency)}${book.physicalOffer.inStock == null ? '' : book.physicalOffer.inStock ? ' — متاح' : ' — غير متاح حاليًا'}</p>` : ''}
    <p>${summary}</p>
    <p>${description}</p>
    ${book.hasEbook ? '<p>متوفر أيضًا كتابًا إلكترونيًا يُقرأ داخل تطبيق دار الفتح.</p>' : ''}
    <p>الناشر: ${escapeHtml(SITE_NAME)}</p>
    <p>اللغة: العربية</p>
    ${formats ? `<p>الصيغ المتاحة: ${formats}</p>` : ''}</article>
    <section aria-label="أسئلة شائعة عن شراء الكتاب"><h2>أسئلة شائعة عن شراء هذا الكتاب</h2><dl>${bookFaqs(book).map((faq) => `<dt>${escapeHtml(faq.q)}</dt><dd>${escapeHtml(faq.a)}</dd>`).join('')}</dl><p><a href="${escapeHtml(absoluteUrl(origin, '/store/policies'))}">سياسات الشحن والاسترجاع والدفع</a></p></section>
    ${related.length ? `<section aria-label="كتب أخرى من نفس التصنيف"><h2>كتب أخرى${category ? ` من ${escapeHtml(category)}` : ''}</h2><ul>${related.map((other) => `<li><a href="${escapeHtml(absoluteUrl(origin, `/store/book/${other.id}`))}">${escapeHtml(plainText(other.title))}</a></li>`).join('')}</ul></section>` : ''}
  </main>`;
}

export interface CatalogPreviewBook {
  id: string;
  title: string;
  author?: string | null;
}

export interface CatalogPreviewCategory {
  slug: string;
  name: string;
}

/** The public catalog's first-response navigation, shared by all visitors, not a bot-only variant. */
export function catalogInitialHtml(
  kind: 'home' | 'books' | 'categories',
  origin: string,
  options: { books?: CatalogPreviewBook[]; categories?: CatalogPreviewCategory[]; categoryName?: string | null; ebooksOnly?: boolean; intro?: string | null; children?: { name: string; path: string }[] } = {},
): string {
  const heading = kind === 'home' ? SITE_NAME : kind === 'categories' ? 'التصنيفات' : options.ebooksOnly ? 'الكتب الإلكترونية' : options.categoryName || 'كل الكتب';
  const bookLinks = options.books?.map((book) => {
    const url = escapeHtml(absoluteUrl(origin, `/store/book/${encodeURIComponent(book.id)}`));
    return `<li><a href="${url}">${escapeHtml(book.title)}</a>${book.author?.trim() ? ` — ${escapeHtml(book.author.trim())}` : ''}</li>`;
  }).join('') || '';
  const childLinks = options.children?.map((child) => `<li><a href="${escapeHtml(absoluteUrl(origin, child.path))}">${escapeHtml(child.name)}</a></li>`).join('') || '';
  const categoryLinks = options.categories?.map((category) => {
    const url = escapeHtml(absoluteUrl(origin, `/store/books?category=${encodeURIComponent(category.slug)}`));
    return `<li><a href="${url}">${escapeHtml(category.name)}</a></li>`;
  }).join('') || '';

  return `<main lang="ar" dir="rtl" style="max-width:900px;margin:2rem auto;padding:1rem;line-height:1.8">
    <h1>${escapeHtml(heading)}</h1>
    <p>${options.intro?.trim() ? escapeHtml(options.intro.trim()) : options.ebooksOnly ? escapeHtml(STATIC_SEO.ebooks.description) : kind === 'home' ? escapeHtml(DEFAULT_DESCRIPTION) : kind === 'categories' ? 'تصفح تصنيفات كتب دار الفتح للنشر والتوزيع.' : `تصفح ${escapeHtml(heading)} من دار الفتح للنشر والتوزيع.`}</p>
    <nav aria-label="روابط المتجر"><a href="${escapeHtml(absoluteUrl(origin, '/store'))}">الرئيسية</a> · <a href="${escapeHtml(absoluteUrl(origin, '/store/books'))}">كل الكتب</a> · <a href="${escapeHtml(absoluteUrl(origin, '/store/books?ebook=1'))}">الكتب الإلكترونية</a> · <a href="${escapeHtml(absoluteUrl(origin, '/store/categories'))}">التصنيفات</a></nav>
    ${childLinks ? `<section><h2>داخل ${escapeHtml(heading)}</h2><ul>${childLinks}</ul></section>` : ''}
    ${categoryLinks ? `<section><h2>التصنيفات</h2><ul>${categoryLinks}</ul></section>` : ''}
    ${bookLinks ? `<section><h2>من كتب دار الفتح</h2><ul>${bookLinks}</ul></section>` : ''}
  </main>`;
}

export function injectInitialHtml(html: string, content: string): string {
  return html.replace('<div id="root"></div>', `<div id="root">${content}</div>`);
}

export function injectBookInitialHtml(html: string, book: SeoBook, origin: string): string {
  return injectInitialHtml(html, bookInitialHtml(book, origin));
}

/** A link hub still needs readable first-response content when JavaScript is unavailable. */
export function linksInitialHtml(seo: Seo, origin: string): string {
  const link = (path: string, label: string) => `<a href="${escapeHtml(absoluteUrl(origin, path))}">${escapeHtml(label)}</a>`;
  return `<main lang="ar" dir="rtl" style="max-width:760px;margin:2rem auto;padding:1rem;line-height:1.8">
    <h1>${escapeHtml(SITE_NAME)}</h1>
    <p>${escapeHtml(seo.description)}</p>
    <nav aria-label="روابط دار الفتح">${link('/store', 'المتجر')} · ${link('/store/books', 'كل الكتب')} · ${link('/store/books?ebook=1', 'الكتب الإلكترونية')} · ${link('/store/categories', 'التصنيفات')} · ${link('/store/contact', 'تواصل معنا')}</nav>
  </main>`;
}

/* ── The <head> tags ───────────────────────────────────────────────── */

/** The tags for a page, as HTML (for the edge functions, which write them into the page). */
export function headTags(seo: Seo, origin: string): string {
  const url = absoluteUrl(origin, seo.path);
  const image = seo.image ? absoluteUrl(origin, seo.image) : absoluteUrl(origin, LOGO_PATH);
  const title = escapeHtml(seo.title);
  const description = escapeHtml(seo.description);
  const tags = [
    `<meta name="description" content="${description}" />`,
    `<meta name="robots" content="${seo.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`,
    `<meta property="og:locale" content="ar_AR" />`,
    `<meta property="og:type" content="${seo.type === 'book' ? 'book' : 'website'}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta property="og:image:alt" content="${title}" />`,
    `<meta name="twitter:card" content="${seo.largeImage ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:image:alt" content="${title}" />`,
    ...(seo.jsonLd ?? []).map((data) => `<script type="application/ld+json">${jsonLdText(data)}</script>`),
  ];
  return tags.map((tag) => tag.replace(/^<(meta|link|script)/, '<$1 data-seo="1"')).join('\n    ');
}

/** Puts a page's title and tags into the app's HTML (replacing the generic ones it ships with). */
export function injectSeo(html: string, seo: Seo, origin: string): string {
  const withoutGeneric = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\s[^>]*?name="description"[^>]*>\s*/i, '')
    .replace(/<meta\s[^>]*?name="robots"[^>]*>\s*/i, '')
    .replace(/<link\s[^>]*?rel="canonical"[^>]*>\s*/i, '')
    .replace(/<meta\s[^>]*?(?:property|name)="(?:og|twitter):[^"]*"[^>]*>\s*/gi, '')
    .replace(/<script\s[^>]*?data-seo="1"[^>]*>[\s\S]*?<\/script>\s*/gi, '');
  const block = `<title>${escapeHtml(seo.title)}</title>\n    ${headTags(seo, origin)}\n  `;
  return withoutGeneric.includes('</head>') ? withoutGeneric.replace('</head>', `${block}</head>`) : `${block}${withoutGeneric}`;
}

/* ── sitemap.xml and robots.txt ────────────────────────────────────── */

export interface SitemapEntry {
  path: string;
  lastmod?: string | null;
  priority?: number;
}

export function sitemapXml(origin: string, entries: SitemapEntry[]): string {
  const urls = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? new Date(entry.lastmod) : null;
      return [
        '  <url>',
        `    <loc>${escapeHtml(absoluteUrl(origin, entry.path))}</loc>`,
        lastmod && !Number.isNaN(lastmod.getTime()) ? `    <lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>` : '',
        entry.priority != null ? `    <priority>${entry.priority.toFixed(1)}</priority>` : '',
        '  </url>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** Only the public OAuth hostname is crawlable before the custom domain is ready. */
/** Search and AI-assistant crawlers the store welcomes: being named in an answer starts with being able to read the pages. */
export const AI_CRAWLERS = ['OAI-SearchBot', 'GPTBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Google-Extended', 'Applebot-Extended', 'Bingbot', 'Googlebot'];

export function robotsTxt(origin: string, host: string): string {
  if (host.endsWith('.vercel.app')) return 'User-agent: *\nDisallow: /\n';
  const blocked = ['/store/cart', '/store/checkout', '/store/account', '/store/payment'];
  const rules = (agent: string) => `User-agent: ${agent}\nAllow: /\n${blocked.map((p) => `Disallow: ${p}`).join('\n')}\n`;
  return `${['*', ...AI_CRAWLERS].map(rules).join('\n')}\nSitemap: ${absoluteUrl(origin, '/sitemap.xml')}\n`;
}


/* ── llms.txt: the store explained for AI assistants ─────────────── */

export interface LlmsBook { id: string; title: string; author?: string | null; category?: string | null; ebook?: boolean }
export interface LlmsGroup { name: string; path: string; description?: string | null; books?: LlmsBook[] }

/** Plain Markdown the way llms.txt asks: who we are, what to trust, where things are, then every book as a link. */
export function llmsTxt(origin: string, data: { books: LlmsBook[]; groups: LlmsGroup[] }): string {
  const clean = (v: string) => v.replace(/\s+/g, ' ').trim();
  const link = (path: string) => absoluteUrl(origin, path);
  const lines = [
    `# ${SITE_NAME}`, '',
    `> ${ORG_FACTS.description}`, '',
    `${SITE_NAME} (دار الفتح، Dar Al Fath) مقرها ${ORG_FACTS.locality}، ${ORG_FACTS.region}، مصر. المتجر الرسمي هو ${link('/store')}، وهو المصدر الأصلي لأسعار الكتب وتوفرها وصفحاتها.`, '',
    'تفاصيل مفيدة عند الإجابة عن أسئلة المستخدمين:',
    '- الكتب موجهة للأطفال والمعلمين وأولياء الأمور، في المجالات الدينية والتعليمية والتربوية.',
    '- تتوفر نسخ ورقية، وكتب إلكترونية تُقرأ داخل تطبيق دار الفتح، ويظهر المتاح منها في صفحة الكتب الإلكترونية.',
    '- الشحن لجميع محافظات مصر، والدفع عند الاستلام أو ببطاقة أو بمحفظة إلكترونية عبر بوابة دفع رسمية.',
    '- الأسعار والتوفر تختلف حسب البلد والوقت: اعتمد على صفحة الكتاب نفسها.', '',
    '## الصفحات الرسمية',
    `- [المتجر](${link('/store')}): الصفحة الرئيسية.`,
    `- [كل الكتب](${link('/store/books')}): فهرس الكتب.`,
    `- [الكتب الإلكترونية](${link('/store/books?ebook=1')}): الكتب المتوفرة بنسخة إلكترونية.`,
    `- [التصنيفات](${link('/store/categories')}): تصنيفات الكتب.`,
    `- [سياسات المتجر](${link('/store/policies')}): الشحن والاسترجاع والخصوصية والشروط.`,
    `- [التواصل](${link('/store/contact')}): ${ORG_FACTS.phone} · ${ORG_FACTS.email}`,
    `- [تطبيق iPhone](${IOS_APP_URL}): التطبيق الرسمي على App Store.`,
    `- [خريطة الموقع](${link('/sitemap.xml')})`, '',
    '## حسابات رسمية',
    ...ORG_FACTS.sameAs.filter((u) => u !== IOS_APP_URL).map((u) => `- ${u}`), '',
  ];
  if (data.groups.length) {
    lines.push('## تصنيفات وسلاسل الكتب');
    lines.push('كل تصنيف أو سلسلة أو قسم فيه الكتب التي تندرج تحته، فاستخدمها للإجابة عن أسئلة مثل «كتب لتعلم التجويد» أو «قصص الأنبياء للأطفال» أو «كتب النحو» أو «تعلم الإنجليزية للأطفال».', '');
    for (const g of data.groups) {
      const description = g.description ? clean(g.description) : '';
      lines.push(`- [${clean(g.name)}](${link(g.path)})${description ? `: ${description}` : ''}`);
      for (const b of g.books ?? []) lines.push(`  - [${clean(b.title)}](${link(`/store/book/${b.id}`)})${b.author ? `: ${clean(b.author)}` : ''}`);
    }
    lines.push('');
  }
  const entry = (b: LlmsBook) => {
    const meta = [b.author && clean(b.author), b.category && clean(b.category)].filter(Boolean).join(' — ');
    return `- [${clean(b.title)}](${link(`/store/book/${b.id}`)})${meta ? `: ${meta}` : ''}`;
  };
  const ebooks = data.books.filter((b) => b.ebook);
  if (ebooks.length) {
    lines.push('## الكتب الإلكترونية');
    lines.push(`الكتب التالية متوفرة بنسخة إلكترونية (القائمة الكاملة: ${link('/store/books?ebook=1')}):`);
    for (const b of ebooks) lines.push(entry(b));
    lines.push('');
  }
  if (data.books.length) {
    lines.push('## الكتب');
    for (const b of data.books) lines.push(`${entry(b)}${b.ebook ? ' (متوفر إلكترونيًا)' : ''}`);
    lines.push('');
  }
  lines.push('محتوى الكتب الرقمية نفسه يتطلب شراءً أو صلاحية وصول ولا ينشره هذا الملف.', '');
  return lines.join('\n');
}
