import { test, expect, type Page, type Route } from '../fixtures';
import { storefrontStorageKey } from '../support/session';
import { addFirstBookToCart, fillCheckoutSteps } from './helpers';

// Discounts and offers («إدارة الكوبونات والخصم»): what the shop shows. The percentage / amount offers are already inside the prices
// the catalog serves (the database does that: see supabase/migrations/20261224_discount_offers.sql), so these specs are about the
// rest: the «اشتري 2 وخذ 1 مجانًا» label on a card, the offers listed on a book's page, and the cart that names the free copies and the
// saving (priced by the database's apply_offers, here answered in flight). Real books are read; nothing is written anywhere.

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

type CatalogRow = { product_id: string };

/**
 * Answers the offers view for every book the catalog serves (so whichever cards the page shows are covered), and records the ids.
 * `offer` shapes the row; pass null for «no offers», or 'missing' for a database that does not have the view yet.
 */
async function withOffers(page: Page, offer: Record<string, unknown> | null | 'missing') {
  const seen = new Set<string>();
  await page.route('**/rest/v1/products_public_catalog*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    for (const r of (await response.json()) as CatalogRow[]) seen.add(r.product_id);
    await route.fulfill({ response });
  });
  await page.route('**/rest/v1/discount_offers_live*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    if (offer === 'missing') return json(route, { code: 'PGRST205', message: 'Could not find the table' }, 404);
    if (!offer) return json(route, []);
    // the home page now asks for the offers as it opens, in step with the catalog: wait until the catalog has answered (up to 10 s)
    for (let i = 0; i < 100 && seen.size === 0; i++) await page.waitForTimeout(100);
    return json(route, [...seen].map((product_id) => ({
      offer_id: 'o-bogo', name: 'اشتري 2 وخد التالت', kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, get_discount: 100,
      same_product_only: true, include_digital: false, allow_coupon: true, channel: 'all', country_id: null, ends_at: null, product_id, ...offer,
    })));
  });
}

test('الكارت: «اشتري 2 وخذ 1 مجانًا» على كل كتاب مشمول، وبدونها لو مفيش عرض', async ({ page }) => {
  await withOffers(page, {});
  await page.goto('/books');
  const cards = page.locator('article.book-card');
  await expect(cards.first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('card-offer').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('card-offer').first()).toHaveText('اشتري 2 وخذ 1 مجانًا');
  expect(await page.getByTestId('card-offer').count()).toBe(await cards.count());
});

test('الكارت: لو النسخة التالية بخصم مش مجانية، الشارة بتقول النسبة', async ({ page }) => {
  await withOffers(page, { get_discount: 20, buy_qty: 5, get_qty: 1 });
  await page.goto('/books');
  await expect(page.getByTestId('card-offer').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('card-offer').first()).toHaveText('اشتري 5 وخذ 1 بخصم 20٪');
});

