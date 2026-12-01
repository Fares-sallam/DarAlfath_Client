// The blocks of the home page (the website's, and the app's), top to bottom, as the dashboard's «الصفحة الرئيسية» lays them
// out: the standard blocks and any category shelves, in ONE order, each with show / hide, its own title and line under it,
// and how many books it holds. Besides the standard blocks and the category shelves there are three kinds of block the
// owner adds: a shelf of hand-picked books, a shelf filtered by a rule (newest / on offer / e-books) and a free promo
// strip. Every block can also be scheduled (from / until), limited to some countries and to phones or computers.
// Saved in home_layout (channel 'web' or 'app'). Pure helpers, shared by the dashboard and the storefront (the app keeps
// its own copy of the same rules, services/homeLayout.ts).
import { HOME_SECTION_KEYS, type HomeSectionKey } from '@/lib/appearance';
import { SHELF_KIND } from '@/lib/homeShelves';

export type HomeChannel = 'web' | 'app';
/** A standard block: the website's seven, and two of the app's: the «المكتبة الإلكترونية» card and the «جميع الكتب» grid. */
export type HomeBlockKey = HomeSectionKey | 'ebook-library' | 'all-books';

/** The standard blocks of each channel, in the order the page had before this was adjustable. */
export const BLOCK_KEYS: Record<HomeChannel, HomeBlockKey[]> = {
  web: HOME_SECTION_KEYS,
  // «all-books» (the whole catalogue as a grid, always the last thing on the app's screen) is only switched on or off, dated and
  // titled here: its place in the list changes nothing, the app always draws it last.
  app: ['departments', 'best-sellers', 'new-arrivals', 'offers', 'ebook-library', 'categories', 'intro-videos', 'features', 'all-books'],
};

export const PAGE_STRIP_KIND = 'page-strip';
/** The blocks the owner adds: hand-picked books, books by a rule, a free promo strip (their keys are `block:<id>`). */
export const BOOK_SHELF_KIND = 'book-shelf';
export const FILTER_SHELF_KIND = 'filter-shelf';
export const PROMO_KIND = 'promo';
/** A tile for the e-book library (website only): words, an icon and colours chosen in the dashboard; it opens every e-book. */
export const LIBRARY_TILE_KIND = 'library-tile';
/** A banner of the offers that are on now (website only): which offers, how many, with a countdown and a button, set in the dashboard. */
export const OFFERS_BANNER_KIND = 'offers-banner';
export const CUSTOM_KINDS: readonly string[] = [BOOK_SHELF_KIND, FILTER_SHELF_KIND, PROMO_KIND, LIBRARY_TILE_KIND, OFFERS_BANNER_KIND];
export type BlockKind = 'standard' | typeof SHELF_KIND | typeof BOOK_SHELF_KIND | typeof FILTER_SHELF_KIND | typeof PROMO_KIND | typeof LIBRARY_TILE_KIND | typeof OFFERS_BANNER_KIND;
/** Most books a hand-picked shelf holds (the database guard says the same). */
export const MAX_PICKED_BOOKS = 40;
export const newBlockKey = (id: string) => `block:${id}`;
/** The «كتب قد تعجبك» strip on a book's page. */
export const BOOK_RELATED_KEY = 'page:book-related';

export interface BlockDefaults {
  /** the title the website uses when none is written */
  title: string;
  subtitle: string | null;
  /** how many books it holds when none is chosen (null = all of them) */
  limit: number | null;
  /** which of the three can be written in the dashboard */
  editable: ('title' | 'subtitle' | 'limit')[];
  limitLabel?: string;
}

export const BLOCK_DEFAULTS: Record<HomeBlockKey, BlockDefaults> = {
  departments: { title: 'أقسام المتجر', subtitle: null, limit: null, editable: ['title'] },
  'best-sellers': { title: 'الأكثر مبيعًا', subtitle: 'الكتب الأكثر طلبًا من قرّاء الدار', limit: null, editable: ['title', 'subtitle', 'limit'], limitLabel: 'عدد الكتب' },
  'new-arrivals': { title: 'وصل حديثًا', subtitle: 'أحدث إصدارات الدار', limit: 12, editable: ['title', 'subtitle', 'limit'], limitLabel: 'عدد الكتب' },
  offers: { title: 'عروض وخصومات', subtitle: 'كتب بسعر أقل من سعرها المعتاد', limit: null, editable: ['title', 'subtitle', 'limit'], limitLabel: 'عدد الكتب' },
  categories: { title: 'صفوف التصنيفات', subtitle: null, limit: 3, editable: ['limit'], limitLabel: 'عدد الرفوف التلقائية' },
  'ebook-library': { title: 'المكتبة الإلكترونية', subtitle: 'كتب إلكترونية تقرأها فورًا على جوالك', limit: null, editable: ['title', 'subtitle'] },
  'intro-videos': { title: 'فيديوهات تعريفية', subtitle: 'مقاطع مختارة من دار الفتح', limit: null, editable: ['title', 'subtitle'] },
  features: { title: 'مربعات المزايا', subtitle: null, limit: null, editable: [] },
  'all-books': { title: 'جميع الكتب', subtitle: null, limit: null, editable: ['title'] },
};

/** What a standard block is called and does, for the dashboard's list. */
export const BLOCK_META: Record<HomeBlockKey, { label: string; hint: string }> = {
  departments: { label: 'السلاسل (الأقسام السريعة)', hint: 'بطاقات السلاسل تحت البانر مباشرة' },
  'best-sellers': { label: 'الأكثر مبيعًا', hint: 'الكتب اللي اخترتها في «إدارة الإعلانات والأشرطة»' },
  'new-arrivals': { label: 'وصل حديثًا', hint: 'أحدث إصدارات الدار' },
  offers: { label: 'عروض وخصومات', hint: 'الكتب المخفّضة، وتظهر لما يبقى عندك 3 منها على الأقل' },
  'ebook-library': { label: 'المكتبة الإلكترونية', hint: 'كارت بيفتح الكتب الإلكترونية، بيظهر لما يبقى فيه كتاب إلكتروني' },
  categories: { label: 'صفوف التصنيفات التلقائية', hint: 'صف لكل تصنيف من أول التصنيفات (بتسكت لما تختار رفوف بنفسك)' },
  'intro-videos': { label: 'فيديوهات «من الدار»', hint: 'المقاطع التعريفية' },
  features: { label: 'مربعات المزايا', hint: 'الشحن والدفع والضمان' },
  'all-books': { label: 'جميع الكتب (آخر الصفحة)', hint: 'كل كتب المتجر في شبكة أسفل التطبيق. اقفلها لو عايز التطبيق يعرض التصنيفات والسلاسل بس. ترتيبها ثابت: دايمًا في الآخر. بتشتغل في نسخة التطبيق الأحدث بس' },
};

