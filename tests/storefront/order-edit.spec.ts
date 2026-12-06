import { test, expect, type Page, type Route } from '../fixtures';
import { storefrontStorageKey } from '../support/session';

// «تعديل الكتب في الطلب»: the order opens again like a cart (its books as editable lines), the customer adds / removes / changes copies and
// may change the delivery details too, the server prices the new cart (edge function edit-storefront-order) and only then he confirms.
// His real cart is not touched meanwhile. Hermetic: the account, the orders and the server's answers are made here, nothing is written.

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const USER = {
  id: '44444444-4444-4444-8444-444444444444', aud: 'authenticated', role: 'authenticated', email: 'order-edit@example.test',
  app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
};

const CART_KEY = 'daralfath_client_cart';
const EDIT_KEY = 'daralfath_order_edit';
/** a book already in his real cart, which the edit must never touch */
const REAL_CART = [{
  key: 'p9:v9:ج.م', product_id: 'p9', variant_id: 'v9', title: 'كتاب في سلتي', variant_name: 'ورقي', variant_type: 'ورقي', price: 70, compare_at: null,
  quantity: 1, image: null, is_digital: false, available_stock: 5, currency_symbol: 'ج.م', weight_kg: null,
}];

/** 350 and ٣٥٠ both: the site writes numbers the Arabic way */
const AR = '٠١٢٣٤٥٦٧٨٩';
const amount = (n: number) => new RegExp(`(?:${n}|${String(n).replace(/\d/g, (d) => AR[Number(d)]!)})(?!\\d)`);

async function signedIn(page: Page, withRealCart = true) {
  const key = storefrontStorageKey(process.env.VITE_SUPABASE_URL!);
  const session = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
  await page.addInitScript(([k, v, cartKey, cart]) => {
    localStorage.setItem(k!, v!);
    if (cart && !localStorage.getItem(cartKey!)) localStorage.setItem(cartKey!, cart);
  }, [key, session, CART_KEY, withRealCart ? JSON.stringify(REAL_CART) : ''] as const);
  await page.route('**/auth/v1/user*', (route) => json(route, USER));
}

const ADDRESS = { name: 'عميل تجريبي', phone: '01000000001', governorate: 'الدقهلية', city: 'ميت غمر', street: 'شارع التجربة', notes: '', country: 'مصر' };
const line = (orderId: string, n: number, variant: string, product: string, title: string, qty: number, price: number, extra: Record<string, unknown> = {}) => ({
  id: `${orderId}-i${n}`, product_id: product, variant_id: variant, quantity: qty, price_per_item: price, discount_per_item: 0, is_digital: false,
  products: { id: product, title, author: 'مؤلف', cover_url: null, type: 'ورقي' }, product_variants: { id: variant, variant_name: 'ورقي' }, ...extra,
});
const order = (id: string, status: string, items: unknown[], total: number) => ({
  id, user_id: USER.id, country_id: null, status, total_price: total, shipping_cost: 50, discount_amount: 0, payment_status: 'معلق',
  tracking_number: null, shipping_address: ADDRESS, notes: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z',
  countries: { name: 'مصر', currency_symbol: 'ج.م' }, payment_methods: { method_name: 'الدفع عند الاستلام (كاش)', provider: 'Cash on Delivery' },
  shipping_companies: null, order_items: items,
});

const TWO_BOOKS = (id: string) => [line(id, 1, 'v1', 'p1', 'كتاب أ', 2, 100), line(id, 2, 'v2', 'p2', 'كتاب ب', 1, 150)];
const ORDERS = [
  order('ORD-E1', 'جديد', TWO_BOOKS('ORD-E1'), 400),
  order('ORD-E2', 'تم التأكيد', TWO_BOOKS('ORD-E2'), 400),
  order('ORD-E3', 'جديد', [line('ORD-E3', 1, null as unknown as string, 'p5', 'كتاب إلكتروني', 1, 90, { is_digital: true, product_variants: null })], 140),
  order('ORD-E4', 'جاري الشحن', TWO_BOOKS('ORD-E4'), 400),
  order('ORD-E5', 'جديد', [line('ORD-E5', 1, 'v3', 'p3', 'كتاب ج', 1, 80)], 130),
  order('ORD-E6', 'جديد', TWO_BOOKS('ORD-E6'), 400),
];
const caps = (over: Record<string, unknown>) => ({
  stage: 'open', online_locked: false, cancel_by_contact: true, can_edit_now: false, can_request: false, requests_left: 3, request: null, ...over,
});
const CAPS: Record<string, unknown> = {
  'ORD-E1': caps({ can_edit_now: true }),
  'ORD-E2': caps({ stage: 'approval', can_request: true }),
  'ORD-E3': caps({ can_edit_now: true }),
  'ORD-E4': caps({ stage: 'locked', cancel_by_contact: false }),
  'ORD-E5': caps({ can_edit_now: true }),
  'ORD-E6': caps({ online_locked: true }),
};

