import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «إدارة الطلبات» ← تفاصيل الطلب: the quantity of each item is shown under its price, in the same size as the price (the small «الكمية: …» line in the details
// stays as it was). Hermetic: no real sign-in, every Supabase call is answered here, nothing is written.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const EG = 'c-eg';
const ORDER_ID = 'ORD-20261130-qty001';
const LIST = [{
  id: ORDER_ID, user_id: null, total_price: 1915, created_at: '2026-11-30T10:42:00Z', country_id: EG,
  shipping_address: { name: 'مشتري تجريبي', phone: '01000000000', city: 'تلا', governorate: 'المنوفية' },
}];
const detail = {
  id: ORDER_ID, user_id: null, country_id: EG, status: 'جديد', total_price: 1915, shipping_cost: 165, discount_amount: 0, payment_status: 'معلق',
  shipping_address: { name: 'مشتري تجريبي', phone: '01000000000', governorate: 'المنوفية', city: 'تلا', street: 'شارع الاختبار 1', country: 'مصر' },
  created_at: '2026-11-30T10:42:00Z', updated_at: '2026-11-30T10:42:00Z', profiles: null,
  countries: { name: 'مصر', currency_symbol: 'ج.م' }, coupons: null, payment_methods: { method_name: 'الدفع عند الاستلام' }, shipping_companies: null,
  order_items: [
    { id: 'i1', product_id: 'p1', variant_id: 'v1', quantity: 50, price_per_item: 35, discount_per_item: 0, is_digital: false,
      products: { id: 'p1', title: 'كتاب بخمسين نسخة', author: 'م', type: 'ورقي' }, product_variants: { id: 'v1', variant_name: 'مقاس 24*17', weight_kg: 0.3 } },
    { id: 'i2', product_id: 'p2', variant_id: 'v2', quantity: 1, price_per_item: 100, discount_per_item: 0, is_digital: false,
      products: { id: 'p2', title: 'كتاب بنسخة واحدة', author: 'م', type: 'ورقي' }, product_variants: { id: 'v2', variant_name: 'غلاف عادي', weight_kg: 0.2 } },
  ],
};

async function openOrder(page: Page) {
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/**', (route) => {
    const req = route.request();
    const url = decodeURIComponent(req.url());
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fallback();
    if (url.includes('/rest/v1/countries')) return json(route, [{ id: EG, name: 'مصر', currency_symbol: 'ج.م', code: 'EG' }]);
    if (url.includes('/rest/v1/orders')) {
      if (/[?&]id=eq\.[^&]+/.test(url) && url.includes('order_items')) return json(route, detail);
      if (url.includes('product_variants')) return json(route, detail);
      return json(route, LIST);
    }
    return json(route, []);
  });
  await page.goto('/orders');
  await page.getByTitle('عرض التفاصيل').first().click({ timeout: 20_000 });
  const modal = page.getByTestId('order-details-page');
  await expect(modal.getByText('كتاب بخمسين نسخة').first()).toBeVisible({ timeout: 10_000 });
  return modal;
}

test('كمية كل صنف ظاهرة تحت السعر بنفس حجم خطه، والسطر الصغير في التفاصيل زي ما هو', async ({ page }) => {
  const modal = await openOrder(page);
  const qty = modal.getByTestId('order-item-quantity');
  await expect(qty).toHaveCount(2);
  await expect(qty.nth(0)).toHaveAttribute('data-quantity', '50');
  await expect(qty.nth(0)).toContainText('50');
  await expect(qty.nth(1)).toHaveAttribute('data-quantity', '1');
  await expect(qty.nth(0)).toHaveAccessibleName('الكمية 50');

  const row = modal.getByTestId('order-item').filter({ hasText: 'كتاب بخمسين نسخة' }).first();
  const price = row.locator('span.font-bold.text-gray-800').first();
  await expect(price).toContainText('1,750');
  // the number is the same size as the price, and sits under it (not beside the small line)
  const sizes = await row.evaluate((el) => {
    const q = el.querySelector('[data-testid="order-item-quantity"] span:last-child') as HTMLElement;
    const p = Array.from(el.querySelectorAll('span.font-bold')).find((s) => /1,750/.test(s.textContent ?? '')) as HTMLElement;
    return { qty: parseFloat(getComputedStyle(q).fontSize), price: parseFloat(getComputedStyle(p).fontSize), qtyTop: q.getBoundingClientRect().top, priceBottom: p.getBoundingClientRect().bottom };
  });
  expect(sizes.qty).toBe(sizes.price);
  expect(sizes.qtyTop).toBeGreaterThanOrEqual(sizes.priceBottom - 1);

  // the details below are untouched: the small quantity × price line and the variant; the weight has its own card now
  await expect(row).toContainText('الكمية: 50 × 35');
  await expect(row).toContainText('مقاس 24*17');
  await expect(modal.getByTestId('weight-line').filter({ hasText: 'كتاب بخمسين نسخة' })).toContainText('٠٫٣ كجم × 50');
});

test('أكتر من واحد بيتلوّن أصفر (يلفت النظر وقت التجهيز)، والواحد رمادي هادي', async ({ page }) => {
  const modal = await openOrder(page);
  const qty = modal.getByTestId('order-item-quantity');
  await expect(qty.nth(0)).toHaveClass(/bg-amber-100/);
  await expect(qty.nth(1)).toHaveClass(/bg-gray-100/);
});