/** The standard text and count of a block in a channel (the app draws four automatic category shelves, the website three). */
export function blockDefaults(key: HomeBlockKey, channel: HomeChannel = 'web'): BlockDefaults {
  const base = BLOCK_DEFAULTS[key];
  return key === 'categories' && channel === 'app' ? { ...base, limit: 4 } : base;
}

export type Devices = 'all' | 'mobile' | 'desktop';

/** When, where and on what a block shows besides being switched on. The app has no countries and always counts as a phone. */
export interface BlockWindow {
  /** ISO time the block starts showing (null = from the start) */
  startsAt: string | null;
  /** ISO time it stops (null = never) */
  endsAt: string | null;
  /** two-letter country codes it shows in (null = every country) */
  countries: string[] | null;
  devices: Devices;
}

export const ALWAYS: BlockWindow = { startsAt: null, endsAt: null, countries: null, devices: 'all' };

/** A saved row of home_layout. The last five fields are optional so rows written before they existed still fit. */
export interface HomeLayoutRow {
  section_key: string;
  kind: string;
  node_id: string | null;
  title_ar: string | null;
  subtitle_ar: string | null;
  item_limit: number | null;
  visible: boolean;
  sort_order: number;
  starts_at?: string | null;
  ends_at?: string | null;
  countries?: string[] | null;
  devices?: string | null;
  config?: Record<string, unknown> | null;
}

export interface HomeBlock {
  /** the row's key: the section's name, `shelf:<node id>` or `block:<id>` */
  key: string;
  /** the standard block it is, or null for any other kind */
  std: HomeBlockKey | null;
  /** what kind of block: a standard one, a category shelf, hand-picked books, books by a rule, or a promo strip */
  kind: BlockKind;
  /** the settings of the owner-added kinds (book ids, the rule, the promo's picture / link / button / tone) */
  config: Record<string, unknown>;
  window: BlockWindow;
  nodeId: string | null;
  title: string | null;
  subtitle: string | null;
  limit: number | null;
  visible: boolean;
  sortOrder: number;
  /** false for a standard block no row exists for yet (it is shown with its defaults) */
  saved: boolean;
}

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const asDevices = (v: unknown): Devices => (v === 'mobile' || v === 'desktop' ? v : 'all');
const asIso = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Date.parse(v)) ? v : null);

/** The window a saved row carries (anything unreadable counts as «always»). */
export function windowOf(row: Pick<HomeLayoutRow, 'starts_at' | 'ends_at' | 'countries' | 'devices'>): BlockWindow {
  const countries = Array.isArray(row.countries)
    ? [...new Set(row.countries.filter((c): c is string => typeof c === 'string').map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))]
    : [];
  return { startsAt: asIso(row.starts_at), endsAt: asIso(row.ends_at), countries: countries.length > 0 ? countries : null, devices: asDevices(row.devices) };
}

const isStd = (key: string, channel: HomeChannel = 'web'): key is HomeBlockKey => (BLOCK_KEYS[channel] as string[]).includes(key);

/** Whether the saved rows hold a layout the website can follow (at least one standard block). */
export function hasHomeLayout(rows: readonly HomeLayoutRow[], channel: HomeChannel = 'web'): boolean {
  return rows.some((r) => r.kind === r.section_key && isStd(r.section_key, channel));
}

/**
 * Every block in the order the page draws them: the saved standard blocks and shelves by their numbers; a standard block
 * with no row yet goes at the end (shown, with its defaults) — nothing is ever missing from the list.
 */
export function resolveHomeBlocks(rows: readonly HomeLayoutRow[], channel: HomeChannel = 'web'): HomeBlock[] {
  const blocks: HomeBlock[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const standard = row.kind === row.section_key && isStd(row.section_key, channel);
    if (!standard && row.kind !== SHELF_KIND && !CUSTOM_KINDS.includes(row.kind)) continue;
    if (seen.has(row.section_key)) continue;
    seen.add(row.section_key);
    blocks.push({
      key: row.section_key, std: standard ? (row.section_key as HomeBlockKey) : null,
      kind: standard ? 'standard' : (row.kind as BlockKind), config: isPlain(row.config) ? row.config : {}, window: windowOf(row),
      nodeId: row.node_id,
      title: row.title_ar?.trim() || null, subtitle: row.subtitle_ar?.trim() || null, limit: row.item_limit,
      visible: row.visible, sortOrder: row.sort_order, saved: true,
    });
  }
  blocks.sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
  let next = blocks.length === 0 ? 0 : Math.max(...blocks.map((b) => b.sortOrder)) + 1;
  for (const key of BLOCK_KEYS[channel]) {
    if (seen.has(key)) continue;
    blocks.push({ key, std: key, kind: 'standard', config: {}, window: ALWAYS, nodeId: null, title: null, subtitle: null, limit: null, visible: true, sortOrder: next++, saved: false });
  }
  return blocks;
}

/** The rows to save for a list of blocks in a new order: each gets its place number. */
export function rowsFor(blocks: readonly HomeBlock[]): HomeLayoutRow[] {
  return blocks.map((b, index) => ({
    section_key: b.key,
    kind: b.std ?? b.kind,
    node_id: b.nodeId,
    title_ar: b.title,
    subtitle_ar: b.subtitle,
    item_limit: b.limit,
    visible: b.visible,
    sort_order: index,
    starts_at: b.window.startsAt,
    ends_at: b.window.endsAt,
    countries: b.window.countries,
    devices: b.window.devices,
    config: b.config,
  }));
}

/** What the website shows for a block's title / line / count: what was written, else the standard one. */
export function blockText(block: Pick<HomeBlock, 'std' | 'title' | 'subtitle' | 'limit'> | undefined, key: HomeBlockKey, channel: HomeChannel = 'web') {
  const base = blockDefaults(key, channel);
  return {
    title: block?.title ?? base.title,
    subtitle: block?.subtitle ?? base.subtitle,
    limit: block?.limit ?? base.limit,
  };
}

