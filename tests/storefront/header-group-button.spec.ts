import { test, expect, type Page } from '../fixtures';

// A group in the top menu («كتب المعلم والتجويد», a heading that gathers two categories): its row shows how many different
// books it holds, and a button inside it opens a page with those categories one under the other. Answered by the test; nothing is written.

const NOW = '2026-01-01T00:00:00Z';
const node = (over: Record<string, unknown>) => ({
  id: 'x', parent_id: null, type: 'category', name_ar: 'عنصر', name_en: null, slug: 'x',
  description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0,
  show_in_menu_web: true, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'title', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 12, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: NOW, updated_at: NOW, ...over,
});
const menu = (over: Record<string, unknown>) => ({
  id: 'm', channel: 'web', parent_id: null, kind: 'node', node_id: null, label_ar: null, label_en: null, url: null,
  sort_order: 0, visible: true, auto_children: false, created_at: NOW, updated_at: NOW, ...over,
});

const NODES = [
  node({ id: 'ser', type: 'section', name_ar: 'قسم الاختبار', slug: 'ser' }),
  node({ id: 'teach', parent_id: 'ser', name_ar: 'كتب المعلم', slug: 'teach', sort_web: 0 }),
  node({ id: 'tajweed', parent_id: 'ser', name_ar: 'كتب التجويد', slug: 'tajweed', sort_web: 1 }),
  node({ id: 'reading', parent_id: 'ser', name_ar: 'كتب القراءة', slug: 'reading', sort_web: 2 }),
];
const link = (product_id: string, node_id: string, sort_order = 0) => ({ product_id, node_id, is_primary: false, sort_order });
// كتب المعلم: b1..b5 · كتب التجويد: b4..b6 (b4 and b5 are in both) · كتب القراءة: b7
const LINKS = [
  ...['b1', 'b2', 'b3', 'b4', 'b5'].map((b, i) => link(b, 'teach', i)),
  ...['b4', 'b5', 'b6'].map((b, i) => link(b, 'tajweed', i)),
  link('b7', 'reading'),
];
const ITEMS = [
  menu({ id: 'home', kind: 'home', sort_order: 0 }),
  menu({ id: 'main', node_id: 'ser', sort_order: 1 }),
  menu({ id: 'grp', parent_id: 'main', kind: 'group', label_ar: 'كتب المعلم والتجويد', sort_order: 0 }),
  menu({ id: 'g-teach', parent_id: 'grp', node_id: 'teach', sort_order: 0 }),
  menu({ id: 'g-tajweed', parent_id: 'grp', node_id: 'tajweed', sort_order: 1 }),
  // a group that holds only an outside link: nothing to open under it
  menu({ id: 'grp-links', parent_id: 'main', kind: 'group', label_ar: 'روابط', sort_order: 1 }),
  menu({ id: 'l1', parent_id: 'grp-links', kind: 'link', label_ar: 'موقع', url: 'https://example.com', sort_order: 0 }),
  menu({ id: 'reading-row', parent_id: 'main', node_id: 'reading', sort_order: 2 }),
];

async function stubMenu(page: Page) {
  await page.route('**/rest/v1/menu_items*', (route) => route.fulfill({ json: ITEMS }));
  await page.route('**/rest/v1/catalog_nodes*', (route) => route.fulfill({ json: NODES }));
  await page.route('**/rest/v1/product_nodes*', (route) => route.fulfill({ json: LINKS }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: Array.from({ length: 7 }, (_, i) => ({
        product_id: `b${i + 1}`, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'x', category_name: 'x',
        country_code: 'EG', min_price: 50, max_price: 50, starting_price: 50, images: [],
      })),
    }));
}

const openMenu = async (page: Page) => {
  const dropdown = page.locator('.nav-dropdown', { hasText: 'قسم الاختبار' });
  await expect(dropdown).toBeVisible({ timeout: 20_000 });
  await dropdown.hover();
  return dropdown;
};

