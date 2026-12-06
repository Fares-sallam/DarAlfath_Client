import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «موافقات الطلبات»: what customers ask to change in a confirmed order. It is a button inside «إدارة الطلبات» (no sidebar entry of its own):
// pending ones first, approve or refuse (with a note the customer sees), what was answered with what the customer then changed, what is
// closed; the button and the sidebar's «إدارة الطلبات» count the waiting ones. Hermetic: every Supabase call is answered here, the answers
// are only recorded.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

const order = (id: string, name: string, status = 'تم التأكيد') => ({
  id, status, total_price: 350, shipping_cost: 130, payment_status: 'معلق',
  shipping_address: { name, phone: '01000000001', governorate: 'الدقهلية', city: 'ميت غمر', street: 'شارع التجربة' },
  countries: { currency_symbol: 'ج.م' },
  order_items: [{ quantity: 2, price_per_item: 110, discount_per_item: 0, products: { title: 'كتاب التجربة' } }],
});
const row = (id: string, orderId: string, status: string, over: Record<string, unknown> = {}) => ({
  id, order_id: orderId, status, message: 'عايز أغير العنوان', order_status: 'تم التأكيد', requested_at: '2026-12-01T10:00:00Z',
  decided_at: null, decision_note: null, expires_at: null, used_at: null, changes: null, orders: order(orderId, `عميل ${id}`), ...over,
});

const ROWS = [
  row('p1', 'ORD-P1', 'pending', { message: 'عايز أغير العنوان لأني هسافر' }),
  row('p2', 'ORD-P2', 'pending'),
  row('a1', 'ORD-A1', 'approved', { decided_at: '2026-12-01T12:00:00Z', expires_at: inHours(10) }),
  row('u1', 'ORD-U1', 'used', {
    decided_at: '2026-12-01T12:00:00Z', used_at: '2026-12-01T13:00:00Z', expires_at: inHours(5),
    changes: { before: { street: 'شارع قديم', governorate: 'الدقهلية' }, after: { street: 'شارع جديد 12', governorate: 'القاهرة' }, shipping: { before: 130, after: 95, total_after: 315 } },
  }),
  row('r1', 'ORD-R1', 'rejected', { decided_at: '2026-12-01T12:00:00Z', decision_note: 'الطلب اتجهّز بالفعل' }),
  row('e1', 'ORD-E1', 'approved', { decided_at: '2026-11-30T12:00:00Z', expires_at: '2026-12-01T09:00:00Z' }),
  row('c1', 'ORD-C1', 'cancelled', { decision_note: 'تغيّرت حالة الطلب' }),
];

interface Rpc { name: string; body: any }

async function setUp(page: Page, opts: { rows?: unknown[]; failWith?: string } = {}) {
  const rpcs: Rpc[] = [];
  let rows = opts.rows ?? ROWS;
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/order_change_requests*', (route) => {
    const req = route.request();
    if (req.method() === 'HEAD') {
      const n = (rows as { status: string }[]).filter((r) => r.status === 'pending').length;
      return route.fulfill({ status: 200, headers: { 'content-range': n ? `0-${n - 1}/${n}` : '*/0', 'access-control-expose-headers': 'content-range' }, body: '' });
    }
    return json(route, rows);
  });
  await page.route('**/rest/v1/rpc/resolve_order_change', (route) => {
    const body = route.request().postDataJSON();
    rpcs.push({ name: 'resolve', body });
    if (opts.failWith) return json(route, { message: opts.failWith, code: 'P0001' }, 400);
    rows = (rows as { id: string }[]).map((r) => (r.id === body.p_request_id ? { ...r, status: body.p_approve ? 'approved' : 'rejected', decision_note: body.p_note, expires_at: body.p_approve ? inHours(24) : null } : r));
    return json(route, { status: body.p_approve ? 'approved' : 'rejected' });
  });
  return { rpcs };
}

