import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// E-book orders in the dashboard: an order bought in the app through the App Store / Google Play has NO country, and the dashboard
// opens on a country (the first one), so the orders list used to filter it out. Now it shows, marked «إلكتروني», the e-book counter
// on the orders page doubles as a filter, and the home has its own e-book card.
// Hermetic: no real sign-in; the database is a few made-up orders and the mock applies the country filter the way the database does.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const EG = { id: 'c-eg', name: 'مصر', code: 'EG', is_active: true, currency: 'EGP', currency_symbol: 'ج.م', created_at: '2026-01-01T00:00:00Z' };
const DAY = 24 * 60 * 60 * 1000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

const row = (id: string, over: Record<string, unknown> = {}, items: { title: string; digital: boolean }[] = [{ title: 'كتاب ورقي', digital: false }]) => ({
  id, user_id: 'u-1', country_id: EG.id, status: 'تم التوصيل', total_price: 100, shipping_cost: 0, discount_amount: 0, coupon_id: null,
  payment_method_id: 'pm-1', payment_status: 'مدفوع', shipping_company_id: null, tracking_number: null, invoice_number: null,
  shipping_address: { name: 'عميل تجريبي', phone: '01000000000', governorate: 'القاهرة', city: 'مدينة نصر' }, notes: null,
  created_at: iso(DAY), updated_at: iso(DAY),
  profiles: { id: 'u-1', full_name: 'عميل تجريبي', phone: '01000000000', avatar_url: null },
  countries: { name: 'مصر', currency_symbol: 'ج.م' }, coupons: null,
  payment_methods: { method_name: 'بطاقة', provider: 'paymob' }, shipping_companies: null,
  order_items: items.map((it, i) => ({
    id: `${id}-i${i}`, product_id: `p-${i}`, variant_id: null, quantity: 1, price_per_item: 100, discount_per_item: 0, is_digital: it.digital,
    products: { id: `p-${i}`, title: it.title, author: 'مؤلف', cover_url: null, type: it.digital ? 'رقمي' : 'ورقي' }, product_variants: null, order_item_components: [],
  })),
  ...over,
});

const PAPER = row('ORD-PAPER-1');
const PAPER_CANCELLED = row('ORD-PAPER-2', { status: 'ملغي', payment_status: 'فاشل' });
// bought on the website a while ago, in Egypt
const EBOOK_WEB = row('ORD-EBOOK-WEB', { created_at: iso(40 * DAY), total_price: 80 }, [{ title: 'كتاب إلكتروني ويب', digital: true }]);
// bought in the app through the App Store: no country, no payment method, no shipping, an address with only a name
const EBOOK_APP = row('ORD-EBOOK-APP', {
  user_id: 'u-2', country_id: null, total_price: 149.99, created_at: iso(60 * 60 * 1000), notes: 'شراء عبر App Store', payment_method_id: null,
  shipping_address: { name: 'عميل التطبيق' }, profiles: { id: 'u-2', full_name: 'عميل التطبيق', phone: null, avatar_url: null },
  countries: null, payment_methods: null,
}, [{ title: 'كتاب إلكتروني تطبيق', digital: true }]);
const ALL = [EBOOK_APP, PAPER, PAPER_CANCELLED, EBOOK_WEB];

async function setUp(page: Page) {
  const calls = { orderListUrls: [] as string[] };
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    if (!get) return route.fallback();

    if (url.pathname.endsWith('/countries')) return json(route, [EG]);
    if (url.pathname.endsWith('/orders')) {
      const select = url.searchParams.get('select') ?? '';
      // the country rule, as the database applies it: «country_id = X» keeps only X; «or(country_id.eq.X,country_id.is.null)» keeps X and the no-country ones
      const scope = (r: { country_id: string | null }) => {
        const or = url.searchParams.get('or');
        if (or) return r.country_id === EG.id || r.country_id === null;
        const eq = url.searchParams.get('country_id');
        return eq ? r.country_id === eq.replace('eq.', '') : true;
      };
      if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) {
        const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
        const found = ALL.find((r) => r.id === id && scope(r));
        return found ? json(route, found) : json(route, { code: 'PGRST116', message: 'no rows' }, 406);
      }
      // one order by id (the order page): the client reads it as a list of at most one row
      const byId = url.searchParams.get('id');
      if (byId) return json(route, ALL.filter((r) => r.id === byId.replace('eq.', '') && scope(r)));
      if (select.includes('order_items!inner')) {
        return json(route, ALL.filter((r) => r.order_items.some((i) => i.is_digital)).map((r) => ({ ...r, order_items: r.order_items.filter((i) => i.is_digital) })));
      }
      calls.orderListUrls.push(req.url());
      return json(route, ALL.filter(scope));
    }
    return json(route, []);
  });
  return calls;
}

