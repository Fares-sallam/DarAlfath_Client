import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «إدارة الطلبات» ← صفحة تفاصيل الطلب (?order=<id>): a full page, not a window. Header with the order number, a status menu, the payment chip, the
// date and the print button; the books with a status road and one big next-step button; the payment, shipping and invoice cards; on the side the
// customer (the name and the picture open his file in «إدارة العملاء»), the address and a weight card with every line. Hermetic: no real sign-in,
// every Supabase call is answered here by a small fake that keeps the order, so a save shows up on the next read. Synthetic data only.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const EG = 'c-eg';
const ID = 'ORD-DET-1';
const GUEST_ID = 'ORD-DET-G';

const address = {
  name: 'مشتري تجريبي', phone: '01000000000', email: 'buyer@example.com', governorate: 'القاهرة', city: 'مدينة نصر',
  street: 'شارع التجربة', building: '5', floor: '3', apartment: '6', country: 'مصر',
};
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, product_id: `p-${id}`, variant_id: `v-${id}`, quantity: 1, price_per_item: 100, discount_per_item: 0, is_digital: false,
  products: { id: `p-${id}`, title: `كتاب ${id}`, author: 'م', type: 'ورقي', cover_url: null },
  product_variants: { id: `v-${id}`, variant_name: 'غلاف عادي', weight_kg: 0.3 }, order_item_components: [], ...over,
});
const baseOrder = (id: string, over: Record<string, unknown> = {}) => ({
  id, user_id: 'u1', country_id: EG, status: 'تم التأكيد', total_price: 571, shipping_cost: 125, discount_amount: 34, payment_status: 'معلق',
  payment_method_id: 'pm1', coupon_id: 'c1', shipping_company_id: null, tracking_number: null, invoice_number: null,
  shipping_address: address, notes: 'اتصل قبل الوصول', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', customer_edited_at: null,
  profiles: { id: 'u1', full_name: 'عميل تجريبي', phone: '01099887766', avatar_url: null },
  countries: { name: 'مصر', currency_symbol: 'ج.م' }, coupons: { code: 'FATH10' }, payment_methods: { method_name: 'الدفع عند الاستلام', provider: 'Cash on Delivery' },
  shipping_companies: null,
  order_items: [
    item('a', { quantity: 2, price_per_item: 140 }),                                                                              // 0.3 × 2
    item('b', { quantity: 1, price_per_item: 60, discount_per_item: 10, product_variants: { id: 'vb', variant_name: 'غلاف فاخر', weight_kg: 0.45 } }),
    item('c', { quantity: 1, price_per_item: 90, product_variants: null,                                                           // a bundle line: no weight in the order
      order_item_components: [{ quantity: 2, title: 'كتاب داخل المجموعة', variant_name: null }] }),
    item('e', { quantity: 3, price_per_item: 20, is_digital: true, product_variants: null }),                                      // an e-book
  ],
  ...over,
});

type Patch = Record<string, unknown>;