test('صف المجموعة بيعرض عدد الكتب المختلفة (الكتاب اللي في التصنيفين بيتعد مرة)، والتصنيفات تحتها بعددها', async ({ page }) => {
  await stubMenu(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/contact');
  const dropdown = await openMenu(page);
  const groupRow = dropdown.locator('.nav-flyout__item', { hasText: 'كتب المعلم والتجويد' }).first().locator(':scope > .nav-dropdown__row');
  await expect(groupRow.locator('small')).toHaveText('6 كتب'); // 5 + 3 would be 8: two books are in both
  await groupRow.hover();
  const panel = dropdown.locator('.nav-flyout__item', { hasText: 'كتب المعلم والتجويد' }).first().locator(':scope > .nav-flyout__panel');
  await expect(panel.locator('.nav-flyout__item', { hasText: 'كتب المعلم' }).locator(':scope > .nav-dropdown__row small')).toHaveText('5 كتب');
  await expect(panel.locator('.nav-flyout__item', { hasText: 'كتب التجويد' }).locator(':scope > .nav-dropdown__row small')).toHaveText('3 كتب');
  // a group with only a link inside has no count
  const linksRow = dropdown.locator('.nav-flyout__item', { hasText: 'روابط' }).first().locator(':scope > .nav-dropdown__row');
  await expect(linksRow.locator('small')).toHaveText('');
});

test('جوه المجموعة زر «عرض كل …» بيفتح التصنيفين تحت بعض، وكل تصنيف بكتبه وزر «عرض الكل»', async ({ page }) => {
  await stubMenu(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/contact');
  const dropdown = await openMenu(page);
  const group = dropdown.locator('.nav-flyout__item', { hasText: 'كتب المعلم والتجويد' }).first();
  await group.locator(':scope > .nav-dropdown__row').hover();
  const button = group.locator(':scope > .nav-flyout__panel').getByTestId('group-all');
  await expect(button).toHaveText('عرض كل كتب المعلم والتجويد');
  await expect(button).toHaveAttribute('href', '/group/grp');
  // the group without a node inside has no such button
  const linksGroup = dropdown.locator('.nav-flyout__item', { hasText: 'روابط' }).first();
  await linksGroup.locator(':scope > .nav-dropdown__row').hover();
  await expect(linksGroup.getByTestId('group-all')).toHaveCount(0);

  await group.locator(':scope > .nav-dropdown__row').hover();
  await button.click();
  await expect(page).toHaveURL(/\/group\/grp$/);
  await expect(page.getByTestId('group-hero').getByRole('heading', { level: 1 })).toHaveText('كتب المعلم والتجويد');
  await expect(page.getByTestId('group-hero')).toContainText('6 كتاب');
  const strips = page.getByTestId('group-strip');
  await expect(strips).toHaveCount(2);
  await expect(strips.nth(0).locator('h2')).toHaveText('كتب المعلم');
  await expect(strips.nth(1).locator('h2')).toHaveText('كتب التجويد');
  await expect(strips.nth(0)).toContainText('5 كتاب');
  await expect(strips.nth(1)).toContainText('3 كتاب');
  // one under the other, not side by side
  const a = await strips.nth(0).boundingBox();
  const b = await strips.nth(1).boundingBox();
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 2);
  await expect(strips.nth(0).getByRole('link', { name: 'عرض الكل' })).toHaveAttribute('href', '/books?node=teach');
  await expect(strips.nth(1).getByRole('link', { name: 'عرض الكل' })).toHaveAttribute('href', '/books?node=tajweed');
  // each strip holds its own category's books (b4 and b5 are in both)
  await expect(strips.nth(0).locator('h3')).toHaveText(['كتاب 1', 'كتاب 2', 'كتاب 3', 'كتاب 4', 'كتاب 5']);
  await expect(strips.nth(1).locator('h3')).toHaveText(['كتاب 4', 'كتاب 5', 'كتاب 6']);
});

test('صفحة مجموعة مش موجودة: رسالة واضحة ورابط لكل الكتب', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/group/nope');
  await expect(page.getByTestId('group-missing')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('group-missing').getByRole('link', { name: 'كل الكتب' })).toHaveAttribute('href', '/books');
});

test('قايمة الموبايل: المجموعة المفتوحة فيها نفس الزر', async ({ page }) => {
  await stubMenu(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/contact');
  await page.getByRole('button', { name: 'فتح القائمة' }).click();
  const drawer = page.locator('.mobile-nav-overlay--open');
  await expect(drawer).toBeVisible({ timeout: 20_000 });
  await drawer.getByRole('button', { name: 'فتح قسم الاختبار' }).click();
  await drawer.getByRole('button', { name: 'كتب المعلم والتجويد', exact: true }).click();
  await expect(drawer.getByTestId('mobile-group-all')).toHaveAttribute('href', '/group/grp');
});
