import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// The number beside «إدارة الطلبات» in the menu: orders nobody has confirmed yet («جديد» / «قيد المراجعة») plus edit requests
// nobody answered. Each one leaves it by itself: an order when it moves to «تم التأكيد» or anything after it, a request when it
// is approved or refused. An order paid online does not count until the payment has gone through. Hermetic: every Supabase call
// is answered here (synthetic data only), the page re-reads every minute so the test moves the clock instead of waiting.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

interface FakeOrder { id: string; status: string; payment_status: string; provider: string }
interface FakeRequest { id: string; status: string }

const COD = 'Cash on Delivery';
const order = (id: string, status: string, payment_status = 'معلق', provider = COD): FakeOrder => ({ id, status, payment_status, provider });

async function setUp(page: Page, init: { orders?: FakeOrder[]; requests?: FakeRequest[]; ordersFail?: boolean } = {}) {
  const state = { orders: init.orders ?? [], requests: init.requests ?? [], ordersFail: !!init.ordersFail, countReads: 0 };
  await page.clock.install();
  await signInAsFakeOwner(page);

  await page.route('**/rest/v1/order_change_requests*', (route) => {
    const req = route.request();
    if (req.method() === 'HEAD') {
      const n = state.requests.filter((r) => r.status === 'pending').length;
      return route.fulfill({ status: 200, headers: { 'content-range': n ? `0-${n - 1}/${n}` : '*/0', 'access-control-expose-headers': 'content-range' }, body: '' });
    }
    return json(route, []);
  });

  // The menu's count reads id + payment_status + the payment method of the orders in the two unconfirmed statuses.
  await page.route('**/rest/v1/orders*', (route) => {
    const url = new URL(route.request().url());
    if (!(url.searchParams.get('select') ?? '').startsWith('id,payment_status,payment_methods')) return json(route, []);
    state.countReads += 1;
    if (state.ordersFail) return json(route, { message: 'boom', code: 'XX000' }, 500);
    const wanted = /^in\.\((.*)\)$/.exec(url.searchParams.get('status') ?? '')?.[1].split(',').map((s) => s.replace(/^"|"$/g, '')) ?? [];
    return json(
      route,
      state.orders
        .filter((o) => wanted.includes(o.status))
        .map((o) => ({ id: o.id, payment_status: o.payment_status, payment_methods: { provider: o.provider } })),
    );
  });
  return state;
}

const badge = (page: Page) => page.getByTestId('orders-badge');
/** The page asks again every minute; move the clock past it. */
const nextMinute = async (page: Page) => { await page.clock.runFor(61_000); };

test('طلبات جديدة + طلبات تعديل: الرقم بيجمّعهم، والتلميح بيقول كل واحد كام', async ({ page }) => {
  await setUp(page, {
    orders: [
      order('A1', 'جديد'), order('A2', 'جديد'), order('A3', 'قيد المراجعة'),
      order('A4', 'تم التأكيد'), order('A5', 'جاري الشحن'), order('A6', 'تم التوصيل'), order('A7', 'ملغي'), order('A8', 'مرتجع'),
    ],
    requests: [{ id: 'r1', status: 'pending' }, { id: 'r2', status: 'pending' }, { id: 'r3', status: 'approved' }, { id: 'r4', status: 'rejected' }],
  });
  await page.goto('/orders');
  await expect(badge(page)).toHaveText('5');   // 3 unconfirmed orders + 2 waiting requests; confirmed and later ones do not count
  await expect(badge(page)).toHaveAttribute('title', '3 طلب جديد بانتظار التأكيد · 2 طلب تعديل بانتظار ردّك');
  await expect(page.locator('nav a.nav-item', { hasText: 'إدارة الطلبات' }).getByTestId('orders-badge')).toHaveText('5');
});

