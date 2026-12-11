export interface StoreSettings {
  store_name: string;
  store_description: string;
  store_email: string;
  store_phone: string;
  store_address: string;
  seo_title?: string | null;
  seo_description?: string | null;
  seo_keywords?: string | null;
  default_shipping_cost?: number | null;
  free_shipping_threshold?: number | null;
  /** Which shipping company's rate table (shipping_rates) drives the real
   *  governorate+weight shipping quote — see useShippingRate. */
  default_shipping_company_id?: string | null;
  /** Admin-uploaded store logo (store_settings.logo_url via the dashboard's
   *  Settings page) — already cache-busted with a `?v=` from updated_at by
   *  the hook. Null means no custom logo uploaded; callers fall back to the
   *  static bundled logo file. */
  logo_url?: string | null;
  facebook_url?: string | null;
  instagram_url?: string | null;
  whatsapp_url?: string | null;
  youtube_url?: string | null;
  website_url?: string | null;
  /** The footer's line under the logo (الإعدادات → إعدادات المتجر); empty means the store's own line. */
  footer_tagline?: string | null;
  /** How the footer paragraph sits (set in the dashboard): start, center or justify. */
  footer_tagline_align?: 'start' | 'center' | 'justify' | null;
}

export interface CountryItem {
  id: string;
  name: string;
  code: string;
  currency: string;
  currency_symbol: string;
  is_active?: boolean;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug?: string | null;
}

export interface SeriesItem {
  id: string;
  name: string;
  slug?: string | null;
  description?: string | null;
  cover_url?: string | null;
  products_count?: number;
  /** Member product ids — lets a consumer derive per-series groupings
   *  (e.g. Header's series→category nav) without a second query. */
  product_ids?: string[];
}

export interface ProductVariantItem {
  id: string;
  variant_id: string;
  product_id: string;
  title: string;
  variant_name: string;
  variant_type: string;
  format: string;
  sku?: string | null;
  price: number;
  base_price?: number | null;
  sale_price?: number | null;
  display_price: number;
  compare_at_price?: number | null;
  is_default?: boolean;
  is_digital: boolean;
  is_available: boolean;
  available_stock?: number | null;
  country_code?: string | null;
  currency?: string | null;
  currency_symbol: string;
  availability_text?: string;
  /** Shipping weight in kg — null only for the rare pre-migration row that
   *  slipped past the DB default. */
  weight_kg?: number | null;
}

export interface ProductItem {
  id: string;
  product_id: string;
  title: string;
  author: string;
  description?: string | null;
  /** The book's ISBN as the catalog has it (structured data only). */
  isbn?: string | null;
  cover_url?: string | null;
  main_image_url?: string | null;
  images?: string[];
  type: string;
  base_price: number;
  sale_price?: number | null;
  display_price: number;
  min_price: number;
  max_price: number;
  starting_price: number;
  compare_at_price?: number | null;
  discount_percent?: number | null;
  category_id?: string | null;
  category_name?: string | null;
  category_slug?: string | null;
  category?: CategoryItem | null;
  series_id?: string | null;
  series?: SeriesItem | null;
  country_code?: string | null;
  currency?: string | null;
  currency_symbol: string;
  country_id?: string | null;
  /** Real average rating from product_reviews (via product_review_stats).
   *  null when the product has no reviews yet — never fabricate a value. */
  rating: number | null;
  reviews_count: number;
  variant_count: number;
  variants: ProductVariantItem[];
  /** A bundle (مجموعة) of other books. Its single variant's price, stock
   *  and weight are all derived from those books by the database. */
  is_bundle?: boolean;
  /** When the book was added to the catalog (what "وصل حديثًا" and the newest-first sort go by). */
  created_at?: string | null;
  /** The shop-wide «ترتيب الكتب» number (1 = first) from the dashboard; null/absent = no number, so the book follows every numbered one. */
  display_rank?: number | null;
}

/** One book inside a bundle, as shown on the bundle's page. */
export interface BundleContentItem {
  /** The bundle copy (e.g. ورق عادي / مقاس 24*17) this book belongs to. */
  bundle_variant_id: string;
  product_id: string;
  variant_id: string;
  quantity: number;
  sort_order: number;
  title: string;
  author?: string | null;
  cover_url?: string | null;
  variant_name?: string | null;
  /** false = not sold on its own (only inside bundles) — no page to link to. */
  is_active: boolean;
}

export interface VideoItem {
  id: string;
  title: string;
  description: string;
  youtubeUrl: string;
  duration: string;
}

export interface PolicySubsection {
  heading: string;
  paragraphs?: string[];
  points?: string[];
}

export interface PolicySection {
  id: string;
  title: string;
  description: string;
  subsections: PolicySubsection[];
}