/** The strip of another page (not a block of the home page): on or off, its title and how many books. */
export interface PageStrip { visible: boolean; title: string | null; limit: number | null }

export function pageStripOf(rows: readonly HomeLayoutRow[], key: string): PageStrip | null {
  const row = rows.find((r) => r.kind === PAGE_STRIP_KIND && r.section_key === key);
  return row ? { visible: row.visible, title: row.title_ar?.trim() || null, limit: row.item_limit } : null;
}

// ─── When a block shows ───────────────────────────────────────────────────────────────────────────────────────────────

export type HiddenReason = 'switched-off' | 'not-started' | 'ended' | 'country' | 'device';

/** What the page knows about the visitor right now (country and device are null where there is no such thing: the app). */
export interface LiveContext {
  now: Date;
  country: string | null;
  device: 'mobile' | 'desktop' | null;
}

/**
 * Whether a block shows right now, and if not why: switched off, not started yet, ended, not for this country, not for this
 * device. A block limited to some countries is hidden where the country is unknown; a device limit is ignored where the
 * device is unknown.
 */
export function blockStatus(block: Pick<HomeBlock, 'visible' | 'window'>, ctx: LiveContext): { live: boolean; reason: HiddenReason | null } {
  const hide = (reason: HiddenReason) => ({ live: false, reason });
  if (!block.visible) return hide('switched-off');
  const at = ctx.now.getTime();
  const { startsAt, endsAt, countries, devices } = block.window;
  if (startsAt && Date.parse(startsAt) > at) return hide('not-started');
  if (endsAt && Date.parse(endsAt) <= at) return hide('ended');
  if (countries && countries.length > 0 && (!ctx.country || !countries.includes(ctx.country.toUpperCase()))) return hide('country');
  if (devices !== 'all' && ctx.device && ctx.device !== devices) return hide('device');
  return { live: true, reason: null };
}

/** Where a block's dates stand: no dates, not yet, running, over (for the label in the dashboard). */
export function scheduleState(window: Pick<BlockWindow, 'startsAt' | 'endsAt'>, now: Date): 'always' | 'upcoming' | 'running' | 'ended' {
  const { startsAt, endsAt } = window;
  if (!startsAt && !endsAt) return 'always';
  if (startsAt && Date.parse(startsAt) > now.getTime()) return 'upcoming';
  if (endsAt && Date.parse(endsAt) <= now.getTime()) return 'ended';
  return 'running';
}

/** Why a block is hidden, in the owner's words. */
export const HIDDEN_REASON_LABELS: Record<HiddenReason, string> = {
  'switched-off': 'مقفول',
  'not-started': 'لسه ما بدأش',
  ended: 'انتهى',
  country: 'مش لدولة الزائر',
  device: 'مش لجهاز الزائر',
};

// ─── The owner-added kinds ────────────────────────────────────────────────────────────────────────────────────────────

export type FilterSource = 'newest' | 'offers' | 'ebooks';
export const FILTER_SOURCES: Record<FilterSource, { label: string; title: string; subtitle: string }> = {
  newest: { label: 'الأحدث', title: 'وصل حديثًا', subtitle: 'أحدث الإصدارات' },
  offers: { label: 'عروض وخصومات', title: 'عروض وخصومات', subtitle: 'كتب بسعر أقل من سعرها المعتاد' },
  ebooks: { label: 'كتب إلكترونية', title: 'كتب إلكترونية', subtitle: 'تقرأها فورًا على جوالك' },
};
/** How many books a rule shelf holds when no number is chosen. */
export const FILTER_SHELF_DEFAULT_LIMIT = 12;

export type PromoTone = 'light' | 'brand' | 'dark';
export const PROMO_TONES: Record<PromoTone, string> = { light: 'فاتح', brand: 'لون الدار', dark: 'داكن' };

export interface PromoSettings {
  imageUrl: string | null;
  /** a page inside the app (the same link format as the app's promo cards), or null */
  linkUrl: string | null;
  buttonLabel: string | null;
  tone: PromoTone;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The books a hand-picked shelf holds, in the chosen order (only well-formed ids, no repeats, no more than the most). */
export function bookShelfIds(config: Record<string, unknown> | null | undefined): string[] {
  const raw = config?.product_ids;
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id !== 'string' || !UUID.test(id)) continue;
    const lower = id.toLowerCase();
    if (!out.includes(lower)) out.push(lower);
    if (out.length >= MAX_PICKED_BOOKS) break;
  }
  return out;
}

export function filterSourceOf(config: Record<string, unknown> | null | undefined): FilterSource {
  const v = config?.source;
  return v === 'offers' || v === 'ebooks' ? v : 'newest';
}

export function promoOf(config: Record<string, unknown> | null | undefined): PromoSettings {
  const tone = config?.tone;
  return {
    imageUrl: text(config?.image_url),
    linkUrl: text(config?.link_url),
    buttonLabel: text(config?.button_label),
    tone: tone === 'brand' || tone === 'dark' ? tone : 'light',
  };
}

// ─── The e-library tile ──────────────────────────────────────────────────────────────────────────────────────────
// A block with no books in it: a title and a line, an icon, colours from the brand (or any colour) and the house fonts, set
// out as a wide strip, a square or a slim bar. It opens the page of every e-book. Website only (the app has its own
// e-book card). Saved in `config.tile`; everything unreadable falls back to the standard look.

export type TileShape = 'banner' | 'square' | 'compact';
export const TILE_SHAPES: Record<TileShape, string> = { banner: 'شريط عريض', square: 'مربع', compact: 'شريط مدمج' };
export type TileFont = 'display' | 'text';
export const TILE_FONTS: Record<TileFont, string> = { display: 'DIN Next (خط العناوين)', text: 'Bahij (خط النص)' };
export type TileSize = 'sm' | 'md' | 'lg';
export const TILE_SIZES: Record<TileSize, string> = { sm: 'صغير', md: 'متوسط', lg: 'كبير' };
export type TileWeight = 'regular' | 'bold';
export const TILE_WEIGHTS: Record<TileWeight, string> = { regular: 'عادي', bold: 'عريض' };
/** Start / end follow the page's direction: in Arabic, start is the right-hand side. */
export type TileAlign = 'start' | 'center' | 'end';
export const TILE_ALIGNS: Record<TileAlign, string> = { start: 'يمين', center: 'منتصف', end: 'يسار' };
export type TileIconKind = 'phone' | 'book' | 'reader' | 'library' | 'logo' | 'image' | 'none';
export const TILE_ICONS: Record<TileIconKind, string> = {
  phone: 'هاتف', book: 'كتاب', reader: 'كتاب مفتوح', library: 'مكتبة', logo: 'لوجو الدار', image: 'صورة من عندك', none: 'من غير أيقونة',
};
export type TileIconSide = 'start' | 'end';
export const TILE_ICON_SIDES: Record<TileIconSide, string> = { start: 'يمين الكلام', end: 'يسار الكلام' };

