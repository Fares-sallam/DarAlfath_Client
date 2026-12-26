import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useCountry } from '@/contexts/CountryContext';
import { useAuth } from '@/contexts/AuthContext';
import { newestFirst } from '@/lib/catalogFilters';
import { ranksFromRows } from '@/lib/bookOrder';
import { useBookOrderPreview } from '@/lib/displayPreview';
import type { GalleryImage } from '@/lib/productGallery';
import type { SeoVariantPrice } from '@/lib/seo';
import type { BundleContentItem, CategoryItem, ProductItem, ProductVariantItem, SeriesItem, StoreSettings } from '@/types/store';

const fallbackSettings: StoreSettings = {
  store_name: 'دار الفتح للنشر والتوزيع',
  store_description: 'منصة عربية أنيقة تجمع بين أصالة المحتوى وهدوء التجربة وفخامة العرض.',
  store_email: 'info@example.com',
  store_phone: '+20 100 000 0000',
  store_address: 'القاهرة - مصر',
  seo_title: 'دار الفتح للنشر والتوزيع',
  seo_description: 'منصة عربية أنيقة تجمع بين أصالة المحتوى وهدوء التجربة وفخامة العرض.',
  seo_keywords: '',
  default_shipping_cost: 45,
  free_shipping_threshold: 499,
  default_shipping_company_id: null,
  logo_url: null,
  facebook_url: null,
  instagram_url: null,
  whatsapp_url: null,
  youtube_url: null,
  website_url: null,
  footer_tagline: null,
  footer_tagline_align: 'start',
};

type PublicCatalogRow = {
  product_id: string;
  title?: string | null;
  author?: string | null;
  description?: string | null;
  main_image_url?: string | null;
  /** The cover the admin set — the catalog's main_image_url prefers gallery rows over it. */
  cover_url?: string | null;
  isbn?: string | null;
  category_name?: string | null;
  category_slug?: string | null;
  type?: string | null;
  country_code?: string | null;
  currency?: string | null;
  currency_symbol?: string | null;
  min_price?: number | string | null;
  max_price?: number | string | null;
  starting_price?: number | string | null;
  old_price?: number | string | null;
  discount_percent?: number | string | null;
  max_discount_pct?: number | string | null;
  variant_count?: number | string | null;
  images?: string[] | string | null;
  is_bundle?: boolean | null;
  created_at?: string | null;
};

type PublicVariantRow = {
  variant_id: string;
  product_id: string;
  title?: string | null;
  variant_name?: string | null;
  variant_type?: string | null;
  country_code?: string | null;
  currency?: string | null;
  currency_symbol?: string | null;
  price?: number | string | null;
  sale_price?: number | string | null;
  base_price?: number | string | null;
  /** What product_variants_public actually returns: the price before
   *  discount, and the price paid. */
  old_price?: number | string | null;
  new_price?: number | string | null;
  is_digital?: boolean | null;
  is_available?: boolean | null;
  available_stock?: number | string | null;
  weight_kg?: number | string | null;
};

function toNumber(value: number | string | null | undefined, fallback = 0) {
  const next = Number(value ?? fallback);
  return Number.isFinite(next) ? next : fallback;
}

function parseImages(value: PublicCatalogRow['images'], mainImage?: string | null) {
  const fromValue = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? safeParseImages(value)
      : [];

  const images = fromValue.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  // The main image always leads, whether or not the gallery repeats it.
  return mainImage ? [mainImage, ...images.filter((item) => item !== mainImage)] : images;
}

function safeParseImages(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return value ? [value] : [];
  }
}

type ReviewStats = { avg_rating: number; reviews_count: number };

function normalizeProduct(row: PublicCatalogRow, stats?: ReviewStats): ProductItem {
  const productId = row.product_id;
  const startingPrice = toNumber(row.starting_price ?? row.min_price);
  const minPrice = toNumber(row.min_price ?? startingPrice);
  const maxPrice = toNumber(row.max_price ?? startingPrice);
  const oldPrice = row.old_price != null ? toNumber(row.old_price) : null;
  const compareAtPrice = oldPrice && oldPrice > minPrice ? oldPrice : null;
  const discountPct = row.max_discount_pct != null ? toNumber(row.max_discount_pct) : 0;
  const categorySlug = row.category_slug ?? null;
  const categoryName = row.category_name ?? 'غير مصنف';

  // The cover is the main image. The catalog's own main_image_url picks a
  // gallery image first (a flagged one, else the first), which would put an
  // extra photo ahead of the cover; it's only the fallback for a book with
  // no cover.
  const mainImage = row.cover_url || row.main_image_url || null;

  return {
    id: productId,
    product_id: productId,
    title: row.title || 'كتاب بدون عنوان',
    author: row.author || 'دار الفتح',
    description: row.description || null,
    isbn: row.isbn?.trim() || null,
    cover_url: mainImage,
    main_image_url: mainImage,
    images: parseImages(row.images, mainImage),
    type: row.type || 'كتاب',
    base_price: startingPrice,
    sale_price: null,
    display_price: startingPrice,
    min_price: minPrice,
    max_price: maxPrice,
    starting_price: startingPrice,
    compare_at_price: compareAtPrice,
    discount_percent: discountPct > 0 ? discountPct : null,
    category_id: categorySlug,
    category_name: categoryName,
    category_slug: categorySlug,
    category: categorySlug ? { id: categorySlug, name: categoryName, slug: categorySlug } : null,
    series_id: null,
    series: null,
    country_code: row.country_code ?? null,
    currency: row.currency ?? null,
    currency_symbol: row.currency_symbol || 'ج.م',
    country_id: row.country_code ?? null,
    // Real customer reviews (product_review_stats) — null/0 for a
    // product nobody has reviewed yet. No fabricated placeholder value:
    // the UI is responsible for a proper "no reviews yet" state.
    rating: stats?.avg_rating ?? null,
    reviews_count: stats?.reviews_count ?? 0,
    variant_count: Math.max(0, Math.floor(toNumber(row.variant_count))),
    variants: [],
    is_bundle: Boolean(row.is_bundle),
    created_at: row.created_at ?? null,
  };
}