/** the live editions: what the shop sells today, with the free copies (the order's own ones are added by the page) */
const LIVE = [
  { variant_id: 'v1', price: 100, old_price: null, available_stock: 4, weight_kg: 0.4, currency_symbol: 'ج.م', country_code: 'EG', country_id: null },
  { variant_id: 'v2', price: 150, old_price: 180, available_stock: 1, weight_kg: 0.3, currency_symbol: 'ج.م', country_code: 'EG', country_id: null },
  { variant_id: 'v3', price: 80, old_price: null, available_stock: 9, weight_kg: 0.2, currency_symbol: 'ج.م', country_code: 'EG', country_id: null },
  // the book in his real cart: the shop still sells it (a cart is cleaned of what it no longer sells)
  { variant_id: 'v9', price: 70, old_price: null, available_stock: 5, weight_kg: 0.2, currency_symbol: 'ج.م', country_code: 'EG', country_id: null },
];
const PRICE: Record<string, number> = { v1: 100, v2: 150, v3: 80 };

type Body = { mode: 'quote' | 'apply'; orderId: string; items: { variant_id: string; quantity: number }[]; delivery: Record<string, string>; expectedTotal?: number; dropCoupon?: boolean };
type Reply = { status?: number; body: unknown };

/** the quote the server would give for these books, with whatever the test changes (a moved price, a lost coupon, a stock problem...) */
function quoteFor(body: Body, over: Record<string, unknown> = {}) {
  const lines = body.items.map((i) => ({ variant_id: i.variant_id, product_id: `p${i.variant_id.slice(1)}`, quantity: i.quantity, price_per_item: PRICE[i.variant_id] ?? 0 }));
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.price_per_item, 0);
  return {
    lines, previous: { v1: { quantity: 2, unit: 100 }, v2: { quantity: 1, unit: 150 } }, offer_savings: 0, offers: [], subtotal, discount: 0, shipping: 50,
    total: subtotal + 50, previous_total: 400, coupon: null, ...over,
  };
}

async function setUp(page: Page, opts: { realCart?: boolean; server?: (body: Body) => Reply | null } = {}) {
  const calls: Body[] = [];
  await signedIn(page, opts.realCart !== false);
  await page.route('**/rest/v1/**', (route) => (['GET', 'HEAD'].includes(route.request().method()) ? json(route, []) : route.fallback()));
  // anything the page asks the database to calculate (offers, free shipping...): no answer means «nothing special»
  await page.route('**/rest/v1/rpc/**', (route) => json(route, null));
  await page.route('**/rest/v1/orders*', (route) => json(route, route.request().url().includes('user_id=eq.') ? ORDERS : []));
  await page.route('**/rest/v1/store_settings*', (route) => json(route, { store_name: 'دار الفتح', whatsapp_url: 'https://wa.me/201010848033', store_phone: null }));
  await page.route('**/rest/v1/rpc/customer_order_actions', (route) => json(route, CAPS));
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, LIVE));
  await page.route('**/functions/v1/edit-storefront-order', (route) => {
    const body = route.request().postDataJSON() as Body;
    calls.push(body);
    const custom = opts.server?.(body);
    if (custom) return json(route, custom.body, custom.status ?? 200);
    if (body.mode === 'quote') return json(route, { quote: quoteFor(body), problem: null });
    const total = body.items.reduce((s, i) => s + i.quantity * (PRICE[i.variant_id] ?? 0), 0) + 50;
    return json(route, { ok: true, changed: true, order: { id: body.orderId, total_price: total, shipping_cost: 50, discount_amount: 0 } });
  });
  return { calls, applies: () => calls.filter((c) => c.mode === 'apply'), quotes: () => calls.filter((c) => c.mode === 'quote') };
}