test('الكارت: مفيش شارة لو مفيش عروض، أو العرض للتطبيق بس، أو الجدول لسه ما اتفعّلش (والصفحة شغّالة)', async ({ page }) => {
  for (const offer of [null, { channel: 'app' }, 'missing'] as const) {
    await withOffers(page, offer);
    await page.goto('/books');
    await expect(page.locator('article.book-card').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('card-offer')).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('صفحة الكتاب: العروض اللي شغّالة دلوقتي بأسمائها وتاريخ نهايتها', async ({ page }) => {
  await withOffers(page, { name: 'عرض الجمعة', ends_at: new Date(Date.now() + 3 * 86_400_000).toISOString() });
  await page.goto('/');
  const first = page.getByRole('button', { name: /^فتح صفحة/ }).first();
  await expect(first).toBeVisible({ timeout: 15_000 });
  await first.click();
  await page.waitForURL(/\/book\//);
  const offers = page.getByTestId('book-offers');
  await expect(offers).toBeVisible({ timeout: 15_000 });
  await expect(offers.getByTestId('book-offer')).toHaveCount(1);
  await expect(offers).toContainText('عرض الجمعة');
  await expect(offers).toContainText('اشتري 2 وخذ 1 مجانًا');
  await expect(offers).toContainText('ينتهي');
  // an offer that allows coupons says nothing about them
  await expect(page.getByTestId('book-offer-no-coupon')).toHaveCount(0);
});

test('صفحة الكتاب: العرض اللي مش بيسمح بكوبون بيقول كده', async ({ page }) => {
  await withOffers(page, { allow_coupon: false, name: 'عرض الجمعة', get_discount: 50 });
  await page.goto('/');
  const first = page.getByRole('button', { name: /^فتح صفحة/ }).first();
  await expect(first).toBeVisible({ timeout: 15_000 });
  await first.click();
  await page.waitForURL(/\/book\//);
  await expect(page.getByTestId('book-offers')).toContainText('اشتري 2 وخذ 1 بخصم 50٪', { timeout: 15_000 });
  await expect(page.getByTestId('book-offer-no-coupon')).toHaveText('لا يُجمع مع كود خصم');
});

/** «Buy 1, get the next one at D% off» for the cart: half of each line, rounded down, gets the discount (100 = free). */
async function answerApplyOffers(page: Page, opts: { discount?: number; blockedBy?: string[] } = {}) {
  const discount = opts.discount ?? 100;
  const asked: { p_items: { variant_id: string; quantity: number; unit_price: number }[]; p_channel: string; p_country: string | null }[] = [];
  await page.route('**/rest/v1/rpc/apply_offers', async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const lines: Record<string, unknown>[] = [];
    for (const i of body.p_items as { variant_id: string; quantity: number; unit_price: number }[]) {
      const cheaper = Math.floor(i.quantity / 2);
      if (i.quantity - cheaper > 0) lines.push({ variant_id: i.variant_id, product_id: 'p', quantity: i.quantity - cheaper, price_per_item: i.unit_price, free: false });
      if (cheaper > 0) {
        lines.push({
          variant_id: i.variant_id, product_id: 'p', quantity: cheaper, price_per_item: Math.round(i.unit_price * (100 - discount)) / 100,
          free: discount >= 100, list_price: i.unit_price, discount_percent: discount,
        });
      }
    }
    await json(route, {
      lines, subtotal: 0, savings: 0, applied: [{ offer_id: 'o1', name: 'اشتري 1 وخذ 1', kind: 'buy_get', savings: 1 }],
      coupon_blocked_by: opts.blockedBy ?? [],
    });
  });
  return asked;
}

const cartItems = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]') as { variant_id: string; quantity: number; price: number; available_stock: number | null }[]);
/** «١٬٢٣٠٫٥ ج.م» or «1,230.5 EGP» to 1230.5 */
const num = (text: string) =>
  Number(/\d+(?:\.\d+)?/.exec(text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,]/g, '').replace(/٫/g, '.'))?.[0]);

test('السلة: النسخة المجانية والوفر باسم العرض، والإجمالي = الفرعي − الوفر + الشحن، والحساب من قاعدة البيانات بقناة الموقع', async ({ page }) => {
  const asked = await answerApplyOffers(page);
  await addFirstBookToCart(page);
  const [line] = await cartItems(page);
  test.skip(!line || (line.available_stock != null && line.available_stock < 2), 'الكتاب الأول مفيهوش نسختين للاختبار');
  await page.evaluate(() => {
    const cart = JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]');
    cart[0].quantity = 2;
    localStorage.setItem('daralfath_client_cart', JSON.stringify(cart));
  });
  await page.goto('/cart');

  await expect(page.getByTestId('cart-row-free')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('cart-row-free')).toContainText('نسخة مجانًا');
  const saving = page.getByTestId('cart-offer-savings');
  await expect(saving).toContainText('اشتري 1 وخذ 1');

  const [item] = await cartItems(page);
  const list = num(await page.locator('.cart-summary__row', { hasText: 'الإجمالي الفرعي' }).locator('b').innerText());
  const off = num(await saving.locator('b').innerText());
  const ship = num(await page.locator('.cart-summary__row', { hasText: /^الشحن/ }).locator('b').innerText());
  const total = num(await page.locator('.cart-summary__row--total b').innerText());
  expect(list).toBeCloseTo(item.price * 2, 2); // two copies at the book's price
  expect(off).toBeCloseTo(item.price, 2); // one of them free
  expect(total).toBeCloseTo(list - off + ship, 2);

  // what the shop asked the database: the website's prices, per edition
  const ask = asked.at(-1)!;
  expect(ask.p_channel).toBe('web');
  expect(ask.p_items).toEqual([{ variant_id: item.variant_id, quantity: 2, unit_price: item.price }]);
});

