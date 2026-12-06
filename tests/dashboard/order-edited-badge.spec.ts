import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «إدارة الطلبات»: an order the customer changed himself («تعديل الطلب») says so, in the list (a small «عدّله العميل») and in the order window
// (a line with when), so the person packing it looks at its books and address again. An order he did not touch shows nothing, and saving
// the window never puts back the delivery notes the customer changed after it was opened. Hermetic: every Supabase call is answered here.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const EG = 'c-eg';
const address = { name: 'مشتري تجريبي', phone: '01000000000', governorate: 'المنوفية', city: 'تلا', street: 'شارع الاختبار 1', country: 'مصر' };
const base = (id: string, over: Record<string, unknown> = {}) => ({
  id, user_id: null, country_id: EG, status: 'جديد', total_price: 350, shipping_cost: 50, discount_amount: 0, payment_status: 'معلق',
  shipping_address: address, notes: 'ملاحظة العميل الأولى', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', customer_edited_at: null,
  profiles: null, countries: { name: 'مصر', currency_symbol: 'ج.م' }, coupons: null, payment_methods: { method_name: 'الدفع عند الاستلام' }, shipping_companies: null,
  order_items: [{ id: `${id}-i1`, product_id: 'p1', variant_id: 'v1', quantity: 3, price_per_item: 100, discount_per_item: 0, is_digital: false,
    products: { id: 'p1', title: 'كتاب أ', author: 'م', type: 'ورقي' }, product_variants: { id: 'v1', variant_name: 'ورقي', weight_kg: 0.3 } }],
  ...over,
});
const EDITED = base('ORD-ED', { customer_edited_at: '2026-12-02T09:30:00Z' });
const PLAIN = base('ORD-PL');

async function setUp(page: Page) {
  const patches: { url: string; body: Record<string, unknown> }[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/functions/v1/**', (route) => json(route, {}));
  await page.route('**/rest/v1/**', (route) => {
    const req = route.request();
    const url = decodeURIComponent(req.url());
    if (req.method() === 'PATCH' && url.includes('/rest/v1/orders')) {
      patches.push({ url, body: req.postDataJSON() });
      return route.fulfill({ status: 204, body: '' });
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fallback();
    if (url.includes('/rest/v1/countries')) return json(route, [{ id: EG, name: 'مصر', currency_symbol: 'ج.م', code: 'EG' }]);
    if (url.includes('/rest/v1/orders')) {
      const one = /[?&]id=eq\.([^&]+)/.exec(url);
      if (one && url.includes('order_items(')) return json(route, [EDITED, PLAIN].find((o) => o.id === one[1]) ?? null);
      if (one) return json(route, { status: 'جديد' });
      return json(route, [EDITED, PLAIN]);
    }
    return json(route, []);
  });
  return { patches };
}

const row = (page: Page, id: string) => page.getByTestId('order-row').filter({ hasText: id });

test('الطلب اللي العميل عدّله عليه «عدّله العميل» في القايمة، واللي ما اتلمسش مفيهوش', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders');
  await expect(row(page, 'ORD-ED')).toBeVisible({ timeout: 20_000 });
  await expect(row(page, 'ORD-ED').getByTestId('edited-chip')).toHaveText('عدّله العميل');
  await expect(row(page, 'ORD-ED').getByTestId('edited-chip')).toHaveAttribute('title', /العميل عدّل الطلب بنفسه/);
  await expect(row(page, 'ORD-PL').getByTestId('edited-chip')).toHaveCount(0);
});

test('جوه نافذة الطلب: سطر بيقول إن العميل عدّله، ومفيش سطر للطلب العادي', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders');
  await row(page, 'ORD-ED').click();
  await expect(page.getByTestId('order-edited-note')).toContainText('العميل عدّل الطلب بنفسه');
  await expect(page.getByTestId('order-edited-note')).toContainText('راجع الكتب والعنوان');
  await page.getByRole('button', { name: 'حفظ التغييرات' }).waitFor();
  await page.keyboard.press('Escape');
  await page.goto('/orders');
  await row(page, 'ORD-PL').click();
  await expect(page.getByText('تفاصيل الطلب')).toBeVisible();
  await expect(page.getByTestId('order-edited-note')).toHaveCount(0);
});

test('حفظ النافذة من غير ما تلمس الملاحظات: الملاحظات مش بتتبعت (العميل ممكن يكون غيّرها)، ولو غيّرتها بتتبعت', async ({ page }) => {
  const { patches } = await setUp(page);
  await page.goto('/orders');
  await row(page, 'ORD-PL').click();
  const modal = page.locator('.fixed.inset-0').last();
  await modal.getByRole('button', { name: 'تم التأكيد' }).click();
  await modal.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]!.body).toMatchObject({ status: 'تم التأكيد' });
  expect('notes' in patches[0]!.body).toBe(false);

  await row(page, 'ORD-PL').click();
  const again = page.locator('.fixed.inset-0').last();
  await again.getByPlaceholder('ملاحظات إضافية على الطلب...').fill('ملاحظة من الإدارة');
  await again.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[1]!.body).toMatchObject({ notes: 'ملاحظة من الإدارة' });
});