const lines = (page: Page) => page.getByTestId('oe-line');
const total = (page: Page) => page.getByTestId('oe-total');
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

async function openEdit(page: Page, id = 'ORD-E1') {
  await page.goto(`/account/orders/${id}/edit`);
  await expect(page.getByTestId('order-edit-page')).toBeVisible({ timeout: 20_000 });
  await expect(lines(page).first()).toBeVisible();
  await expect(total(page)).toBeVisible();
}

test('المنطق: أسطر الطلب، المسودة، الكميات، المفتاح، وقراءة رد السيرفر بأمان', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const o = await import('/src/lib/orderEdit.ts');
    const item = (over: Record<string, unknown>) => ({ id: 'i', product_id: 'p1', variant_id: 'v1', quantity: 1, price_per_item: 100, discount_per_item: 0, is_digital: false, products: { id: 'p1', title: 'كتاب أ', cover_url: 'c.jpg' }, product_variants: { id: 'v1', variant_name: 'ورقي' }, ...over });
    // 3 copies of one edition, one of them free (its own row at 0) → 66.67 a copy; the order's other book beside it
    const merged = o.mergeOrderLines([item({ quantity: 2 }), item({ id: 'j', price_per_item: 0 }), item({ id: 'k', product_id: 'p2', variant_id: 'v2', price_per_item: 150, products: { id: 'p2', title: 'كتاب ب' }, product_variants: { id: 'v2', variant_name: 'مجلد' } })] as never);
    const live = new Map([['v1', { variant_id: 'v1', price: 110, old_price: 130, available_stock: 2, weight_kg: 0.4, currency_symbol: 'ج.م', country_code: 'EG' }]]);
    const draft = o.buildDraft(merged!, live as never);
    const quote = o.readQuote({
      lines: [{ variant_id: 'v1', product_id: 'p1', quantity: 2, price_per_item: 110 }, { variant_id: 'v1', product_id: 'p1', quantity: 1, price_per_item: 0 }],
      previous: { v1: { quantity: 3, unit: 66.67 } }, offer_savings: 0, offers: [], subtotal: 220, discount: 0, shipping: 50, total: 270, previous_total: 250,
      coupon: { id: 'c1', code: 'SAVE', kept: false, reason: 'أقل من الحد الأدنى' },
    });
    return {
      merged,
      digital: o.mergeOrderLines([item({ is_digital: true })] as never),
      noVariant: o.mergeOrderLines([item({ variant_id: null, product_variants: null })] as never),
      empty: [o.mergeOrderLines([]), o.mergeOrderLines(undefined)],
      zeroQty: o.mergeOrderLines([item({ quantity: 0 })] as never),
      live: [o.readLiveVariant({ variant_id: 'v1', price: '12.5', available_stock: '3', currency_symbol: '' }), o.readLiveVariant({ variant_id: 'v1', price: null }), o.readLiveVariant({ price: 5 })],
      draft: draft.items.map((i) => ({ v: i.variant_id, price: i.price, qty: i.quantity, stock: i.available_stock, compare: i.compare_at })),
      own: draft.own,
      lineRequest: o.requestLines([{ variant_id: 'a', quantity: 1 }, { variant_id: 'b', quantity: 2 }, { variant_id: 'a', quantity: 3 }]),
      changed: [
        o.booksChanged(merged!, draft.items),
        o.booksChanged(merged!, draft.items.map((i) => (i.variant_id === 'v2' ? { ...i, quantity: 2 } : i))),
        o.booksChanged(merged!, draft.items.slice(0, 1)),
        o.booksChanged(merged!, [...draft.items, { variant_id: 'v9', quantity: 1 }]),
      ],
      sameKey: o.quoteKey([{ variant_id: 'a', quantity: 1 }, { variant_id: 'b', quantity: 2 }], { city: 'x', street: 'y' }) === o.quoteKey([{ variant_id: 'b', quantity: 2 }, { variant_id: 'a', quantity: 1 }], { street: 'y', city: 'x' }),
      otherKey: o.quoteKey([{ variant_id: 'a', quantity: 1 }], {}) === o.quoteKey([{ variant_id: 'a', quantity: 2 }], {}),
      badQuotes: [o.readQuote(null), o.readQuote('x'), o.readQuote({ lines: 'no', total: 5 }), o.readQuote({ lines: [], total: 'abc' }), o.readQuote({ lines: [{ variant_id: 5 }], total: 5 })],
      quote: quote && { total: quote.total, coupon: quote.coupon, move: o.priceMove(quote, 'v1'), none: o.priceMove(quote, 'zzz') },
    };
  });
  expect(r.merged).toEqual([
    { variant_id: 'v1', product_id: 'p1', title: 'كتاب أ', variant_name: 'ورقي', image: 'c.jpg', quantity: 3, paid_unit: 66.67 },
    { variant_id: 'v2', product_id: 'p2', title: 'كتاب ب', variant_name: 'مجلد', image: null, quantity: 1, paid_unit: 150 },
  ]);
  expect(r.digital).toBeNull();
  expect(r.noVariant).toBeNull();
  expect(r.empty).toEqual([null, null]);
  expect(r.zeroQty).toBeNull();
  expect(r.live[0]).toMatchObject({ variant_id: 'v1', price: 12.5, available_stock: 3, currency_symbol: 'ج.م' });
  expect(r.live.slice(1)).toEqual([null, null]);
  // today's price and stock when the shop sells it (the order's own copies are added to the room), what the order paid when it does not
  expect(r.draft).toEqual([
    { v: 'v1', price: 110, qty: 3, stock: 5, compare: 130 },
    { v: 'v2', price: 150, qty: 1, stock: 1, compare: null },
  ]);
  expect(r.own).toEqual({ v1: 3, v2: 1 });
  expect(r.lineRequest).toEqual([{ variant_id: 'a', quantity: 4 }, { variant_id: 'b', quantity: 2 }]);
  expect(r.changed).toEqual([false, true, true, true]);
  expect(r.sameKey).toBe(true);
  expect(r.otherKey).toBe(false);
  expect(r.badQuotes).toEqual([null, null, null, null, null]);
  expect(r.quote).toEqual({ total: 270, coupon: { id: 'c1', code: 'SAVE', kept: false, reason: 'أقل من الحد الأدنى' }, move: { was: 66.67, now: 73.33 }, none: null });
});

