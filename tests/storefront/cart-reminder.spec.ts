import { test, expect, type Page, type Route } from '../fixtures';
import { storefrontStorageKey } from '../support/session';
import { savedCartKey, savedCartOf } from '../../src/lib/savedCart';
import type { CartItem } from '../../src/contexts/CartContext';

// «تذكير السلة المتروكة»: the copy of a signed-in customer's cart kept on the account, the «سلتك مستنياك» strip on the home page, and the
// page an email's unsubscribe link opens. Hermetic: the account, the switch and the functions are answered here, nothing is written.

const item = (over: Partial<CartItem> = {}): CartItem => ({
  key: 'p1:v1:ج.م', product_id: 'p1', variant_id: 'v1', title: 'كتاب النحو', variant_name: 'ورقي', variant_type: 'ورقي', price: 100, quantity: 2,
  image: 'https://cdn.example.test/a.jpg', is_digital: false, available_stock: 20, currency_symbol: 'ج.م', ...over,
});

test.describe('savedCartOf', () => {
  test('سلة فاضية = null، وإلا الكتب والعدد والإجمالي والعملة والبلد', () => {
    expect(savedCartOf([], 'EG')).toBeNull();
    const row = savedCartOf([item(), item({ key: 'p2', product_id: 'p2', variant_id: 'v2', title: 'الإملاء', price: 49.5, quantity: 1 })], 'EG')!;
    expect(row.item_count).toBe(3);
    expect(row.subtotal).toBe(249.5);
    expect(row.currency).toBe('ج.م');
    expect(row.country_code).toBe('EG');
    expect(row.items).toHaveLength(2);
    expect(row.items[0]).toEqual({ product_id: 'p1', variant_id: 'v1', title: 'كتاب النحو', quantity: 2, price: 100, image: 'https://cdn.example.test/a.jpg' });
  });

  test('الصورة تتحفظ لو https بس، والمفتاح بيتغيّر مع الكمية والسعر بس', () => {
    expect(savedCartOf([item({ image: 'http://x/a.jpg' })], null)!.items[0].image).toBeNull();
    expect(savedCartOf([item({ image: null })], null)!.items[0].image).toBeNull();
    expect(savedCartKey([item()])).toBe(savedCartKey([item({ title: 'عنوان تاني' })]));
    expect(savedCartKey([item()])).not.toBe(savedCartKey([item({ quantity: 3 })]));
    expect(savedCartKey([item()])).not.toBe(savedCartKey([item({ price: 90 })]));
  });
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const USER = { id: '22222222-2222-4222-8222-222222222222', aud: 'authenticated', role: 'authenticated', email: 'reminder-test@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };

/** A signed-in browser without asking Supabase Auth: a session that has not expired is put where the client looks for it. */
async function signedIn(page: Page) {
  const key = storefrontStorageKey(process.env.VITE_SUPABASE_URL!);
  const session = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [key, session]);
  await page.route('**/auth/v1/user*', (route) => json(route, USER));
}
async function withCart(page: Page, items: CartItem[]) {
  await page.addInitScript((value) => { if (!localStorage.getItem('daralfath_client_cart')) localStorage.setItem('daralfath_client_cart', value); }, JSON.stringify(items));
}
/** A second page in the same browser shares the first one's storage: this one starts with no cart. */
const emptyCart = (page: Page) => page.addInitScript(() => localStorage.removeItem('daralfath_client_cart'));
async function answerBasics(page: Page, onSite: boolean) {
  await page.route('**/rest/v1/rpc/cart_reminder_on_site', (route) => json(route, onSite));
  await page.route('**/rest/v1/home_layout*', (route) => json(route, []));
  await page.route('**/rest/v1/intro_videos*', (route) => json(route, []));
  await page.route('**/rest/v1/home_feature_boxes*', (route) => json(route, []));
  await page.route('**/rest/v1/discount_offers_live*', (route) => json(route, []));
  // the cart checks its books against the catalog and drops what is gone: answer for the two books these tests use, at their prices
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, [
    { variant_id: 'v1', price: 100, old_price: null, country_id: null },
    { variant_id: 'v2', price: 49.5, old_price: null, country_id: null },
  ]));
}

type Seen = { method: string; body: any; url: string };
async function recordSavedCarts(page: Page): Promise<Seen[]> {
  const seen: Seen[] = [];
  await page.route('**/rest/v1/saved_carts*', async (route) => {
    const req = route.request();
    seen.push({ method: req.method(), url: req.url(), body: req.method() === 'DELETE' ? null : req.postDataJSON() });
    await route.fulfill({ status: 204, body: '' });
  });
  return seen;
}

test('الشريط: بيظهر لزائر سلته فيها كتب (عددها وقيمتها)، وزرار بيفتح السلة، والإغلاق بيخفيه لباقي الزيارة', async ({ page }) => {
  await answerBasics(page, true);
  await withCart(page, [item(), item({ key: 'p2', product_id: 'p2', variant_id: 'v2', quantity: 1, price: 49.5 })]);
  await page.goto('/');
  const bar = page.getByTestId('cart-reminder');
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await expect(bar).toContainText('سلتك مستنياك');
  await expect(page.getByTestId('cart-reminder-summary')).toContainText('3 كتب');
  await expect(page.getByTestId('cart-reminder-summary')).toContainText('249.5');
  await expect(page.getByTestId('cart-reminder-open')).toHaveAttribute('href', /\/cart$/);
  await page.getByTestId('cart-reminder-close').click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('cart-reminder')).toHaveCount(0);
});

