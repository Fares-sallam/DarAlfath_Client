import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// صفحة تفاصيل الطلب: the discounts (which offer, which coupon, how much), the subtotal explained as «copies × price», and a book that
// opens in «إدارة الكتب». Hermetic: no real sign-in, every Supabase call is answered here by a small fake that records what was asked,
// so the tests also check what the page ASKS (only reads, only this order's ids, nothing about the customer) and that a failing or
// hostile answer never breaks the page. Synthetic data only: invented books, ids, prices, names.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const EG = 'c-eg';
const ORDER = 'ORD-DISC-1';
const BUYER_EMAIL = 'buyer-discount@example.com';
const BUYER_PHONE = '01055500011';
const address = {
  name: 'مشتري تجريبي', phone: BUYER_PHONE, email: BUYER_EMAIL, governorate: 'القاهرة', city: 'مدينة نصر', street: 'شارع التجربة', building: '5', floor: '3', apartment: '6', country: 'مصر',
};
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, product_id: `p-${id}`, variant_id: `v-${id}`, quantity: 11, price_per_item: 34, discount_per_item: 0, is_digital: false,
  products: { id: `p-${id}`, title: `كتاب ${id}`, author: 'م', type: 'ورقي', cover_url: null },
  product_variants: { id: `v-${id}`, variant_name: 'كوشيه', weight_kg: 0.18 }, order_item_components: [], ...over,
});
const order = (over: Record<string, unknown> = {}) => ({
  id: ORDER, user_id: 'u1', country_id: EG, status: 'جاري الشحن', total_price: 504, shipping_cost: 130, discount_amount: 0, payment_status: 'معلق',
  payment_method_id: 'pm1', coupon_id: null, shipping_company_id: null, tracking_number: null, invoice_number: null, shipping_address: address, notes: null,
  created_at: '2026-12-09T11:31:14Z', updated_at: '2026-12-09T11:31:14Z', customer_edited_at: null,
  profiles: { id: 'u1', full_name: 'عميل تجريبي', phone: BUYER_PHONE, avatar_url: null }, countries: { name: 'مصر', currency_symbol: 'ج.م' }, coupons: null,
  payment_methods: { method_name: 'الدفع عند الاستلام', provider: 'Cash on Delivery' }, shipping_companies: null, order_items: [item('a')], ...over,
});
const offerRow = (over: Record<string, unknown> = {}) => ({
  id: 'off-15', name: 'عروض تجريبية - خصم ١٥٪', kind: 'percent', value: 15, get_discount: null, starts_at: '2026-12-04T22:00:00Z', ends_at: '2026-12-25T21:59:00Z', include_digital: false, ...over,
});
const variantRow = (id: string, over: Record<string, unknown> = {}) => ({ id, price: 40, base_price: 40, sale_price: 40, sale_channel: 'all', ...over });

interface Fake {
  orders: Record<string, unknown>[];
  variants: Record<string, unknown>[];
  offers: Record<string, unknown>[];
  targets: Record<string, unknown>[];
  covers: string[];
  /** make a table answer with an error status */
  failTables: string[];
  failRpc: boolean;
  books: Record<string, unknown>[];
}
interface Seen { method: string; url: string; body: string | null }