test('الأزرار تحت الطلب: تعديل الكتب لما الكتب تتعدّل، والإلكتروني بيعدّل البيانات بس، والمقفول مفيهوش حاجة', async ({ page }) => {
  await setUp(page);
  await page.goto('/account/orders');
  const card = (id: string) => page.locator('article.order-card', { hasText: id });
  await expect(card('ORD-E1').getByTestId('order-change')).toBeVisible({ timeout: 20_000 });

  // books + delivery: both buttons, the delivery one says what it does
  await expect(card('ORD-E1').getByTestId('order-edit-books-btn')).toContainText('تعديل الكتب والطلب');
  await expect(card('ORD-E1').getByTestId('order-edit-btn')).toContainText('تعديل بيانات التوصيل');
  // an e-book in the order: only the delivery details can change
  await expect(card('ORD-E3').getByTestId('order-edit-books-btn')).toHaveCount(0);
  await expect(card('ORD-E3').getByTestId('order-edit-btn')).toContainText('تعديل الطلب');
  // waiting for approval, locked and paid online: no books button
  for (const id of ['ORD-E2', 'ORD-E4', 'ORD-E6']) await expect(card(id).getByTestId('order-edit-books-btn')).toHaveCount(0);

  await card('ORD-E1').getByTestId('order-edit-books-btn').click();
  await expect(page).toHaveURL(/\/account\/orders\/ORD-E1\/edit$/);
  await expect(page.getByTestId('order-edit-page')).toBeVisible();
});

