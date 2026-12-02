import { test, expect, type Locator, type Page, type Route } from '../fixtures';
import { storefrontStorageKey } from '../support/session';

// «تعديل الطلب»: under each of the customer's orders, what the server says he may do. Edit it himself (جديد), ask first (قيد المراجعة / تم التأكيد),
// locked once shipping starts, a paid-online order says to contact us, and «للإلغاء تواصل معنا» (with the person-with-a-headset symbol) opens WhatsApp until shipping starts.
// Hermetic: the account, the orders and the server's functions are answered here, nothing is written.

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const USER = {
  id: '33333333-3333-4333-8333-333333333333', aud: 'authenticated', role: 'authenticated', email: 'order-change@example.test',
  app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
};

async function signedIn(page: Page) {
  const key = storefrontStorageKey(process.env.VITE_SUPABASE_URL!);
  const session = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [key, session]);
  await page.route('**/auth/v1/user*', (route) => json(route, USER));
}

const ADDRESS = { name: 'عميل تجريبي', phone: '01000000001', governorate: 'الدقهلية', city: 'ميت غمر', street: 'شارع التجربة', notes: '', country: 'مصر' };
const order = (id: string, status: string) => ({
  id, user_id: USER.id, country_id: null, status, total_price: 350, shipping_cost: 130, discount_amount: 0, payment_status: 'معلق',
  tracking_number: null, shipping_address: ADDRESS, notes: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z',
  countries: { name: 'مصر', currency_symbol: 'ج.م' }, payment_methods: { method_name: 'الدفع عند الاستلام (كاش)', provider: 'Cash on Delivery' },
  shipping_companies: null,
  order_items: [{ id: `${id}-i`, product_id: 'p1', variant_id: 'v1', quantity: 1, price_per_item: 220, discount_per_item: 0, is_digital: false, products: { id: 'p1', title: 'كتاب التجربة', author: 'مؤلف', cover_url: null, type: 'ورقي' }, product_variants: { id: 'v1', variant_name: 'ورقي' } }],
});

const caps = (over: Record<string, unknown>) => ({
  stage: 'open', online_locked: false, cancel_by_contact: true, can_edit_now: false, can_request: false, requests_left: 3, request: null, ...over,
});
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const request = (status: string, over: Record<string, unknown> = {}) => ({
  id: `req-${status}`, status, message: 'عايز أغير العنوان', decision_note: null, requested_at: '2026-12-01T11:00:00Z', decided_at: null, expires_at: null, ...over,
});

const ORDERS = [
  order('ORD-NEW', 'جديد'),
  order('ORD-ASK', 'تم التأكيد'),
  order('ORD-WAIT', 'تم التأكيد'),
  order('ORD-OK', 'قيد المراجعة'),
  order('ORD-NO', 'تم التأكيد'),
  order('ORD-SHIP', 'جاري الشحن'),
  order('ORD-PAID', 'جديد'),
  order('ORD-DONE', 'تم التوصيل'),
];
const CAPS: Record<string, unknown> = {
  'ORD-NEW': caps({ stage: 'open', can_edit_now: true }),
  'ORD-ASK': caps({ stage: 'approval', can_request: true }),
  'ORD-WAIT': caps({ stage: 'approval', requests_left: 2, request: request('pending') }),
  'ORD-OK': caps({ stage: 'approval', can_edit_now: true, requests_left: 2, request: request('approved', { expires_at: inHours(20) }) }),
  'ORD-NO': caps({ stage: 'approval', can_request: true, requests_left: 2, request: request('rejected', { decision_note: 'الطلب اتجهّز بالفعل' }) }),
  'ORD-SHIP': caps({ stage: 'locked', cancel_by_contact: false }),
  'ORD-PAID': caps({ stage: 'open', online_locked: true }),
  'ORD-DONE': caps({ stage: 'closed', cancel_by_contact: false }),
};

type Call = { name: string; body: any };