async function openApprovals(page: Page) {
  await page.goto('/orders');
  await page.getByTestId('approvals-button').click();
  await expect(page.getByTestId('order-approvals')).toBeVisible();
}

const card = (page: Page, orderId: string) => page.locator(`[data-testid="change-request"][data-order="${orderId}"]`);

test('الموافقات بتفتح على المنتظر ردّك، والتبويبات بعدّادها، والعدّاد على «إدارة الطلبات» في القايمة', async ({ page }) => {
  await setUp(page);
  await openApprovals(page);
  await expect(page.getByTestId('change-list')).toBeVisible();
  await expect(page.getByTestId('change-request')).toHaveCount(2);
  await expect(page.getByTestId('change-tab-pending')).toContainText('(2)');
  await expect(page.getByTestId('change-tab-answered')).toContainText('(2)');   // approved and still running + used
  await expect(page.getByTestId('change-tab-closed')).toContainText('(3)');     // rejected, ran out of time, closed
  await expect(page.getByTestId('pending-changes-badge')).toHaveText('2');
  // the customer's words, the order and where it goes
  await expect(card(page, 'ORD-P1').getByTestId('change-message')).toContainText('عايز أغير العنوان لأني هسافر');
  await expect(card(page, 'ORD-P1')).toContainText('كتاب التجربة × 2');
  await expect(card(page, 'ORD-P1')).toContainText('الدقهلية - ميت غمر - شارع التجربة');
  await expect(card(page, 'ORD-P1')).toContainText('01000000001');
});

test('الموافقة: بتسأل الأول، وبتبعت رقم الطلب وملاحظتك، والكارت بيتنقل لـ«اتوافق عليها»', async ({ page }) => {
  const { rpcs } = await setUp(page);
  await openApprovals(page);
  await expect(page.getByTestId('change-request')).toHaveCount(2);

  page.once('dialog', (d) => void d.dismiss());
  await card(page, 'ORD-P1').getByTestId('change-approve').click();
  expect(rpcs).toEqual([]);

  await card(page, 'ORD-P1').getByTestId('change-note').fill('تمام، عدّل براحتك');
  page.once('dialog', (d) => { expect(d.message()).toContain('٢٤ ساعة'); void d.accept(); });
  await card(page, 'ORD-P1').getByTestId('change-approve').click();
  await expect.poll(() => rpcs.length).toBe(1);
  expect(rpcs[0].body).toEqual({ p_request_id: 'p1', p_approve: true, p_note: 'تمام، عدّل براحتك' });
  await expect(page.getByTestId('change-request')).toHaveCount(1);
  await expect(page.getByTestId('change-tab-pending')).toContainText('(1)');
  await expect(page.getByTestId('change-tab-answered')).toContainText('(3)');
});

test('الرفض: بملاحظة (أو من غيرها)، وبيتسجّل ويروح لـ«اتقفلت» بسببه', async ({ page }) => {
  const { rpcs } = await setUp(page);
  await openApprovals(page);
  await card(page, 'ORD-P2').getByTestId('change-note').fill('الطلب اتجهّز');
  page.once('dialog', (d) => { expect(d.message()).toContain('هيوصل للعميل'); void d.accept(); });
  await card(page, 'ORD-P2').getByTestId('change-reject').click();
  await expect.poll(() => rpcs.length).toBe(1);
  expect(rpcs[0].body).toEqual({ p_request_id: 'p2', p_approve: false, p_note: 'الطلب اتجهّز' });
  await page.getByTestId('change-tab-closed').click();
  await expect(card(page, 'ORD-P2').getByTestId('change-decision-note')).toContainText('الطلب اتجهّز');

  await page.getByTestId('change-tab-pending').click();
  page.once('dialog', (d) => void d.accept());
  await card(page, 'ORD-P1').getByTestId('change-reject').click();
  await expect.poll(() => rpcs.length).toBe(2);
  expect(rpcs[1].body).toEqual({ p_request_id: 'p1', p_approve: false, p_note: null });
});

