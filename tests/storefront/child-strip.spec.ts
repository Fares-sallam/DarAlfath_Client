import { test, expect, type Page } from '../fixtures';

// The strip of a series' / section's sub-categories (a picture and a name each) under its name and text: off until the dashboard
// turns it on for that page, a card opens that category's books, it moves by itself one card every few seconds (and starts over
// at the end) unless the dashboard or the visitor says otherwise, and the dashboard's unsaved draft decides what is drawn in the
// preview. The tree is answered by the test; nothing is written.

const NOW = '2026-01-01T00:00:00Z';
// the preview only takes UUID-shaped ids, so the fixture's are
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SER = uid(1);
const EMPTY = uid(90);
const OFF = uid(91);
const cat = (n: number) => uid(100 + n);
const node = (over: Record<string, unknown>) => ({
  id: 'x', parent_id: null, type: 'category', name_ar: 'عنصر', name_en: null, slug: 'x',
  description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0,
  show_in_menu_web: true, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 20, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: NOW, updated_at: NOW, ...over,
});

const CATS = Array.from({ length: 9 }, (_, i) =>
  node({ id: cat(i + 1), parent_id: SER, name_ar: `تصنيف ${i + 1}`, slug: `c${i + 1}`, sort_web: i, image_url: i === 0 ? 'https://img.test/c1.svg' : null }));
const LINKS = [
  ...CATS.map((c, i) => ({ product_id: `b${i + 1}`, node_id: c.id, is_primary: false, sort_order: 0 })),
  { product_id: 'b1', node_id: OFF, is_primary: false, sort_order: 0 },
];
const BOOKS = Array.from({ length: 9 }, (_, i) => `b${i + 1}`);

async function stub(page: Page, over: Record<string, unknown> = {}) {
  const nodes = [
    node({ id: SER, type: 'series', name_ar: 'سلسلة الاختبار', slug: 'ser', intro_ar: 'نبذة عن السلسلة.', ...over }),
    ...CATS,
    node({ id: EMPTY, parent_id: SER, name_ar: 'تصنيف فاضي', slug: 'empty', sort_web: 20 }),
    node({ id: OFF, parent_id: SER, name_ar: 'مخفي من الأشرطة', slug: 'off', sort_web: 21, show_as_strip: false }),
  ];
  await page.route('**/rest/v1/catalog_nodes*', (route) => (route.request().method() !== 'GET' ? route.fallback() : route.fulfill({ json: nodes })));
  await page.route('**/rest/v1/product_nodes*', (route) => (route.request().method() !== 'GET' ? route.fallback() : route.fulfill({ json: LINKS })));
  await page.route('**/rest/v1/menu_items*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/store_departments*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: BOOKS.map((product_id, i) => ({
        product_id, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'x', category_name: 'x',
        country_code: 'EG', min_price: 50, max_price: 50, starting_price: 50, images: [],
      })),
    }));
  await page.route('https://img.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#2aa3ab"/></svg>' }));
}

const strip = (page: Page) => page.getByTestId('child-strip');
const cards = (page: Page) => page.getByTestId('child-card');
const track = (page: Page) => strip(page).locator('.scroll-rail__track');
const position = (page: Page) => track(page).evaluate((el) => Math.abs(el.scrollLeft));
const send = (page: Page, message: Record<string, unknown>) => page.evaluate((m) => window.postMessage({ type: 'daralfath:display-preview', ...m }, window.location.origin), message);
const on = { child_strip_show: true, child_strip_auto: true, child_strip_secs: 1 };