async function setUp(page: Page, opts: { whatsapp?: string | null; phone?: string | null; edit?: (body: any) => { status: number; body: unknown } } = {}) {
  const calls: Call[] = [];
  await signedIn(page);
  await page.route('**/rest/v1/**', (route) => (route.request().method() === 'GET' || route.request().method() === 'HEAD' ? json(route, []) : route.fallback()));
  await page.route('**/rest/v1/orders*', (route) => json(route, route.request().url().includes('user_id=eq.') ? ORDERS : []));
  await page.route('**/rest/v1/store_settings*', (route) => json(route, { store_name: 'دار الفتح', whatsapp_url: opts.whatsapp === undefined ? 'https://wa.me/201010848033' : opts.whatsapp, store_phone: opts.phone ?? null }));
  await page.route('**/rest/v1/rpc/customer_order_actions', (route) => json(route, CAPS));
  await page.route('**/rest/v1/rpc/customer_order_shipping_quote', (route) => {
    calls.push({ name: 'quote', body: route.request().postDataJSON() });
    return json(route, { shipping_cost: 95, total_price: 315 });
  });
  await page.route('**/rest/v1/rpc/customer_edit_order', (route) => {
    const body = route.request().postDataJSON();
    calls.push({ name: 'edit', body });
    const answer = opts.edit?.(body) ?? { status: 200, body: { changed: true, shipping_cost: 95, total_price: 315 } };
    return json(route, answer.body, answer.status);
  });
  await page.route('**/rest/v1/rpc/request_order_change', (route) => {
    calls.push({ name: 'request', body: route.request().postDataJSON() });
    return json(route, 'new-request-id');
  });
  await page.route('**/rest/v1/rpc/withdraw_order_change', (route) => {
    calls.push({ name: 'withdraw', body: route.request().postDataJSON() });
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  return { calls };
}

const card = (page: Page, id: string): Locator => page.locator('article.order-card', { hasText: id });
const open = async (page: Page) => {
  await page.goto('/account/orders');
  await expect(card(page, 'ORD-NEW')).toBeVisible({ timeout: 20_000 });
  await expect(card(page, 'ORD-NEW').getByTestId('order-change')).toBeVisible({ timeout: 20_000 });
};

test('المنطق: القراءة الآمنة، الأخطاء بالعربي، التحقق من البيانات، والتعديل بتاع الحقول اللي اتغيّرت بس', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const o = await import('/src/lib/orderChange.ts');
    const now = Date.parse('2026-12-02T12:00:00Z');
    const before = o.deliveryFromAddress({ name: 'أحمد', phone: '01000000001', governorate: 'القاهرة', city: 'مدينة نصر', street: 'شارع ١', notes: 'x' }, null);
    return {
      oddCaps: o.readCaps({ stage: 'weird', can_edit_now: 'yes', request: { status: 'nope', id: 'a' } }),
      goodCaps: o.readCaps({ stage: 'approval', cancel_by_contact: true, can_request: true, requests_left: 2, request: { id: 'r1', status: 'rejected', message: 'm', decision_note: 'سبب' } }),
      codes: [o.changeErrorCode('ONLINE_LOCKED'), o.changeErrorCode(new Error('xx NEEDS_APPROVAL yy')), o.changeErrorCode('boom'), o.changeErrorText('boom'), o.changeErrorText('SHIPPING_STARTED')],
      phones: [o.normalizePhone(' ٠١٠٠-١٢٣ ٤٥٦٧٨ '), o.normalizePhone('۰۱۰۰۱۲۳۴۵۶۷۸')],
      okForm: o.validateDelivery(before),
      badForm: o.validateDelivery({ name: 'ا', phone: '12', governorate: '', city: '', street: 'ab', notes: 'ن'.repeat(501) }),
      patchNone: o.deliveryPatch(before, { ...before }),
      patch: o.deliveryPatch(before, { ...before, name: '  أحمد علي ', phone: '٠١٠٠١٢٣٤٥٦٧٨', notes: 'x' }),
      left: [o.remainingText('2026-12-02T12:00:00Z', now), o.remainingText('2026-12-02T12:01:00Z', now), o.remainingText('2026-12-02T12:30:00Z', now), o.remainingText('2026-12-02T13:00:00Z', now), o.remainingText('2026-12-02T14:10:00Z', now), o.remainingText('2026-12-03T10:00:00Z', now), o.remainingText('2026-12-03T11:30:00Z', now), o.remainingText(null, now)],
      notices: ['pending', 'approved', 'rejected', 'used', 'cancelled'].map((status) => o.requestNotice({ id: 'r', status, message: 'm', decision_note: null, requested_at: '', decided_at: null, expires_at: '2026-12-02T14:00:00Z' } as any, now)?.title ?? null),
      expired: o.requestNotice({ id: 'r', status: 'approved', message: 'm', decision_note: null, requested_at: '', decided_at: null, expires_at: '2026-12-02T11:00:00Z' } as any, now)?.title,
      label: o.CANCEL_CONTACT_LABEL,
      wa: [
        o.whatsappLink('https://wa.me/201010848033', null, 'مرحبا ORD-1'),
        o.whatsappLink('https://wa.me/201010848033?text=old', null, 'جديد'),
        o.whatsappLink('https://api.whatsapp.com/send?phone=201010848033', null, 'x y'),
        o.whatsappLink(null, '01010848033', 'ORD-2'),
        o.whatsappLink('javascript:alert(1)', null, 'x'),
        o.whatsappLink('http://evil.example/wa', '', 'x'),
        o.whatsappLink(null, null, 'x'),
      ],
    };
  });
  expect(r.oddCaps).toMatchObject({ stage: 'closed', can_edit_now: false, request: null, cancel_by_contact: false });
  expect(r.goodCaps).toMatchObject({ stage: 'approval', can_request: true, requests_left: 2, cancel_by_contact: true });
  expect(r.goodCaps.request).toMatchObject({ id: 'r1', status: 'rejected', decision_note: 'سبب' });
  expect(r.codes).toEqual(['ONLINE_LOCKED', 'NEEDS_APPROVAL', null, 'حصلت مشكلة. جرّب تاني بعد شوية.', 'الطلب خرج للشحن ومينفعش يتعدّل.']);
  expect(r.phones).toEqual(['010012345678', '010012345678']);
  expect(r.okForm).toEqual({});
  expect(Object.keys(r.badForm).sort()).toEqual(['city', 'governorate', 'name', 'notes', 'phone', 'street']);
  expect(r.patchNone).toEqual({});
  expect(r.patch).toEqual({ name: 'أحمد علي', phone: '010012345678' });
  expect(r.left).toEqual([null, 'دقيقة', '30 دقيقة', 'ساعة', 'ساعتين', '22 ساعة', '23 ساعة', null]);
  expect(r.notices).toEqual(['طلب التعديل قيد المراجعة', 'تمت الموافقة على التعديل', 'تعذّرت الموافقة على التعديل', 'تم تعديل طلبك', null]);
  expect(r.expired).toBe('انتهت مهلة التعديل');
  expect(r.label).toBe('للإلغاء تواصل معنا');
  expect(decodeURIComponent(r.wa[0]!)).toBe('https://wa.me/201010848033?text=مرحبا ORD-1');
  expect(decodeURIComponent(r.wa[1]!)).toBe('https://wa.me/201010848033?text=جديد');
  expect(decodeURIComponent(r.wa[2]!)).toBe('https://api.whatsapp.com/send?phone=201010848033&text=x y');
  expect(decodeURIComponent(r.wa[3]!)).toBe('https://wa.me/201010848033?text=ORD-2');
  expect(r.wa.slice(4)).toEqual([null, null, null]);
});

