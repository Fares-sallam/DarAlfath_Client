import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «مكان الكتاب» in the book form: what the book is filed under at the top (with its section worked out from its category), the
// categories grouped under their section (a group for what sits in no section), a search, and the series.
// Hermetic: no real sign-in; every write is answered with an empty success and recorded, nothing reaches the database.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const node = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, parent_id: null, type: 'category', name_ar: name, name_en: null, slug: id, description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0, show_in_menu_web: false, show_in_bar_web: true, show_in_bar_app: true,
  hide_when_empty: true, books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null, intro_ar: null,
  intro_en: null, video_url: null, intro_media: 'auto', intro_image_url: null, intro_align: 'right', intro_font_px: 16, intro_pad_right: 0, intro_pad_left: 0,
  intro_text_pos: 'side', page_layout: 'auto', strips_limit: 12, show_as_strip: true, legacy_table: null, legacy_id: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
});
const NODES = [
  node('sec-a', 'قسم الفتح', { type: 'section', sort_web: 0 }),
  node('sec-b', 'قسم القصص', { type: 'section', sort_web: 1 }),
  node('writing', 'الكتابة', { parent_id: 'sec-a', sort_web: 0 }),
  node('pen', 'علم بالقلم', { parent_id: 'writing' }),
  node('math', 'الحساب', { parent_id: 'sec-a', sort_web: 1 }),
  node('stories', 'قصص وحكايات', { parent_id: 'sec-b' }),
  node('free', 'إصدارات حرة', { type: 'collection', sort_web: 5 }),
  node('ser-on', 'سلسلة الرياحين', { type: 'series', sort_web: 6 }),
  node('ser-off', 'سلسلة قديمة', { type: 'series', is_active: false, sort_web: 7 }),
];
const CATEGORIES = ['writing', 'pen', 'math', 'stories', 'free'].map((id) => ({
  id, name: NODES.find((n) => n.id === id)!.name_ar, slug: id, description: null, created_at: '2026-01-01T00:00:00Z',
}));
const SERIES = [{ id: 'ser-on', name: 'سلسلة الرياحين', author: null }, { id: 'ser-off', name: 'سلسلة قديمة', author: null }];

async function setUp(page: Page, book: { category: string | null; extras?: string[]; series?: string[] }) {
  const writes: { method: string; url: string; body: unknown }[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    if (!get) {
      let body: unknown = null;
      try { body = req.postDataJSON(); } catch { /* no body */ }
      writes.push({ method: req.method(), url, body });
      // saving the book asks for the saved row back
      const asObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
      const row = (id: string) => (asObject ? { id } : [{ id }]);
      if (/\/rest\/v1\/products\?/.test(url)) return json(route, row('p1'));
      if (/\/rest\/v1\/product_variants/.test(url)) return json(route, row('v1'), req.method() === 'POST' ? 201 : 200);
      return route.fulfill({ status: 204, body: '' });
    }
    if (/\/rest\/v1\/rpc\//.test(url)) return json(route, []);
    if (url.includes('/rest/v1/catalog_nodes')) return json(route, NODES);
    if (url.includes('/rest/v1/categories') && !url.includes('product_categories')) return json(route, CATEGORIES);
    if (url.includes('/rest/v1/book_series')) return json(route, SERIES);
    if (url.includes('/rest/v1/product_nodes')) return json(route, []);
    if (url.includes('/rest/v1/products') && url.includes('product_variants')) {
      const named = (id: string) => ({ id, name: NODES.find((n) => n.id === id)!.name_ar, slug: id });
      return json(route, [{
        id: 'p1', title: 'كتاب التجربة', author: 'مؤلف', publisher: null, page_count: null, publication_year: null, description: 'وصف', cover_url: null,
        category_id: book.category, isbn: null, keywords: [], type: 'ورقي', cost_price: 20, base_price: 50, sale_price: null, profit: 30, is_active: true,
        is_bundle: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
        categories: book.category ? named(book.category) : null,
        electronic_books: null,
        product_series: (book.series ?? []).map((series_id) => ({ series_id })),
        product_categories: (book.extras ?? []).map((id) => ({ category_id: id, categories: named(id) })),
        bundle_items: [],
        product_variants: [{
          id: 'v1', product_id: 'p1', variant_name: 'ورق عادي', variant_type: 'مادي', sku: null, iap_product_id: null, price: 50, cost_price: 20,
          base_price: 50, sale_price: null, sale_channel: null, stock: 10, reserved_stock: 0, min_stock: 0, country_id: 'eg', weight_kg: 0.3,
        }],
      }]);
    }
    return json(route, []);
  });
  return writes;
}

async function openForm(page: Page) {
  await page.goto('/books');
  const edit = page.getByTitle('تعديل').first();
  await expect(edit).toBeVisible({ timeout: 20_000 });
  await edit.click();
  await expect(page.getByTestId('placement-picker')).toBeVisible();
}

const group = (page: Page, key: string) => page.getByTestId(`placement-group-${key}`);