test('السلة: النسخة التالية بخصم 50٪ (مش مجانية): الصف بيقول النسبة، والوفر نص السعر', async ({ page }) => {
  await answerApplyOffers(page, { discount: 50 });
  await addFirstBookToCart(page);
  const [line] = await cartItems(page);
  test.skip(!line || (line.available_stock != null && line.available_stock < 2), 'الكتاب الأول مفيهوش نسختين للاختبار');
  await page.evaluate(() => {
    const cart = JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]');
    cart[0].quantity = 2;
    localStorage.setItem('daralfath_client_cart', JSON.stringify(cart));
  });
  await page.goto('/cart');
  await expect(page.getByTestId('cart-row-free')).toContainText('نسخة بخصم 50٪', { timeout: 15_000 });
  const [item] = await cartItems(page);
  const off = num(await page.getByTestId('cart-offer-savings').locator('b').innerText());
  expect(off).toBeCloseTo(item.price / 2, 1);
});

test('السلة: بدون عروض مفيش سطر وفر ولا نسخة مجانية، وفشل الحساب ما بيكسرش السلة', async ({ page }) => {
  await page.route('**/rest/v1/rpc/apply_offers', (route) => json(route, { code: 'PGRST202', message: 'Could not find the function public.apply_offers' }, 404));
  await addFirstBookToCart(page);
  await page.goto('/cart');
  await expect(page.getByRole('heading', { name: 'سلة المشتريات' })).toBeVisible();
  await expect(page.locator('.cart-row').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('cart-offer-savings')).toHaveCount(0);
  await expect(page.getByTestId('cart-row-free')).toHaveCount(0);
});

test('السلة: سعر قديم محفوظ بيتحدّث للسعر الحالي (خصم بدأ أو انتهى بعد ما الكتاب اتضاف)', async ({ page }) => {
  await addFirstBookToCart(page);
  const [before] = await cartItems(page);
  await page.evaluate((stale) => {
    const cart = JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]');
    cart[0].price = stale;
    localStorage.setItem('daralfath_client_cart', JSON.stringify(cart));
  }, before.price + 50);
  await page.goto('/cart');
  await expect.poll(async () => (await cartItems(page))[0]?.price, { timeout: 15_000 }).toBeCloseTo(before.price, 2);
});


// ── the cart as a reason to add one more ───────────────────────────────────────────────────────────────────────────────────

/** The offers view answers one offer for one book (the one the cart holds). */
async function offerForBook(page: Page, productId: string, over: Record<string, unknown> = {}) {
  await page.route('**/rest/v1/discount_offers_live*', (route) => json(route, [{
    offer_id: 'o-nudge', name: 'اشتري 2 وخد التالت', kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, get_discount: 100,
    same_product_only: true, include_digital: false, allow_coupon: true, channel: 'all', country_id: null, ends_at: null, product_id: productId, ...over,
  }]));
}