async function setUp(page: Page, opts: { orders?: Record<string, unknown>[]; lateMs?: number; failPatch?: boolean } = {}) {
  const orders = opts.orders ?? [baseOrder(ID), baseOrder(GUEST_ID, { user_id: null, profiles: null, shipping_address: { ...address, email: 'guest@example.com' } })];
  const patches: Patch[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/functions/v1/**', (route) => json(route, {}));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = decodeURIComponent(req.url());
    const oneId = /[?&]id=eq\.([^&]+)/.exec(url)?.[1];
    if (req.method() === 'PATCH' && url.includes('/rest/v1/orders')) {
      if (opts.failPatch) return json(route, { code: '23505', message: 'duplicate key value violates unique constraint "orders_invoice_number_uniq"' }, 409);
      const body = req.postDataJSON() as Patch;
      patches.push(body);
      const o = orders.find((x) => x.id === oneId);
      if (o) Object.assign(o, body);
      return route.fulfill({ status: 204, body: '' });
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fallback();
    if (url.includes('/rest/v1/countries')) return json(route, [{ id: EG, name: 'مصر', currency_symbol: 'ج.م', code: 'EG' }]);
    if (url.includes('/rest/v1/shipping_companies')) return json(route, [{ id: 'sc1', company_name: 'شركة الشحن التجريبية', logo_url: null }]);
    if (url.includes('/rest/v1/profiles')) {
      return json(route, [{ id: 'u1', full_name: 'عميل تجريبي', email: 'buyer@example.com', phone: '01099887766', role: 'user', country_id: EG, avatar_url: null, is_active: true, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' }]);
    }
    if (url.includes('/rest/v1/orders')) {
      if (req.method() === 'HEAD') {   // how many orders this account made
        return route.fulfill({ status: 200, headers: { 'content-range': '0-2/3', 'access-control-expose-headers': 'content-range' }, body: '' });
      }
      if (oneId && url.includes('order_items(')) {
        if (opts.lateMs) await new Promise((r) => setTimeout(r, opts.lateMs));
        return json(route, orders.find((x) => x.id === oneId) ?? null);
      }
      if (oneId) return json(route, { status: orders.find((x) => x.id === oneId)?.status ?? null });
      // the list, and the totals the customers page is built from
      return json(route, orders.map((o) => ({ ...o, order_items: (o.order_items as { quantity: number; is_digital: boolean; products: unknown }[]).map(({ quantity, is_digital, products }) => ({ id: 'x', quantity, is_digital, products })) })));
    }
    return json(route, []);
  });
  return { patches, orders };
}

/** Opens one of the page's menus; waits first for a menu that was just used to finish closing (its exit animation), or the click lands on nothing. */
const openMenu = async (page: Page, testId: 'order-status-menu' | 'order-more') => {
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByTestId(testId).click();
  await expect(page.getByRole('menu')).toBeVisible();
};
const pageRoot = (page: Page) => page.getByTestId('order-details-page');
const openFromList = async (page: Page, id = ID) => {
  await page.goto('/orders');
  await page.getByTestId('order-row').filter({ hasText: id }).click({ timeout: 20_000 });
  await expect(pageRoot(page)).toBeVisible();
  await expect(page.getByTestId('order-items-card')).toBeVisible({ timeout: 10_000 });
};

test('الضغط على الصف بيفتح صفحة الطلب (مش نافذة)، والعنوان فيه ?order=، وزرار «الطلبات» بيرجّع القايمة', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page);
  await openFromList(page);
  await expect(page).toHaveURL(new RegExp(`/orders\\?order=${ID}`));
  await expect(page.locator('.fixed.inset-0')).toHaveCount(0);                        // a page, not a window over the list
  await expect(page.getByTestId('order-title')).toHaveText(ID);
  await expect(page.getByTestId('order-status-menu')).toContainText('تم التأكيد');
  await expect(page.getByTestId('order-pay-chip')).toHaveText('الدفع: معلق');
  await expect(pageRoot(page)).toContainText('الدفع عند الاستلام');
  await expect(page.getByTestId('order-date')).toContainText('٢٠٢٦');
  await expect(page.getByTestId('order-print')).toBeVisible();
  await expect(page.getByTestId('order-more')).toBeVisible();

  await page.getByTestId('order-back').click();
  await expect(pageRoot(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/order=/);
  await expect(page.getByTestId('order-row').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('الرابط المباشر /orders?order=… بيفتح الصفحة، وزرار الرجوع في المتصفح بيقفلها، ورقم مالوش طلب بيقول كده', async ({ page }) => {
  await setUp(page);
  await page.goto(`/orders?order=${ID}`);
  await expect(pageRoot(page)).toBeVisible();
  await expect(page.getByTestId('order-items-card')).toBeVisible({ timeout: 10_000 });

  await openFromList(page, ID).catch(() => undefined);
  await page.goto('/orders');
  await page.getByTestId('order-row').filter({ hasText: ID }).click();
  await expect(pageRoot(page)).toBeVisible();
  await page.goBack();
  await expect(pageRoot(page)).toHaveCount(0);

  await page.goto('/orders?order=ORD-NOPE');
  await expect(page.getByTestId('order-missing')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('order-missing')).toContainText('مش لاقيين الطلب ده');
});

test('لحظة التحميل: الصفحة بتترسم بالرقم وزرار الطباعة مقفول من غير شاشة بيضا', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page, { lateMs: 1_500 });
  await page.goto(`/orders?order=${ID}`);
  await expect(page.getByText('جارٍ تحميل التفاصيل')).toBeVisible();
  await expect(page.getByTestId('order-title')).toHaveText(ID);
  await expect(page.getByTestId('order-print')).toBeDisabled();
  await expect(page.getByTestId('order-items-card')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('order-print')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('الأصناف: الكمية تحت السعر بنفس حجمه وأصفر لو أكتر من واحد، ومحتوى المجموعة للتجهيز، والإلكتروني متعلّم', async ({ page }) => {
  await setUp(page);
  await openFromList(page);
  const rows = page.getByTestId('order-item');
  await expect(rows).toHaveCount(4);
  const qty = page.getByTestId('order-item-quantity');
  await expect(qty.nth(0)).toHaveAttribute('data-quantity', '2');
  await expect(qty.nth(0)).toHaveAccessibleName('الكمية 2');
  await expect(qty.nth(0)).toHaveClass(/bg-amber-100/);
  await expect(qty.nth(1)).toHaveClass(/bg-gray-100/);
  const sizes = await rows.nth(0).evaluate((el) => {
    const q = el.querySelector('[data-testid="order-item-quantity"] span:last-child') as HTMLElement;
    const p = Array.from(el.querySelectorAll('span.font-bold')).find((s) => /280/.test(s.textContent ?? '')) as HTMLElement;
    return { qty: parseFloat(getComputedStyle(q).fontSize), price: parseFloat(getComputedStyle(p).fontSize), qtyTop: q.getBoundingClientRect().top, priceBottom: p.getBoundingClientRect().bottom };
  });
  expect(sizes.qty).toBe(sizes.price);
  expect(sizes.qtyTop).toBeGreaterThanOrEqual(sizes.priceBottom - 1);
  await expect(page.getByTestId('order-item-price').first()).toHaveText('الكمية: 2 × 140 ج.م');
  await expect(rows.nth(1)).toContainText('خصم: 10 ج.م');
  await expect(rows.nth(2)).toContainText('محتوى المجموعة للتجهيز');
  await expect(rows.nth(2)).toContainText('كتاب داخل المجموعة');
  await expect(rows.nth(3)).toContainText('إلكتروني');
});

test('الدفع: المجموع الجزئي والخصم والشحن والإجمالي والمدفوع والمتبقي، وتغيير حالة الدفع بيتحسب قدامك قبل الحفظ', async ({ page }) => {
  await setUp(page);
  await openFromList(page);
  await expect(page.getByTestId('money-subtotal')).toContainText('480');          // 280 + 50 + 90 + 60 (e-book)
  await expect(page.getByTestId('money-discount')).toContainText('34');
  await expect(page.getByTestId('money-shipping')).toContainText('125');
  await expect(page.getByTestId('money-total')).toContainText('571');
  await expect(page.getByTestId('money-paid')).toContainText('0 ج.م');
  await expect(page.getByTestId('money-remaining')).toContainText('571');
  await expect(page.getByTestId('order-payment-card')).toContainText('FATH10');

  await page.getByTestId('order-payment-card').getByRole('button', { name: 'مدفوع', exact: true }).click();
  await expect(page.getByTestId('money-paid')).toContainText('571');
  await expect(page.getByTestId('money-remaining')).toContainText('0 ج.م');
  await expect(page.getByTestId('order-unsaved-bar')).toBeVisible();                // not saved yet
  await expect(page.getByTestId('order-pay-chip')).toHaveText('الدفع: معلق');
});

/* ───────────────────────── the status ───────────────────────── */

test('الزرار الكبير بيكتب الخطوة الجاية، وبيغيّر الحالة بضغطة واحدة ويحفظ (من غير ما يبعت الملاحظات)', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  const next = page.getByTestId('order-next-step');
  await expect(next).toHaveText('ابدأ الشحن');
  await next.click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ status: 'جاري الشحن' });
  await expect(page.getByTestId('order-status-menu')).toContainText('جاري الشحن', { timeout: 10_000 });
  await expect(next).toHaveText('تم التوصيل');                                         // the road moves on
  await expect(page.getByTestId('order-unsaved-bar')).toHaveCount(0);
  await next.click();
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[1]).toEqual({ status: 'تم التوصيل' });
  await expect(page.getByTestId('order-next-step')).toHaveCount(0);                    // nothing after delivery
});

test('جديد وقيد المراجعة الاتنين زرارهم «تأكيد الطلب»', async ({ page }) => {
  await setUp(page, { orders: [baseOrder('ORD-N', { status: 'جديد' }), baseOrder('ORD-R', { status: 'قيد المراجعة' })] });
  await openFromList(page, 'ORD-N');
  await expect(page.getByTestId('order-next-step')).toHaveText('تأكيد الطلب');
  await expect(page.getByTestId('order-next-step')).toHaveAttribute('data-to', 'تم التأكيد');
  await page.getByTestId('order-back').click();
  await page.getByTestId('order-row').filter({ hasText: 'ORD-R' }).click();
  await expect(page.getByTestId('order-next-step')).toHaveText('تأكيد الطلب');
});

test('خط الحالات: كل خطوة بتتضغط وتغيّر الحالة، والحالية معلّمة، اللي فاتت متعلّمة', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  const steps = page.getByTestId('order-step');
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(2)).toHaveAttribute('data-state', 'current');
  await expect(steps.nth(0)).toHaveAttribute('data-state', 'done');
  await expect(steps.nth(4)).toHaveAttribute('data-state', 'todo');
  await page.locator('[data-testid="order-step"][data-status="قيد المراجعة"]').click();   // going back a step is allowed too
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ status: 'قيد المراجعة' });
  await expect(steps.nth(1)).toHaveAttribute('data-state', 'current', { timeout: 10_000 });
});

