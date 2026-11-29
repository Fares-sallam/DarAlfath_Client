import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// The e-library tile in the catalog hub's «الصفحة الرئيسية» (website only): added from the add bar, its words, shape, colours (the house
// colours or any code), font, alignment, icon (a ready one, a picture or none) and destination are chosen in a form and saved in
// config.tile; a bad colour or an image icon with no picture is refused; it is not offered for the app. Hermetic: home_layout is
// kept in memory, writes are recorded.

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

const tileOf = (rows: Row[]) => rows.find((r) => r.kind === 'library-tile')!;

test('الإضافة: زرار «مربع المكتبة الإلكترونية» للموقع بس، مش للتطبيق', async ({ page }) => {
  await setUp(page);
  await expect(page.getByTestId('add-library-tile')).toBeVisible();
  const app = await page.context().newPage();
  await setUp(app, undefined, '/catalog?tab=home&channel=app');
  await expect(app.getByTestId('add-library-tile')).toHaveCount(0);
});

test('المربع: كل التحكمات في الفورم، وبيتحفظ في config.tile بالقيم اللي اخترتها', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-library-tile').click();
  await expect(page.getByTestId('form-kind')).toContainText('مربع المكتبة الإلكترونية');
  await expect(page.getByTestId('tile-fields')).toBeVisible();
  // a tile has no book count and no «أنهي جزء»
  await expect(page.getByTestId('shelf-limit')).toHaveCount(0);

  await page.getByTestId('shelf-title').fill('مكتبتنا الرقمية');
  await page.getByTestId('shelf-subtitle').fill('اقرأ في أي وقت');
  await page.getByTestId('tile-shape').locator('[data-value="square"]').click();
  await page.getByTestId('tile-size').locator('[data-value="lg"]').click();
  await page.getByTestId('tile-bg').locator('[data-value="teal"]').click();
  await page.getByTestId('tile-fg-hex').fill('#0b1b30');
  await page.getByTestId('tile-border').locator('[data-value="mint"]').click();
  await page.getByTestId('tile-font').locator('[data-value="text"]').click();
  await page.getByTestId('tile-weight').locator('[data-value="regular"]').click();
  await page.getByTestId('tile-align').locator('[data-value="center"]').click();
  await page.getByTestId('tile-icon').locator('[data-value="reader"]').click();
  await page.getByTestId('tile-icon-side').locator('[data-value="end"]').click();
  // when it shows: the same dates / devices every block has
  await page.getByTestId('block-devices').selectOption('desktop');
  await page.getByTestId('shelf-save').click();

  await expect.poll(() => writes.length).toBe(1);
  const row = tileOf(lastPost(writes));
  expect(row).toMatchObject({ kind: 'library-tile', title_ar: 'مكتبتنا الرقمية', subtitle_ar: 'اقرأ في أي وقت', devices: 'desktop' });
  expect(row.section_key).toMatch(/^block:/);
  expect(row.config).toEqual({
    tile: { shape: 'square', bg: 'teal', fg: '#0b1b30', border: 'mint', font: 'text', size: 'lg', weight: 'regular', align: 'center', icon: 'reader', icon_side: 'end' },
  });
  // and it is in the list, called by its title
  await expect(page.getByTestId('block-row').filter({ hasText: 'مكتبتنا الرقمية' })).toBeVisible();
});

test('المربع: تعديل مربع محفوظ بيرجّع قيمه، ورجوع الشكل الأساسي بيمسحها', async ({ page }) => {
  const saved: Row = {
    channel: 'web', section_key: 'block:tile-1', kind: 'library-tile', node_id: null, title_ar: 'المكتبة', subtitle_ar: null, item_limit: null, visible: true, sort_order: 7,
    starts_at: null, ends_at: null, countries: null, devices: 'all',
    config: { tile: { shape: 'compact', bg: '#123abc', fg: 'white', font: 'display', size: 'sm', weight: 'bold', align: 'end', icon: 'logo', icon_side: 'start' } },
  };
  const { writes } = await setUp(page, [...seedWeb(), saved, ...seedApp()]);
  await page.getByTestId('block-row').filter({ hasText: 'المكتبة' }).getByRole('button', { name: /^تعديل/ }).click();
  await expect(page.getByTestId('tile-shape').locator('[aria-pressed="true"]')).toHaveAttribute('data-value', 'compact');
  await expect(page.getByTestId('tile-align').locator('[aria-pressed="true"]')).toHaveAttribute('data-value', 'end');
  await expect(page.getByTestId('tile-icon').locator('[aria-pressed="true"]')).toHaveAttribute('data-value', 'logo');
  await expect(page.getByTestId('tile-bg-hex')).toHaveValue('#123abc');
  await page.getByTestId('tile-reset').click();
  await expect(page.getByTestId('tile-shape').locator('[aria-pressed="true"]')).toHaveAttribute('data-value', 'banner');
  await page.getByTestId('shelf-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(tileOf(lastPost(writes)).config).toEqual({
    tile: { shape: 'banner', bg: 'navy', fg: 'white', font: 'display', size: 'md', weight: 'bold', align: 'start', icon: 'phone', icon_side: 'start' },
  });
});

test('المربع: تحذير لو الكلام مش بيتقري على الخلفية، وبيرفض صورة أيقونة من غير صورة', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.getByTestId('add-library-tile').click();
  await expect(page.getByTestId('tile-contrast-warning')).toHaveCount(0); // white on the house navy reads well
  await page.getByTestId('tile-bg').locator('[data-value="white"]').click();
  await expect(page.getByTestId('tile-contrast-warning')).toBeVisible();   // white on white does not
  await page.getByTestId('tile-bg').locator('[data-value="navy"]').click();
  await expect(page.getByTestId('tile-contrast-warning')).toHaveCount(0);

  await page.getByTestId('tile-icon').locator('[data-value="image"]').click();
  await expect(page.getByTestId('tile-icon-image')).toBeVisible();
  await page.getByTestId('shelf-save').click();
  await expect(page.getByTestId('shelf-problem')).toContainText('صورة');
  expect(writes).toHaveLength(0);
  // a colour typed half-way is not taken
  await page.getByTestId('tile-icon').locator('[data-value="none"]').click();
  await page.getByTestId('tile-bg-hex').fill('#12');
  await expect(page.getByTestId('tile-bg').locator('[aria-pressed="true"]')).toHaveAttribute('data-value', 'navy');
});