test('السلة: حافز «أضف نسخة كمان وخد التالتة مجانًا» بزرار بيضيفها، وبيعد الوقت لو العرض قرّب ينتهي', async ({ page }) => {
  await addFirstBookToCart(page);
  const [line] = await cartItems(page);
  test.skip(!line || (line.available_stock != null && line.available_stock < 3), 'الكتاب الأول مفيهوش 3 نسخ للاختبار');
  const productId = await page.evaluate(() => JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]')[0].product_id as string);
  await offerForBook(page, productId, { ends_at: new Date(Date.now() + 86_400_000 * 1.2).toISOString() });
  await answerApplyOffers(page);
  await page.evaluate(() => {
    const cart = JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]');
    cart[0].quantity = 2;
    localStorage.setItem('daralfath_client_cart', JSON.stringify(cart));
  });
  await page.goto('/cart');

  const nudge = page.getByTestId('cart-nudge').first();
  await expect(nudge).toBeVisible({ timeout: 15_000 });
  await expect(nudge).toContainText('أضف نسخة كمان');
  await expect(nudge).toContainText('مجانًا');
  await expect(nudge).toContainText('وفّر');
  await expect(nudge.getByTestId('cart-nudge-ends')).toContainText('ينتهي');
  await expect(page.getByTestId('cart-row-ends')).toContainText('اشتري 2 وخد التالت');
  await expect(nudge.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');

  await nudge.getByTestId('cart-nudge-add').click();
  await expect.poll(async () => (await cartItems(page))[0]?.quantity).toBe(3);
  // three copies: a new group begins, the nudge now asks for the next one
  await expect(page.getByTestId('cart-nudge').first()).toContainText('اشتري نسختين كمان');
});

test('السلة: بدون عرض مفيش حافز', async ({ page }) => {
  await addFirstBookToCart(page);
  await page.route('**/rest/v1/discount_offers_live*', (route) => json(route, []));
  await page.goto('/cart');
  await expect(page.locator('.cart-row').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('cart-nudge')).toHaveCount(0);
  await expect(page.getByTestId('cart-nudges')).toHaveCount(0);
});

test('السلة: السعر القديم مشطوب على الصف، وفوق الملخص «وفّرت X» بالخصم والعرض مع بعض', async ({ page }) => {
  const ID2 = '44444444-4444-4444-8444-444444444444';
  await page.route('**/rest/v1/storefront_appearance*', (route) => json(route, { id: 1 }));
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, [{ variant_id: 'v-sale', product_id: ID2, price: 100, old_price: 130, country_id: null }]));
  await answerApplyOffers(page);
  await page.addInitScript((cart) => localStorage.setItem('daralfath_client_cart', JSON.stringify(cart)), [{
    key: `${ID2}:v-sale:ج.م`, product_id: ID2, variant_id: 'v-sale', title: 'كتاب عليه خصم', variant_name: 'ورقي', variant_type: 'مادي',
    price: 100, compare_at: 130, quantity: 2, image: null, is_digital: false, available_stock: 20, currency_symbol: 'ج.م', weight_kg: 0.3,
  }]);
  await page.goto('/cart');
  await expect(page.getByTestId('cart-row-was')).toBeVisible({ timeout: 15_000 });
  expect(num(await page.getByTestId('cart-row-was').innerText())).toBe(260); // 130 x 2
  // saved: (130 - 100) x 2 = 60 below the price, plus the free copy the offer gives (100) = 160
  await expect(page.getByTestId('cart-total-saved')).toBeVisible();
  await expect.poll(async () => num(await page.getByTestId('cart-total-saved').locator('b').innerText())).toBe(160);
});

test('صفحة الكتاب: زرار «أضف اشتري + خد» بيضيف المجموعة كلها بنقرة', async ({ page }) => {
  const ID3 = '55555555-5555-4555-8555-555555555555';
  const product = {
    product_id: ID3, title: 'كتاب العرض', author: 'مؤلف', category_slug: 'c', category_name: 'تصنيف', country_code: 'EG',
    min_price: 100, max_price: 100, starting_price: 100, images: [], variant_count: 1, is_bundle: false, created_at: '2020-01-01T00:00:00Z', currency_symbol: 'ج.م',
  };
  const variant = {
    variant_id: 'v-one', product_id: ID3, variant_name: 'ورقي', variant_type: 'مادي', price: 100, old_price: 100, new_price: 100,
    is_digital: false, is_available: true, available_stock: 20, country_code: 'EG', currency_symbol: 'ج.م',
  };
  await page.route('**/rest/v1/storefront_appearance*', (route) => json(route, { id: 1 }));
  await page.route('**/rest/v1/products_public_catalog*', (route) => json(route, [product]));
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, [variant]));
  await page.route('**/rest/v1/product_review_stats*', (route) => json(route, []));
  await page.route('**/rest/v1/product_images*', (route) => json(route, []));
  await offerForBook(page, ID3, { buy_qty: 2, get_qty: 1, get_discount: 50 });

  await page.goto(`/book/${ID3}`);
  await expect(page.locator('.bk3-var').first()).toBeVisible({ timeout: 20_000 });
  await page.locator('.bk3-var').first().click();
  const add = page.getByTestId('book-offer-add');
  await expect(add).toBeVisible({ timeout: 10_000 });
  await expect(add).toContainText('أضف 3 نسخ');
  await expect(add).toContainText('بخصم 50٪');
  await expect(add).toContainText('وفّر 50'); // half of one copy
  await add.click();
  await expect.poll(async () => (await cartItems(page))[0]?.quantity).toBe(3);
});