test('الأقسام متجمّعة: كل قسم بتصنيفاته، والتصنيف الفرعي بيقول هو جوه إيه، وفي مجموعة «خارج الأقسام»', async ({ page }) => {
  await setUp(page, { category: null });
  await openForm(page);
  await expect(page.getByTestId('summary-no-primary')).toBeVisible();

  const titles = await page.locator('[data-testid^="placement-group-toggle-"]').allInnerTexts();
  expect(titles.map((t) => t.replace(/\s+/g, ' '))).toEqual([
    expect.stringContaining('قسم الفتح'), expect.stringContaining('قسم القصص'), expect.stringContaining('خارج الأقسام'),
  ]);
  // folded until opened (nothing is chosen yet)
  await expect(group(page, 'sec-a')).toHaveAttribute('data-open', 'false');
  await expect(page.getByTestId('place-row-math')).toHaveCount(0);

  await page.getByTestId('placement-group-toggle-sec-a').click();
  await expect(group(page, 'sec-a')).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('place-row-writing')).toBeVisible();
  await expect(page.getByTestId('place-row-pen')).toContainText('داخل الكتابة');
  await expect(page.getByTestId('place-row-stories')).toHaveCount(0);

  await page.getByTestId('placement-group-toggle-none').click();
  await expect(page.getByTestId('place-row-free')).toContainText('مجموعة');
  // a section is shown as a heading, never offered as a choice
  await expect(page.getByTestId('place-row-sec-a')).toHaveCount(0);
});

test('اختيار تصنيف أساسي بيظهر قسمه فوق، وإضافي واحد بس مش الأساسي، والإزالة من الشريط', async ({ page }) => {
  await setUp(page, { category: null });
  await openForm(page);
  const summary = page.getByTestId('placement-summary');

  await page.getByTestId('placement-group-toggle-sec-a').click();
  await page.getByTestId('place-primary-math').click();
  await expect(summary.getByTestId('chip-section')).toContainText('قسم الفتح');
  await expect(summary.getByTestId('chip-primary')).toContainText('الحساب');
  await expect(page.getByTestId('summary-no-primary')).toHaveCount(0);
  // the primary cannot also be an extra
  await expect(page.getByTestId('place-extra-math')).toBeDisabled();

  await page.getByTestId('place-extra-writing').click();
  await expect(summary.getByTestId('chip-extra')).toContainText('الكتابة');
  // a second primary replaces the first (and leaves the extras it was chosen from)
  await page.getByTestId('place-primary-writing').click();
  await expect(summary.getByTestId('chip-primary')).toContainText('الكتابة');
  await expect(summary.getByTestId('chip-extra')).toHaveCount(0);

  await page.getByRole('button', { name: 'إزالة الكتابة' }).click();
  await expect(page.getByTestId('summary-no-primary')).toBeVisible();
});

test('الكتاب اللي ليه أماكن: اللي اتختار ظاهر فوق وقسمه مفتوح، والبحث بيفرز ويفتح', async ({ page }) => {
  await setUp(page, { category: 'math', extras: ['stories'], series: ['ser-on'] });
  await openForm(page);
  const summary = page.getByTestId('placement-summary');
  await expect(summary.getByTestId('chip-primary')).toContainText('الحساب');
  await expect(summary.getByTestId('chip-extra')).toContainText('قصص وحكايات');
  await expect(summary.getByTestId('chip-series')).toContainText('سلسلة الرياحين');
  // both sections that hold a chosen category start open, the loose group does not
  await expect(group(page, 'sec-a')).toHaveAttribute('data-open', 'true');
  await expect(group(page, 'sec-b')).toHaveAttribute('data-open', 'true');
  await expect(group(page, 'none')).toHaveAttribute('data-open', 'false');

  await page.getByTestId('placement-search').fill('قلم');
  await expect(page.getByTestId('place-row-pen')).toBeVisible();
  await expect(page.getByTestId('place-row-math')).toHaveCount(0);
  await expect(group(page, 'sec-b')).toHaveCount(0);
  await page.getByTestId('placement-search').fill('حرة');
  await expect(group(page, 'none')).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('place-row-free')).toBeVisible();
  await page.getByTestId('placement-search').fill('لا يوجد شيء كده');
  await expect(page.getByTestId('placement-no-match')).toBeVisible();
});

test('السلاسل: المفعّلة بس، والمطفية بتظهر لو الكتاب لسه فيها، والتصنيف المختار هو اللي بيتحفظ', async ({ page }) => {
  const writes = await setUp(page, { category: 'math', series: ['ser-off'] });
  await openForm(page);
  await expect(page.getByTestId('place-series-ser-on')).toBeVisible();
  await expect(page.getByTestId('place-series-ser-off')).toContainText('مطفية');

  await page.getByTestId('place-series-ser-on').click();
  await expect(page.getByTestId('place-series-ser-on')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('placement-group-toggle-sec-b').click();
  await page.getByTestId('place-primary-stories').click();
  await page.getByRole('button', { name: 'حفظ التعديلات' }).click();

  await expect.poll(() => writes.some((w) => /\/rest\/v1\/products\?/.test(w.url) && w.method === 'PATCH')).toBe(true);
  const patch = writes.find((w) => /\/rest\/v1\/products\?/.test(w.url) && w.method === 'PATCH')!;
  expect((patch.body as { category_id: string }).category_id).toBe('stories');
});