function normalizeVariant(row: PublicVariantRow): ProductVariantItem {
  // The view exposes old_price/new_price, not base_price/sale_price, so
  // reading only the latter meant compare_at_price was never set and a
  // discounted copy showed no struck-through price (a bundle's سعر البناء
  // included).
  const basePrice = toNumber(row.base_price ?? row.old_price ?? row.price);
  const rawSale = row.sale_price ?? row.new_price;
  const salePrice = rawSale == null ? null : toNumber(rawSale);
  const displayPrice = salePrice ?? toNumber(row.price ?? row.base_price);
  const isDigital = Boolean(row.is_digital);
  const stock = row.available_stock == null ? null : Math.max(0, Math.floor(toNumber(row.available_stock)));
  const isAvailable = isDigital ? Boolean(row.is_available ?? true) : Boolean(row.is_available) && Number(stock ?? 0) > 0;
  const variantName = row.variant_name || row.title || row.variant_type || 'نسخة';
  const variantType = row.variant_type || (isDigital ? 'رقمي' : 'ورقي');

  return {
    id: row.variant_id,
    variant_id: row.variant_id,
    product_id: row.product_id,
    title: row.title || variantName,
    variant_name: variantName,
    variant_type: variantType,
    format: variantType,
    sku: null,
    price: displayPrice,
    base_price: basePrice,
    sale_price: salePrice,
    display_price: displayPrice,
    compare_at_price: salePrice && basePrice > salePrice ? basePrice : null,
    is_default: false,
    is_digital: isDigital,
    is_available: isAvailable,
    available_stock: isDigital ? null : stock,
    country_code: row.country_code ?? null,
    currency: row.currency ?? null,
    currency_symbol: row.currency_symbol || 'ج.م',
    availability_text: isDigital
      ? 'متاح فورًا'
      : isAvailable
        ? `متوفر ${stock ?? 0} نسخة`
        : 'غير متوفر',
    weight_kg: row.weight_kg == null ? null : toNumber(row.weight_kg),
  };
}

export function formatMoney(value: number, currencySymbol: string) {
  return `${Number(value || 0).toLocaleString('ar-EG')} ${currencySymbol}`;
}

/**
 * A book's price as a card shows it: the cheapest edition, with "يبدأ من" when there is more than one,
 * and the price before the discount when it is on offer (struck through beside it).
 */
export function catalogPriceParts(product: ProductItem) {
  const several = product.variant_count > 1 || product.min_price !== product.max_price;
  return {
    prefix: several ? 'يبدأ من' : '',
    now: formatMoney(product.min_price || product.starting_price, product.currency_symbol),
    was: product.compare_at_price ? formatMoney(product.compare_at_price, product.currency_symbol) : null,
  };
}

export function formatCatalogPrice(product: ProductItem) {
  const { prefix, now } = catalogPriceParts(product);
  return prefix ? `${prefix} ${now}` : now;
}

// The dashboard uploads the logo to a fixed storage path (upsert, same
// filename every time — see DarAlfath_Dash's LogoContext), so the URL
// itself never changes when the admin replaces the image; only the file's
// bytes do. Storage sets a 1h cacheControl on that path, so without a
// cache-busting query param a customer whose browser (or a CDN) already
// cached the old bytes would keep seeing the old logo for up to an hour
// after an admin update. Same `?v=<updated_at>` trick the dashboard uses.
function withLogoVersion(url: string | null | undefined, updatedAt: string | null | undefined) {
  if (!url) return null;
  const v = updatedAt ? new Date(updatedAt).getTime() : Date.now();
  return `${url}${url.includes('?') ? '&' : '?'}v=${v}`;
}

export function useStoreSettings() {
  return useQuery({
    queryKey: ['store-settings'],
    queryFn: async (): Promise<StoreSettings> => {
      if (!isSupabaseConfigured) return fallbackSettings;

      try {
        const { data, error } = await supabase
          .from('store_settings')
          .select('store_name, store_description, store_email, store_phone, store_address, seo_title, seo_description, seo_keywords, default_shipping_cost, free_shipping_threshold, default_shipping_company_id, logo_url, updated_at, facebook_url, instagram_url, whatsapp_url, youtube_url, website_url, footer_tagline, footer_tagline_align')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error || !data) return fallbackSettings;
        const { updated_at, ...rest } = data as typeof data & { updated_at?: string | null };
        return { ...fallbackSettings, ...rest, logo_url: withLogoVersion(data.logo_url, updated_at) };
      } catch {
        return fallbackSettings;
      }
    },
  });
}

/** The real governorate+weight shipping quote — mirrors, field for field,
 *  the same lookup create-storefront-order and initiate-paymob-payment run
 *  server-side right before charging the customer (see the comment there:
 *  "لا نثق بقيمة العميل"). Checkout was showing a flat estimate the whole
 *  time regardless of which governorate the customer picked, then charging
 *  a different, governorate-real amount at payment time — this hook is
 *  what lets the displayed number match the charged one. Returns null
 *  (not 0) when no rate row covers this exact combination, so the caller
 *  can fall back to the flat rate exactly like the server does — this is
 *  a display quote only, never trusted for the actual charge either. */