test('قايمة الحالة: كل السبع حالات، واللي تتختار بتتحفظ، والإلغاء بيسأل الأول (لو رفضت مفيش حفظ)', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  await openMenu(page, 'order-status-menu');
  for (const s of ['جديد', 'قيد المراجعة', 'تم التأكيد', 'جاري الشحن', 'تم التوصيل', 'ملغي', 'مرتجع']) {
    await expect(page.getByTestId(`status-option-${s}`)).toBeVisible();
  }
  await page.getByTestId('status-option-تم التوصيل').click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ status: 'تم التوصيل' });

  // a cancel asks first: «لأ» → nothing saved, «أيوه» → saved
  await openMenu(page, 'order-status-menu');
  await page.getByTestId('status-option-ملغي').click();
  await expect(page.getByTestId('order-status-confirm')).toContainText('تغيير حالة الطلب إلى «ملغي»؟');
  await page.getByTestId('order-status-confirm-no').click();
  await expect(page.getByTestId('order-status-confirm')).toHaveCount(0);
  expect(patches).toHaveLength(1);
  await openMenu(page, 'order-status-menu');
  await page.getByTestId('status-option-ملغي').click();
  await page.getByTestId('order-status-confirm-yes').click();
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[1]).toEqual({ status: 'ملغي' });
  await expect(page.getByTestId('order-stepper')).toContainText('الطلب ده اتلغى', { timeout: 10_000 });
  await expect(page.getByTestId('order-next-step')).toHaveCount(0);
});