/** The brand's colours by name, the page's own (they follow the light / night theme) and a few neutrals. */
export const TILE_COLORS: Record<string, { label: string; css: string; /** a plain colour for swatches and the contrast check (null = follows the theme) */ hex: string | null }> = {
  navy: { label: 'كحلي الدار', css: '#054180', hex: '#054180' },
  teal: { label: 'تركواز', css: '#2aa3ab', hex: '#2aa3ab' },
  green: { label: 'أخضر بحري', css: '#067e70', hex: '#067e70' },
  mint: { label: 'منت', css: '#dae8e6', hex: '#dae8e6' },
  night: { label: 'كحلي داكن', css: '#0b1b30', hex: '#0b1b30' },
  white: { label: 'أبيض', css: '#ffffff', hex: '#ffffff' },
  surface: { label: 'لون الصفحة (يتبدّل ليلي/نهاري)', css: 'var(--surface)', hex: null },
  text: { label: 'لون الكلام (يتبدّل ليلي/نهاري)', css: 'var(--text)', hex: null },
};
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** A colour setting: the name of a brand colour or `#rrggbb`. */
export const isTileColor = (v: unknown): v is string => typeof v === 'string' && (v in TILE_COLORS || HEX_COLOR.test(v));
/** The CSS value of a colour setting (the standard one when it can't be read). */
export const tileColorCss = (v: unknown, fallback = 'navy'): string => (isTileColor(v) ? (v in TILE_COLORS ? TILE_COLORS[v].css : v.toLowerCase()) : TILE_COLORS[fallback].css);
const tileHex = (v: string): string | null => (v in TILE_COLORS ? TILE_COLORS[v].hex : HEX_COLOR.test(v) ? v.toLowerCase() : null);

const channelLuminance = (c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => 0.2126 * channelLuminance(parseInt(hex.slice(1, 3), 16)) + 0.7152 * channelLuminance(parseInt(hex.slice(3, 5), 16)) + 0.0722 * channelLuminance(parseInt(hex.slice(5, 7), 16));
/** How readable one colour setting is on another (1 to 21; 4.5 is comfortable, 3 the least for big text). Null where a colour follows the theme. */
export function tileContrast(fg: string, bg: string): number | null {
  const a = tileHex(fg); const b = tileHex(bg);
  if (!a || !b) return null;
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10;
}

export interface TileSettings {
  shape: TileShape;
  bg: string;
  fg: string;
  /** the edge's colour (null = no edge) */
  border: string | null;
  font: TileFont;
  size: TileSize;
  weight: TileWeight;
  align: TileAlign;
  icon: TileIconKind;
  /** the picture used when the icon is «صورة من عندك» */
  iconImageUrl: string | null;
  iconSide: TileIconSide;
  /** a page of the app's address format that the tile opens instead of the e-book page (the website maps it); null = every e-book */
  linkUrl: string | null;
}

export const DEFAULT_TILE: TileSettings = {
  shape: 'banner', bg: 'navy', fg: 'white', border: null, font: 'display', size: 'md', weight: 'bold', align: 'start',
  icon: 'phone', iconImageUrl: null, iconSide: 'start', linkUrl: null,
};
export const TILE_DEFAULT_TITLE = 'المكتبة الإلكترونية';
export const TILE_DEFAULT_SUBTITLE = 'كتب إلكترونية تقرأها داخل تطبيق دار الفتح';
export const MAX_TILE_TITLE = 80;
export const MAX_TILE_SUBTITLE = 200;
/** Where «all the e-books» is on the website (the books page filtered to books that have an e-book copy). */
export const EBOOKS_PAGE = '/books?ebook=1';

const oneOf = <T extends string>(allowed: readonly T[], v: unknown, fallback: T): T => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback);

/** The tile settings a row carries (anything unreadable counts as the standard one). */
export function tileOf(config: Record<string, unknown> | null | undefined): TileSettings {
  const raw = isPlain(config?.tile) ? (config!.tile as Record<string, unknown>) : {};
  const d = DEFAULT_TILE;
  const image = text(raw.icon_image_url);
  const link = text(raw.link_url);
  return {
    shape: oneOf(Object.keys(TILE_SHAPES) as TileShape[], raw.shape, d.shape),
    bg: isTileColor(raw.bg) ? raw.bg : d.bg,
    fg: isTileColor(raw.fg) ? raw.fg : d.fg,
    border: isTileColor(raw.border) ? raw.border : null,
    font: oneOf(Object.keys(TILE_FONTS) as TileFont[], raw.font, d.font),
    size: oneOf(Object.keys(TILE_SIZES) as TileSize[], raw.size, d.size),
    weight: oneOf(Object.keys(TILE_WEIGHTS) as TileWeight[], raw.weight, d.weight),
    align: oneOf(Object.keys(TILE_ALIGNS) as TileAlign[], raw.align, d.align),
    icon: oneOf(Object.keys(TILE_ICONS) as TileIconKind[], raw.icon, d.icon),
    iconImageUrl: image && /^https:\/\//.test(image) ? image : null,
    iconSide: oneOf(Object.keys(TILE_ICON_SIDES) as TileIconSide[], raw.icon_side, d.iconSide),
    linkUrl: link && link.startsWith('/') && !link.startsWith('//') ? link : null,
  };
}

/** The `config` to save for a tile (every choice is written, so a later change of the standard look never moves a saved tile). */
export function tileConfig(t: TileSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {
    shape: t.shape, bg: t.bg, fg: t.fg, font: t.font, size: t.size, weight: t.weight, align: t.align, icon: t.icon, icon_side: t.iconSide,
  };
  if (t.border) out.border = t.border;
  if (t.icon === 'image' && t.iconImageUrl) out.icon_image_url = t.iconImageUrl;
  if (t.linkUrl) out.link_url = t.linkUrl;
  return { tile: out };
}