test('الرقم بيختفي لوحده: الطلب بيتأكد/يتشحن/يتلغى، وطلب التعديل بيتوافق عليه أو يترفض', async ({ page }) => {
  const state = await setUp(page, {
    orders: [order('B1', 'جديد'), order('B2', 'جديد'), order('B3', 'قيد المراجعة')],
    requests: [{ id: 'q1', status: 'pending' }, { id: 'q2', status: 'pending' }],
  });
  await page.goto('/orders');
  await expect(badge(page)).toHaveText('5');

  state.orders = state.orders.map((o) => (o.id === 'B1' ? { ...o, status: 'تم التأكيد' } : o));      // confirmed
  await nextMinute(page);
  await expect(badge(page)).toHaveText('4');

  state.orders = state.orders.map((o) => (o.id === 'B2' ? { ...o, status: 'ملغي' } : o.id === 'B3' ? { ...o, status: 'جاري الشحن' } : o));   // cancelled, shipped
  await nextMinute(page);
  await expect(badge(page)).toHaveText('2');
  await expect(badge(page)).toHaveAttribute('title', '2 طلب تعديل بانتظار ردّك');

  state.requests = [{ id: 'q1', status: 'approved' }, { id: 'q2', status: 'rejected' }];            // approved, refused
  await nextMinute(page);
  await expect(badge(page)).toHaveCount(0);
});

test('طلب جديد بيوصل بعد ما الرقم اختفى: بيرجع يظهر', async ({ page }) => {
  const state = await setUp(page, { orders: [order('C1', 'تم التأكيد')], requests: [] });
  await page.goto('/orders');
  await expect(badge(page)).toHaveCount(0);
  state.orders = [...state.orders, order('C2', 'جديد')];
  await nextMinute(page);
  await expect(badge(page)).toHaveText('1');
  state.requests = [{ id: 'q9', status: 'pending' }];
  await nextMinute(page);
  await expect(badge(page)).toHaveText('2');
});

test('الدفع أونلاين: مش بيتعدّ لحد ما الدفع يتم، والدفع عند الاستلام وشراء المتجر بيتعدّوا فورًا', async ({ page }) => {
  const state = await setUp(page, {
    orders: [
      order('D1', 'جديد', 'معلق', 'paymob_card'),        // the card page is still open
      order('D2', 'جديد', 'فاشل', 'paymob_apple_pay'),   // the payment failed
      order('D3', 'جديد', 'معلق', 'paymob_wallet'),
      order('D4', 'جديد', 'معلق', COD),
      order('D5', 'جديد', 'مدفوع', 'apple_iap'),         // an in-app purchase arrives already paid
    ],
  });
  await page.goto('/orders');
  await expect(badge(page)).toHaveText('2');             // D4 + D5
  state.orders = state.orders.map((o) => (o.id === 'D1' ? { ...o, payment_status: 'مدفوع' } : o));   // the customer paid
  await nextMinute(page);
  await expect(badge(page)).toHaveText('3');
  await expect(badge(page)).toHaveAttribute('title', '3 طلب جديد بانتظار التأكيد');
});

test('لو قراءة الطلبات فشلت: مفيش رقم غلط ولا شاشة بيضا، وطلبات التعديل لسه بتتعد', async ({ page }) => {
  await setUp(page, { orders: [order('E1', 'جديد')], requests: [{ id: 'q1', status: 'pending' }], ordersFail: true });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/orders');
  await expect(badge(page)).toHaveText('1');
  await expect(badge(page)).toHaveAttribute('title', '1 طلب تعديل بانتظار ردّك');
  expect(errors).toEqual([]);
});

test('مفيش حاجة مستنية: مفيش رقم على «إدارة الطلبات»', async ({ page }) => {
  await setUp(page, { orders: [order('F1', 'تم التأكيد'), order('F2', 'تم التوصيل')], requests: [{ id: 'q1', status: 'used' }] });
  await page.goto('/orders');
  await expect(page.locator('nav a.nav-item', { hasText: 'إدارة الطلبات' })).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
});