test('اللي اتوافق عليه: المهلة اللي فاضلة، واللي العميل غيّره (قبل وبعد والشحن)، واللي اتقفل بسببه', async ({ page }) => {
  await setUp(page);
  await openApprovals(page);
  await page.getByTestId('change-tab-answered').click();
  await expect(card(page, 'ORD-A1').getByTestId('change-live')).toContainText('متبقي');
  await expect(card(page, 'ORD-A1').getByTestId('change-approve')).toHaveCount(0);
  const diff = card(page, 'ORD-U1').getByTestId('change-diff');
  await expect(diff).toContainText('شارع قديم');
  await expect(diff).toContainText('شارع جديد 12');
  await expect(diff).toContainText('القاهرة');
  await expect(diff).toContainText('الشحن');
  await expect(card(page, 'ORD-U1').getByTestId('change-status')).toHaveText('العميل عدّل الطلب');

  await page.getByTestId('change-tab-closed').click();
  await expect(page.getByTestId('change-request')).toHaveCount(3);
  await expect(card(page, 'ORD-R1').getByTestId('change-decision-note')).toContainText('الطلب اتجهّز بالفعل');
  await expect(card(page, 'ORD-R1').getByTestId('change-status')).toHaveText('اترفض');
  await expect(card(page, 'ORD-E1').getByTestId('change-status')).toHaveText('انتهت المهلة');
  await expect(card(page, 'ORD-C1').getByTestId('change-approve')).toHaveCount(0);
});

test('اللي العميل غيّره في كتب الطلب: كتاب اتضاف وكتاب اتشال وكمية اتغيّرت، والإجمالي قبل وبعد، والعنوان معاهم', async ({ page }) => {
  const A = { variant_id: 'v1', product_id: 'p1', title: 'كتاب أ', variant_name: 'ورقي', quantity: 2, total: 200 };
  const B = { variant_id: 'v2', product_id: 'p2', title: 'كتاب ب', variant_name: 'ورقي', quantity: 1, total: 150 };
  const C = { variant_id: 'v3', product_id: 'p3', title: 'كتاب ج', variant_name: 'مجلد', quantity: 2, total: 160 };
  await setUp(page, {
    rows: [
      row('u2', 'ORD-U2', 'used', {
        decided_at: '2026-12-01T12:00:00Z', used_at: '2026-12-01T13:00:00Z', expires_at: inHours(5),
        changes: {
          before: { street: 'شارع قديم' }, after: { street: 'شارع جديد 7' },
          items: { before: [A, B], after: [{ ...A, quantity: 3, total: 300 }, C] },
          totals: { before: 400, after: 610 },
        },
      }),
      // an approval used without really changing anything (the books went back as they were): nothing to list
      row('u3', 'ORD-U3', 'used', {
        decided_at: '2026-12-01T12:00:00Z', used_at: '2026-12-01T13:00:00Z', expires_at: inHours(5),
        changes: { before: {}, after: {}, items: { before: [A], after: [A] }, totals: { before: 400, after: 400 } },
      }),
    ],
  });
  await openApprovals(page);
  await page.getByTestId('change-tab-answered').click();
  const diff = card(page, 'ORD-U2').getByTestId('change-diff');
  const books = diff.getByTestId('change-books').locator('li');
  await expect(books).toHaveCount(3);
  await expect(books.nth(0)).toHaveText('أضاف كتاب ج (مجلد) × 2');
  await expect(books.nth(0)).toHaveAttribute('data-kind', 'added');
  await expect(books.nth(1)).toHaveText('شال كتاب ب (ورقي) (كان × 1)');
  await expect(books.nth(1)).toHaveAttribute('data-kind', 'removed');
  await expect(books.nth(2)).toHaveText('كتاب أ (ورقي): الكمية من 2 إلى 3');
  await expect(diff.getByTestId('change-totals')).toContainText(/٤٠٠/);
  await expect(diff.getByTestId('change-totals')).toContainText(/٦١٠/);
  await expect(diff).toContainText('شارع قديم');
  await expect(diff).toContainText('شارع جديد 7');
  await expect(card(page, 'ORD-U3').getByTestId('change-diff')).toHaveCount(0);
});