/** The `config` to save for a block of an owner-added kind. */
export function configFor(kind: BlockKind, parts: { productIds?: readonly string[]; source?: FilterSource; promo?: Partial<PromoSettings>; tile?: TileSettings; banner?: OffersBannerSettings }): Record<string, unknown> {
  if (kind === BOOK_SHELF_KIND) return { product_ids: bookShelfIds({ product_ids: parts.productIds ?? [] }) };
  if (kind === FILTER_SHELF_KIND) return { source: parts.source ?? 'newest' };
  if (kind === LIBRARY_TILE_KIND) return tileConfig(parts.tile ?? DEFAULT_TILE);
  if (kind === OFFERS_BANNER_KIND) return offersBannerConfig(parts.banner ?? DEFAULT_OFFERS_BANNER);
  if (kind === PROMO_KIND) {
    const p = parts.promo ?? {};
    const out: Record<string, unknown> = { tone: p.tone ?? 'light' };
    if (text(p.imageUrl)) out.image_url = text(p.imageUrl);
    if (text(p.linkUrl)) out.link_url = text(p.linkUrl);
    if (text(p.buttonLabel)) out.button_label = text(p.buttonLabel);
    return out;
  }
  return {};
}

/** Why a block of an owner-added kind can't be saved yet (null = it can). Messages are for the owner. */
export function blockProblem(block: Pick<HomeBlock, 'kind' | 'title' | 'subtitle' | 'config' | 'window' | 'nodeId'>): string | null {
  const { startsAt, endsAt } = block.window;
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) return 'تاريخ النهاية لازم يبقى بعد تاريخ البداية.';
  if (block.kind === BOOK_SHELF_KIND && bookShelfIds(block.config).length === 0) return 'اختار كتاب واحد على الأقل.';
  if (block.kind === PROMO_KIND) {
    const promo = promoOf(block.config);
    if (!block.title && !block.subtitle && !promo.imageUrl) return 'اكتب عنوان أو سطر، أو ارفع صورة.';
    if ((block.title ?? '').length > 120) return 'العنوان أطول من 120 حرف.';
    if ((block.subtitle ?? '').length > 400) return 'النص أطول من 400 حرف.';
    if ((promo.buttonLabel ?? '').length > 40) return 'اسم الزر أطول من 40 حرف.';
    if (promo.linkUrl && !(promo.linkUrl.startsWith('/') && !promo.linkUrl.startsWith('//'))) return 'الرابط لازم يكون صفحة جوه التطبيق (يبدأ بـ / ).';
    if (promo.buttonLabel && !promo.linkUrl) return 'الزر من غير وجهة مش هيفتح حاجة. اختار له وجهة.';
  }
  if (block.kind === LIBRARY_TILE_KIND) {
    const tile = tileOf(block.config);
    if ((block.title ?? '').length > MAX_TILE_TITLE) return `العنوان أطول من ${MAX_TILE_TITLE} حرف.`;
    if ((block.subtitle ?? '').length > MAX_TILE_SUBTITLE) return `السطر أطول من ${MAX_TILE_SUBTITLE} حرف.`;
    if (tile.icon === 'image' && !tile.iconImageUrl) return 'ارفع صورة الأيقونة، أو اختار أيقونة جاهزة.';
  }
  if (block.kind === OFFERS_BANNER_KIND) {
    const banner = offersBannerOf(block.config);
    if ((block.title ?? '').length > MAX_BANNER_TITLE) return `العنوان أطول من ${MAX_BANNER_TITLE} حرف.`;
    if ((block.subtitle ?? '').length > MAX_BANNER_SUBTITLE) return `السطر أطول من ${MAX_BANNER_SUBTITLE} حرف.`;
    if (banner.source === 'picked' && banner.offerIds.length === 0) return 'اختار عرض واحد على الأقل، أو خلّي البانر يعرض كل العروض الشغّالة.';
  }
  return null;
}

/** What each owner-added kind is called in the dashboard. */
export const CUSTOM_META: Record<typeof BOOK_SHELF_KIND | typeof FILTER_SHELF_KIND | typeof PROMO_KIND | typeof LIBRARY_TILE_KIND | typeof OFFERS_BANNER_KIND, { label: string; hint: string }> = {
  [BOOK_SHELF_KIND]: { label: 'رف كتب مختارة', hint: 'كتب تختارها واحد واحد وترتبها زي ما تحب' },
  [FILTER_SHELF_KIND]: { label: 'رف بقاعدة', hint: 'الأحدث أو العروض أو الكتب الإلكترونية، من المتجر كله أو من تصنيف معين' },
  [PROMO_KIND]: { label: 'شريط إعلان', hint: 'عنوان ونص وصورة وزر، بين الرفوف' },
  [LIBRARY_TILE_KIND]: { label: 'مربع المكتبة الإلكترونية', hint: 'مربع أو شريط بكلام وأيقونة وألوانك، بيفتح كل الكتب الإلكترونية (الموقع بس)' },
  [OFFERS_BANNER_KIND]: { label: 'بانر العروض', hint: 'كارت لكل عرض شغّال دلوقتي: اسمه وخصمه وكام فاضل عليه وزرار لكتبه. بيختفي لوحده لما مفيش عروض (الموقع بس)' },
};

// ─── The offers banner ───────────────────────────────────────────────────────────────────────────────────────────
// A block with no books: one card per offer that is on now («إدارة الكوبونات والخصم»): its name, what it does, how long is left
// and a button to its books. Which offers (all that are live, or the ones picked here), how many cards, whether the countdown
// and the number of books show, the button's words, the colour and a link to the page of every offer are all chosen here.
// Website only (the app has no such card yet). Saved in `config.banner`; everything unreadable falls back to the standard.

export type BannerSource = 'all' | 'picked';
export const BANNER_SOURCES: Record<BannerSource, string> = { all: 'كل العروض الشغّالة دلوقتي', picked: 'عروض اخترتها بنفسي' };

/**
 * How the banner looks: `cards` (all the offers side by side), `slider` (one big offer at a time, the next one slides in by itself),
 * `ticker` (a slim bar that moves sideways all the time) or `bar` (a slim bar that changes one offer for the next).
 */