export function useShippingRate(
  companyId: string | null | undefined,
  governorate: string | null | undefined,
  weightKg: number
) {
  const gov = (governorate ?? '').trim();

  return useQuery({
    queryKey: ['shipping-rate', companyId ?? 'none', gov || 'none', weightKg],
    enabled: Boolean(isSupabaseConfigured && companyId && gov),
    queryFn: async (): Promise<number | null> => {
      if (!companyId || !gov) return null;
      const { data, error } = await supabase
        .from('shipping_rates')
        .select('price')
        .eq('shipping_company_id', companyId)
        .eq('governorate', gov)
        .eq('is_active', true)
        .lte('weight_from_kg', weightKg)
        .or(`weight_to_kg.is.null,weight_to_kg.gte.${weightKg}`)
        .order('weight_from_kg', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error || !data || data.price == null) return null;
      return Number(data.price);
    },
  });
}

export function useProducts() {
  const { selectedCountry } = useCountry();
  const countryCode = selectedCountry?.code || undefined;
  // while the dashboard edits «ترتيب الكتب», its unsaved numbers replace the saved ones
  const orderDraft = useBookOrderPreview();
  const applyDraft = useMemo(
    () => (orderDraft ? (rows: ProductItem[]): ProductItem[] => rows.map((p) => ({ ...p, display_rank: orderDraft[p.product_id] ?? null })) : undefined),
    [orderDraft],
  );

  return useQuery<ProductItem[], Error, ProductItem[]>({
    queryKey: ['products-public-catalog', countryCode ?? 'all'],
    queryFn: async (): Promise<ProductItem[]> => {
      if (!isSupabaseConfigured) return [];

      try {
        let query = supabase
          .from('products_public_catalog')
          .select('*')
          .order('title', { ascending: true });

        if (countryCode) {
          query = query.eq('country_code', countryCode);
        }

        const [{ data, error }, { data: statsRows }, orderRows] = await Promise.all([
          query,
          supabase.from('product_review_stats').select('product_id, reviews_count, avg_rating'),
          // «ترتيب الكتب»: a shop that has not numbered its books (or a database before the table) reads as no numbers at all
          supabase.from('book_display_order').select('product_id, display_rank').limit(5000).then(
            ({ data: rows, error: orderError }) => (orderError ? [] : rows ?? []),
            () => [],
          ),
        ]);
        if (error || !data) return [];
        const ranks = ranksFromRows(orderRows);

        const statsMap = new Map<string, ReviewStats>(
          (statsRows ?? []).map((s: { product_id: string; reviews_count: number; avg_rating: number }) => [
            s.product_id,
            { avg_rating: s.avg_rating, reviews_count: s.reviews_count },
          ])
        );

        return (data as PublicCatalogRow[]).map((row) => ({
          ...normalizeProduct(row, statsMap.get(row.product_id)),
          display_rank: ranks.get(row.product_id) ?? null,
        }));
      } catch {
        return [];
      }
    },
    select: applyDraft,
  });
}

/* ── Additional categories a product also shows under ────────────────
 * Beyond each product's single required category_id (already covered
 * by products_public_catalog's category_slug), a book can be tagged
 * into extra categories too — same additive shape as product_series.
 * product_categories has its own public SELECT policy, so this reads
 * it directly rather than needing a view. */
export function useProductExtraCategorySlugs() {
  return useQuery({
    queryKey: ['product-extra-category-slugs'],
    queryFn: async (): Promise<Map<string, Set<string>>> => {
      if (!isSupabaseConfigured) return new Map();

      const { data, error } = await supabase
        .from('product_categories')
        .select('product_id, categories(slug)');

      if (error || !data) return new Map();

      const map = new Map<string, Set<string>>();
      // The untyped supabase client (no generated Database type) infers
      // every embedded relation as an array by default, regardless of
      // actual FK cardinality — but product_categories.category_id is a
      // plain belongs-to FK, so PostgREST embeds `categories` as a single
      // object per row at runtime. `as unknown as` bridges that gap (TS's
      // own suggested escape hatch for a type it can't verify).
      for (const row of data as unknown as { product_id: string; categories: { slug: string | null } | null }[]) {
        const slug = row.categories?.slug;
        if (!slug) continue;
        if (!map.has(row.product_id)) map.set(row.product_id, new Set());
        map.get(row.product_id)!.add(slug);
      }
      return map;
    },
  });
}

/** Every real category's display name, keyed by slug — a direct read of
 *  the categories table itself, unlike useCategories() above (which only
 *  ever sees a category through some product's PRIMARY category_id). A
 *  category that's only ever used as an ADDITIONAL category — never
 *  anyone's primary — is invisible to that derivation entirely, which
 *  showed up as a raw slug instead of a name in Header's series↷category
 *  nav (e.g. "سلسلة علم بالقلم", never a primary category for any product
 *  yet, only reachable via product_categories). */
export function useAllCategoryNames() {
  return useQuery({
    queryKey: ['all-category-names'],
    queryFn: async (): Promise<Map<string, string>> => {
      if (!isSupabaseConfigured) return new Map();

      const { data, error } = await supabase.from('categories').select('slug, name');
      if (error || !data) return new Map();

      return new Map(
        (data as { slug: string | null; name: string }[])
          .filter((row): row is { slug: string; name: string } => !!row.slug)
          .map((row) => [row.slug, row.name])
      );
    },
  });
}