test('الطلب بيتفتح زي السلة: كتبه بكمياتها، بيانات التوصيل زي ما كانت، والسلة الحقيقية مش اتلمست', async ({ page }) => {
  const { quotes } = await setUp(page);
  await openEdit(page);

  await expect(lines(page)).toHaveCount(2);
  await expect(lines(page).nth(0)).toContainText('كتاب أ');
  await expect(lines(page).nth(0).getByLabel(/^الكمية 2/)).toBeVisible();
  await expect(lines(page).nth(1)).toContainText('كتاب ب');
  await expect(lines(page).nth(1).getByLabel(/^الكمية 1/)).toBeVisible();
  // the delivery details are what the order has
  await expect(page.getByTestId('oc-name')).toHaveValue('عميل تجريبي');
  await expect(page.getByTestId('oc-phone')).toHaveValue('01000000001');
  await expect(page.getByTestId('oc-governorate')).toHaveValue('الدقهلية');
  await expect(page.getByTestId('oc-city')).toHaveValue('ميت غمر');
  await expect(page.getByTestId('oc-street')).toHaveValue('شارع التجربة');
  // the server priced the same books: the total is the order's own, and nothing is to be saved yet
  expect(quotes()[0]).toMatchObject({ mode: 'quote', orderId: 'ORD-E1', items: [{ variant_id: 'v1', quantity: 2 }, { variant_id: 'v2', quantity: 1 }], delivery: {} });
  await expect(total(page)).toContainText(amount(400));
  await expect(page.getByTestId('oe-previous-total')).toContainText(amount(400));
  await expect(page.getByTestId('oe-nochange')).toBeVisible();
  await expect(page.getByTestId('oe-confirm')).toBeDisabled();
  await expect(page.getByTestId('oe-price-moved')).toHaveCount(0);
  // his real cart is exactly as it was, and the draft is kept apart from it
  expect(JSON.parse((await stored(page, CART_KEY))!)).toEqual(REAL_CART);
  expect(JSON.parse((await stored(page, EDIT_KEY))!).orderId).toBe('ORD-E1');
});

test('زيادة كتاب وشيل كتاب: السيرفر بيحسب من جديد، التأكيد بيتفتح، والتأكيد بيبعت الإجمالي اللي اتعرض عليه', async ({ page }) => {
  const { applies, quotes } = await setUp(page);
  await openEdit(page);

  // one more copy of the first book: 300 + 150 + 50
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(total(page)).toContainText(amount(500));
  await expect(page.getByTestId('oe-nochange')).toHaveCount(0);
  await expect(page.getByTestId('oe-confirm')).toBeEnabled();
  expect(quotes().at(-1)?.items).toEqual([{ variant_id: 'v1', quantity: 3 }, { variant_id: 'v2', quantity: 1 }]);

  // the second book: 1 copy free in the shop + the 1 the order already holds = 2, never more
  await lines(page).nth(1).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(lines(page).nth(1).getByLabel(/^الكمية 2/)).toBeVisible();
  await expect(lines(page).nth(1).getByRole('button', { name: 'زيادة الكمية' })).toBeDisabled();
  await expect(total(page)).toContainText(amount(650));
  await lines(page).nth(1).getByRole('button', { name: 'تقليل الكمية' }).click();
  await expect(total(page)).toContainText(amount(500));

  // take the second book off: 300 + 50
  await lines(page).nth(1).getByTestId('oe-remove').click();
  await expect(lines(page)).toHaveCount(1);
  await expect(total(page)).toContainText(amount(350));
  expect(quotes().at(-1)?.items).toEqual([{ variant_id: 'v1', quantity: 3 }]);

  await page.getByTestId('oe-confirm').click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(page.locator('.site-toast')).toContainText('تم تعديل الطلب');
  expect(applies()).toHaveLength(1);
  expect(applies()[0]).toEqual({ mode: 'apply', orderId: 'ORD-E1', items: [{ variant_id: 'v1', quantity: 3 }], delivery: {}, expectedTotal: 350, dropCoupon: false });
  // finished: the draft is gone and the real cart is still his
  expect(await stored(page, EDIT_KEY)).toBeNull();
  expect(JSON.parse((await stored(page, CART_KEY))!)).toEqual(REAL_CART);
  await expect(page.getByTestId('order-edit-banner')).toHaveCount(0);
});