export type BannerLayout = 'cards' | 'slider' | 'ticker' | 'bar';
export const BANNER_LAYOUTS: Record<BannerLayout, { label: string; hint: string }> = {
  cards: { label: 'كروت جنب بعض', hint: 'كل العروض ظاهرة مرة واحدة، كارت لكل عرض' },
  slider: { label: 'عرض كبير واحد واحد', hint: 'عرض كبير واحد، ولما يخلص وقته بيختفي والتاني يظهر مكانه' },
  ticker: { label: 'شريط صغير بيتحرك', hint: 'شريط رفيع العروض بتمشي فيه من جنب لجنب' },
  bar: { label: 'شريط صغير بيتبدّل', hint: 'شريط رفيع فيه عرض واحد، والتاني بيحل مكانه' },
};
/** How big it is: the type, the padding and, for the slider, the height. */
export type BannerSize = 'sm' | 'md' | 'lg';
export const BANNER_SIZES: Record<BannerSize, string> = { sm: 'صغير', md: 'متوسط', lg: 'كبير' };
/** How fast it moves (`off` = nothing moves by itself: the slider is changed by hand, the ticker is a row you swipe). */
export type BannerSpeed = 'off' | 'slow' | 'normal' | 'fast';
export const BANNER_SPEEDS: Record<BannerSpeed, string> = { off: 'من غير حركة تلقائية', slow: 'بطيئة', normal: 'متوسطة', fast: 'سريعة' };
/** Seconds each offer stays in the slider and the bar, and pixels per second the ticker moves. */
export const BANNER_DWELL_SECONDS: Record<Exclude<BannerSpeed, 'off'>, number> = { slow: 9, normal: 6, fast: 4 };
export const BANNER_TICKER_PX_PER_SECOND: Record<Exclude<BannerSpeed, 'off'>, number> = { slow: 30, normal: 55, fast: 90 };

/** The three things that make up how the banner looks. */
export interface BannerLook { layout: BannerLayout; size: BannerSize; speed: BannerSpeed }

/** The four colours of the banner in one mode (each a house colour's name or `#rrggbb`, like the e-library tile's). */
export interface BannerPalette {
  /** the strip's background */
  bg: string;
  /** the words */
  fg: string;
  /** the badge, the time left and the moving indicators */
  accent: string;
  /** the button (its words turn light or dark by themselves, whichever reads better) */
  button: string;
}
/** The owner's own colours: one set for the light mode and one for the dark mode (`same`: the dark mode simply uses the light set). */
export interface BannerColors { same: boolean; light: BannerPalette; dark: BannerPalette }

export interface OffersBannerSettings {
  source: BannerSource;
  /** the offers picked when `source` is 'picked', in the order they show (ids from discount_offers) */
  offerIds: string[];
  /** the «ينتهي بعد …» line on each card */
  countdown: boolean;
  /** the «على N كتاب» line on each card */
  booksCount: boolean;
  /** a link to the page that lists every offer, under the cards */
  showAllLink: boolean;
  /** the words of each card's button (null = «شوف الكتب») */
  buttonLabel: string | null;
  tone: PromoTone;
  layout: BannerLayout;
  size: BannerSize;
  speed: BannerSpeed;
  /** a different shape, size and speed for phones (the website's narrow screens); null = the same as on a computer */
  phone: BannerLook | null;
  /** colours the owner chose for the light and the dark mode; null = the colour preset above (`tone`) */
  colors: BannerColors | null;
}

export const DEFAULT_OFFERS_BANNER: OffersBannerSettings = {
  source: 'all', offerIds: [], countdown: true, booksCount: true, showAllLink: true, buttonLabel: null, tone: 'brand',
  layout: 'cards', size: 'md', speed: 'normal', phone: null, colors: null,
};
export const OFFERS_BANNER_DEFAULT_TITLE = 'عروض شغّالة دلوقتي';
export const OFFERS_BANNER_DEFAULT_SUBTITLE = 'خصومات لفترة محدودة، لحقها قبل ما تخلص';
/** How many cards the banner draws when no number is chosen. */
export const OFFERS_BANNER_DEFAULT_LIMIT = 4;
export const MAX_BANNER_OFFERS = 12;
export const MAX_BANNER_TITLE = 80;
export const MAX_BANNER_SUBTITLE = 200;
export const MAX_BANNER_BUTTON = 30;
export const BANNER_DEFAULT_BUTTON = 'شوف الكتب';
/** The website's page that lists every offer that is on. */
export const OFFERS_PAGE = '/offers';

/** The offers a picked banner shows, in the chosen order (only well-formed ids, no repeats, no more than the most). */
export function bannerOfferIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const id of raw) {
    if (typeof id !== 'string' || !UUID.test(id)) continue;
    const lower = id.toLowerCase();
    if (!out.includes(lower)) out.push(lower);
    if (out.length >= MAX_BANNER_OFFERS) break;
  }
  return out;
}

/** The colours each preset stands for in each mode: what «حدّد ألواني بنفسي» starts from. */
export const BANNER_PALETTES: Record<PromoTone, { light: BannerPalette; dark: BannerPalette }> = {
  brand: {
    light: { bg: '#054180', fg: '#ffffff', accent: '#ffd27a', button: '#ffffff' },
    dark: { bg: '#054180', fg: '#ffffff', accent: '#ffd27a', button: '#ffffff' },
  },
  light: {
    light: { bg: '#ffffff', fg: '#0e2542', accent: '#c2410c', button: '#054180' },
    dark: { bg: '#0f2036', fg: '#e8f0f8', accent: '#ffb454', button: '#2aa3ab' },
  },
  dark: {
    light: { bg: '#0b1b30', fg: '#ffffff', accent: '#ffb454', button: '#2aa3ab' },
    dark: { bg: '#0b1b30', fg: '#ffffff', accent: '#ffb454', button: '#2aa3ab' },
  },
};

/** The preset's colours as a custom set (what the owner sees when switching on «حدّد ألواني بنفسي»). */
export function bannerColorsFromTone(tone: PromoTone): BannerColors {
  const p = BANNER_PALETTES[tone];
  const same = JSON.stringify(p.light) === JSON.stringify(p.dark);
  return { same, light: { ...p.light }, dark: { ...p.dark } };
}

const readPalette = (raw: unknown, fallback: BannerPalette): BannerPalette => {
  const o = (isPlain(raw) ? raw : {}) as Record<string, unknown>;
  const pick = (v: unknown, d: string) => (isTileColor(v) ? v.toLowerCase() : d);
  return { bg: pick(o.bg, fallback.bg), fg: pick(o.fg, fallback.fg), accent: pick(o.accent, fallback.accent), button: pick(o.button, fallback.button) };
};

