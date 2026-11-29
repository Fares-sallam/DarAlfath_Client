import { test, expect, type Page } from '../fixtures';

// The e-library tile on the home page (set up in the dashboard's «الصفحة الرئيسية»): its words, icon, colours, font, shape and
// alignment, where it opens (every e-book), and that page: the books page filtered to books that have an e-book copy.
// Hermetic: the layout, the catalog and the copies are answered here, nothing is written.

type Row = Record<string, unknown>;
const row = (key: string, kind: string, order: number, over: Row = {}): Row => ({
  section_key: key, kind, node_id: null, title_ar: null, subtitle_ar: null, item_limit: null, visible: true, sort_order: order, config: {}, ...over,
});
const tileRow = (tile: Row, over: Row = {}): Row => row('block:tile1', 'library-tile', 1, { config: { tile }, ...over });

const BOOKS = ['b1', 'b2', 'b3', 'b4'];
const variant = (product_id: string, digital: boolean) => ({
  variant_id: `${product_id}-${digital ? 'd' : 'p'}`, product_id, variant_name: digital ? 'إلكتروني' : 'ورقي', variant_type: digital ? 'رقمي' : 'مادي',
  price: 100, old_price: 100, new_price: 100, is_digital: digital, is_available: true, available_stock: digital ? null : 20, country_code: 'EG', currency_symbol: 'ج.م',
});
// b1 and b3 have an e-book copy
const VARIANTS = [variant('b1', false), variant('b1', true), variant('b2', false), variant('b3', true), variant('b4', false)];

async function stub(page: Page, layout: Row[]) {
  await page.route('**/rest/v1/home_layout*', (route) => route.fulfill({ json: layout }));
  await page.route('**/rest/v1/catalog_nodes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/product_nodes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/storefront_appearance*', (route) => route.fulfill({ json: [{ id: 1 }] }));
  await page.route('**/rest/v1/home_best_sellers*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/intro_videos*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/home_feature_boxes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/product_variants_public*', (route) => route.fulfill({ json: VARIANTS }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: BOOKS.map((product_id, i) => ({
        product_id, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'c', category_name: 'تصنيف', type: 'ورقي', country_code: 'EG',
        min_price: 100, max_price: 100, starting_price: 100, max_discount_pct: 0, old_price: 100, created_at: `2026-0${i + 1}-01T00:00:00Z`, images: [], currency_symbol: 'ج.م',
      })),
    }));
}

const tile = (page: Page) => page.getByTestId('library-tile');

test('المربع: كلامه الجاهز، وبيفتح كل الكتب الإلكترونية، وفي مكانه بين الرفوف', async ({ page }) => {
  await stub(page, [row('departments', 'departments', 0), tileRow({ shape: 'banner' }), row('new-arrivals', 'new-arrivals', 2)]);
  await page.goto('/');
  await expect(tile(page)).toBeVisible({ timeout: 20_000 });
  await expect(tile(page)).toContainText('المكتبة الإلكترونية');
  await expect(tile(page)).toContainText('تقرأها داخل تطبيق دار الفتح');
  await expect(tile(page)).toHaveAttribute('href', /\/books\?ebook=1$/);
  await expect(tile(page)).toHaveAttribute('data-shape', 'banner');
});