test('الأزرار حسب حالة الطلب: كل واحد بيشوف اللي السيرفر سمح له بيه', async ({ page }) => {
  await setUp(page);
  await open(page);
  const panel = (id: string) => card(page, id).getByTestId('order-change');

  // جديد: edit by himself
  await expect(panel('ORD-NEW').getByTestId('order-edit-btn')).toBeVisible();
  await expect(panel('ORD-NEW').getByTestId('order-request-btn')).toHaveCount(0);
  // confirmed: asks first
  await expect(panel('ORD-ASK').getByTestId('order-request-btn')).toBeVisible();
  await expect(panel('ORD-ASK').getByTestId('order-edit-btn')).toHaveCount(0);
  // waiting for an answer: a notice and «سحب»
  await expect(panel('ORD-WAIT').getByTestId('order-change-notice')).toContainText('قيد المراجعة');
  await expect(panel('ORD-WAIT').getByTestId('order-withdraw-btn')).toBeVisible();
  await expect(panel('ORD-WAIT').getByTestId('order-request-btn')).toHaveCount(0);
  // approved: he edits, with the time left
  await expect(panel('ORD-OK').getByTestId('order-change-notice')).toContainText('تمت الموافقة');
  await expect(panel('ORD-OK').getByTestId('order-change-notice')).toContainText('ساعة');
  await expect(panel('ORD-OK').getByTestId('order-edit-btn')).toBeVisible();
  // refused: the reason, and he may ask again or contact us
  await expect(panel('ORD-NO').getByTestId('order-change-notice')).toContainText('الطلب اتجهّز بالفعل');
  await expect(panel('ORD-NO').getByTestId('order-request-btn')).toBeVisible();
  // shipping: edit locked, no «للإلغاء تواصل معنا»
  await expect(panel('ORD-SHIP').getByTestId('order-edit-locked')).toBeDisabled();
  await expect(panel('ORD-SHIP').getByTestId('order-cancel-contact')).toHaveCount(0);
  await expect(panel('ORD-SHIP').getByTestId('order-locked-note')).toBeVisible();
  // paid online: no edit button, says to contact us, but the contact button is there
  await expect(panel('ORD-PAID').getByTestId('order-edit-btn')).toHaveCount(0);
  await expect(panel('ORD-PAID').getByTestId('order-request-btn')).toHaveCount(0);
  await expect(panel('ORD-PAID').getByTestId('order-online-note')).toBeVisible();
  await expect(panel('ORD-PAID').getByTestId('order-cancel-contact')).toBeVisible();
  // delivered: nothing at all
  await expect(panel('ORD-DONE')).toHaveCount(0);
});