/** Black or white, whichever reads better on a colour (white where the colour follows the theme and can't be known). */
export function readableOn(colour: string): '#0b1b30' | '#ffffff' {
  const hex = isTileColor(colour) ? tileHex(colour) : null;
  return hex && luminance(hex) > 0.4 ? '#0b1b30' : '#ffffff';
}

/** The banner's CSS variables for both modes (the stylesheet picks the light or the dark set by the page's mode). */
export function bannerColorVars(c: BannerColors): Record<string, string> {
  const set = (p: BannerPalette, k: 'l' | 'd'): Record<string, string> => ({
    [`--ob-bg-${k}`]: tileColorCss(p.bg, 'night'),
    [`--ob-fg-${k}`]: tileColorCss(p.fg, 'white'),
    [`--ob-accent-${k}`]: tileColorCss(p.accent, 'teal'),
    [`--ob-accent-fg-${k}`]: readableOn(p.accent),
    [`--ob-btn-${k}`]: tileColorCss(p.button, 'white'),
    [`--ob-btn-fg-${k}`]: readableOn(p.button),
  });
  return { ...set(c.light, 'l'), ...set(c.same ? c.light : c.dark, 'd') };
}

const readLayout = (v: unknown, fallback: BannerLayout): BannerLayout => (v === 'cards' || v === 'slider' || v === 'ticker' || v === 'bar' ? v : fallback);
const readSize = (v: unknown, fallback: BannerSize): BannerSize => (v === 'sm' || v === 'md' || v === 'lg' ? v : fallback);
const readSpeed = (v: unknown, fallback: BannerSpeed): BannerSpeed => (v === 'off' || v === 'slow' || v === 'normal' || v === 'fast' ? v : fallback);
const readLook = (raw: Record<string, unknown>, fallback: BannerLook): BannerLook => ({
  layout: readLayout(raw.layout, fallback.layout), size: readSize(raw.size, fallback.size), speed: readSpeed(raw.speed, fallback.speed),
});

/** How the banner looks on a phone or a computer: the phone's own choice when the owner made one, else the one look. */
export function bannerLookOn(b: Pick<OffersBannerSettings, 'layout' | 'size' | 'speed' | 'phone'>, onPhone: boolean): BannerLook {
  return onPhone && b.phone ? b.phone : { layout: b.layout, size: b.size, speed: b.speed };
}

function readColors(raw: unknown, tone: PromoTone): BannerColors | null {
  if (!isPlain(raw)) return null;
  const o = raw as Record<string, unknown>;
  const preset = BANNER_PALETTES[tone];
  const light = readPalette(o.light, preset.light);
  const same = o.same === true;
  return { same, light, dark: same ? { ...light } : readPalette(o.dark, preset.dark) };
}

/** The banner settings a row carries (anything unreadable counts as the standard ones). */
export function offersBannerOf(config: Record<string, unknown> | null | undefined): OffersBannerSettings {
  const raw = isPlain(config?.banner) ? (config!.banner as Record<string, unknown>) : {};
  const d = DEFAULT_OFFERS_BANNER;
  const button = text(raw.button_label);
  return {
    source: raw.source === 'picked' ? 'picked' : 'all',
    offerIds: bannerOfferIds(raw.offer_ids),
    countdown: typeof raw.countdown === 'boolean' ? raw.countdown : d.countdown,
    booksCount: typeof raw.books_count === 'boolean' ? raw.books_count : d.booksCount,
    showAllLink: typeof raw.show_all_link === 'boolean' ? raw.show_all_link : d.showAllLink,
    buttonLabel: button ? button.slice(0, MAX_BANNER_BUTTON) : null,
    tone: raw.tone === 'light' || raw.tone === 'dark' ? raw.tone : 'brand',
    layout: readLayout(raw.layout, d.layout),
    size: readSize(raw.size, d.size),
    speed: readSpeed(raw.speed, d.speed),
    phone: isPlain(raw.mobile) ? readLook(raw.mobile as Record<string, unknown>, d) : null,
    colors: readColors(raw.colors, raw.tone === 'light' || raw.tone === 'dark' ? raw.tone : 'brand'),
  };
}

/** The `config` to save for a banner (every choice is written, so a later change of the standard never moves a saved banner). */
export function offersBannerConfig(b: OffersBannerSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {
    source: b.source, countdown: b.countdown, books_count: b.booksCount, show_all_link: b.showAllLink, tone: b.tone,
    layout: b.layout, size: b.size, speed: b.speed,
  };
  if (b.source === 'picked') out.offer_ids = bannerOfferIds(b.offerIds);
  if (b.phone) out.mobile = { layout: b.phone.layout, size: b.phone.size, speed: b.phone.speed };
  if (b.colors) out.colors = { same: b.colors.same, light: { ...b.colors.light }, dark: b.colors.same ? { ...b.colors.light } : { ...b.colors.dark } };
  const button = b.buttonLabel?.trim();
  if (button) out.button_label = button.slice(0, MAX_BANNER_BUTTON);
  return { banner: out };
}

// ─── Copying one channel's layout to the other ────────────────────────────────────────────────────────────────────────

/**
 * The rows that make the TARGET channel's home page follow the SOURCE's: the same blocks in the same order with the same
 * titles, counts, dates and settings; blocks the target has no such thing as are left out (the website has no e-book card),
 * and blocks only the target has keep their own settings and go to the end. `remove` lists the target's saved blocks that
 * are no longer in the list (delete them in the same request). Countries and devices don't carry over to the app (it has
 * none), and the other pages' strips are never touched.
 */
export function copyLayout(
  source: readonly HomeLayoutRow[],
  target: readonly HomeLayoutRow[],
  from: HomeChannel,
  to: HomeChannel,
): { rows: HomeLayoutRow[]; remove: string[] } {
  const keep = new Set<string>(BLOCK_KEYS[to]);
  const fromBlocks = resolveHomeBlocks(source, from).filter((b) => (b.std === null || keep.has(b.std)) && !((b.kind === LIBRARY_TILE_KIND || b.kind === OFFERS_BANNER_KIND) && to === 'app'));
  const copied: HomeBlock[] = fromBlocks.map((b) => ({
    ...b,
    window: { ...b.window, countries: to === 'app' ? null : b.window.countries, devices: 'all' },
    saved: true,
  }));
  const taken = new Set(copied.map((b) => b.key));
  const targetBlocks = resolveHomeBlocks(target, to);
  const rest = targetBlocks.filter((b) => b.std !== null && !taken.has(b.key));
  const next = [...copied, ...rest];
  const nextKeys = new Set(next.map((b) => b.key));
  const remove = targetBlocks.filter((b) => b.saved && !nextKeys.has(b.key)).map((b) => b.key);
  return { rows: rowsFor(next), remove };
}