test('شيل كل الكتب: رسالة فاضية من غير حساب، والتأكيد مقفول', async ({ page }) => {
  const { quotes, applies } = await setUp(page);
  await openEdit(page);
  await lines(page).nth(1).getByTestId('oe-remove').click();
  await lines(page).nth(0).getByTestId('oe-remove').click();
  await expect(page.getByTestId('oe-empty')).toContainText('مفيش كتب في الطلب');
  await expect(page.getByTestId('oe-confirm')).toBeDisabled();
  await expect(page.getByTestId('oe-summary').getByTestId('oe-total')).toHaveCount(0);
  expect(quotes().every((q) => q.items.length > 0)).toBe(true);
  expect(applies()).toEqual([]);
});

test('تغيير العنوان مع الكتب: اللي اتغيّر بس بيتبعت، والمحافظة بتتحسب في الشحن، والتحقق قبل التأكيد', async ({ page }) => {
  const { applies, quotes } = await setUp(page);
  await openEdit(page);

  // delivery details alone are a change too
  await page.getByTestId('oc-street').fill('شارع جديد 12');
  await expect(page.getByTestId('oe-confirm')).toBeEnabled();
  await page.getByTestId('oc-governorate').selectOption('القاهرة');
  await page.getByTestId('oc-city').selectOption({ index: 1 });
  await expect.poll(() => quotes().at(-1)?.delivery?.governorate).toBe('القاهرة');

  // a wrong phone is stopped before anything is sent
  await page.getByTestId('oc-phone').fill('12');
  await page.getByTestId('oe-confirm').click();
  await expect(page.getByText('رقم الموبايل مش صحيح.')).toBeVisible();
  expect(applies()).toEqual([]);
  await page.getByTestId('oc-phone').fill('01000000001');

  await expect(page.getByTestId('oe-confirm')).toBeEnabled();
  await page.getByTestId('oe-confirm').click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  const apply = applies()[0]!;
  expect(apply.items).toEqual([{ variant_id: 'v1', quantity: 2 }, { variant_id: 'v2', quantity: 1 }]);
  expect(Object.keys(apply.delivery).sort()).toEqual(['city', 'governorate', 'street']);
  expect(apply.delivery).toMatchObject({ governorate: 'القاهرة', street: 'شارع جديد 12' });
});

test('السعر اتغير بين الطلب وبينه دلوقتي: بيتوضّح على السطر، ولو اتغير وهو بيأكّد بيشوف الإجمالي الجديد وميتحفظش لوحده', async ({ page }) => {
  let applyCalls = 0;
  const { applies } = await setUp(page, {
    server: (body) => {
      if (body.mode === 'quote') {
        // the first book now costs 120 instead of the 100 the order paid
        const q = quoteFor(body);
        q.lines = q.lines.map((l) => (l.variant_id === 'v1' ? { ...l, price_per_item: 120 } : l));
        q.subtotal = q.lines.reduce((s, l) => s + l.quantity * l.price_per_item, 0);
        q.total = q.subtotal + 50;
        return { body: { quote: q, problem: null } };
      }
      applyCalls += 1;
      // the first confirm finds the price moved again (30 more); the second one, with the total he was then shown, is saved
      if (applyCalls === 1) {
        return { status: 409, body: { error: 'الإجمالي اتغير، راجع الجديد وأكّد تاني.', code: 'PRICE_CHANGED', quote: quoteFor(body, { total: body.expectedTotal! + 30 }) } };
      }
      return { body: { ok: true, changed: true, order: { id: body.orderId, total_price: body.expectedTotal, shipping_cost: 50, discount_amount: 0 } } };
    },
  });
  await openEdit(page);
  // a price that moved on its own is not a change he made: nothing to confirm yet, but it is shown (2 × 120 + 150 + 50)
  await expect(lines(page).nth(0).getByTestId('oe-price-moved')).toContainText(amount(120));
  await expect(lines(page).nth(1).getByTestId('oe-price-moved')).toHaveCount(0);
  await expect(total(page)).toContainText(amount(440));
  await expect(page.getByTestId('oe-confirm')).toBeDisabled();

  // one more copy: 3 × 120 + 150 + 50
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(total(page)).toContainText(amount(560));
  await page.getByTestId('oe-confirm').click();
  await expect(page.getByTestId('oe-error')).toContainText('الإجمالي اتغير');
  expect(applies()).toHaveLength(1);
  expect(applies()[0]!.expectedTotal).toBe(560);
  await expect(page).toHaveURL(/\/edit$/);
  // the total shown is now the one the server says, and confirming again sends exactly that one
  await expect(total(page)).toContainText(amount(590));
  await page.getByTestId('oe-confirm').click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  expect(applies()).toHaveLength(2);
  expect(applies()[1]!.expectedTotal).toBe(590);
});