test('«للإلغاء تواصل معنا» (برمز الشخص اللابس سماعة) بيفتح واتساب برسالة فيها رقم الطلب، ومفيش زرار إلغاء بيلغي', async ({ page }) => {
  await setUp(page);
  await open(page);
  for (const id of ['ORD-NEW', 'ORD-ASK', 'ORD-WAIT', 'ORD-OK', 'ORD-NO', 'ORD-PAID']) {
    const link = card(page, id).getByTestId('order-cancel-contact');
    await expect(link).toHaveText('للإلغاء تواصل معنا');
    await expect(link.getByTestId('support-icon')).toBeVisible();
    const href = (await link.getAttribute('href'))!;
    expect(href.startsWith('https://wa.me/201010848033?text=')).toBe(true);
    expect(decodeURIComponent(href)).toContain(`الطلب رقم ${id}`);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  }
  // nothing on the page cancels an order by itself
  await expect(page.getByRole('button', { name: /إلغاء الطلب|إلغاء طلبي/ })).toHaveCount(0);
});

test('من غير واتساب في الإعدادات: الرقم بيتحوّل لرابط واتساب، ومن غير الاتنين الزرار بيودّي لصفحة التواصل', async ({ page }) => {
  await setUp(page, { whatsapp: null, phone: '01010848033' });
  await open(page);
  const href = (await card(page, 'ORD-NEW').getByTestId('order-cancel-contact').getAttribute('href'))!;
  expect(href.startsWith('https://wa.me/201010848033?text=')).toBe(true);

  const none = await page.context().newPage();
  await setUp(none, { whatsapp: null, phone: null });
  await open(none);
  const fallback = card(none, 'ORD-NEW').getByTestId('order-cancel-contact');
  await expect(fallback).toHaveAttribute('href', /\/contact$/);
});