test('المربع: الكلام اللي كتبته، وألوانك والخط والمحاذاة والشكل بتتطبّق', async ({ page }) => {
  await stub(page, [
    row('departments', 'departments', 0),
    tileRow(
      { shape: 'square', bg: '#0A3C5F', fg: 'mint', border: 'teal', font: 'text', size: 'lg', weight: 'regular', align: 'center', icon: 'reader', icon_side: 'end' },
      { title_ar: 'مكتبتنا الرقمية', subtitle_ar: 'اقرأ في أي وقت' },
    ),
  ]);
  await page.goto('/');
  await expect(tile(page)).toBeVisible({ timeout: 20_000 });
  await expect(tile(page)).toContainText('مكتبتنا الرقمية');
  await expect(tile(page)).toContainText('اقرأ في أي وقت');
  const css = await tile(page).evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, fg: s.color, edge: s.borderTopColor, font: s.fontFamily, shape: el.getAttribute('data-shape'), cls: el.className };
  });
  expect(css.bg).toBe('rgb(10, 60, 95)');           // #0a3c5f, typed by hand
  expect(css.fg).toBe('rgb(218, 232, 230)');        // «mint» from the house colours
  expect(css.edge).toBe('rgb(42, 163, 171)');       // «teal» edge
  expect(css.font).toContain('Bahij');              // the text font, not the headings one
  expect(css.shape).toBe('square');
  expect(css.cls).toContain('library-tile--align-center');
  expect(css.cls).toContain('library-tile--icon-end');
  expect(css.cls).toContain('library-tile--size-lg');
  // a square really is square
  const box = await tile(page).boundingBox();
  expect(Math.abs(box!.width - box!.height)).toBeLessThan(3);
});

test('المربع: أيقونة جاهزة، أو صورتك، أو من غير أيقونة', async ({ page }) => {
  await stub(page, [row('departments', 'departments', 0), tileRow({ icon: 'image', icon_image_url: 'https://cdn.example.test/my-logo.png' })]);
  await page.goto('/');
  await expect(tile(page)).toBeVisible({ timeout: 20_000 });
  await expect(tile(page).locator('.library-tile__icon img')).toHaveAttribute('src', 'https://cdn.example.test/my-logo.png');

  const ready = await page.context().newPage();
  await stub(ready, [row('departments', 'departments', 0), tileRow({ icon: 'phone' })]);
  await ready.goto('/');
  await expect(ready.getByTestId('library-tile').locator('.library-tile__icon svg')).toBeVisible({ timeout: 20_000 });

  const bare = await page.context().newPage();
  await stub(bare, [row('departments', 'departments', 0), tileRow({ icon: 'none' })]);
  await bare.goto('/');
  await expect(bare.getByTestId('library-tile')).toBeVisible({ timeout: 20_000 });
  await expect(bare.getByTestId('library-tile').locator('.library-tile__icon')).toHaveCount(0);
});

test('المربع: بيتخبّى لو مقفول أو على الموبايل بس والزائر على كمبيوتر', async ({ page }) => {
  await stub(page, [row('departments', 'departments', 0), tileRow({}, { devices: 'mobile' }), row('new-arrivals', 'new-arrivals', 2)]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await expect(tile(page)).toHaveCount(0);

  const off = await page.context().newPage();
  await stub(off, [row('departments', 'departments', 0), tileRow({}, { visible: false })]);
  await off.goto('/');
  await expect(off.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await expect(off.getByTestId('library-tile')).toHaveCount(0);
});

test('صفحة الكتب الإلكترونية: الكتب اللي ليها نسخة إلكترونية بس، والفلتر ظاهر في الشريط', async ({ page }) => {
  await stub(page, [row('departments', 'departments', 0)]);
  await page.goto('/books?ebook=1');
  await expect(page.getByRole('heading', { name: 'الكتب الإلكترونية' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.books-grid--catalog .product-card, .books-grid--catalog > *')).toHaveCount(2);
  await expect(page.locator('.books-grid--catalog')).toContainText('كتاب 1');
  await expect(page.locator('.books-grid--catalog')).toContainText('كتاب 3');
  await expect(page.locator('.books-grid--catalog')).not.toContainText('كتاب 2');
  // the chip says so and takes it off
  await expect(page.getByRole('button', { name: /إزالة كتب إلكترونية فقط/ })).toBeVisible();
  await page.getByRole('button', { name: /إزالة كتب إلكترونية فقط/ }).click();
  await expect(page.locator('.books-grid--catalog > *')).toHaveCount(4);
});