export function useCategories() {
  const productsQuery = useProducts();

  const categories = useMemo(() => {
    const map = new Map<string, CategoryItem>();
    for (const product of productsQuery.data ?? []) {
      if (!product.category_slug || !product.category_name) continue;
      map.set(product.category_slug, {
        id: product.category_slug,
        name: product.category_name,
        slug: product.category_slug,
      });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [productsQuery.data]);

  return { ...productsQuery, data: categories };
}

/** Real book_series rows (what the dashboard's "إدارة السلاسل" manages) —
 *  not to be confused with the category-derived groupings below. RLS
 *  (series_anon_select) already scopes this to is_active=true for anon. */
export function useSeries({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['book-series'],
    enabled,
    queryFn: async (): Promise<SeriesItem[]> => {
      if (!isSupabaseConfigured) return [];

      const { data, error } = await supabase
        .from('book_series')
        .select('id, name, description, cover_url, sort_order, product_series(product_id)')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });

      if (error) throw error;

      return ((data ?? []) as { id: string; name: string; description: string | null; cover_url: string | null; product_series: { product_id: string }[] }[])
        .map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          cover_url: row.cover_url,
          products_count: (row.product_series ?? []).length,
          product_ids: (row.product_series ?? []).map((ps) => ps.product_id),
        }));
    },
  });
}

/** Product ids belonging to one series — used to filter the books page
 *  when arriving via a series/department card, since the public catalog
 *  view products come from doesn't carry series info on the row itself. */
export function useSeriesProductIds(seriesId: string | null) {
  return useQuery({
    queryKey: ['series-product-ids', seriesId],
    enabled: !!seriesId && isSupabaseConfigured,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase
        .from('product_series')
        .select('product_id')
        .eq('series_id', seriesId!);

      if (error) throw error;
      return ((data ?? []) as { product_id: string }[]).map((row) => row.product_id);
    },
  });
}

/** The books inside a bundle, for the bundle's own page. Read through the
 *  curated bundle_contents_public view rather than the locked bundle_items
 *  table. It also covers books hidden from sale on their own, which the
 *  public catalog leaves out. */
export function useBundleContents(bundleProductId?: string, enabled = true) {
  return useQuery({
    queryKey: ['bundle-contents', bundleProductId ?? 'missing'],
    enabled: Boolean(isSupabaseConfigured && bundleProductId && enabled),
    queryFn: async (): Promise<BundleContentItem[]> => {
      const { data, error } = await supabase
        .from('bundle_contents_public')
        .select('bundle_variant_id, product_id, variant_id, quantity, sort_order, title, author, cover_url, variant_name, is_active')
        .eq('bundle_product_id', bundleProductId!)
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as BundleContentItem[];
    },
  });
}

export function useProductDetails(productId?: string) {
  const productsQuery = useProducts();
  const product = useMemo(
    () => (productsQuery.data ?? []).find((item) => item.product_id === productId) ?? null,
    [productsQuery.data, productId]
  );

  return { ...productsQuery, data: product };
}

/* ── Customer comments ────────────────────────────────────────────────
 * Anyone can leave one (a name, a rating, the comment); it shows once the store approves it in the
 * dashboard. What comes back here is the approved ones, plus the signed-in customer's own while it
 * waits (product_reviews' RLS). Sent through the submit-review edge function, which saves it as
 * pending; a signed-in customer has one per book, and sending again edits it. */
export interface ProductReview {
  id: string;
  product_id: string;
  user_id: string | null;
  reviewer_name: string;
  rating: number;
  comment: string | null;
  status: 'pending' | 'approved' | 'hidden';
  is_verified_buyer: boolean;
  created_at: string;
  updated_at: string;
}

export function useProductReviews(productId?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['product-reviews', productId ?? 'missing', user?.id ?? 'anon'],
    enabled: Boolean(productId),
    queryFn: async (): Promise<ProductReview[]> => {
      if (!isSupabaseConfigured || !productId) return [];
      const { data, error } = await supabase
        .from('product_reviews')
        .select('id, product_id, user_id, reviewer_name, rating, comment, status, is_verified_buyer, created_at, updated_at')
        .eq('product_id', productId)
        .order('created_at', { ascending: false });
      if (error || !data) return [];
      return data as ProductReview[];
    },
  });
}

export interface SubmitReviewInput {
  productId: string;
  reviewerName: string;
  rating: number;
  comment: string;
  turnstileToken?: string;
  /** The field people can't see (a script fills it in). */
  website?: string;
}

export function useSubmitProductReview() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (input: SubmitReviewInput) => {
      const { data, error } = await supabase.functions.invoke('submit-review', {
        body: {
          product_id: input.productId,
          reviewer_name: input.reviewerName.trim(),
          rating: input.rating,
          comment: input.comment.trim(),
          turnstileToken: input.turnstileToken || null,
          website: input.website || '',
        },
      });
      if (error) {
        // The function's own Arabic message, when it sent one.
        let message = 'تعذّر إرسال التعليق. حاول مرة أخرى بعد قليل.';
        try {
          const body = await (error as { context?: Response }).context?.json();
          if (body?.error) message = String(body.error);
        } catch { /* keep the general message */ }
        throw new Error(message);
      }
      return data as { ok: boolean; status: string };
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['product-reviews', vars.productId] });
    },
  });
}

export function useDeleteProductReview() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (input: { id: string; productId: string }) => {
      const { error } = await supabase.from('product_reviews').delete().eq('id', input.id);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['product-reviews', vars.productId] });
      qc.invalidateQueries({ queryKey: ['products-public-catalog'] });
    },
  });
}

/**
 * The copies and prices that go into a book's structured data (Google's «offers»): always the
 * store's home market (Egypt), whatever country the visitor picked or was detected in, so a
 * crawler that runs the page in another country still reads the same offer the server sent.
 */
