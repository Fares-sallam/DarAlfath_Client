import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// The offers banner in the catalog hub's «الصفحة الرئيسية» (website only): added from the add bar, its shape (cards, one big offer at a time,
// a ticker or a bar), size, speed, words, colour, offers and what each card shows are chosen in a form and saved in config.banner; a picked
// banner with no offer is refused; it is not offered for the app. Hermetic: home_layout and the offers are kept in memory, writes are recorded.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const node = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, parent_id: null, type: 'category', name_ar: name, name_en: null, slug: id, description_ar: null, description_en: null,
  image_url: null, icon: null, color: null, is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0,
  show_in_menu_web: false, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true, books_sort_web: 'manual', books_sort_app: 'manual',
  starts_at: null, ends_at: null, seo_title: null, seo_description: null, intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto',
  strips_limit: 12, show_as_strip: true, legacy_table: null, legacy_id: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
});
const NODES = [node('s1', 'سلسلة أ', { type: 'series' }), node('c1', 'نحو', { parent_id: 's1' }), node('c2', 'إملاء', { parent_id: 's1' })];

const BOOKS = [
  { id: '11111111-1111-1111-1111-111111111111', title: 'قواعد النحو الميسر', author: 'محمد القليعي' },
  { id: '22222222-2222-2222-2222-222222222222', title: 'قواعد الإملاء', author: 'عبدالرحمن بكر' },
  { id: '33333333-3333-3333-3333-333333333333', title: 'قصص الأنبياء', author: null },
];
const COUNTRIES = [
  { id: 'eg', name: 'مصر', code: 'EG', currency: 'EGP', currency_symbol: 'ج.م', is_active: true },
  { id: 'sa', name: 'السعودية', code: 'SA', currency: 'SAR', currency_symbol: 'ر.س', is_active: true },
];

const OFFERS = [
  { id: '9b9b9b9b-0000-4000-8000-000000000001', name: 'خصم الشتاء', kind: 'percent', value: 20, buy_qty: null, get_qty: null, get_discount: null, same_product_only: true, include_digital: false, allow_coupon: true, channel: 'all', is_active: true, starts_at: null, ends_at: null, country_id: null, created_at: '2026-12-01T00:00:00Z', discount_offer_targets: [] },
  { id: '9b9b9b9b-0000-4000-8000-000000000002', name: 'اشتري 2 وخد التالت', kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, get_discount: 100, same_product_only: true, include_digital: false, allow_coupon: true, channel: 'all', is_active: true, starts_at: null, ends_at: null, country_id: null, created_at: '2026-12-02T00:00:00Z', discount_offer_targets: [] },
];

interface Row {
  channel: string; section_key: string; kind: string; node_id: string | null; title_ar: string | null; subtitle_ar: string | null; item_limit: number | null;
  visible: boolean; sort_order: number; starts_at: string | null; ends_at: string | null; countries: string[] | null; devices: string; config: Record<string, unknown>;
}
const std = (key: string, order: number, over: Partial<Row> = {}, channel = 'web'): Row => ({
  channel, section_key: key, kind: key, node_id: null, title_ar: null, subtitle_ar: null, item_limit: null, visible: true, sort_order: order,
  starts_at: null, ends_at: null, countries: null, devices: 'all', config: {}, ...over,
});
const STANDARD = ['departments', 'best-sellers', 'new-arrivals', 'offers', 'categories', 'intro-videos', 'features'];
const APP_STANDARD = ['departments', 'best-sellers', 'new-arrivals', 'offers', 'ebook-library', 'categories', 'intro-videos', 'features'];
const seedWeb = () => STANDARD.map((key, i) => std(key, i));
const seedApp = () => APP_STANDARD.map((key, i) => std(key, i, {}, 'app'));

interface Write { method: string; url: string; body: any }