// ── checkout: an offer that does not allow a coupon ───────────────────────────────────────────────────────────────────────

const ID = '22222222-2222-4222-8222-222222222222';
const ITEM = {
  key: `${ID}:v-paper:ج.م`, product_id: ID, variant_id: 'v-paper', title: 'كتاب العرض', variant_name: 'ورقي', variant_type: 'مادي',
  price: 100, quantity: 2, image: null, is_digital: false, available_stock: 20, currency_symbol: 'ج.م', weight_kg: 0.3,
};

async function signedInCheckout(page: Page, blockedBy: string[]) {
  const url = process.env.VITE_SUPABASE_URL;
  test.skip(!url, 'VITE_SUPABASE_URL مش متضبط هنا');
  const user = { id: '33333333-3333-4333-8333-333333333333', aud: 'authenticated', role: 'authenticated', email: 'buyer@example.test', app_metadata: {}, user_metadata: {}, created_at: '2020-01-01T00:00:00Z' };
  const session = { access_token: 'a.b.c', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86_400, refresh_token: 'r', user };
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [storefrontStorageKey(url!), JSON.stringify(session)]);
  await page.route('**/auth/v1/**', (route) => (route.request().url().includes('/auth/v1/user') ? json(route, user) : json(route, {})));
  await page.route('**/rest/v1/storefront_appearance*', (route) => json(route, { id: 1 }));
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, [{ variant_id: 'v-paper', product_id: ID, price: 100, country_id: null }]));
  await answerApplyOffers(page, { discount: 100, blockedBy });
  await page.addInitScript((cart) => localStorage.setItem('daralfath_client_cart', JSON.stringify(cart)), [ITEM]);
  await page.goto('/checkout');
  await fillCheckoutSteps(page);
}

test('الدفع: عرض في السلة مش بيسمح بكوبون: الخانة شغّالة (السيرفر يقرر للكود)، وفيه تنبيه باسم العرض، والمجاني والوفر ظاهرين', async ({ page }) => {
  await signedInCheckout(page, ['عرض الجمعة']);
  await expect(page.getByTestId('coupon-blocked-note').first()).toContainText('«عرض الجمعة»', { timeout: 15_000 });
  await expect(page.getByTestId('coupon-blocked-note').first()).toContainText('كود خصم على الطلب كله');
  await expect(page.getByTestId('coupon-blocked-note').first()).toContainText('كود خاص بكتاب تاني');
  // the box is still usable: a coupon for one particular book may work on the other books
  await expect(page.getByPlaceholder('أدخل كود الخصم').first()).toBeEnabled();
  await page.getByPlaceholder('أدخل كود الخصم').first().fill('ABC');
  await expect(page.getByRole('button', { name: 'تطبيق' }).first()).toBeEnabled();
  await expect(page.getByTestId('order-offer-savings').first()).toBeVisible();
  await expect(page.getByTestId('order-item-free').first()).toContainText('نسخة مجانًا');
});

test('الدفع: لو العروض مسموح معاها كوبون، الخانة شغّالة زي ما هي', async ({ page }) => {
  await signedInCheckout(page, []);
  await expect(page.getByPlaceholder('أدخل كود الخصم').first()).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByTestId('coupon-blocked-note')).toHaveCount(0);
});