// ─── The look of a block ─────────────────────────────────────────────────────────────────────────────────────────────────
// How a shelf is laid out, the band behind a block, the divider above it and its «عرض الكل» link. Kept in the row's
// `config.look`, only the values that differ from the standard, so a block with none looks exactly as it always did.

export type ShelfLayout = 'rail' | 'grid';
export type BlockBackground = 'none' | 'soft' | 'mint';
export type DividerMode = 'auto' | 'none';

export interface BlockLook {
  /** a row that scrolls sideways, or a grid showing every book */
  layout: ShelfLayout;
  /** the band behind the block */
  background: BlockBackground;
  /** whether the ornament divider is drawn above the block (the website and the app) */
  divider: DividerMode;
  /** the words of the shelf's link (null = the standard «عرض الكل») */
  linkLabel: string | null;
  /** hide the shelf's link altogether */
  linkHidden: boolean;
  /** a page inside the app the link opens, in the app's address format (null = the shelf's own page) */
  linkUrl: string | null;
}

export const DEFAULT_LOOK: BlockLook = { layout: 'rail', background: 'none', divider: 'auto', linkLabel: null, linkHidden: false, linkUrl: null };
export const MAX_LINK_LABEL = 24;
export const LAYOUT_LABELS: Record<ShelfLayout, string> = { rail: 'صف بيتحرك يمين وشمال', grid: 'شبكة (كل الكتب ظاهرة)' };
export const BACKGROUND_LABELS: Record<BlockBackground, string> = { none: 'من غير خلفية', soft: 'هادية (رمادي فاتح)', mint: 'نعناعي (لون الدار)' };
export const DIVIDER_LABELS: Record<DividerMode, string> = { auto: 'تلقائي', none: 'من غير زخرفة فوقه' };

/** The look a row carries (anything unreadable counts as the standard one). */
export function lookOf(config: Record<string, unknown> | null | undefined): BlockLook {
  const raw = config?.look;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return DEFAULT_LOOK;
  const r = raw as Record<string, unknown>;
  const label = typeof r.link_label === 'string' ? r.link_label.trim().slice(0, MAX_LINK_LABEL) : '';
  const url = typeof r.link_url === 'string' ? r.link_url.trim() : '';
  return {
    layout: r.layout === 'grid' ? 'grid' : 'rail',
    background: r.background === 'soft' || r.background === 'mint' ? r.background : 'none',
    divider: r.divider === 'none' ? 'none' : 'auto',
    linkLabel: label !== '' ? label : null,
    linkHidden: r.link_hidden === true,
    linkUrl: url.startsWith('/') && !url.startsWith('//') ? url : null,
  };
}

/** The config with its look set to `look` (only the values that differ from the standard are written; none = no `look`). */
export function withLook(config: Record<string, unknown> | null | undefined, look: BlockLook): Record<string, unknown> {
  const { look: _old, ...rest } = config ?? {};
  void _old;
  const out: Record<string, unknown> = {};
  if (look.layout !== DEFAULT_LOOK.layout) out.layout = look.layout;
  if (look.background !== DEFAULT_LOOK.background) out.background = look.background;
  if (look.divider !== DEFAULT_LOOK.divider) out.divider = look.divider;
  if (look.linkHidden) out.link_hidden = true;
  const label = look.linkLabel?.trim().slice(0, MAX_LINK_LABEL);
  if (label) out.link_label = label;
  const url = look.linkUrl?.trim();
  if (url && url.startsWith('/') && !url.startsWith('//')) out.link_url = url;
  return Object.keys(out).length > 0 ? { ...rest, look: out } : rest;
}

export type LookField = 'layout' | 'background' | 'divider' | 'link' | 'linkText';

/**
 * Which parts of the look a block can have. The series strip keeps its own tight place; a shelf has everything; a block that
 * is not a shelf has a band and a divider; a promo strip has its own colours; the automatic category shelves share their
 * link's words but each opens its own category. The app draws the same dividers as the website.
 */
export function lookFieldsFor(block: Pick<HomeBlock, 'std' | 'kind'>, channel: HomeChannel): LookField[] {
  let fields: LookField[];
  if (block.std === 'departments' || block.std === 'ebook-library' || block.std === 'all-books') fields = [];
  else if (block.std === 'categories') fields = ['layout', 'background', 'divider', 'linkText'];
  else if (block.std === 'intro-videos' || block.std === 'features') fields = ['background', 'divider'];
  else if (block.std !== null || block.kind === SHELF_KIND || block.kind === BOOK_SHELF_KIND || block.kind === FILTER_SHELF_KIND) {
    fields = ['layout', 'background', 'divider', 'link'];
  } else if (block.kind === OFFERS_BANNER_KIND) fields = ['background', 'divider'];
  else fields = ['divider'];
  return fields;
}

/** The look with everything the block has no use for put back to the standard (so a stale value never lingers). */
export function normalizeLook(look: BlockLook, fields: readonly LookField[]): BlockLook {
  const has = (f: LookField) => fields.includes(f);
  return {
    layout: has('layout') ? look.layout : DEFAULT_LOOK.layout,
    background: has('background') ? look.background : DEFAULT_LOOK.background,
    divider: has('divider') ? look.divider : DEFAULT_LOOK.divider,
    // a hidden link keeps no words and no destination (nothing stale behind the checkbox)
    linkLabel: (has('link') || has('linkText')) && !look.linkHidden ? look.linkLabel : null,
    linkHidden: has('link') || has('linkText') ? look.linkHidden : false,
    linkUrl: has('link') && !look.linkHidden ? look.linkUrl : null,
  };
}

/** Whether a block's look is anything but the standard (for the little «الشكل» mark in the dashboard's list). */
export const hasCustomLook = (config: Record<string, unknown> | null | undefined): boolean => {
  const l = lookOf(config);
  return l.layout !== 'rail' || l.background !== 'none' || l.divider !== 'auto' || l.linkLabel !== null || l.linkHidden || l.linkUrl !== null;
};