async function setUp(page: Page, initial: Row[] = [...seedWeb(), ...seedApp()], url = '/catalog?tab=home') {
  const state = [...initial];
  const writes: Write[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/storage/v1/object/**', (route) => json(route, { Key: 'site-assets/home-blocks/x.png' }));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const href = req.url();
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    const params = new URL(href).searchParams;
    if (href.includes('/rest/v1/rpc/catalog_node_counts')) return json(route, NODES.map((n) => ({ node_id: n.id, books_direct: 3, books_total: 3 })));
    if (href.includes('/rest/v1/rpc/home_layout_apply')) {
      const body = req.postDataJSON();
      writes.push({ method: 'RPC', url: href, body });
      // what the database function does: delete the listed keys, write the rows
      for (const key of body.p_remove ?? []) {
        const at = state.findIndex((s) => s.channel === body.p_channel && s.section_key === key);
        if (at >= 0) state.splice(at, 1);
      }
      for (const incoming of body.p_rows as Row[]) {
        const at = state.findIndex((s) => s.channel === body.p_channel && s.section_key === incoming.section_key);
        const merged = { ...incoming, channel: body.p_channel };
        if (at >= 0) state[at] = { ...state[at], ...merged }; else state.push(merged);
      }
      return route.fulfill({ status: 204, body: '' });
    }
    if (href.includes('/rest/v1/discount_offers') && get) return json(route, OFFERS);
    if (href.includes('/rest/v1/catalog_nodes') && get) return json(route, NODES);
    if (href.includes('/rest/v1/countries') && get) return json(route, COUNTRIES);
    if ((href.includes('/rest/v1/categories') || href.includes('/rest/v1/book_series')) && get) return json(route, []);
    if (href.includes('/rest/v1/products') && get) {
      const idFilter = params.get('id');
      if (idFilter?.startsWith('in.')) {
        const ids = idFilter.slice(4, -1).split(',');
        return json(route, BOOKS.filter((b) => ids.includes(b.id)));
      }
      const words = (params.get('title') ?? '').replace(/^ilike\./, '').replace(/%/g, '');
      return json(route, BOOKS.filter((b) => b.title.includes(words)));
    }
    if (href.includes('/rest/v1/home_layout')) {
      if (get) {
        const wanted = params.get('channel')?.replace(/^eq\./, '') ?? 'web';
        return json(route, state.filter((r) => r.channel === wanted).sort((a, b) => a.sort_order - b.sort_order));
      }
      const body = req.method() === 'DELETE' ? null : req.postDataJSON();
      writes.push({ method: req.method(), url: href, body });
      if (req.method() === 'POST') {
        for (const incoming of body as Row[]) {
          const at = state.findIndex((s) => s.section_key === incoming.section_key && s.channel === incoming.channel);
          if (at >= 0) state[at] = { ...state[at], ...incoming }; else state.push(incoming);
        }
      } else if (req.method() === 'DELETE') {
        const key = params.get('section_key')?.replace(/^eq\./, '');
        const channel = params.get('channel')?.replace(/^eq\./, '');
        const at = state.findIndex((s) => s.section_key === key && s.channel === channel);
        if (at >= 0) state.splice(at, 1);
      }
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fallback();
  });
  await page.goto(url);
  await expect(page.getByTestId('home-blocks')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid^="home-block-"]').first()).toBeVisible({ timeout: 20_000 });
  return { writes, state };
}

const lastPost = (writes: Write[]) => [...writes].reverse().find((w) => w.method === 'POST')!.body as Row[];
const rowOf = (rows: Row[], key: string) => rows.find((r) => r.section_key === key)!;

const bannerOf = (rows: Row[]) => rows.find((r) => r.kind === 'offers-banner')!;
const pressed = (page: Page, testId: string) => page.getByTestId(testId).locator('[aria-pressed="true"]');

test('الإضافة: زرار «بانر العروض» للموقع بس، مش للتطبيق', async ({ page }) => {
  await setUp(page);
  await expect(page.getByTestId('add-offers-banner')).toBeVisible();
  const app = await page.context().newPage();
  await setUp(app, undefined, '/catalog?tab=home&channel=app');
  await expect(app.getByTestId('add-offers-banner')).toHaveCount(0);
});

test('الفورم: الشكل الأساسي كروت متوسطة، والسرعة مش ظاهرة للكروت، وشرح الشريط الصغير بيظهر مع الشريطين', async ({ page }) => {
  await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await expect(page.getByTestId('banner-fields')).toBeVisible();
  await expect(pressed(page, 'banner-layout')).toHaveAttribute('data-value', 'cards');
  await expect(pressed(page, 'banner-size')).toHaveAttribute('data-value', 'md');
  await expect(page.getByTestId('banner-speed')).toHaveCount(0);
  await expect(page.getByTestId('banner-slim-note')).toHaveCount(0);

  await page.getByTestId('banner-layout').locator('[data-value="slider"]').click();
  await expect(page.getByTestId('banner-speed')).toContainText('كل قد إيه يتغيّر العرض');
  await expect(page.getByTestId('banner-slim-note')).toHaveCount(0);

  await page.getByTestId('banner-layout').locator('[data-value="ticker"]').click();
  await expect(page.getByTestId('banner-speed')).toContainText('سرعة الحركة');
  await expect(page.getByTestId('banner-slim-note')).toBeVisible();

  await page.getByTestId('banner-layout').locator('[data-value="bar"]').click();
  await expect(page.getByTestId('banner-slim-note')).toBeVisible();
  await page.getByTestId('banner-layout').locator('[data-value="cards"]').click();
  await expect(page.getByTestId('banner-speed')).toHaveCount(0);
});

test('الحفظ: الشكل والحجم والسرعة واللون والكلام والعروض المختارة بترتيبها بتتحفظ في config.banner', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await page.getByTestId('shelf-title').fill('عروض الجمعة');
  await page.getByTestId('shelf-limit').fill('3');
  await page.getByTestId('banner-layout').locator('[data-value="slider"]').click();
  await page.getByTestId('banner-size').locator('[data-value="lg"]').click();
  await page.getByTestId('banner-speed').locator('[data-value="slow"]').click();
  await page.getByTestId('banner-tone').selectOption('dark');
  await page.getByTestId('banner-source').selectOption('picked');
  await page.getByTestId('banner-offer-9b9b9b9b-0000-4000-8000-000000000002').check();
  await page.getByTestId('banner-offer-9b9b9b9b-0000-4000-8000-000000000001').check();
  await page.getByTestId('banner-countdown').uncheck();
  await page.getByTestId('banner-button').fill('اطلب دلوقتي');
  await page.getByTestId('shelf-save').click();

  await expect.poll(() => writes.length).toBe(1);
  const row = bannerOf(lastPost(writes));
  expect(row).toMatchObject({ kind: 'offers-banner', title_ar: 'عروض الجمعة', item_limit: 3, visible: true });
  expect(row.section_key).toMatch(/^block:/);
  expect(row.config).toEqual({
    banner: {
      source: 'picked', countdown: false, books_count: true, show_all_link: true, tone: 'dark', layout: 'slider', size: 'lg', speed: 'slow',
      offer_ids: ['9b9b9b9b-0000-4000-8000-000000000002', '9b9b9b9b-0000-4000-8000-000000000001'], button_label: 'اطلب دلوقتي',
    },
  });
  await expect(page.getByTestId('block-row').filter({ hasText: 'عروض الجمعة' })).toBeVisible();
});

test('التعديل: بانر محفوظ بيرجّع شكله وحجمه وسرعته، وبانر قديم من غير شكل يطلع كروت', async ({ page }) => {
  const saved = (key: string, title: string, banner: Record<string, unknown>, order: number): Row => ({
    channel: 'web', section_key: key, kind: 'offers-banner', node_id: null, title_ar: title, subtitle_ar: null, item_limit: null, visible: true, sort_order: order,
    starts_at: null, ends_at: null, countries: null, devices: 'all', config: { banner },
  });
  const { writes } = await setUp(page, [...seedWeb(), saved('block:b-new', 'بانر جديد', { layout: 'ticker', size: 'sm', speed: 'fast' }, 7), saved('block:b-old', 'بانر قديم', { source: 'all', tone: 'light' }, 8), ...seedApp()]);
  await page.getByTestId('block-row').filter({ hasText: 'بانر جديد' }).getByRole('button', { name: /^تعديل/ }).click();
  await expect(pressed(page, 'banner-layout')).toHaveAttribute('data-value', 'ticker');
  await expect(pressed(page, 'banner-size')).toHaveAttribute('data-value', 'sm');
  await expect(pressed(page, 'banner-speed')).toHaveAttribute('data-value', 'fast');
  await page.getByTestId('banner-size').locator('[data-value="md"]').click();
  await page.getByTestId('shelf-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect((lastPost(writes).find((r) => r.section_key === 'block:b-new')!.config as any).banner).toMatchObject({ layout: 'ticker', size: 'md', speed: 'fast' });

  await page.getByTestId('block-row').filter({ hasText: 'بانر قديم' }).getByRole('button', { name: /^تعديل/ }).click();
  await expect(pressed(page, 'banner-layout')).toHaveAttribute('data-value', 'cards');
  await expect(pressed(page, 'banner-size')).toHaveAttribute('data-value', 'md');
});

test('الرفض: بانر بعروض مختارة من غير ما تختار عرض، أو أكتر من ١٢ كارت', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await page.getByTestId('banner-source').selectOption('picked');
  await page.getByTestId('shelf-save').click();
  await expect(page.getByTestId('shelf-problem')).toContainText('عرض واحد');
  await page.getByTestId('banner-source').selectOption('all');
  await page.getByTestId('shelf-limit').fill('13');
  await page.getByTestId('shelf-save').click();
  await expect(page.getByTestId('shelf-problem')).toBeVisible();
  expect(writes).toHaveLength(0);
});

test('شكل الموبايل: اختيار «شكل مختلف على الموبايل» بيفتح شكل وحجم وسرعة للموبايل، وبيتحفظ في config.banner.mobile', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await expect(page.getByTestId('banner-phone-toggle')).not.toBeChecked();
  await expect(page.getByTestId('banner-phone-layout')).toHaveCount(0);
  await page.getByTestId('banner-layout').locator('[data-value="slider"]').click();
  await page.getByTestId('banner-size').locator('[data-value="lg"]').click();

  await page.getByTestId('banner-phone-toggle').check();
  await expect(page.getByTestId('banner-phone-layout')).toBeVisible();
  // it starts as a small ticker, the usual choice for a phone
  await expect(pressed(page, 'banner-phone-layout')).toHaveAttribute('data-value', 'ticker');
  await expect(pressed(page, 'banner-phone-size')).toHaveAttribute('data-value', 'sm');
  await page.getByTestId('banner-phone-layout').locator('[data-value="bar"]').click();
  await page.getByTestId('banner-phone-speed').locator('[data-value="slow"]').click();
  // the computer's own choices are untouched by the phone's
  await expect(pressed(page, 'banner-layout')).toHaveAttribute('data-value', 'slider');
  await expect(pressed(page, 'banner-size')).toHaveAttribute('data-value', 'lg');
  await page.getByTestId('shelf-save').click();

  await expect.poll(() => writes.length).toBe(1);
  const banner = (bannerOf(lastPost(writes)).config as any).banner;
  expect(banner).toMatchObject({ layout: 'slider', size: 'lg', mobile: { layout: 'bar', size: 'sm', speed: 'slow' } });

  // switching it off drops it
  await page.getByTestId('block-row').filter({ hasText: 'بانر العروض' }).getByRole('button', { name: /^تعديل/ }).click();
  await expect(pressed(page, 'banner-phone-layout')).toHaveAttribute('data-value', 'bar');
  await page.getByTestId('banner-phone-toggle').uncheck();
  await page.getByTestId('shelf-save').click();
  await expect.poll(() => writes.length).toBe(2);
  expect((bannerOf(lastPost(writes)).config as any).banner).not.toHaveProperty('mobile');
});

test('شكل الموبايل: لو «الجهاز» موبايل بس أو كمبيوتر بس، مفيش اختيار تاني وفيه شرح', async ({ page }) => {
  await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await expect(page.getByTestId('banner-phone-toggle')).toBeVisible();
  await page.getByTestId('block-devices').selectOption('mobile');
  await expect(page.getByTestId('banner-phone-toggle')).toHaveCount(0);
  await expect(page.getByTestId('banner-device-note')).toContainText('الموبايل');
  await page.getByTestId('block-devices').selectOption('desktop');
  await expect(page.getByTestId('banner-device-note')).toContainText('الكمبيوتر');
  await page.getByTestId('block-devices').selectOption('all');
  await expect(page.getByTestId('banner-phone-toggle')).toBeVisible();
  await expect(page.getByTestId('banner-device-note')).toHaveCount(0);
});

test('ألوان البانر: «حدّد ألواني بنفسي» بيبدأ من اللون الجاهز، وللوضعين ألوان لوحدهم أو نفس الألوان، وبتتحفظ في config.banner.colors', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await expect(page.getByTestId('banner-light-palette')).toHaveCount(0);
  await page.getByTestId('banner-tone').selectOption('light');
  await page.getByTestId('banner-custom-colors').check();
  // it starts from the «فاتح» preset: its own dark set, so the two modes are not the same
  await expect(page.getByTestId('banner-colors-same')).not.toBeChecked();
  await expect(page.getByTestId('banner-light-palette')).toBeVisible();
  await expect(page.getByTestId('banner-dark-palette')).toBeVisible();
  await expect(page.getByTestId('banner-light-bg').locator('[aria-pressed="true"]')).toHaveCount(0);   // #ffffff is typed, not a swatch pick…
  await expect(page.getByTestId('banner-light-bg-hex')).toHaveValue('#ffffff');
  await expect(page.getByTestId('banner-dark-bg-hex')).toHaveValue('#0f2036');

  await page.getByTestId('banner-light-bg-hex').fill('#fff8e1');
  await page.getByTestId('banner-light-fg').locator('[data-value="night"]').click();
  await page.getByTestId('banner-dark-accent').locator('[data-value="teal"]').click();
  await page.getByTestId('banner-dark-button-hex').fill('#112233');
  await page.getByTestId('shelf-save').click();

  await expect.poll(() => writes.length).toBe(1);
  const colors = (bannerOf(lastPost(writes)).config as any).banner.colors;
  expect(colors).toEqual({
    same: false,
    light: { bg: '#fff8e1', fg: 'night', accent: '#c2410c', button: '#054180' },
    dark: { bg: '#0f2036', fg: '#e8f0f8', accent: 'teal', button: '#112233' },
  });
});

test('ألوان البانر: «نفس الألوان للوضعين» بتخلّي محرر واحد، والداكن بيبقى نسخة من الفاتح، وإلغاء ألواني بيرجّع الجاهز', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await page.getByTestId('banner-custom-colors').check();                      // «لون الدار» preset: the same set in both modes
  await expect(page.getByTestId('banner-colors-same')).toBeChecked();
  await expect(page.getByTestId('banner-dark-palette')).toHaveCount(0);
  await page.getByTestId('banner-light-bg').locator('[data-value="green"]').click();
  await page.getByTestId('shelf-save').click();
  await expect.poll(() => writes.length).toBe(1);
  const saved = (bannerOf(lastPost(writes)).config as any).banner.colors;
  expect(saved.same).toBe(true);
  expect(saved.light.bg).toBe('green');
  expect(saved.dark).toEqual(saved.light);

  // un-check «same»: the dark editor appears (starting as the same colours) and is its own
  await page.getByTestId('block-row').filter({ hasText: 'بانر العروض' }).getByRole('button', { name: /^تعديل/ }).click();
  await expect(page.getByTestId('banner-colors-same')).toBeChecked();
  await page.getByTestId('banner-colors-same').uncheck();
  await expect(page.getByTestId('banner-dark-palette')).toBeVisible();
  await expect(page.getByTestId('banner-dark-bg').locator('[aria-pressed="true"]')).toHaveAttribute('data-value', 'green');
  // switching the custom colours off drops them
  await page.getByTestId('banner-custom-colors').uncheck();
  await expect(page.getByTestId('banner-light-palette')).toHaveCount(0);
  await page.getByTestId('shelf-save').click();
  await expect.poll(() => writes.length).toBe(2);
  expect((bannerOf(lastPost(writes)).config as any).banner).not.toHaveProperty('colors');
});

test('ألوان البانر: تحذير لو الكلام مش بيتقري على الخلفية في أي وضع', async ({ page }) => {
  await setUp(page);
  await page.getByTestId('add-offers-banner').click();
  await page.getByTestId('banner-custom-colors').check();
  await expect(page.getByTestId('banner-light-contrast')).toHaveCount(0);       // white words on the house navy read well
  await page.getByTestId('banner-light-bg').locator('[data-value="white"]').click();
  await expect(page.getByTestId('banner-light-contrast')).toBeVisible();        // white on white do not
  await page.getByTestId('banner-light-fg').locator('[data-value="night"]').click();
  await expect(page.getByTestId('banner-light-contrast')).toHaveCount(0);
});
