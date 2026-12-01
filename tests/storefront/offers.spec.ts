import { test, expect, type Page, type Route } from '../fixtures';
import { addFirstBookToCart } from './helpers';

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
    // the catalog answers a moment before the page asks for the offers; give it a beat
    await page.waitForTimeout(150);
    return json(route, [...seen].map((product_id) => ({
      offer_id: 'o-bogo', name: 'اشتري 2 وخد التالت', kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, same_product_only: false,
      include_digital: false, channel: 'all', country_id: null, ends_at: null, product_id, ...offer,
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
});

/** «Buy 1, get 1 free» for the cart: half of each line, rounded down, is free. */
async function answerApplyOffers(page: Page) {
  const asked: { p_items: { variant_id: string; quantity: number; unit_price: number }[]; p_channel: string; p_country: string | null }[] = [];
  await page.route('**/rest/v1/rpc/apply_offers', async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const lines: Record<string, unknown>[] = [];
    for (const i of body.p_items as { variant_id: string; quantity: number; unit_price: number }[]) {
      const free = Math.floor(i.quantity / 2);
      if (i.quantity - free > 0) lines.push({ variant_id: i.variant_id, product_id: 'p', quantity: i.quantity - free, price_per_item: i.unit_price, free: false });
      if (free > 0) lines.push({ variant_id: i.variant_id, product_id: 'p', quantity: free, price_per_item: 0, free: true, list_price: i.unit_price });
    }
    await json(route, { lines, subtotal: 0, savings: 0, applied: [{ offer_id: 'o1', name: 'اشتري 1 وخذ 1', kind: 'buy_get', savings: 1 }] });
  });
  return asked;
}

const cartItems = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('daralfath_client_cart') || '[]') as { variant_id: string; quantity: number; price: number; available_stock: number | null }[]);
/** «١٬٢٣٠٫٥ ج.م» or «1,230.5 EGP» to 1230.5 */
const num = (text: string) => Number(text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,]/g, '').replace(/٫/g, '.').replace(/[^0-9.]/g, ''));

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