async function setUp(page: Page, over: Partial<Fake> = {}) {
  const fake: Fake = {
    orders: [order()], variants: [variantRow('v-a')], offers: [offerRow()], targets: [{ offer_id: 'off-15', product_id: 'pp-1', node_id: null }],
    covers: ['v-a'], failTables: [], failRpc: false, books: [], ...over,
  };
  const seen: Seen[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/functions/v1/**', (route) => json(route, {}));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = decodeURIComponent(req.url());
    seen.push({ method: req.method(), url, body: req.postData() });
    const table = /\/rest\/v1\/([a-z_]+)/.exec(url)?.[1] ?? '';
    const oneId = /[?&]id=eq\.([^&]+)/.exec(url)?.[1];
    if (req.method() !== 'GET' && req.method() !== 'HEAD' && !url.includes('/rpc/')) return route.fallback();
    if (fake.failTables.includes(table)) return json(route, { code: '42501', message: 'permission denied for table ' + table }, 403);
    if (url.includes('/rpc/offer_preview')) {
      if (fake.failRpc) return json(route, { message: 'boom' }, 500);
      return json(route, fake.covers.map((variant_id) => ({ variant_id })));
    }
    switch (table) {
      case 'countries': return json(route, [{ id: EG, name: 'مصر', currency_symbol: 'ج.م', code: 'EG' }]);
      case 'shipping_companies': return json(route, []);
      case 'profiles': return json(route, [{ id: 'u1', full_name: 'عميل تجريبي', email: BUYER_EMAIL, phone: BUYER_PHONE, role: 'user', country_id: EG, avatar_url: null, is_active: true, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z' }]);
      case 'orders': {
        if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '0-0/1', 'access-control-expose-headers': 'content-range' }, body: '' });
        if (oneId && url.includes('order_items(')) return json(route, fake.orders.find((x) => x.id === oneId) ?? null);
        return json(route, fake.orders.map((o) => ({ ...o, order_items: (o.order_items as { quantity: number; is_digital: boolean; products: unknown }[]).map(({ quantity, is_digital, products }) => ({ id: 'x', quantity, is_digital, products })) })));
      }
      case 'product_variants': return json(route, fake.variants);
      case 'discount_offers': return json(route, fake.offers);
      case 'discount_offer_targets': return json(route, fake.targets);
      case 'products': return json(route, fake.books);
      default: return json(route, []);
    }
  });
  return { fake, seen };
}

const root = (page: Page) => page.getByTestId('order-details-page');
const open = async (page: Page, id = ORDER) => {
  await page.goto(`/orders?order=${id}`);
  await expect(root(page)).toBeVisible();
  await expect(page.getByTestId('order-items-card')).toBeVisible({ timeout: 15_000 });
};
/** "1,234.5 ج.م" or "- 66 ج.م" → 1234.5 / 66 (the sign is dropped: the row's meaning says whether it comes off) */
const amount = async (page: Page, testId: string) => {
  const text = (await page.getByTestId(testId).first().innerText()).replace(/,/g, '');
  const m = /\d+(?:\.\d+)?/.exec(text);          // the first number; the currency «ج.م» has a dot of its own
  return m ? Number(m[0]) : Number.NaN;
};
const nothingBroken = async (page: Page) => {
  const text = await root(page).innerText();
  expect(text).not.toMatch(/NaN|undefined|null|Infinity|\[object/);
};

/* ───────────────────────── an offer ───────────────────────── */

test('عرض الإدارة: الخصم ظاهر باسم العرض ونسبته وقيمته، والمجموع الجزئي قبل العرض، والأرقام بتجمع على الإجمالي', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page);
  await open(page);

  await expect(page.getByTestId('money-subtotal-terms')).toHaveText('(11 نسخة × 40 ج.م)');
  await expect(page.getByTestId('money-subtotal')).toContainText('440');
  await expect(page.getByTestId('money-discount')).toContainText('66');
  const row = page.getByTestId('money-discount-row');
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('data-kind', 'offer');
  await expect(page.getByTestId('money-discount-title')).toHaveText('عروض تجريبية - خصم ١٥٪');
  await expect(row).toContainText('خصم 15٪');
  await expect(row).toContainText('11 نسخة');
  await expect(page.getByTestId('money-discount-amount')).toContainText('66');
  await expect(page.getByTestId('money-shipping')).toContainText('130');
  await expect(page.getByTestId('money-total')).toContainText('504');
  await expect(page.getByTestId('money-inferred-note')).toBeVisible();

  // the figures on the page add up: subtotal − discount + shipping = total
  const sum = (await amount(page, 'money-subtotal')) - (await amount(page, 'money-discount')) + (await amount(page, 'money-shipping'));
  expect(sum).toBe(await amount(page, 'money-total'));

  // the book line: the price before the offer is struck, the offer is marked, and the line's own price text is untouched
  await expect(page.getByTestId('order-item-list-price')).toHaveText('40 ج.م');
  await expect(page.getByTestId('order-item-list-price')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(page.getByTestId('order-item-offer')).toContainText('خصم 15٪');
  await expect(page.getByTestId('order-item-offer')).toHaveAttribute('title', 'عروض تجريبية - خصم ١٥٪');
  await expect(page.getByTestId('order-item-price')).toHaveText('الكمية: 11 × 34 ج.م');
  await nothingBroken(page);
  expect(errors).toEqual([]);
});

test('المجموع بيفضل أقصى اليسار (زي ما كان)، والتفسير بين القوسين جنب الاسم', async ({ page }) => {
  await setUp(page);
  await open(page);
  const geo = await page.getByTestId('order-payment-card').evaluate((card) => {
    const rect = (sel: string) => (card.querySelector(sel) as HTMLElement).getBoundingClientRect();
    const dd = rect('[data-testid="money-subtotal"]');
    const terms = rect('[data-testid="money-subtotal-terms"]');
    const total = rect('[data-testid="money-total"]');
    const cardBox = card.getBoundingClientRect();
    return { ddLeft: dd.left, termsLeft: terms.left, termsRight: terms.right, totalLeft: total.left, cardLeft: cardBox.left, cardRight: cardBox.right, dir: getComputedStyle(card).direction };
  });
  expect(geo.dir).toBe('rtl');
  expect(geo.ddLeft - geo.cardLeft).toBeLessThan(60);          // the amount hugs the left edge
  expect(geo.termsLeft).toBeGreaterThan(geo.ddLeft);           // and the explanation is on the name's side, not stuck to the amount
  expect(Math.abs(geo.ddLeft - geo.totalLeft)).toBeLessThan(2); // same column as the total
});

test('بدون عرض ولا كوبون: الخصم «—» والمجموع الجزئي زي ما كان (من غير ملاحظة)', async ({ page }) => {
  await setUp(page, { offers: [], orders: [order({ total_price: 504 })] });
  await open(page);
  await expect(page.getByTestId('money-discount')).toHaveText('—');
  await expect(page.getByTestId('money-discount-row')).toHaveCount(0);
  await expect(page.getByTestId('money-subtotal')).toContainText('374');
  await expect(page.getByTestId('money-subtotal-terms')).toHaveText('(11 نسخة × 34 ج.م)');
  await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
  await expect(page.getByTestId('order-item-offer')).toHaveCount(0);
  await expect(page.getByTestId('order-item-list-price')).toHaveCount(0);
});

const NO_GUESS: [string, Partial<Fake>][] = [
  ['العرض مش بيغطي الكتاب', { covers: ['some-other-copy'] }],
  ['السعر الحالي اتغيّر (٤٥ مش ٤٠)', { variants: [variantRow('v-a', { price: 45, base_price: 45, sale_price: 45 })] }],
  ['العرض خلص قبل الطلب', { offers: [offerRow({ ends_at: '2026-12-05T00:00:00Z' })] }],
  ['العرض لسه ما بدأش', { offers: [offerRow({ starts_at: '2026-12-20T00:00:00Z' })] }],
  ['نسبة العرض مش مطابقة', { offers: [offerRow({ value: 20 })] }],
  ['نوع عرض غريب', { offers: [offerRow({ kind: 'mystery' })] }],
  ['العرض ملوش أهداف', { targets: [] }],
  ['الكتاب ملوش قائمة أسعار', { variants: [] }],
];
for (const [name, over] of NO_GUESS) {
  test(`مفيش ادّعاء بالتخمين: ${name} → من غير خصم ولا اسم عرض`, async ({ page }) => {
    await setUp(page, over);
    await open(page);
    await expect(page.getByTestId('money-discount')).toHaveText('—');
    await expect(page.getByTestId('money-discount-row')).toHaveCount(0);
    await expect(page.getByTestId('money-subtotal')).toContainText('374');
    await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
    await expect(page.getByTestId('order-item-offer')).toHaveCount(0);
    await nothingBroken(page);
  });
}

test('كوبون بنسبة: الاسم والنسبة والقيمة، ومفيش ملاحظة استنتاج (الكوبون متسجّل في الطلب نفسه)', async ({ page }) => {
  await setUp(page, {
    offers: [],
    orders: [order({ total_price: 504 - 37.4, discount_amount: 37.4, coupon_id: 'c1', coupons: { code: 'FATH10', type: 'نسبة', value: 10 } })],
  });
  await open(page);
  await expect(page.getByTestId('money-discount-row')).toHaveCount(1);
  await expect(page.getByTestId('money-discount-row')).toHaveAttribute('data-kind', 'coupon');
  await expect(page.getByTestId('money-discount-title')).toHaveText('كوبون «FATH10»');
  await expect(page.getByTestId('money-discount-row')).toContainText('خصم 10٪ من المجموع');
  await expect(page.getByTestId('money-discount-amount')).toContainText('37.4');
  await expect(page.getByTestId('money-discount')).toContainText('37.4');
  await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
});

test('عرض + كوبون مع بعض: صفّين، وإجمالي الخصم مجموعهم، والحسبة بتقفل', async ({ page }) => {
  await setUp(page, {
    orders: [order({ total_price: 484, discount_amount: 20, coupon_id: 'c1', coupons: { code: 'CP20', type: 'مبلغ ثابت', value: 20 } })],
  });
  await open(page);
  await expect(page.getByTestId('money-discount-row')).toHaveCount(2);
  await expect(page.getByTestId('money-discount-row').nth(0)).toHaveAttribute('data-kind', 'offer');
  await expect(page.getByTestId('money-discount-row').nth(1)).toHaveAttribute('data-kind', 'coupon');
  await expect(page.getByTestId('money-discount-row').nth(1)).toContainText('خصم 20 ج.م');
  expect(await amount(page, 'money-discount')).toBe(86);
  expect((await amount(page, 'money-subtotal')) - (await amount(page, 'money-discount')) + (await amount(page, 'money-shipping'))).toBe(await amount(page, 'money-total'));
});

test('كوبون شحن مجاني: مفيش خصم من المجموع، وصف الشحن بيقول إنه مجاني بالكوبون', async ({ page }) => {
  await setUp(page, {
    offers: [],
    orders: [order({ total_price: 374, shipping_cost: 0, coupon_id: 'c2', coupons: { code: 'SHIPFREE', type: 'شحن مجاني', value: 0 } })],
  });
  await open(page);
  await expect(page.getByTestId('money-discount')).toHaveText('—');
  await expect(page.getByTestId('money-free-shipping')).toContainText('شحن مجاني بكوبون «SHIPFREE»');
  await expect(page.getByTestId('money-shipping')).toContainText('0');
});

test('أكتر من كتاب بأسعار مختلفة: المجموع الجزئي بالقوسين «٣ × ٤٠ + ٢ × ١٠٠»، وكل عرض صف باسمه', async ({ page }) => {
  await setUp(page, {
    orders: [order({
      total_price: 3 * 34 + 2 * 54 + 55 + 130,
      order_items: [item('a', { quantity: 3, price_per_item: 34 }), item('b', { quantity: 2, price_per_item: 54 }), item('c', { quantity: 1, price_per_item: 55 })],
    })],
    variants: [variantRow('v-a'), variantRow('v-b', { price: 100, base_price: 100, sale_price: 100 }), variantRow('v-c', { price: 55, base_price: 55, sale_price: 55 })],
    offers: [offerRow(), offerRow({ id: 'off-46', name: 'عروض تجريبية - خصم ٤٦ جنيه', kind: 'amount', value: 46 })],
    targets: [{ offer_id: 'off-15', product_id: 'pp-1', node_id: null }, { offer_id: 'off-46', product_id: 'pp-2', node_id: null }],
    covers: ['v-a', 'v-b'],
  });
  await open(page);
  // both offers cover both books here, but only the arithmetic that fits each line is attributed: 15% of 40 = 34, 46 off 100 = 54
  await expect(page.getByTestId('money-subtotal-terms')).toHaveText('(3 × 40 + 2 × 100 + 1 × 55 ج.م)');
  await expect(page.getByTestId('money-discount-row')).toHaveCount(2);
  expect(await amount(page, 'money-subtotal')).toBe(3 * 40 + 2 * 100 + 55);
  expect(await amount(page, 'money-discount')).toBe(3 * 6 + 2 * 46);
  await expect(page.getByTestId('order-item-offer')).toHaveCount(2);
  expect((await amount(page, 'money-subtotal')) - (await amount(page, 'money-discount')) + (await amount(page, 'money-shipping'))).toBe(await amount(page, 'money-total'));
});

test('نسخة مجانية (اشترِ ٢ والتالتة مجانًا): سطر النسخة المجانية فيه اسم العرض، وسطر السعر الكامل ما فيهوش', async ({ page }) => {
  await setUp(page, {
    orders: [order({ total_price: 160 + 130, order_items: [item('a', { quantity: 4, price_per_item: 40 }), item('a2', { id: 'a2', variant_id: 'v-a', product_id: 'p-a', quantity: 2, price_per_item: 0 })] })],
    offers: [offerRow({ id: 'off-bg', name: 'اشترِ ٢ والتالتة مجانًا', kind: 'buy_get', value: null, get_discount: 100 })],
    targets: [{ offer_id: 'off-bg', product_id: 'pp-1', node_id: null }],
  });
  await open(page);
  await expect(page.getByTestId('money-subtotal-terms')).toHaveText('(6 نسخة × 40 ج.م)');
  await expect(page.getByTestId('money-discount-title')).toHaveText('اشترِ ٢ والتالتة مجانًا');
  expect(await amount(page, 'money-discount')).toBe(80);
  const rows = page.getByTestId('order-item');
  await expect(rows.nth(0).getByTestId('order-item-offer')).toHaveCount(0);
  await expect(rows.nth(1).getByTestId('order-item-offer')).toContainText('نسخة مجانية');
  await expect(rows.nth(1).getByTestId('order-item-list-price')).toHaveCount(0);       // a free copy has no «was/now»
});

/* ───────────────────────── «الإجمالي بدون الشحن» ───────────────────────── */

/** the y position of a row's amount, to check the order of the rows from top to bottom */
const rowY = (page: Page, testId: string) => page.getByTestId(testId).first().evaluate((el) => el.getBoundingClientRect().top);

test('«الإجمالي بدون الشحن»: صف جديد بعد صفوف الخصم وقبل الشحن، قيمته الإجمالي بعد الخصم من غير الشحن', async ({ page }) => {
  await setUp(page);
  await open(page);
  await expect(page.getByTestId('money-total-before-shipping')).toContainText('374');
  await expect(page.getByTestId('money-total-before-shipping').locator('xpath=ancestor::div[1]')).toContainText('الإجمالي بدون الشحن');

  // order on the page: subtotal, discount, the discount rows, THEN this row, then shipping, then the total
  const ys = [await rowY(page, 'money-subtotal'), await rowY(page, 'money-discount'), await rowY(page, 'money-discount-amount'),
    await rowY(page, 'money-total-before-shipping'), await rowY(page, 'money-shipping'), await rowY(page, 'money-total')];
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
  expect(new Set(ys).size).toBe(ys.length);

  // it is the real figure: total - shipping, and also subtotal - discount here
  expect(await amount(page, 'money-total-before-shipping')).toBe((await amount(page, 'money-total')) - (await amount(page, 'money-shipping')));
  expect(await amount(page, 'money-total-before-shipping')).toBe((await amount(page, 'money-subtotal')) - (await amount(page, 'money-discount')));
  // same column as the other amounts (far left), not the explanation side
  const lefts = await Promise.all(['money-total-before-shipping', 'money-shipping', 'money-total'].map((id) => page.getByTestId(id).evaluate((el) => Math.round(el.getBoundingClientRect().left))));
  expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThan(2);
});

const BEFORE_SHIPPING: [string, Partial<Fake>, number][] = [
  ['من غير أي خصم', { offers: [], orders: [order({ total_price: 504 })] }, 374],
  ['كوبون نسبة', { offers: [], orders: [order({ total_price: 504 - 37.4, discount_amount: 37.4, coupon_id: 'c1', coupons: { code: 'P10', type: 'نسبة', value: 10 } })] }, 336.6],
  ['عرض + كوبون', { orders: [order({ total_price: 484, discount_amount: 20, coupon_id: 'c1', coupons: { code: 'CP20', type: 'مبلغ ثابت', value: 20 } })] }, 354],
  ['شحن مجاني بكوبون', { offers: [], orders: [order({ total_price: 374, shipping_cost: 0, coupon_id: 'c2', coupons: { code: 'FREE', type: 'شحن مجاني', value: 0 } })] }, 374],
  ['كسور قروش', { offers: [], orders: [order({ total_price: 100.3, shipping_cost: 0.1, order_items: [item('a', { quantity: 1, price_per_item: 100.3 })] })] }, 100.2],
  ['طلب مجاني (الإجمالي أقل من الشحن) مش بيظهر بالسالب', { offers: [], orders: [order({ total_price: 0, shipping_cost: 130, order_items: [item('a', { quantity: 1, price_per_item: 0 })] })] }, 0],
  ['قاعدة البيانات رفضت قراءة العروض (الرقم من الطلب نفسه)', { failTables: ['discount_offers'] }, 374],
];
for (const [name, over, expected] of BEFORE_SHIPPING) {
  test(`«الإجمالي بدون الشحن» ${name}: ${expected}`, async ({ page }) => {
    await setUp(page, over);
    await open(page);
    await expect(page.getByTestId('money-total-before-shipping')).toHaveCount(1);
    expect(await amount(page, 'money-total-before-shipping')).toBe(expected);
    await expect(page.getByTestId('money-total-before-shipping')).not.toContainText('-');
    await nothingBroken(page);
  });
}

test('«الإجمالي بدون الشحن» بيتبع الطلب لما تفتح طلب تاني، من غير ما يفضل رقم الطلب القديم', async ({ page }) => {
  await setUp(page, {
    offers: [],
    orders: [order({ total_price: 504 }), order({ id: 'ORD-2', total_price: 200, shipping_cost: 50, order_items: [item('b', { quantity: 1, price_per_item: 150 })] })],
  });
  await open(page);
  expect(await amount(page, 'money-total-before-shipping')).toBe(374);
  await open(page, 'ORD-2');
  expect(await amount(page, 'money-total-before-shipping')).toBe(150);
});

/* ───────────────────────── offers stored with the order (the snapshot) ───────────────────────── */

const OFFER_A = '11111111-1111-4111-8111-111111111111';
const OFFER_B = '22222222-2222-4222-8222-222222222222';
const snap = (over: Record<string, unknown> = {}) => ({
  list_price_per_item: 40,
  offers_applied: [{ offer_id: OFFER_A, name: 'عرض مخزَّن في الطلب', kind: 'percent', value: 15, saved_per_item: 6 }],
  ...over,
});
const tableCalls = (seen: Seen[], table: string) => seen.filter((s) => s.url.includes(`/rest/v1/${table}`) && !s.url.includes('order_items('));

test('طلب متسجّل فيه العرض: الاسم من الطلب نفسه، من غير ملاحظة «مستنتج»، ومن غير أي سؤال للعروض أو الأسعار', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // nothing the database could answer would explain this order: the page must not need it
  const { seen } = await setUp(page, { offers: [], variants: [], targets: [], covers: [], orders: [order({ order_items: [item('a', snap())] })] });
  await open(page);

  await expect(page.getByTestId('money-discount-row')).toHaveCount(1);
  await expect(page.getByTestId('money-discount-title')).toHaveText('عرض مخزَّن في الطلب');
  await expect(page.getByTestId('money-discount-row')).toContainText('خصم 15٪');
  await expect(page.getByTestId('money-discount-row')).toContainText('11 نسخة');
  await expect(page.getByTestId('money-subtotal-terms')).toHaveText('(11 نسخة × 40 ج.م)');
  expect(await amount(page, 'money-subtotal')).toBe(440);
  expect(await amount(page, 'money-discount')).toBe(66);
  await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
  await expect(page.getByTestId('order-item-list-price')).toHaveText('40 ج.م');
  await expect(page.getByTestId('order-item-offer')).toHaveAttribute('title', 'عرض مخزَّن في الطلب');
  expect((await amount(page, 'money-subtotal')) - (await amount(page, 'money-discount')) + (await amount(page, 'money-shipping'))).toBe(await amount(page, 'money-total'));

  // nothing was looked up to explain it
  expect(tableCalls(seen, 'product_variants')).toHaveLength(0);
  expect(tableCalls(seen, 'discount_offers')).toHaveLength(0);
  expect(tableCalls(seen, 'discount_offer_targets')).toHaveLength(0);
  expect(seen.some((s) => s.url.includes('/rpc/offer_preview'))).toBe(false);
  await nothingBroken(page);
  expect(errors).toEqual([]);
});

test('اسم العرض في الطلب يغلب اسمه الحالي، والعرض لو اتمسح أو خلص برضه ظاهر باسمه', async ({ page }) => {
  await setUp(page, {
    offers: [offerRow({ id: OFFER_A, name: 'اسم جديد بعد الطلب', ends_at: '2026-12-05T00:00:00Z' })],
    orders: [order({ order_items: [item('a', snap())] })],
  });
  await open(page);
  await expect(page.getByTestId('money-discount-title')).toHaveText('عرض مخزَّن في الطلب');
  await expect(page.getByTestId('money-discount-title')).not.toContainText('اسم جديد');
  await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
});

test('سعر الكتاب اتغيّر بعد الطلب: اللقطة هي اللي بتتصدّق مش السعر الحالي', async ({ page }) => {
  await setUp(page, {
    variants: [variantRow('v-a', { price: 90, base_price: 90, sale_price: 90 })],
    orders: [order({ order_items: [item('a', snap())] })],
  });
  await open(page);
  await expect(page.getByTestId('money-subtotal-terms')).toHaveText('(11 نسخة × 40 ج.م)');
  expect(await amount(page, 'money-discount')).toBe(66);
});

test('«مفيش عرض» متسجّل: ولو في عرض شغّال سعره يطابق، مش بيتنسب له الخصم', async ({ page }) => {
  await setUp(page, { orders: [order({ order_items: [item('a', { list_price_per_item: 34, offers_applied: [] })] })] });
  await open(page);
  await expect(page.getByTestId('money-discount')).toHaveText('—');
  await expect(page.getByTestId('money-discount-row')).toHaveCount(0);
  await expect(page.getByTestId('order-item-offer')).toHaveCount(0);
  await expect(page.getByTestId('money-subtotal')).toContainText('374');
  await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
});

test('عرض سعر + نسخة مجانية على نفس النسخة: شارتين على السطر وصفّين في الملخص بيجمعوا على المبلغ كله', async ({ page }) => {
  await setUp(page, {
    offers: [], variants: [], targets: [], covers: [],
    orders: [order({
      total_price: 2 * 34 + 130,
      order_items: [
        item('a', { quantity: 2, price_per_item: 34, ...snap() }),
        item('g', {
          quantity: 1, price_per_item: 0, list_price_per_item: 40,
          offers_applied: [
            { offer_id: OFFER_A, name: 'عرض مخزَّن في الطلب', kind: 'percent', value: 15, saved_per_item: 6 },
            { offer_id: OFFER_B, name: 'اشترِ ٢ والتالتة مجانًا', kind: 'buy_get', get_discount: 100, buy_qty: 2, get_qty: 1, saved_per_item: 34 },
          ],
        }),
      ],
    })],
  });
  await open(page);
  await expect(page.getByTestId('money-discount-row')).toHaveCount(2);
  const titles = await page.getByTestId('money-discount-title').allInnerTexts();
  expect(titles.sort()).toEqual(['اشترِ ٢ والتالتة مجانًا', 'عرض مخزَّن في الطلب'].sort());
  expect(await amount(page, 'money-subtotal')).toBe(120);       // 3 copies × 40
  expect(await amount(page, 'money-discount')).toBe(52);        // 2 × 6 + 40
  const rows = await page.getByTestId('money-discount-amount').allInnerTexts();
  expect(rows.map((t) => Number(/\d+(?:\.\d+)?/.exec(t.replace(/,/g, ''))![0])).reduce((a, b) => a + b, 0)).toBe(52);
  const gift = page.getByTestId('order-item').nth(1);
  await expect(gift.getByTestId('order-item-offer')).toHaveCount(2);
  await expect(gift.getByTestId('order-item-list-price')).toHaveText('40 ج.م');
  await expect(page.getByTestId('order-item-price').nth(1)).toHaveText('الكمية: 1 — مجانًا (عرض)');
  expect((await amount(page, 'money-subtotal')) - (await amount(page, 'money-discount')) + (await amount(page, 'money-shipping'))).toBe(await amount(page, 'money-total'));
  await expect(page.getByTestId('money-inferred-note')).toHaveCount(0);
  await nothingBroken(page);
});

test('طلب قديم جنب سطر متسجّل: السطر القديم لسه بيتخمّن (وبتظهر الملاحظة)، والمتسجّل ما بيتغيّرش', async ({ page }) => {
  await setUp(page, {
    offers: [offerRow({ id: OFFER_A, name: 'عرض مخزَّن في الطلب' })],
    targets: [{ offer_id: OFFER_A, product_id: 'pp-1', node_id: null }],
    variants: [variantRow('v-old')],
    covers: ['v-old'],
    orders: [order({
      total_price: 2 * 34 + 3 * 34 + 130,
      order_items: [item('new', { quantity: 2, ...snap() }), item('old', { quantity: 3, price_per_item: 34 })],
    })],
  });
  await open(page);
  // the stored line shows at once; the older line's offer arrives once the lookups finish (and brings the «مستنتج» note with it)
  await expect(page.getByTestId('money-inferred-note')).toBeVisible();
  await expect(page.getByTestId('money-discount-row')).toHaveCount(1);          // the same offer on both: one row
  expect(await amount(page, 'money-discount')).toBe(30);                        // 5 copies × 6
  await expect(page.getByTestId('money-discount-row')).toContainText('5 نسخة');
  await expect(page.getByTestId('order-item-offer')).toHaveCount(2);
  await expect(page.getByTestId('order-item').nth(0).locator('[data-exact]')).toHaveAttribute('data-exact', 'true');
  await expect(page.getByTestId('order-item').nth(1).locator('[data-exact]')).toHaveAttribute('data-exact', 'false');
});

const BAD_SNAPSHOT: [string, Record<string, unknown>][] = [
  ['المجموع مش بيطابق السعر', { offers_applied: [{ offer_id: OFFER_A, name: 'x', kind: 'percent', value: 15, saved_per_item: 1 }] }],
  ['سعر القائمة أقل من المدفوع', { list_price_per_item: 30 }],
  ['نوع عرض غريب', { offers_applied: [{ offer_id: OFFER_A, name: 'x', kind: 'mystery', saved_per_item: 6 }] }],
  ['الخصم نص مش رقم', { offers_applied: [{ offer_id: OFFER_A, name: 'x', kind: 'percent', saved_per_item: 'six' }] }],
  ['قايمة العروض مش مصفوفة', { offers_applied: { 0: { name: 'x' } } }],
  ['قايمة العروض نص', { offers_applied: '[]' }],
  ['سعر القائمة NaN كنص', { list_price_per_item: 'abc' }],
  ['٦ عروض', { list_price_per_item: 34, offers_applied: Array.from({ length: 6 }, () => ({ offer_id: OFFER_A, name: 'x', kind: 'percent', saved_per_item: 0 })) }],
];
for (const [name, over] of BAD_SNAPSHOT) {
  test(`لقطة مش سليمة (${name}): بتتجاهل والسطر بيتحسب بالطريقة القديمة، من غير انهيار`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await setUp(page, { offers: [], orders: [order({ order_items: [item('a', { ...snap(), ...over })] })] });
    await open(page);
    // no offer lookup finds anything here, so nothing is credited: the order reads as full price
    await expect(page.getByTestId('money-discount')).toHaveText('—');
    await expect(page.getByTestId('money-discount-row')).toHaveCount(0);
    await expect(page.getByTestId('money-subtotal')).toContainText('374');
    await nothingBroken(page);
    expect(errors).toEqual([]);
  });
}