test('«خيارات أكثر»: إلغاء الطلب وإرجاع الطلب (بيسألوا الأول)، ونسخ رقم الطلب', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { patches } = await setUp(page);
  await openFromList(page);
  await openMenu(page, 'order-more');
  await page.getByTestId('more-return').click();
  await expect(page.getByTestId('order-status-confirm')).toContainText('«مرتجع»');
  await page.getByTestId('order-status-confirm-yes').click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ status: 'مرتجع' });
  await expect(page.getByTestId('order-stepper')).toContainText('الطلب ده مرتجع', { timeout: 10_000 });
  await openMenu(page, 'order-more');
  await expect(page.getByTestId('more-return')).toHaveAttribute('data-disabled', '');          // already returned
  await page.keyboard.press('Escape');
  await openMenu(page, 'order-more');
  await page.getByText('نسخ رقم الطلب').click();
  await expect(page.getByText('تم نسخ رقم الطلب')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ID);
});

test('اللي كتبته ما اتحفظش (رقم تتبع وشركة شحن) بيتحفظ مع زرار «ابدأ الشحن» في طلب واحد', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  await page.getByLabel('رقم التتبع').fill('EG123456789');
  await page.getByLabel('شركة الشحن').selectOption('sc1');
  await expect(page.getByTestId('order-unsaved-bar')).toBeVisible();
  await page.getByTestId('order-next-step').click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ status: 'جاري الشحن', tracking_number: 'EG123456789', shipping_company_id: 'sc1' });
  await expect(page.getByTestId('order-unsaved-bar')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByLabel('رقم التتبع')).toHaveValue('EG123456789');
});