test('إدارة الطلبات: طلب App Store (من غير دولة) بيظهر والدولة مختارة، وعليه علامة «إلكتروني»', async ({ page }) => {
  const calls = await setUp(page);
  await page.goto('/orders');

  await expect(page.getByTestId('order-row')).toHaveCount(4, { timeout: 20_000 });
  const app = page.locator('[data-testid="order-row"]', { hasText: 'ORD-EBOOK-APP' });
  await expect(app).toBeVisible();
  await expect(app.getByTestId('ebook-chip')).toBeVisible();
  await expect(app).toContainText('عميل التطبيق');
  // the web e-book order is marked too, a paper order is not
  await expect(page.locator('[data-testid="order-row"]', { hasText: 'ORD-EBOOK-WEB' }).getByTestId('ebook-chip')).toBeVisible();
  await expect(page.locator('[data-testid="order-row"]', { hasText: 'ORD-PAPER-1' }).getByTestId('ebook-chip')).toHaveCount(0);
  // the list asked for «the country's orders and the ones with no country»
  expect(calls.orderListUrls.some((u) => decodeURIComponent(u).includes('country_id.eq.c-eg,country_id.is.null'))).toBe(true);
});

test('عداد الكتب الإلكترونية في إدارة الطلبات: العدد والمبلغ، وبالضغط عليه بيفلتر القائمة', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders');
  await expect(page.getByTestId('order-row')).toHaveCount(4, { timeout: 20_000 });

  const card = page.getByTestId('ebook-orders-card');
  await expect(page.getByTestId('ebook-orders-count')).toHaveAttribute('data-value', '2');
  // the money counts the two e-book orders (80 + 149.99), none cancelled
  await expect(page.getByTestId('ebook-orders-revenue')).toContainText('229');

  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('order-row')).toHaveCount(2);
  await expect(page.locator('[data-testid="order-row"]', { hasText: 'ORD-PAPER-1' })).toHaveCount(0);

  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('order-row')).toHaveCount(4);
});

test('الرابط ‎/orders?ebook=1‎ (من كارت الرئيسية) بيفتح الصفحة وفلتر الكتب الإلكترونية شغّال', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders?ebook=1');
  await expect(page.getByTestId('order-row')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByTestId('ebook-orders-card')).toHaveAttribute('aria-pressed', 'true');
});

test('تفاصيل طلب App Store بتتفتح من غير ما الصفحة تقع (مفيش دولة ولا طريقة دفع ولا شحن)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page);
  await page.goto('/orders');

  await page.locator('[data-testid="order-row"]', { hasText: 'ORD-EBOOK-APP' }).click();
  await expect(page.getByTestId('order-details-page')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('كتاب إلكتروني تطبيق').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('order-print')).toBeEnabled();
  await expect(page.getByTestId('order-missing')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('الرئيسية: كارت «طلبات الكتب الإلكترونية هذا الشهر» بالعدد والإجمالي، وبالضغط عليه بيفتح الطلبات مفلترة', async ({ page }) => {
  await setUp(page);
  await page.goto('/');

  const card = page.getByTestId('kpi-ebook-orders');
  // this month: the App Store order (an hour ago); all time: it and the web one from 40 days ago
  await expect(card.locator('[data-value]')).toHaveAttribute('data-value', '1', { timeout: 20_000 });
  await expect(card).toContainText('الإجمالي');
  await expect(card).toContainText('2');

  await card.click();
  await expect(page).toHaveURL(/\/orders\?ebook=1/);
  await expect(page.getByTestId('order-row')).toHaveCount(2, { timeout: 20_000 });
});