test('اسم العرض المتسجّل فيه HTML بيظهر نص عادي (مفيش عنصر ولا سكريبت)', async ({ page }) => {
  const evil = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>`;
  await setUp(page, { orders: [order({ order_items: [item('a', snap({ offers_applied: [{ offer_id: OFFER_A, name: evil, kind: 'percent', value: 15, saved_per_item: 6 }] }))] })] });
  await open(page);
  await expect(page.getByTestId('money-discount-title')).toHaveText(evil);
  await expect(page.locator('[data-testid="order-details-page"] img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
});

test('الصفحة بتطلب عمودين الجديدين بس بالقراءة، ومفيش أي كتابة', async ({ page }) => {
  const { seen } = await setUp(page, { orders: [order({ order_items: [item('a', snap())] })] });
  await open(page);
  const detail = seen.find((s) => s.url.includes('order_items(') && s.method === 'GET');
  expect(detail?.url).toContain('list_price_per_item');
  expect(detail?.url).toContain('offers_applied');
  expect(seen.filter((s) => s.method !== 'GET' && s.method !== 'HEAD' && !s.url.includes('/rpc/'))).toHaveLength(0);
});

/* ───────────────────────── hostile and broken answers ───────────────────────── */

test('أسماء وأكواد فيها HTML بتظهر نص عادي (مفيش عنصر ولا سكريبت بيتنفّذ)', async ({ page }) => {
  const evil = `<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>`;
  const dialogs: string[] = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await setUp(page, {
    offers: [offerRow({ name: evil })],
    orders: [order({ total_price: 504 - 5, discount_amount: 5, coupon_id: 'c1', coupons: { code: evil, type: 'مبلغ ثابت', value: 5 } })],
  });
  await open(page);
  await expect(page.getByTestId('money-discount-title').first()).toContainText('<img src=x');
  await expect(page.getByTestId('order-payment-card').locator('img')).toHaveCount(0);
  await expect(page.getByTestId('order-payment-card').locator('script')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test('عرض اسمه ٩٠٠ حرف: الاسم بيتقص ومفيش تكسير في الشكل', async ({ page }) => {
  await setUp(page, { offers: [offerRow({ name: 'ع'.repeat(900) })] });
  await open(page);
  const title = await page.getByTestId('money-discount-title').innerText();
  expect(title.length).toBe(200);
  const overflow = await page.getByTestId('order-payment-card').evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(overflow).toBe(false);
});

const FAILURES: [string, Partial<Fake>][] = [
  ['قراءة العروض', { failTables: ['discount_offers'] }],
  ['قراءة أسعار الكتب', { failTables: ['product_variants'] }],
  ['قراءة أهداف العرض', { failTables: ['discount_offer_targets'] }],
  ['دالة معاينة العرض', { failRpc: true }],
];
for (const [name, over] of FAILURES) {
  test(`قاعدة البيانات رفضت ${name}: الطلب بيفتح بالأرقام المدفوعة وبلا أخطاء`, async ({ page }) => {
    const errors: string[] = [];
    const logs: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/Failed to load resource/.test(m.text())) logs.push(m.text()); });
    await setUp(page, over);
    await open(page);
    await expect(page.getByTestId('money-total')).toContainText('504');
    await expect(page.getByTestId('money-subtotal')).toContainText('374');
    await expect(page.getByTestId('money-discount')).toHaveText('—');
    await expect(page.getByTestId('money-discount-row')).toHaveCount(0);
    await expect(page.getByTestId('order-print')).toBeEnabled();
    await nothingBroken(page);
    expect(errors).toEqual([]);
    expect(logs.filter((l) => /discount|offer|ORD-|عميل|@example/.test(l)), 'nothing about offers, the order or the buyer is logged').toEqual([]);
  });
}

test('بيانات فاسدة (أسعار نص، nulls، أرقام سالبة): مفيش NaN ولا undefined ظاهر في الصفحة', async ({ page }) => {
  await setUp(page, {
    variants: [{ id: 'v-a', price: 'مجاني', base_price: null, sale_price: {}, sale_channel: 5 }],
    offers: [offerRow({ value: 'abc' }), null as never, offerRow({ id: 'off-x', name: null as never })],
    orders: [order({ discount_amount: -50, order_items: [item('a', { quantity: 2, price_per_item: 34 }), item('b', { quantity: 0 })] })],
  });
  await open(page);
  await nothingBroken(page);
  await expect(page.getByTestId('money-discount')).toHaveText('—');                    // a negative amount is no discount
});

/* ───────────────────────── what the page asks (safety) ───────────────────────── */

test('الصفحة بتقرا بس: ولا كتابة، ولا حاجة عن العميل في أي طلب، وبتسأل عن الطلب ده بس', async ({ page }) => {
  const { seen } = await setUp(page);
  await open(page);
  await expect(page.getByTestId('money-discount-row')).toHaveCount(1);

  const writes = seen.filter((s) => s.method !== 'GET' && s.method !== 'HEAD' && !s.url.includes('/rpc/offer_preview'));
  expect(writes, JSON.stringify(writes)).toEqual([]);
  const previews = seen.filter((s) => s.url.includes('/rpc/offer_preview'));
  expect(previews).toHaveLength(1);
  expect(JSON.parse(previews[0].body ?? '{}')).toEqual({ p_kind: 'percent', p_value: 0, p_product_ids: ['pp-1'], p_node_ids: [], p_include_digital: false });

  const discountCalls = seen.filter((s) => /\/rest\/v1\/(product_variants|product_variant_country_prices|discount_offers|discount_offer_targets)/.test(s.url) || s.url.includes('/rpc/'));
  expect(discountCalls.length).toBeGreaterThanOrEqual(4);
  for (const c of discountCalls) {
    expect(c.url, 'nothing about the buyer leaves the page').not.toContain(BUYER_EMAIL);
    expect(c.url).not.toContain(BUYER_PHONE);
    expect(c.url).not.toContain('عميل تجريبي');
    expect(c.body ?? '').not.toContain(BUYER_EMAIL);
    expect(c.body ?? '').not.toContain(BUYER_PHONE);
  }
  const variants = discountCalls.find((c) => c.url.includes('/product_variants'))!;
  expect(variants.url).toContain('id=in.(v-a)');
  expect(discountCalls.find((c) => c.url.includes('product_variant_country_prices'))!.url).toContain(`country_id=eq.${EG}`);
});

test('طلب بسعر كامل (من غير أي عرض مطابق) مابيسألش القاعدة عن أهداف ولا preview', async ({ page }) => {
  const { seen } = await setUp(page, { orders: [order({ total_price: 440 + 130, order_items: [item('a', { price_per_item: 40 })] })] });
  await open(page);
  await expect(page.getByTestId('money-subtotal')).toContainText('440');
  expect(seen.some((s) => s.url.includes('discount_offer_targets'))).toBe(false);
  expect(seen.some((s) => s.url.includes('/rpc/offer_preview'))).toBe(false);
});

/* ───────────────────────── the book opens in «إدارة الكتب» ───────────────────────── */

const bookRow = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id, title, author: 'مؤلف تجريبي', publisher: null, page_count: null, publication_year: null, description: 'وصف تجريبي', cover_url: null, category_id: null, isbn: null, keywords: [],
  type: 'ورقي', cost_price: 20, base_price: 40, sale_price: null, profit: 20, is_active: true, is_bundle: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  categories: null, electronic_books: null, product_series: [], product_categories: [], bundle_items: [], product_variants: [], ...over,
});
const BOOKS = [bookRow('p-a', 'كتاب أ'), bookRow('p-b', 'كتاب ب'), bookRow('p-weird', 'كتاب بمعرّف غريب')];

test('الضغط على اسم الكتاب أو غلافه بيودّي لإدارة الكتب ويفتح نافذة الكتاب ده على طول، والرجوع بيرجّع الطلب', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page, {
    books: BOOKS,
    orders: [order({ order_items: [item('a'), item('b', { quantity: 1, price_per_item: 40 })] })],
  });
  await open(page);

  const links = page.getByTestId('order-item-link');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveAttribute('href', '/books?book=p-a');
  await expect(links.nth(1)).toHaveAttribute('href', '/books?book=p-b');

  await links.nth(1).click();
  await expect(page).toHaveURL(/\/books$/);                                       // the address is cleaned once the window is open
  await expect(page.locator('input[value="كتاب ب"]').first()).toBeVisible({ timeout: 15_000 });   // THIS book's form, not the first one
  await expect(page.locator('input[value="كتاب أ"]')).toHaveCount(0);

  await page.goBack();
  await expect(root(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/orders\\?order=${ORDER}`));
  expect(errors).toEqual([]);
});