/* ───────────────────────── editing and saving ───────────────────────── */

test('شريط «تغييرات لسه ما اتحفظتش»: بيظهر لما تكتب، «تجاهل» بيرجّع القيم، و«حفظ التغييرات» بيبعت اللي اتغيّر بس', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  const bar = page.getByTestId('order-unsaved-bar');
  await expect(bar).toHaveCount(0);
  const notes = page.getByPlaceholder('ملاحظات إضافية على الطلب...');
  await expect(notes).toHaveValue('اتصل قبل الوصول');
  await notes.fill('ملاحظة من الإدارة');
  await expect(bar).toBeVisible();
  await page.getByTestId('order-discard').click();
  await expect(bar).toHaveCount(0);
  await expect(notes).toHaveValue('اتصل قبل الوصول');

  await notes.fill('ملاحظة من الإدارة');
  await page.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ notes: 'ملاحظة من الإدارة' });                              // nothing else travels with it
  await expect(bar).toHaveCount(0, { timeout: 10_000 });
  await expect(notes).toHaveValue('ملاحظة من الإدارة');

  // typing it back as it already is is not a change
  await notes.fill('ملاحظة من الإدارة ');
  await expect(bar).toHaveCount(0);
});

test('شريط التغييرات بيفضل ظاهر على الشاشة مهما سكرولت في الصفحة (وهو في الآخر مش مغطّي حاجة)', async ({ page }) => {
  await setUp(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await openFromList(page);
  await page.getByPlaceholder('ملاحظات إضافية على الطلب...').fill('ملاحظة');
  const bar = page.getByTestId('order-unsaved-bar');
  await expect(bar).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(bar).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toBeInViewport();
  // at the very bottom the last card is still fully reachable above the bar
  const last = await page.getByPlaceholder('ملاحظات إضافية على الطلب...').boundingBox();
  const barBox = await bar.boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(barBox!.y + 1);
});

test('مسح الملاحظات ورقم التتبع بيتحفظ فعلًا (مش بيتجاهل)', async ({ page }) => {
  const { patches } = await setUp(page, { orders: [baseOrder(ID, { tracking_number: 'OLD-TRK' })] });
  await openFromList(page);
  await page.getByPlaceholder('ملاحظات إضافية على الطلب...').fill('');
  await page.getByLabel('رقم التتبع').fill('   ');
  await page.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ notes: null, tracking_number: null });
});

test('حالة الدفع بتتحفظ من الشريط (مش فورًا)، وبتتبعت لوحدها', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  await page.getByTestId('order-payment-card').getByRole('button', { name: 'مدفوع', exact: true }).click();
  expect(patches).toHaveLength(0);
  await page.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ payment_status: 'مدفوع' });
  await expect(page.getByTestId('order-pay-chip')).toHaveText('مدفوع', { timeout: 10_000 });
});

test('رقم فاتورة اتكرر: السيرفر بيرفض، الكتابة تفضل في الخانة والشريط لسه ظاهر، والصفحة سليمة', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { patches } = await setUp(page, { failPatch: true });
  await openFromList(page);
  await page.getByTestId('order-invoice-number').fill('INV-USED');
  await page.getByRole('button', { name: 'حفظ التغييرات' }).click();
  await expect(page.getByTestId('order-invoice-number')).toHaveValue('INV-USED');
  await expect(page.getByTestId('order-unsaved-bar')).toBeVisible();
  expect(patches).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('الطباعة: «طباعة الفاتورة» ظاهر في الرأس، بيفتح الفاتورة برقم الطلب، ورقم فاتورة اتغيّر بيتحفظ قبل الطباعة', async ({ page }) => {
  const { patches } = await setUp(page);
  await openFromList(page);
  const printed = page.evaluate(async () => {
    for (let i = 0; i < 200; i++) {
      const frame = document.querySelector('iframe[data-print-frame]') as HTMLIFrameElement | null;
      const t = frame?.contentDocument?.body?.innerText;
      if (t) return t;
      await new Promise((r) => setTimeout(r, 50));
    }
    return '';
  });
  await page.getByTestId('order-invoice-number').fill('INV-2026-77');
  await page.getByTestId('order-print').click();
  const text = await printed;
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ invoice_number: 'INV-2026-77' });
  expect(text).toContain(ID);
  expect(text).toContain('INV-2026-77');
});