test('تعديل الطلب الجديد: الحقول بتتعبّى، الشحن بيتعرض لما تغيّر المحافظة، والبيانات الغلط بتتمنع قبل ما تتبعت', async ({ page }) => {
  const { calls } = await setUp(page);
  await open(page);
  await card(page, 'ORD-NEW').getByTestId('order-edit-btn').click();
  const dialog = page.getByTestId('order-edit-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('oc-name')).toHaveValue('عميل تجريبي');
  await expect(dialog.getByTestId('oc-phone')).toHaveValue('01000000001');
  await expect(dialog.getByTestId('oc-governorate')).toHaveValue('الدقهلية');
  await expect(dialog.getByTestId('oc-city')).toHaveValue('ميت غمر');
  await expect(dialog.getByTestId('oc-street')).toHaveValue('شارع التجربة');

  // nothing changed: nothing is sent
  await dialog.getByTestId('oc-save').click();
  await expect(dialog).toHaveCount(0);
  expect(calls.filter((c) => c.name === 'edit')).toEqual([]);

  await card(page, 'ORD-NEW').getByTestId('order-edit-btn').click();
  // a wrong phone is stopped before anything is sent
  await dialog.getByTestId('oc-phone').fill('12');
  await dialog.getByTestId('oc-save').click();
  await expect(dialog.getByText('رقم الموبايل مش صحيح.')).toBeVisible();
  expect(calls.filter((c) => c.name === 'edit')).toEqual([]);

  // a new governorate shows what the shipping would be, and clears the city until one is picked
  await dialog.getByTestId('oc-phone').fill('٠١٢٣٤٥٦٧٨٩٠٠');
  await dialog.getByTestId('oc-governorate').selectOption('القاهرة');
  // the site writes numbers the Arabic way (٩٥)
  await expect(dialog.getByTestId('oc-quote')).toContainText(/٩٥|95/);
  await expect(dialog.getByTestId('oc-quote')).toContainText(/٣١٥|315/);
  expect(calls.find((c) => c.name === 'quote')?.body).toEqual({ p_order_id: 'ORD-NEW', p_governorate: 'القاهرة' });
  await dialog.getByTestId('oc-save').click();
  await expect(dialog.getByText('اختار المدينة.')).toBeVisible();
  await dialog.getByTestId('oc-city').selectOption({ index: 1 });
  await dialog.getByTestId('oc-street').fill('شارع جديد 12');
  await dialog.getByTestId('oc-save').click();
  await expect(dialog).toHaveCount(0);
  const edit = calls.find((c) => c.name === 'edit')!;
  expect(edit.body.p_order_id).toBe('ORD-NEW');
  // only what changed goes, the phone as plain digits
  expect(Object.keys(edit.body.p_patch).sort()).toEqual(['city', 'governorate', 'phone', 'street']);
  expect(edit.body.p_patch).toMatchObject({ phone: '012345678900', governorate: 'القاهرة', street: 'شارع جديد 12' });
  await expect(page.locator('.site-toast')).toContainText('تم تعديل الطلب');
});

test('لو السيرفر رفض: الجملة بالعربي في النافذة، والنافذة تتقفل بـ Esc', async ({ page }) => {
  await setUp(page, { edit: () => ({ status: 400, body: { message: 'NEEDS_APPROVAL', code: 'P0001' } }) });
  await open(page);
  await card(page, 'ORD-OK').getByTestId('order-edit-btn').click();
  const dialog = page.getByTestId('order-edit-dialog');
  await dialog.getByTestId('oc-name').fill('اسم جديد تمامًا');
  await dialog.getByTestId('oc-save').click();
  await expect(dialog.getByTestId('oc-problem')).toHaveText('التعديل محتاج موافقتنا الأول. ابعت طلب تعديل.');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('طلب تعديل لطلب اتأكد: لازم تكتب إيه اللي هيتغيّر، وبيتبعت للسيرفر، ويتسحب', async ({ page }) => {
  const { calls } = await setUp(page);
  await open(page);
  await card(page, 'ORD-ASK').getByTestId('order-request-btn').click();
  const dialog = page.getByTestId('order-request-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('oc-send').click();
  await expect(dialog.getByTestId('oc-problem')).toHaveText('اكتب إيه اللي عايز تغيّره (٣ أحرف على الأقل).');
  expect(calls.filter((c) => c.name === 'request')).toEqual([]);
  await dialog.getByTestId('oc-message').fill('عايز أغير العنوان لأني هسافر');
  await dialog.getByTestId('oc-send').click();
  await expect(dialog).toHaveCount(0);
  expect(calls.find((c) => c.name === 'request')?.body).toEqual({ p_order_id: 'ORD-ASK', p_message: 'عايز أغير العنوان لأني هسافر' });
  await expect(page.locator('.site-toast')).toContainText('اتبعت طلب التعديل');

  await card(page, 'ORD-WAIT').getByTestId('order-withdraw-btn').click();
  await expect.poll(() => calls.find((c) => c.name === 'withdraw')?.body).toEqual({ p_request_id: 'req-pending' });
});

test('زائر من غير حساب: مفيش أزرار تعديل ولا إلغاء (صفحة الطلبات بتطلب تسجيل الدخول)', async ({ page }) => {
  await page.route('**/rest/v1/**', (route) => json(route, []));
  await page.goto('/account/orders');
  await expect(page.getByText('سجّل الدخول لمتابعة الطلبات')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('order-change')).toHaveCount(0);
});