test('الضغط على غلاف الكتاب (مش الاسم) بيودّي لنفس المكان', async ({ page }) => {
  await setUp(page, {
    books: BOOKS,
    orders: [order({ order_items: [item('a', { products: { id: 'p-a', title: 'كتاب أ', author: 'م', type: 'ورقي', cover_url: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } })] })],
  });
  await open(page);
  await expect(page.getByTestId('order-item-cover-link')).toHaveAttribute('href', '/books?book=p-a');
  await page.getByTestId('order-item-cover-link').click();
  await expect(page.locator('input[value="كتاب أ"]').first()).toBeVisible({ timeout: 15_000 });
});

test('معرّف فيه رموز غريبة بيتحوّل صح في العنوان ومش بيكسر شيء، وبيفتح الكتاب الصح', async ({ page }) => {
  await setUp(page, {
    books: [bookRow('a b&c=d/e?f', 'كتاب بمعرّف غريب'), bookRow('p-a', 'كتاب أ')],
    orders: [order({ order_items: [item('a', { product_id: 'a b&c=d/e?f' })] })],
  });
  await open(page);
  const href = await page.getByTestId('order-item-link').getAttribute('href');
  expect(href).toBe('/books?book=a%20b%26c%3Dd%2Fe%3Ff');
  await page.getByTestId('order-item-link').click();
  await expect(page.locator('input[value="كتاب بمعرّف غريب"]').first()).toBeVisible({ timeout: 15_000 });
});