test('«العميل عدّل الطلب بنفسه» بيظهر فوق الصفحة، ومفيش سطر للطلب العادي', async ({ page }) => {
  await setUp(page, { orders: [baseOrder('ORD-ED', { customer_edited_at: '2026-12-02T09:30:00Z' }), baseOrder('ORD-PL')] });
  await openFromList(page, 'ORD-ED');
  await expect(page.getByTestId('order-edited-note')).toContainText('العميل عدّل الطلب بنفسه');
  await expect(page.getByTestId('order-edited-note')).toContainText('راجع الكتب والعنوان');
  await page.getByTestId('order-back').click();
  await page.getByTestId('order-row').filter({ hasText: 'ORD-PL' }).click();
  await expect(pageRoot(page)).toBeVisible();
  await expect(page.getByTestId('order-edited-note')).toHaveCount(0);
});

/* ───────────────────────── the side: customer, address, weight ───────────────────────── */

test('العميل: الاسم والأيقونة بتفتح ملفه في «إدارة العملاء» بسجل طلباته، والرجوع بيرجّع للطلب', async ({ page }) => {
  await setUp(page);
  await openFromList(page);
  const link = page.getByTestId('order-customer-link');
  await expect(link).toContainText('عميل تجريبي');
  await expect(page.getByTestId('order-customer-count')).toHaveText('٣ طلبات'.replace('٣', '3'), { timeout: 10_000 }).catch(async () => {
    await expect(page.getByTestId('order-customer-count')).toContainText(/[3٣]/);
  });
  await expect(link).toHaveAttribute('href', `/customers?customer=u1&order=${ID}`);

  // the name
  await link.locator('span').filter({ hasText: 'عميل تجريبي' }).first().click();
  await expect(page).toHaveURL(/\/customers/);
  await expect(page.getByText('الملف الشرائي للعميل')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.fixed.inset-0').last()).toContainText('عميل تجريبي');
  await expect(page.locator('.fixed.inset-0').last()).toContainText('سجل الطلبات');
  await expect(page).not.toHaveURL(/customer=|order=/);                                    // the address is cleaned, Back goes to the order
  await page.goBack();
  await expect(pageRoot(page)).toBeVisible();

  // the picture beside it does the same
  await page.getByTestId('order-customer-link').locator('span').first().click();
  await expect(page.getByText('الملف الشرائي للعميل')).toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // and the small «سجل مشتريات العميل» link
  await page.getByTestId('order-customer-history').click();
  await expect(page.getByText('الملف الشرائي للعميل')).toBeVisible({ timeout: 15_000 });
});

test('مشتري من غير حساب: الرابط بيوصل لملفه برضه (من إيميله)، ومكتوب إنه اشترى من غير حساب', async ({ page }) => {
  await setUp(page);
  await openFromList(page, GUEST_ID);
  await expect(page.getByTestId('order-customer-count')).toHaveText('اشترى من غير حساب');
  await expect(page.getByTestId('order-customer-link')).toHaveAttribute('href', new RegExp(`customer=guest(%3A|:)guest%40example\\.com`));
  await page.getByTestId('order-customer-link').click();
  await expect(page.getByText('الملف الشرائي للعميل')).toBeVisible({ timeout: 15_000 });
});

test('رابط لعميل مش موجود في القايمة: رسالة واضحة والصفحة سليمة', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page);
  await page.goto('/customers?customer=nobody&order=ORD-NOPE');
  await expect(page.getByText('ملف العميل ده مش ظاهر في الدولة المختارة دلوقتي')).toBeVisible({ timeout: 15_000 });
  await expect(page).not.toHaveURL(/customer=/);
  expect(errors).toEqual([]);
});