test('الشريط: كتاب واحد بيتكتب «كتاب واحد»، ومقفول من اللوحة أو سلة فاضية أو معاينة اللوحة = مفيش شريط', async ({ page }) => {
  await answerBasics(page, true);
  await withCart(page, [item({ quantity: 1 })]);
  await page.goto('/');
  await expect(page.getByTestId('cart-reminder-summary')).toContainText('كتاب واحد', { timeout: 20_000 });

  const off = await page.context().newPage();
  await answerBasics(off, false);
  await withCart(off, [item()]);
  await off.goto('/');
  await expect(off.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await off.waitForTimeout(500);
  await expect(off.getByTestId('cart-reminder')).toHaveCount(0);

  const empty = await page.context().newPage();
  await answerBasics(empty, true);
  await emptyCart(empty);
  await empty.goto('/');
  await expect(empty.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await empty.waitForTimeout(500);
  await expect(empty.getByTestId('cart-reminder')).toHaveCount(0);

  const preview = await page.context().newPage();
  await answerBasics(preview, true);
  await withCart(preview, [item()]);
  await preview.goto('/?preview=home');
  await expect(preview.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await preview.waitForTimeout(500);
  await expect(preview.getByTestId('cart-reminder')).toHaveCount(0);
});

test('حفظ السلة على الحساب: بعد ثواني من تغيّرها بتتكتب (الكتب والعدد والإجمالي)، ومسحها بيمسح النسخة', async ({ page }) => {
  await answerBasics(page, true);
  const seen = await recordSavedCarts(page);
  await signedIn(page);
  await withCart(page, [item(), item({ key: 'p2', product_id: 'p2', variant_id: 'v2', quantity: 1, price: 49.5 })]);
  await page.goto('/cart');
  await expect.poll(() => seen.filter((s) => s.method === 'POST').length, { timeout: 15_000 }).toBeGreaterThan(0);
  const write = seen.find((s) => s.method === 'POST')!;
  expect(write.url).toContain('on_conflict=user_id');
  expect(write.body).toMatchObject({ user_id: USER.id, item_count: 3, subtotal: 249.5, currency: 'ج.م' });
  expect(write.body.items).toHaveLength(2);
  expect(write.body.items[0]).toMatchObject({ product_id: 'p1', variant_id: 'v1', quantity: 2, price: 100 });
  // nothing the customer must not set
  expect(Object.keys(write.body)).not.toContain('reminded_at');
  expect(Object.keys(write.body)).not.toContain('reminder_status');

  await page.getByRole('button', { name: 'مسح السلة' }).click();
  await expect.poll(() => seen.some((s) => s.method === 'DELETE' && s.url.includes(`user_id=eq.${USER.id}`)), { timeout: 15_000 }).toBe(true);
});

test('حفظ السلة: زائر مش مسجّل ما بيكتبش حاجة، وزيارة بتبدأ بسلة فاضية ما بتمسحش نسخة جهاز تاني', async ({ page }) => {
  await answerBasics(page, true);
  const seen = await recordSavedCarts(page);
  await withCart(page, [item()]);
  await page.goto('/cart');
  await expect(page.locator('.cart-row').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(5_500);
  expect(seen).toHaveLength(0);

  const fresh = await page.context().newPage();
  await answerBasics(fresh, true);
  const seen2 = await recordSavedCarts(fresh);
  await signedIn(fresh);
  await emptyCart(fresh);
  await fresh.goto('/cart');
  await expect(fresh.getByRole('heading', { name: 'سلة المشتريات' })).toBeVisible({ timeout: 20_000 });
  await fresh.waitForTimeout(5_500);
  expect(seen2).toHaveLength(0);
});

const link = (u = USER.id, t = 'a'.repeat(64)) => `/unsubscribe-cart?u=${u}&t=${t}`;

test('صفحة إيقاف التذكيرات: زرار تأكيد بيبعت للدالة ويقول تمام', async ({ page }) => {
  const calls: any[] = [];
  await page.route('**/functions/v1/cart-reminder-unsubscribe', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }, body: '' });
    calls.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  await page.goto(link());
  await expect(page.getByTestId('unsubscribe-page')).toHaveAttribute('data-state', 'ask', { timeout: 20_000 });
  expect(calls).toHaveLength(0);                         // opening the link changes nothing
  await page.getByTestId('unsubscribe-confirm').click();
  await expect(page.getByTestId('unsubscribe-done')).toBeVisible();
  expect(calls).toEqual([{ u: USER.id, t: 'a'.repeat(64) }]);
});

test('صفحة إيقاف التذكيرات: رابط ناقص أو مش مظبوط أو رفضته الدالة = رسالة «مش صالح»', async ({ page }) => {
  await page.goto('/unsubscribe-cart');
  await expect(page.getByTestId('unsubscribe-bad')).toBeVisible({ timeout: 20_000 });
  await page.goto('/unsubscribe-cart?u=nope&t=nope');
  await expect(page.getByTestId('unsubscribe-bad')).toBeVisible();

  await page.route('**/functions/v1/cart-reminder-unsubscribe', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }, body: '' });
    return json(route, { ok: false, error: 'bad link' }, 400);
  });
  await page.goto(link());
  await page.getByTestId('unsubscribe-confirm').click();
  await expect(page.getByTestId('unsubscribe-bad')).toBeVisible();
});