test('كتاب اتحذف: الاسم نص عادي من غير رابط. وكتاب مش موجود في إدارة الكتب: رسالة ومفيش نافذة غلط', async ({ page }) => {
  await setUp(page, {
    books: [bookRow('p-a', 'كتاب أ')],
    orders: [order({ order_items: [item('a'), item('gone', { products: null, product_id: 'p-gone' })] })],
  });
  await open(page);
  await expect(page.getByTestId('order-item-link')).toHaveCount(1);
  await expect(page.getByTestId('order-item').nth(1)).toContainText('منتج محذوف');
  await expect(page.getByTestId('order-item').nth(1).locator('a')).toHaveCount(0);

  // a link to a book that is not in the list (deleted since, or typed by hand)
  await page.goto('/books?book=p-nope');
  await expect(page.getByText('الكتاب ده مش موجود في إدارة الكتب')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('input[value="كتاب أ"]')).toHaveCount(0);
  await expect(page).toHaveURL(/\/books$/);
});

test('/books?book=… مباشرة: بيفتح النافذة مرة واحدة بس، ولو قفلتها ما بترجعش تفتح لوحدها، وباقي العنوان (?q=) بيفضل', async ({ page }) => {
  await setUp(page, { books: BOOKS });
  await page.goto('/books?book=p-a&q=%D9%83%D8%AA%D8%A7%D8%A8');
  await expect(page.locator('input[value="كتاب أ"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/books\?q=/);
  await expect(page).not.toHaveURL(/book=/);

  await page.getByRole('button', { name: 'إلغاء' }).last().click();
  await expect(page.locator('input[value="كتاب أ"]')).toHaveCount(0);
  await page.waitForTimeout(1_000);
  await expect(page.locator('input[value="كتاب أ"]')).toHaveCount(0);
});

test('رابط الكتاب بمعرّف على شكل كود (محاولة حقن) بيتعامل معاه كنص: مفيش طلب شبكة بيتبني منه', async ({ page }) => {
  const { seen } = await setUp(page, { books: BOOKS });
  await page.goto(`/books?book=${encodeURIComponent("p-a' or '1'='1")}`);
  await expect(page.getByText('الكتاب ده مش موجود في إدارة الكتب')).toBeVisible({ timeout: 15_000 });
  expect(seen.filter((s) => s.url.includes("1'='1") || s.url.includes('or%20')).length).toBe(0);
  expect(seen.some((s) => s.url.includes("p-a' or"))).toBe(false);
});