export function useProductSeoVariants(productId?: string) {
  return useQuery({
    queryKey: ['product-variants-seo', productId ?? 'missing'],
    enabled: Boolean(productId),
    queryFn: async (): Promise<SeoVariantPrice[]> => {
      if (!isSupabaseConfigured) return [];
      try {
        const { data, error } = await supabase
          .from('product_variants_public')
          .select('is_digital, is_available, available_stock, country_code, currency, price, new_price')
          .eq('product_id', productId)
          .eq('country_code', 'EG');
        return error || !data ? [] : (data as SeoVariantPrice[]);
      } catch {
        return [];
      }
    },
  });
}

export function useProductVariants(productId?: string) {
  const { selectedCountry } = useCountry();
  const countryCode = selectedCountry?.code || undefined;

  return useQuery({
    queryKey: ['product-variants-public', productId ?? 'missing', countryCode ?? 'all'],
    enabled: Boolean(productId),
    queryFn: async (): Promise<ProductVariantItem[]> => {
      if (!isSupabaseConfigured) return [];

      try {
        let query = supabase
          .from('product_variants_public')
          .select('*')
          .eq('product_id', productId);

        if (countryCode) {
          query = query.eq('country_code', countryCode);
        }

        const { data, error } = await query;
        if (error || !data) return [];

        return (data as PublicVariantRow[]).map(normalizeVariant);
      } catch {
        return [];
      }
    },
  });
}

/**
 * Every category a book belongs to: its own category first, then the extra ones it is also
 * tagged into (product_categories), named from the categories table. An extra whose name
 * isn't known yet is left out rather than shown as a raw slug.
 */