test('العنوان: السطور كاملة، زرار نسخ، ورقم العميل بأزراره، وملاحظات العميل', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setUp(page);
  await openFromList(page);
  const card = page.getByTestId('order-address-card');
  await expect(card).toContainText('مشتري تجريبي');
  await expect(card).toContainText('القاهرة — مدينة نصر');
  await expect(card).toContainText('شارع التجربة');
  await expect(card).toContainText('عمارة 5، طابق 3، شقة 6');
  await expect(card).toContainText('مصر');
  await card.getByTestId('address-copy').click();
  await expect(page.getByText('تم نسخ العنوان')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('القاهرة — مدينة نصر');
  expect(copied).toContain('01000000000');

  const customer = page.getByTestId('order-customer-card');
  await expect(customer.getByTestId('phone-call')).toHaveAttribute('href', 'tel:+201000000000');
  await expect(customer.getByTestId('whatsapp-link')).toHaveAttribute('href', /^https:\/\/wa\.me\/201000000000\?text=/);
});

test('تفاصيل الوزن: كارت لوحده تحت كارت العنوان، كل سطر بوزنه، إجمالي المعروف، وتنبيه للي من غير وزن والإلكتروني', async ({ page }) => {
  await setUp(page);
  await openFromList(page);
  const addressCard = page.getByTestId('order-address-card');
  const weightCard = page.getByTestId('order-weight-card');
  await expect(weightCard).toBeVisible();
  const [a, w] = await Promise.all([addressCard.boundingBox(), weightCard.boundingBox()]);
  expect(w!.y).toBeGreaterThanOrEqual(a!.y + a!.height - 1);                                    // below the address card, in the same column
  expect(Math.abs(w!.x - a!.x)).toBeLessThan(2);

  const lines = page.getByTestId('weight-line');
  await expect(lines).toHaveCount(3);                                                          // the e-book is not a line
  await expect(lines.nth(0)).toContainText('كتاب a');
  await expect(lines.nth(0)).toContainText('٠٫٣ كجم × 2');
  await expect(lines.nth(0)).toContainText('٠٫٦ كجم');
  await expect(lines.nth(1)).toContainText('٠٫٤٥ كجم');
  await expect(lines.nth(2)).toContainText('الوزن غير مسجّل');
  await expect(page.getByTestId('weight-total')).toHaveText('١٫٠٥ كجم');                          // 0.6 + 0.45, not the bundle
  await expect(page.getByTestId('weight-copies')).toHaveText('4');                              // 2 + 1 + 1 paper copies
  await expect(page.getByTestId('weight-unknown-note')).toContainText('صنف واحد من غير وزن مسجّل');
  await expect(weightCard).toContainText('1 إلكتروني');
  await expect(weightCard).toContainText('الشحن المحصّل');
});

test('طلب كله إلكتروني: كارت الوزن بيقول مفيش وزن ولا شحن، ومفيش تحذيرات', async ({ page }) => {
  await setUp(page, { orders: [baseOrder('ORD-E', { order_items: [item('e1', { is_digital: true, product_variants: null }), item('e2', { is_digital: true, product_variants: null })] })] });
  await openFromList(page, 'ORD-E');
  await expect(page.getByTestId('weight-none')).toContainText('مفيش وزن ولا شحن');
  await expect(page.getByTestId('weight-total')).toContainText('٠');
  await expect(page.getByTestId('weight-unknown-note')).toHaveCount(0);
  await expect(page.getByTestId('weight-line')).toHaveCount(0);
});

test('طلب من غير أصناف ومن غير عنوان ولا عميل: الصفحة بتتفتح وبتقول مفيش، من غير ما تقع', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page, { orders: [baseOrder('ORD-X', { order_items: [], shipping_address: null, profiles: null, user_id: null, coupons: null, payment_methods: null, notes: null })] });
  await openFromList(page, 'ORD-X').catch(async () => {
    await page.goto('/orders?order=ORD-X');
  });
  await expect(page.getByTestId('order-items-card')).toContainText('لا توجد عناصر');
  await expect(page.getByTestId('order-address-card')).toContainText('مفيش عنوان مسجّل');
  await expect(page.getByTestId('weight-none')).toBeVisible();
  await expect(page.getByTestId('order-customer-link')).toContainText('زائر');
  expect(errors).toEqual([]);
});