test('كود الخصم: لو هيضيع مع التعديل لازم العميل يوافق صراحةً، ولو فضل بيتعرض', async ({ page }) => {
  const lost = { id: 'c1', code: 'SAVE50', kept: false, reason: 'الكود ده بيشترط حد أدنى للطلب' };
  const { applies } = await setUp(page, { server: (body) => (body.mode === 'quote' ? { body: { quote: quoteFor(body, { coupon: lost }), problem: null } } : null) });
  await openEdit(page);
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(page.getByTestId('oe-coupon-lost')).toContainText('SAVE50');
  await expect(page.getByTestId('oe-coupon-lost')).toContainText('حد أدنى');
  // not confirmable until he agrees to go on without it
  await expect(page.getByTestId('oe-confirm')).toBeDisabled();
  await page.getByTestId('oe-agree-drop').check();
  await expect(page.getByTestId('oe-confirm')).toBeEnabled();
  await page.getByTestId('oe-confirm').click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  expect(applies()[0]).toMatchObject({ dropCoupon: true });
});

test('كود الخصم لسه شغال: بيظهر في الملخص، ومفيش موافقة مطلوبة', async ({ page }) => {
  const kept = { id: 'c1', code: 'SAVE10', kept: true, reason: null };
  const { applies } = await setUp(page, { server: (body) => (body.mode === 'quote' ? { body: { quote: quoteFor(body, { coupon: kept, discount: 20, total: quoteFor(body).subtotal + 50 - 20 }), problem: null } } : null) });
  await openEdit(page);
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(page.getByTestId('oe-coupon')).toContainText('SAVE10');
  await expect(page.getByTestId('oe-coupon-lost')).toHaveCount(0);
  await expect(page.getByTestId('oe-confirm')).toBeEnabled();
  await page.getByTestId('oe-confirm').click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  expect(applies()[0]).toMatchObject({ dropCoupon: false });
});

test('مشكلة المخزون من السيرفر: الجملة بتظهر والتأكيد مقفول', async ({ page }) => {
  await setUp(page, { server: (body) => (body.mode === 'quote' ? { body: { quote: quoteFor(body), problem: { code: 'NO_STOCK', message: 'كتاب أ: المتاح 3 نسخ بس.' } } } : null) });
  await openEdit(page);
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(page.getByTestId('oe-problem')).toContainText('المتاح 3 نسخ');
  await expect(page.getByTestId('oe-confirm')).toBeDisabled();
});

test('وهو بيعدّل: البانر في كل صفحات المتجر، السلة والدفع بيرجّعوه لصفحة التعديل، ومفيش تذكير سلة', async ({ page }) => {
  await setUp(page);
  await openEdit(page);
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(total(page)).toContainText(amount(500));
  await expect.poll(async () => JSON.parse((await stored(page, EDIT_KEY)) ?? '{}').items?.[0]?.quantity).toBe(3);

  // the draft survives going to the store (the page reloads it from the browser)
  await page.getByTestId('oe-add-books').click();
  await expect(page).toHaveURL(/\/books$/);
  const banner = page.getByTestId('order-edit-banner');
  await expect(banner).toContainText('ORD-E1');
  // 3 + 1 copies are in the draft now
  await expect(banner).toContainText('4 كتاب');
  await expect(page.getByTestId('cart-reminder')).toHaveCount(0);

  // the cart and checkout belong to a new purchase: they bring him back to this order
  for (const path of ['/cart', '/checkout']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/account\/orders\/ORD-E1\/edit$/);
    await expect(page.getByTestId('order-edit-page')).toBeVisible();
    await expect(lines(page).nth(0).getByLabel(/^الكمية 3/)).toBeVisible();
  }

  // «كمّل التعديل» from another page, then give it up from the banner: the real cart is back
  await page.goto('/');
  await page.getByTestId('order-edit-banner-continue').click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.goto('/');
  await page.getByTestId('order-edit-banner-cancel').click();
  await expect(banner).toHaveCount(0);
  expect(await stored(page, EDIT_KEY)).toBeNull();
  expect(JSON.parse((await stored(page, CART_KEY))!)).toEqual(REAL_CART);
  await page.goto('/cart');
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByText('كتاب في سلتي')).toBeVisible();
});