export function categoriesOfProduct(
  product: Pick<ProductItem, 'id' | 'category_slug' | 'category_name' | 'category'>,
  extraSlugs: Map<string, Set<string>> | undefined,
  names: Map<string, string> | undefined,
): CategoryItem[] {
  const result: CategoryItem[] = [];
  const seen = new Set<string>();
  if (product.category_slug) {
    const slug = product.category_slug;
    seen.add(slug);
    result.push(product.category ?? { id: slug, name: product.category_name || names?.get(slug) || slug, slug });
  }
  const extras = [...(extraSlugs?.get(product.id) ?? [])]
    .filter((slug) => !seen.has(slug) && names?.has(slug))
    .map((slug): CategoryItem => ({ id: slug, name: names!.get(slug)!, slug }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  return [...result, ...extras];
}

/** The categories of one book, for its page: see categoriesOfProduct. */
export function useProductCategories(product?: ProductItem | null) {
  const { data: extraSlugs } = useProductExtraCategorySlugs();
  const { data: names } = useAllCategoryNames();
  return useMemo(
    () => (product ? categoriesOfProduct(product, extraSlugs, names) : []),
    [product, extraSlugs, names],
  );
}

/**
 * The books of each category, for the home page's rows. A book is in every category it is
 * tagged into, not just its own, and a row holds all of its category's books (it scrolls
 * sideways). `limitPerCategory` is only for callers that really want a preview.
 */
export function useHomeCategorySections(limitPerCategory = Infinity) {
  const productsQuery = useProducts();
  const { data: extraSlugs } = useProductExtraCategorySlugs();
  const { data: names } = useAllCategoryNames();

  const sections = useMemo(() => {
    const grouped = new Map<string, { category: CategoryItem; products: ProductItem[] }>();
    const products = productsQuery.data ?? [];

    // Own categories first, in the order they are first met: the rows keep their usual order.
    for (const product of products) {
      const id = product.category_slug || 'general';
      const category = product.category || { id, name: product.category_name || 'كتب مختارة', slug: id };
      const current = grouped.get(id) ?? { category, products: [] };
      current.products.push(product);
      grouped.set(id, current);
    }

    // Then the extra categories: the book also goes into each of those rows (and a category
    // that is only ever an extra gets a row after the others).
    for (const product of products) {
      const own = product.category_slug || 'general';
      for (const category of categoriesOfProduct(product, extraSlugs, names)) {
        if (category.id === own) continue;
        const current = grouped.get(category.id) ?? { category, products: [] };
        current.products.push(product);
        grouped.set(category.id, current);
      }
    }

    return Array.from(grouped.values()).map((entry) => ({
      ...entry,
      products: Number.isFinite(limitPerCategory) ? entry.products.slice(0, limitPerCategory) : entry.products,
    }));
  }, [productsQuery.data, extraSlugs, names, limitPerCategory]);

  return { ...productsQuery, data: sections };
}


/**
 * Every edition on sale in the selected country, by book: what a card needs to put a book sold in one
 * edition straight in the cart, or to offer the editions for a quick buy. One read for the whole
 * catalog (in pages, so a growing catalog is never cut short), shared by every card. Null when it
 * couldn't be read: cards then just link to the book.
 */
export function useCatalogVariants() {
  const { selectedCountry } = useCountry();
  const countryCode = selectedCountry?.code || undefined;

  return useQuery({
    queryKey: ['catalog-variants', countryCode ?? 'all'],
    queryFn: async (): Promise<Map<string, ProductVariantItem[]> | null> => {
      if (!isSupabaseConfigured) return null;
      const byBook = new Map<string, ProductVariantItem[]>();
      const PAGE = 1000; // the API's page size
      for (let page = 0; page < 20; page++) {
        let query = supabase
          .from('product_variants_public')
          .select('*')
          .order('variant_id')
          .range(page * PAGE, page * PAGE + PAGE - 1);
        if (countryCode) query = query.eq('country_code', countryCode);
        const { data, error } = await query;
        if (error || !data) return null;
        for (const row of data as PublicVariantRow[]) {
          const variant = normalizeVariant(row);
          const list = byBook.get(variant.product_id);
          if (list) list.push(variant);
          else byBook.set(variant.product_id, [variant]);
        }
        if (data.length < PAGE) break;
      }
      return byBook;
    },
    staleTime: 60_000,
  });
}

/**
 * The books that can be bought right now in the selected country (at least one copy in stock, or a
 * digital copy), for the "available only" filter. Null when it couldn't be read: the filter is then
 * left out rather than hiding everything.
 */
export function useAvailableProductIds() {
  const variantsQuery = useCatalogVariants();
  const data = useMemo(() => {
    if (!variantsQuery.data) return variantsQuery.data;
    const available = new Set<string>();
    for (const [productId, variants] of variantsQuery.data) if (variants.some((v) => v.is_available)) available.add(productId);
    return available;
  }, [variantsQuery.data]);
  return { ...variantsQuery, data };
}

/** The newest books, for the home page's "وصل حديثًا" row. */
export function useNewArrivals(limit = 12) {
  const productsQuery = useProducts();
  const data = useMemo(
    () => newestFirst(productsQuery.data ?? []).slice(0, limit),
    [productsQuery.data, limit],
  );
  return { ...productsQuery, data };
}

/** The books that are on sale right now (a copy with a lower price than its list price), biggest discount first. */
export function useDiscountedProducts() {
  const productsQuery = useProducts();
  const data = useMemo(
    () =>
      (productsQuery.data ?? [])
        .filter((product) => (product.discount_percent ?? 0) > 0)
        .sort((a, b) => (b.discount_percent ?? 0) - (a.discount_percent ?? 0) || a.title.localeCompare(b.title, 'ar')),
    [productsQuery.data],
  );
  return { ...productsQuery, data };
}

export function useRelatedProducts(categorySlug?: string | null, excludedId?: string, limit = 5) {
  const productsQuery = useProducts();
  const related = useMemo(() => {
    const products = productsQuery.data ?? [];
    return products
      .filter((item) => item.product_id !== excludedId)
      .filter((item) => (categorySlug ? item.category_slug === categorySlug : true))
      .slice(0, limit);
  }, [productsQuery.data, categorySlug, excludedId, limit]);

  return { ...productsQuery, data: related };
}

export function useWishlistProducts(ids: string[]) {
  const productsQuery = useProducts();
  const items = useMemo(() => {
    const products = productsQuery.data ?? [];
    return ids.map((id) => products.find((item) => item.product_id === id)).filter(Boolean) as ProductItem[];
  }, [ids, productsQuery.data]);

  return { ...productsQuery, data: items };
}

/** A book's gallery pictures in display order, each with the edition it belongs to (see lib/productGallery). */
export function useProductImageGallery(productId?: string) {
  return useQuery({
    queryKey: ['product-gallery', productId ?? 'missing'],
    enabled: Boolean(productId),
    queryFn: async (): Promise<GalleryImage[]> => {
      if (!isSupabaseConfigured || !productId) return [];
      try {
        const { data, error } = await supabase
          .from('product_images')
          .select('url, variant_id, is_primary, sort_order')
          .eq('product_id', productId)
          .order('sort_order', { ascending: true });

        if (error || !data) return [];
        return (data as { url: string; variant_id: string | null }[])
          .filter((img) => Boolean(img.url))
          .map((img) => ({ url: img.url, variant_id: img.variant_id ?? null }));
      } catch {
        return [];
      }
    },
  });
}

export type PaymentMethodItem = {
  id: string;
  provider: string;
  method_name: string;
  config?: Record<string, unknown> | null;
};

// apple_iap / google_iap are native-app-only checkout methods (they invoke
// StoreKit / Google Play Billing's own purchase sheet) — structurally
// impossible to complete from a website, no matter how "active" the row
// is. They exist in payment_methods for the mobile app's in-app-purchase
// flow (still unbuilt — see IAP planning notes), not the website. Excluded
// at the source so the website checkout can never offer a payment option
// that can't work there.
const WEB_UNSUPPORTED_PROVIDERS = ['apple_iap', 'google_iap'];

export function usePaymentMethods() {
  return useQuery({
    queryKey: ['payment-methods'],
    queryFn: async (): Promise<PaymentMethodItem[]> => {
      if (!isSupabaseConfigured) return [];
      try {
        const { data, error } = await supabase
          .from('payment_methods')
          .select('id, provider, method_name, config')
          .eq('is_active', true)
          .not('provider', 'in', `(${WEB_UNSUPPORTED_PROVIDERS.join(',')})`)
          .order('method_name');
        if (error || !data) return [];
        return data as PaymentMethodItem[];
      } catch {
        return [];
      }
    },
  });
}

/* ── Homepage hero showcase ──────────────────────────────────────────
 * Admin-managed slides (home_hero_slides table), independent of the
 * products table — the hero can be curated before the catalog is full.
 * Only active rows are visible: RLS already filters this server-side,
 * so no client-side is_active check is needed here. */
export interface HeroSlideItem {
  id: string;
  image_url: string;
  /** Optional phone-shaped variant of the same slide — the storefront
   *  swaps to it under ~640px via a <picture> element. Falls back to
   *  image_url on every screen when the admin hasn't uploaded one. */
  image_url_mobile: string | null;
  /** Optional dark-mode variant of image_url — design can differ enough
   *  between themes that one image can't serve both. Falls back to
   *  image_url when the admin hasn't uploaded one (see HeroShowcase). */
  image_url_dark: string | null;
  /** Optional dark-mode variant of image_url_mobile. Falls back to
   *  image_url_dark, then image_url_mobile, when not set. */
  image_url_mobile_dark: string | null;
  title: string | null;
  link_url: string | null;
  sort_order: number;
}

export function useHomeHeroSlides() {
  return useQuery({
    queryKey: ['home-hero-slides'],
    queryFn: async (): Promise<HeroSlideItem[]> => {
      if (!isSupabaseConfigured) return [];

      const { data, error } = await supabase
        .from('home_hero_slides')
        .select('id, image_url, image_url_mobile, image_url_dark, image_url_mobile_dark, title, link_url, sort_order')
        .order('sort_order', { ascending: true });

      if (error) throw error;
      return (data ?? []) as HeroSlideItem[];
    },
  });
}

/* ── Homepage "من الدار" intro videos ─────────────────────────────────
 * Admin-managed (intro_videos table) — used to be 3 hardcoded entries in
 * src/data/introVideos.ts, all pointing at the same Rickroll placeholder
 * link nobody ever replaced. Only active rows are visible: RLS already
 * filters this server-side, so no client-side is_active check needed. */
export interface VideoItemRow {
  id: string;
  title: string;
  description: string | null;
  youtube_url: string;
  duration: string | null;
  sort_order: number;
}

export function useIntroVideos() {
  return useQuery({
    queryKey: ['intro-videos'],
    queryFn: async (): Promise<VideoItemRow[]> => {
      if (!isSupabaseConfigured) return [];

      const { data, error } = await supabase
        .from('intro_videos')
        .select('id, title, description, youtube_url, duration, sort_order')
        .order('sort_order', { ascending: true });

      if (error) throw error;
      return (data ?? []) as VideoItemRow[];
    },
  });
}

/* ── What the dashboard's "إدارة الإعلانات والأشرطة" page controls ─────────── */

export interface SiteContent {
  /** "كل الكتب" at the head of the category strip. */
  all_books_in_bar: boolean;
  /** The home page videos section's title. */
  intro_videos_title: string;
}

const DEFAULT_SITE_CONTENT: SiteContent = { all_books_in_bar: true, intro_videos_title: 'فيديوهات تعريفية' };

export function useSiteContent() {
  return useQuery({
    queryKey: ['site-content-settings'],
    queryFn: async (): Promise<SiteContent> => {
      if (!isSupabaseConfigured) return DEFAULT_SITE_CONTENT;
      const { data, error } = await supabase
        .from('site_content_settings')
        .select('all_books_in_bar, intro_videos_title')
        .maybeSingle();
      if (error || !data) return DEFAULT_SITE_CONTENT;
      return { ...DEFAULT_SITE_CONTENT, ...(data as Partial<SiteContent>) };
    },
    staleTime: 5 * 60_000,
  });
}

/** The books that have an e-book copy the visitor's country can buy (null while it is being read). */
export function useDigitalProductIds(): { ids: ReadonlySet<string> | null; isLoading: boolean } {
  const { data: copiesByBook, isLoading } = useCatalogVariants();
  const ids = useMemo(() => {
    if (!copiesByBook) return null;
    const set = new Set<string>();
    for (const [bookId, copies] of copiesByBook) if (copies.some((c) => c.is_digital)) set.add(bookId);
    return set;
  }, [copiesByBook]);
  return { ids, isLoading };
}

export interface FreeShippingOffer {
  /** Minimum order for free shipping on the website; 0 = no offer now. */
  threshold: number;
  title: string;
  /** When the offer stops, if it has an end date. */
  endsAt: string | null;
}

/** The website's free-shipping offer right now (shipping_offers via current_free_shipping('web')).
 *  Falls back to the old store-wide threshold while that function does not exist yet, so the cart
 *  keeps agreeing with what the server charges in either state. */
export function useFreeShippingOffer(): FreeShippingOffer {
  const { data: settings } = useStoreSettings();
  const legacy = Number(settings?.free_shipping_threshold) || 0;
  const { data } = useQuery({
    queryKey: ['free-shipping-offer', 'web'],
    queryFn: async (): Promise<FreeShippingOffer | null> => {
      if (!isSupabaseConfigured) return null;
      const { data: rows, error } = await supabase.rpc('current_free_shipping', { p_channel: 'web' });
      if (error) return null;
      const row = (Array.isArray(rows) ? rows[0] : rows) as { title?: string; min_subtotal?: number; ends_at?: string | null } | undefined;
      return row
        ? { threshold: Number(row.min_subtotal) || 0, title: row.title || 'شحن مجاني', endsAt: row.ends_at ?? null }
        : { threshold: 0, title: 'شحن مجاني', endsAt: null };
    },
    staleTime: 60_000,
  });
  return data ?? { threshold: legacy, title: 'شحن مجاني', endsAt: null };
}

/** The saved order/visibility of the top menu bar (see lib/headerNav). null = the default bar.
 *  Read on its own so a problem here never touches the rest of the content settings. */
export function useHeaderNav() {
  return useQuery({
    queryKey: ['site-header-nav'],
    queryFn: async (): Promise<unknown> => {
      if (!isSupabaseConfigured) return null;
      const { data, error } = await supabase
        .from('site_content_settings')
        .select('header_nav')
        .maybeSingle();
      if (error || !data) return null;
      return (data as { header_nav: unknown }).header_nav ?? null;
    },
    staleTime: 5 * 60_000,
  });
}

export interface AnnouncementItem {
  id: string;
  message: string;
  link_url: string | null;
}

export function useProductMetadata(productId?: string) {
  return useQuery({
    queryKey: ['product-metadata', productId],
    enabled: isSupabaseConfigured && Boolean(productId),
    queryFn: async () => {
      const { data, error } = await supabase.from('product_metadata_public')
        .select('publisher, page_count, publication_year').eq('product_id', productId!).maybeSingle();
      if (error) return null;
      return data as { publisher: string | null; page_count: number | null; publication_year: number | null } | null;
    },
    staleTime: 5 * 60_000,
  });
}

/** The messages in the strip under the header: only live ones reach here (on, and inside their dates). */
/** The strip as the visitor last saw it: drawn at once on the next page, so it does not push the page down when it arrives. */
const ANNOUNCEMENTS_CACHE = 'dar-announcements-v1';

function cachedAnnouncements(): AnnouncementItem[] | undefined {
  try {
    const stored = JSON.parse(window.localStorage.getItem(ANNOUNCEMENTS_CACHE) ?? 'null') as unknown;
    return Array.isArray(stored)
      ? stored.filter((item): item is AnnouncementItem => !!item && typeof (item as AnnouncementItem).id === 'string' && typeof (item as AnnouncementItem).message === 'string')
      : undefined;
  } catch {
    return undefined;
  }
}

export function useAnnouncements() {
  return useQuery({
    queryKey: ['site-announcements'],
    queryFn: async (): Promise<AnnouncementItem[]> => {
      if (!isSupabaseConfigured) return [];
      const { data, error } = await supabase
        .from('site_announcements')
        .select('id, message, link_url')
        .in('audience', ['all', 'web'])
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error || !data) return [];
      try {
        window.localStorage.setItem(ANNOUNCEMENTS_CACHE, JSON.stringify(data));
      } catch {
        /* storage full or blocked: the strip just arrives late, as before */
      }
      return data as AnnouncementItem[];
    },
    // updatedAt 0: what was cached is shown straight away but counts as stale, so it is fetched again at once
    initialData: cachedAnnouncements,
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
  });
}

/**
 * The categories the strip under the header shows, in order: those with books in them (as their
 * own category or an extra one), minus any switched off in the dashboard; the ones given a place
 * first, the rest after them alphabetically.
 */
export function useCategoryBar({ enabled = true }: { enabled?: boolean } = {}) {
  const productsQuery = useProducts();
  const { data: extraSlugs } = useProductExtraCategorySlugs();
  const settingsQuery = useQuery({
    queryKey: ['category-bar'],
    enabled,
    queryFn: async () => {
      if (!isSupabaseConfigured) return { categories: [], items: [] };
      const [cats, items] = await Promise.all([
        supabase.from('categories').select('id, slug, name'),
        supabase.from('category_bar_items').select('category_id, is_visible, sort_order'),
      ]);
      return {
        categories: (cats.data ?? []) as { id: string; slug: string | null; name: string }[],
        items: (items.data ?? []) as { category_id: string; is_visible: boolean; sort_order: number }[],
      };
    },
    staleTime: 5 * 60_000,
  });

  const data = useMemo(() => {
    const withBooks = new Set<string>();
    for (const product of productsQuery.data ?? []) {
      if (product.category_slug) withBooks.add(product.category_slug);
      extraSlugs?.get(product.product_id)?.forEach((slug) => withBooks.add(slug));
    }
    const placed = new Map((settingsQuery.data?.items ?? []).map((item) => [item.category_id, item]));
    return (settingsQuery.data?.categories ?? [])
      .filter((c): c is { id: string; slug: string; name: string } => Boolean(c.slug) && withBooks.has(c.slug!))
      .filter((c) => placed.get(c.id)?.is_visible !== false)
      .sort((a, b) => {
        const pa = placed.get(a.id);
        const pb = placed.get(b.id);
        if (pa && pb) return pa.sort_order - pb.sort_order;
        if (pa) return -1;
        if (pb) return 1;
        return a.name.localeCompare(b.name, 'ar');
      })
      .map((c): CategoryItem => ({ id: c.slug, slug: c.slug, name: c.name.trim() }));
  }, [productsQuery.data, extraSlugs, settingsQuery.data]);

  return { data, isLoading: productsQuery.isLoading || settingsQuery.isLoading };
}

export interface FeatureBoxItem {
  id: string;
  title: string;
  description: string | null;
  icon_key: string | null;
  image_url: string | null;
}

/** The boxes above the footer. Throws when they can't be read, so the page can fall back to its own four. */
export function useFeatureBoxes() {
  return useQuery({
    queryKey: ['home-feature-boxes'],
    queryFn: async (): Promise<FeatureBoxItem[]> => {
      if (!isSupabaseConfigured) throw new Error('offline');
      const { data, error } = await supabase
        .from('home_feature_boxes')
        .select('id, title, description, icon_key, image_url')
        .order('sort_order', { ascending: true });
      if (error || !data) throw error ?? new Error('no data');
      return data as FeatureBoxItem[];
    },
    retry: 1,
    staleTime: 5 * 60_000,
  });
}

/** The "الأكثر مبيعًا" row: the books picked in the dashboard, in its order, that are on sale here. */
export function useBestSellers() {
  const productsQuery = useProducts();
  const picksQuery = useQuery({
    queryKey: ['home-best-sellers'],
    queryFn: async (): Promise<string[]> => {
      if (!isSupabaseConfigured) return [];
      const { data, error } = await supabase
        .from('home_best_sellers')
        .select('product_id')
        .order('sort_order', { ascending: true });
      if (error || !data) return [];
      return (data as { product_id: string }[]).map((row) => row.product_id);
    },
    staleTime: 5 * 60_000,
  });
  const data = useMemo(() => {
    const byId = new Map((productsQuery.data ?? []).map((p) => [p.product_id, p]));
    return (picksQuery.data ?? []).map((id) => byId.get(id)).filter((p): p is ProductItem => Boolean(p));
  }, [productsQuery.data, picksQuery.data]);
  return { data, isLoading: productsQuery.isLoading || picksQuery.isLoading };
}