test('مقفول افتراضيًا: الصفحة زي ما كانت من غير الشريط', async ({ page }) => {
  await stub(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/books?series=${SER}`);
  await expect(page.getByTestId('node-hero')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('node-strip')).toHaveCount(9);
  await expect(strip(page)).toHaveCount(0);
});

test('شغّال: كروت التصنيفات بصورها وأسمائها بعد النبذة وقبل أشرطة الكتب، والفاضي والمخفي مبيظهروش', async ({ page }) => {
  await stub(page, on);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  await expect(strip(page).getByRole('heading', { name: 'التصنيفات الفرعية' })).toBeVisible();
  await expect(cards(page)).toHaveCount(9);
  await expect(cards(page).nth(0).locator('.child-card__name')).toHaveText('تصنيف 1');
  await expect(cards(page).nth(8).locator('.child-card__name')).toHaveText('تصنيف 9');
  await expect(strip(page).getByText('تصنيف فاضي')).toHaveCount(0);
  await expect(strip(page).getByText('مخفي من الأشرطة')).toHaveCount(0);

  // the category's own picture when it has one, the house mark on a mint ground when it has none
  await expect(cards(page).nth(0).locator('img')).toHaveAttribute('src', 'https://img.test/c1.svg');
  await expect(cards(page).nth(0).locator('.child-card__pic--empty')).toHaveCount(0);
  await expect(cards(page).nth(1).locator('.child-card__pic--empty')).toHaveCount(1);
  await expect(cards(page).nth(1).locator('img')).toHaveCount(0);

  // after the name and text, before the books' own strips
  const [hero, bar, books] = await Promise.all([
    page.getByTestId('node-hero').boundingBox(), strip(page).boundingBox(), page.getByTestId('node-strip').first().boundingBox(),
  ]);
  expect(bar!.y).toBeGreaterThanOrEqual(hero!.y + hero!.height - 1);
  expect(books!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);
});

test('الضغط على كارت بيفتح كتب التصنيف مباشرة', async ({ page }) => {
  await stub(page, on);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/books?series=${SER}`);
  await expect(cards(page).nth(2)).toHaveAttribute('href', `/books?node=${cat(3)}`, { timeout: 20_000 });
  await cards(page).nth(2).click();
  await expect(page).toHaveURL(new RegExp(`/books\\?node=${cat(3)}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'تصنيف 3' })).toBeVisible();
});

test('بيتحرك لوحده كارت كل ثانية وبيرجع من الأول لما يوصل للآخر', async ({ page }) => {
  await stub(page, on);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  expect(await position(page)).toBeLessThan(5);

  let peak = 0;
  await expect.poll(async () => {
    const value = await position(page);
    peak = Math.max(peak, value);
    return peak > 150 && value < 5;
  }, { timeout: 25_000, intervals: [250] }).toBe(true);
});

test('«يتحرك لوحده» مقفول من اللوحة: الشريط ثابت', async ({ page }) => {
  await stub(page, { ...on, child_strip_auto: false });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toHaveAttribute('data-auto', 'off', { timeout: 20_000 });
  await page.waitForTimeout(2600);
  expect(await position(page)).toBeLessThan(5);
});

test('الماوس فوق الشريط بيوقّفه', async ({ page }) => {
  await stub(page, on);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  await track(page).scrollIntoViewIfNeeded();
  const box = (await track(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(2600);
  expect(await position(page)).toBeLessThan(5);
});

test('لو الجهاز طالب تقليل الحركة: الشريط ثابت', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await stub(page, on);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2600);
  expect(await position(page)).toBeLessThan(5);
});

test('المعاينة: مسودة اللوحة بتفتح الشريط وتغيّر الصور قبل الحفظ، وبترجع', async ({ page }) => {
  await stub(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/books?series=${SER}&preview=display`);
  await expect(page.getByTestId('node-hero')).toBeVisible({ timeout: 20_000 });
  await expect(strip(page)).toHaveCount(0);

  await send(page, { nodePage: { id: SER, fields: { child_strip_show: true, child_strip_auto: false, child_images: { [cat(2)]: 'https://img.test/c2.svg', [cat(1)]: null } } } });
  await expect(strip(page)).toBeVisible();
  await expect(strip(page)).toHaveAttribute('data-auto', 'off');
  await expect(cards(page).nth(1).locator('img')).toHaveAttribute('src', 'https://img.test/c2.svg');
  await expect(cards(page).nth(0).locator('.child-card__pic--empty')).toHaveCount(1); // the picture taken off in the draft

  // a draft for another page is ignored; null goes back to the saved page (off)
  await send(page, { nodePage: { id: uid(999), fields: { child_strip_show: false } } });
  await expect(strip(page)).toHaveCount(0);
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: true } } });
  await expect(strip(page)).toBeVisible();
  await send(page, { nodePage: null });
  await expect(strip(page)).toHaveCount(0);
});

test('المعاينة: مسودة بتقفل شريط محفوظ شغّال، وعنوان الصورة لازم https', async ({ page }) => {
  await stub(page, on);
  await page.goto(`/books?series=${SER}&preview=display`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: false } } });
  await expect(strip(page)).toHaveCount(0);
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: true, child_images: { [cat(2)]: 'javascript:alert(1)', [cat(3)]: 'http://insecure.test/x.png' } } } });
  await expect(strip(page)).toBeVisible();
  await expect(cards(page).nth(1).locator('img')).toHaveCount(0);
  await expect(cards(page).nth(2).locator('img')).toHaveCount(0);
});
