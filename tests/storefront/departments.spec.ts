import { test, expect } from '../fixtures';

test('عرض الكل يفتح نفس بطاقات شريط الأقسام في شبكة من عمودين على الهاتف', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const nodes = [1, 2, 3, 4].map((n) => ({
    id: `section-${n}`, name_ar: `القسم ${n}`, type: 'section', image_url: null,
    show_web: true, hide_when_empty: false,
  }));
  await page.route('**/rest/v1/catalog_nodes*', (route) => route.fulfill({ json: nodes }));
  await page.route('**/rest/v1/store_departments*', (route) => route.fulfill({
    json: [3, 1, 2, 4].map((n) => ({ node_id: `section-${n}`, sort_order: n })),
  }));
  await page.route('**/rest/v1/product_nodes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/products_public_catalog*', (route) => route.fulfill({ json: [] }));

  await page.goto('/');
  const strip = page.locator('.store-departments').first();
  await expect(strip.getByRole('link', { name: 'عرض الكل' })).toBeVisible();
  await strip.getByRole('link', { name: 'عرض الكل' }).click();

  await expect(page).toHaveURL(/\/departments$/);
  const grid = page.locator('.departments-page__grid');
  const cards = grid.locator('.department-card');
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toContainText('القسم 3');
  expect(await grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length)).toBe(2);

  await cards.first().click();
  await expect(page).toHaveURL(/\/books\?node=section-3$/);
});