test('لو مفيش طلبات: الصفحة بتقول كده، ومفيش عدّاد', async ({ page }) => {
  await setUp(page, { rows: [] });
  await openApprovals(page);
  await expect(page.getByTestId('change-empty')).toHaveText('مفيش طلبات تعديل مستنية ردّك.');
  await expect(page.getByTestId('pending-changes-badge')).toHaveCount(0);
});

test('لو الرد اترفض من السيرفر (الطلب خرج للشحن): بيقول ليه بالعربي', async ({ page }) => {
  await setUp(page, { failWith: 'ORDER_MOVED_ON' });
  await openApprovals(page);
  page.once('dialog', (d) => void d.accept());
  await card(page, 'ORD-P1').getByTestId('change-approve').click();
  await expect(page.getByText('حالة الطلب اتغيّرت (خرج للشحن أو اتلغى)، فمبقاش ينفع نوافق.')).toBeVisible();
  await expect(card(page, 'ORD-P1')).toBeVisible();
});

test('الشريط الجانبي: مفيش بند «موافقات التغييرات» لوحده، وعدّاد المنتظر ظاهر على «إدارة الطلبات»', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders');
  const labels = await page.locator('nav a.nav-item').allTextContents();
  expect(labels.some((l) => l.includes('موافقات'))).toBe(false);
  await expect(page.locator('a[href="/order-changes"]')).toHaveCount(0);
  await expect(page.getByTestId('nav-lock-order-changes')).toHaveCount(0);
  const ordersLink = page.locator('nav a.nav-item', { hasText: 'إدارة الطلبات' });
  await expect(ordersLink.getByTestId('pending-changes-badge')).toHaveText('2');
  await expect(page.getByTestId('nav-lock-orders')).toHaveAttribute('data-locked', 'false');
  await expect(page.getByTestId('books-tabs')).toHaveCount(0);
});

test('الزرار «موافقات الطلبات» جوه صفحة الطلبات بعدّاد المنتظر', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders');
  await expect(page.getByTestId('approvals-button')).toContainText('موافقات الطلبات');
  await expect(page.getByTestId('approvals-button-badge')).toHaveText('2');
});

test('من غير طلبات منتظرة: الزرار موجود من غير عدّاد', async ({ page }) => {
  await setUp(page, { rows: [] });
  await page.goto('/orders');
  await expect(page.getByTestId('approvals-button')).toBeVisible();
  await expect(page.getByTestId('approvals-button-badge')).toHaveCount(0);
});

test('الزرار بيفتح الموافقات في نفس الصفحة (?view=approvals) وزرار «كل الطلبات» بيرجّع قايمة الطلبات', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders');
  await page.getByTestId('approvals-button').click();
  await expect(page).toHaveURL(/\/orders\?view=approvals$/);
  await expect(page.getByRole('main').getByRole('heading', { name: 'موافقات الطلبات' })).toBeVisible();
  await expect(page.getByTestId('change-request')).toHaveCount(2);

  await page.getByTestId('approvals-back').click();
  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByTestId('order-approvals')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { name: 'إدارة الطلبات' })).toBeVisible();
});

test('الرابط المباشر /orders?view=approvals والرابط القديم /order-changes: الاتنين بيفتحوا الموافقات', async ({ page }) => {
  await setUp(page);
  await page.goto('/orders?view=approvals');
  await expect(page.getByTestId('order-approvals')).toBeVisible();
  await expect(page.getByTestId('change-request')).toHaveCount(2);

  await page.goto('/order-changes');
  await expect(page).toHaveURL(/\/orders\?view=approvals$/);
  await expect(page.getByTestId('order-approvals')).toBeVisible();
});