test('المقفول والمرفوض: كل حالة بجملتها، من غير ما أي مسودة تتفتح', async ({ page }) => {
  const { calls } = await setUp(page);
  const visit = async (id: string) => {
    await page.goto(`/account/orders/${id}/edit`);
    await expect(page.locator('.page-card h1')).toContainText(id, { timeout: 20_000 });
  };
  await visit('ORD-E2');
  await expect(page.getByTestId('oe-closed')).toContainText('موافقتنا');
  await visit('ORD-E4');
  await expect(page.getByTestId('oe-closed')).toContainText('للشحن');
  await visit('ORD-E6');
  await expect(page.getByTestId('oe-closed')).toBeVisible();
  // an e-book in the order: the delivery details only
  await visit('ORD-E3');
  await expect(page.getByTestId('oe-books-locked')).toBeVisible();
  await expect(page.getByTestId('oe-books-locked').getByRole('link', { name: 'طلباتي' })).toBeVisible();
  // not his order, or not an order at all
  await visit('ORD-NOPE');
  await expect(page.getByTestId('oe-missing')).toBeVisible();
  expect(await stored(page, EDIT_KEY)).toBeNull();
  expect(calls).toEqual([]);
});

test('لسه مسجّلش دخول: بيطلب تسجيل الدخول ومفيش حاجة بتتحسب', async ({ page }) => {
  const calls: unknown[] = [];
  await page.route('**/rest/v1/**', (route) => (['GET', 'HEAD'].includes(route.request().method()) ? json(route, []) : route.fallback()));
  await page.route('**/rest/v1/rpc/**', (route) => json(route, null));
  await page.route('**/functions/v1/edit-storefront-order', (route) => { calls.push(route.request().postDataJSON()); return json(route, {}); });
  await page.goto('/account/orders/ORD-E1/edit');
  await expect(page.getByText('سجّل الدخول لتعديل طلبك')).toBeVisible({ timeout: 20_000 });
  expect(calls).toEqual([]);
});

test('تعديل طلب تاني وطلب مفتوح: بيتقال له، وبيقدر يسيب القديم ويبدأ الجديد', async ({ page }) => {
  const { quotes } = await setUp(page);
  await openEdit(page, 'ORD-E1');
  await page.goto('/account/orders/ORD-E5/edit');
  await expect(page.getByTestId('oe-other-open')).toContainText('ORD-E1');
  expect(quotes().every((q) => q.orderId === 'ORD-E1')).toBe(true);
  await page.getByTestId('oe-switch').click();
  await expect(page.getByTestId('order-edit-page')).toBeVisible({ timeout: 20_000 });
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page).first()).toContainText('كتاب ج');
  expect(JSON.parse((await stored(page, EDIT_KEY))!).orderId).toBe('ORD-E5');
});

test('إلغاء التعديل من الصفحة: بيرجع لطلباتي، والمسودة بتتمسح من غير ما أي حاجة تتبعت', async ({ page }) => {
  const { applies } = await setUp(page);
  await openEdit(page);
  await lines(page).nth(0).getByRole('button', { name: 'زيادة الكمية' }).click();
  await expect(page.getByTestId('oe-confirm')).toBeEnabled();
  await page.getByTestId('oe-cancel').click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  expect(applies()).toEqual([]);
  expect(await stored(page, EDIT_KEY)).toBeNull();
  expect(JSON.parse((await stored(page, CART_KEY))!)).toEqual(REAL_CART);
});
