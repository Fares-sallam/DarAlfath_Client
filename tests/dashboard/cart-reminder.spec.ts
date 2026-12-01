import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «تذكير السلة» in «إدارة الكوبونات والخصم»: the switches (the email, the strip on the website), the wait, the owner's words, the numbers,
// the live preview of the email (the same builder the real email uses, asked here) and a test send to one typed address.
// Turning the email on asks for a confirmation first. Hermetic: the settings are kept in memory, the functions are answered here.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const STATS = { enabled: false, carts: 12, waiting: 4, sent_7d: 7, errors_7d: 1, optouts: 2 };
const row = (over: Record<string, unknown> = {}) => ({
  id: 1, enabled: false, on_site_enabled: true, delay_hours: 24, subject: null, headline: null, intro: null, button_label: null, updated_at: '2026-12-01T00:00:00Z', ...over,
});

type Call = { action: string; texts?: any; to?: string };

async function setUp(page: Page, initial = row(), opts: { missing?: boolean } = {}) {
  const state = { row: initial };
  const writes: Record<string, unknown>[] = [];
  const calls: Call[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/cart_reminder_settings*', async (route) => {
    const req = route.request();
    if (opts.missing) return json(route, { code: 'PGRST205', message: 'Could not find the table public.cart_reminder_settings in the schema cache' }, 404);
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      writes.push(body);
      state.row = { ...state.row, ...body } as ReturnType<typeof row>;
      return route.fulfill({ status: 204, body: '' });
    }
    return json(route, state.row);
  });
  await page.route('**/rest/v1/rpc/cart_reminder_stats', (route) => json(route, STATS));
  await page.route('**/functions/v1/send-cart-reminders', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }, body: '' });
    const body = req.postDataJSON() as Call;
    calls.push(body);
    if (body.action === 'test') return json(route, { sent: true });
    const headline = body.texts?.headline || 'سلتك مستنياك';
    return json(route, { subject: body.texts?.subject || 'سلتك مستنياك في دار الفتح', html: `<html><body><h1>${headline}</h1></body></html>` });
  });
  await page.goto('/coupons?tab=cart');
  return { writes, calls, state };
}

const tab = (page: Page) => page.getByTestId('cart-reminder-tab');
const flip = (page: Page, testId: string) => page.getByTestId(testId).locator('label').click();
const checked = (page: Page, testId: string) => page.getByTestId(testId).getByRole('checkbox');

test('التبويب: بيفتح بالرابط وبالضغط، وفيه الأرقام، والبداية مقفولة (الإيميل) ومفتوحة (الشريط) و٢٤ ساعة', async ({ page }) => {
  await setUp(page);
  await expect(tab(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('coupons-tab-cart')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('reminder-stat-carts')).toHaveText('12');
  await expect(page.getByTestId('reminder-stat-waiting')).toHaveText('4');
  await expect(page.getByTestId('reminder-stat-sent')).toHaveText('7');
  await expect(page.getByTestId('reminder-stat-errors')).toHaveText('1');
  await expect(page.getByTestId('reminder-stat-optouts')).toHaveText('2');
  await expect(checked(page, 'reminder-enabled')).not.toBeChecked();
  await expect(checked(page, 'reminder-on-site')).toBeChecked();
  await expect(page.getByTestId('reminder-delay')).toHaveValue('24');
  // from the other tabs
  await page.getByTestId('coupons-tab-codes').click();
  await expect(tab(page)).toHaveCount(0);
  await page.getByTestId('coupons-tab-cart').click();
  await expect(tab(page)).toBeVisible();
});

test('المعاينة: بتتحمّل من الدالة بكلام الإيميل اللي بتكتبه، قبل ما تحفظ', async ({ page }) => {
  const { calls } = await setUp(page);
  const frame = page.getByTestId('reminder-preview-frame');
  await expect(frame).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('reminder-preview-subject')).toHaveText('سلتك مستنياك في دار الفتح');
  await page.getByTestId('reminder-subject').fill('كتبك مستنياك يا فندم');
  await page.getByTestId('reminder-headline').fill('ما تفوّتش كتبك');
  await expect(page.getByTestId('reminder-preview-subject')).toHaveText('كتبك مستنياك يا فندم');
  await expect(frame).toHaveAttribute('srcdoc', /ما تفوّتش كتبك/);
  const last = [...calls].reverse().find((c) => c.action === 'preview')!;
  expect(last.texts).toMatchObject({ subject: 'كتبك مستنياك يا فندم', headline: 'ما تفوّتش كتبك' });
  // the frame is sandboxed: nothing in an email can run
  await expect(frame).toHaveAttribute('sandbox', '');
});

test('الحفظ من غير تشغيل الإيميل: بيكتب الإعدادات من غير سؤال تأكيد، والكلام الفاضي بيتحفظ «جاهز»', async ({ page }) => {
  const { writes } = await setUp(page);
  await expect(tab(page)).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('reminder-delay').fill('48');
  await page.getByTestId('reminder-intro').fill('  سبت كتب في سلتك  ');
  await flip(page, 'reminder-on-site');
  await page.getByTestId('reminder-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ enabled: false, on_site_enabled: false, delay_hours: 48, subject: null, headline: null, intro: 'سبت كتب في سلتك', button_label: null });
  await expect(page.getByTestId('reminder-confirm-on')).toHaveCount(0);
});

test('تشغيل الإيميل: سؤال تأكيد الأول (فيه عدد السلال المستنية)، ومفيش كتابة قبل «أيوه»، و«لأ» بترجع', async ({ page }) => {
  const { writes } = await setUp(page);
  await expect(tab(page)).toBeVisible({ timeout: 20_000 });
  await flip(page, 'reminder-enabled');
  await expect(checked(page, 'reminder-enabled')).toBeChecked();
  await page.getByTestId('reminder-save').click();
  const confirm = page.getByTestId('reminder-confirm-on');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('4 سلة');
  expect(writes).toHaveLength(0);
  await confirm.getByRole('button', { name: 'لأ، استنى' }).click();
  await expect(confirm).toHaveCount(0);
  expect(writes).toHaveLength(0);

  await page.getByTestId('reminder-save').click();
  await page.getByTestId('reminder-confirm-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ enabled: true });
});

test('إقفال الإيميل المفتوح بيتحفظ فورًا من غير تأكيد', async ({ page }) => {
  const { writes } = await setUp(page, row({ enabled: true }));
  await expect(checked(page, 'reminder-enabled')).toBeChecked({ timeout: 20_000 });
  await flip(page, 'reminder-enabled');
  await page.getByTestId('reminder-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ enabled: false });
  await expect(page.getByTestId('reminder-confirm-on')).toHaveCount(0);
});

test('الرفض: مدة صفر أو أكتر من ١٦٨ أو مش رقم صحيح، ونص أطول من الحد، من غير كتابة', async ({ page }) => {
  const { writes } = await setUp(page);
  await expect(tab(page)).toBeVisible({ timeout: 20_000 });
  for (const bad of ['0', '169', '2.5']) {
    await page.getByTestId('reminder-delay').fill(bad);
    await page.getByTestId('reminder-save').click();
    await expect(page.getByTestId('reminder-problem')).toContainText('المدة');
  }
  await page.getByTestId('reminder-delay').fill('24');
  // the box stops typing at 400 letters, so a longer text is put in the way a paste from a script would (through the real setter, so the form sees it)
  await page.getByTestId('reminder-intro').evaluate((el, v) => {
    el.removeAttribute('maxlength');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, 'ن'.repeat(401));
  await page.getByTestId('reminder-save').click();
  await expect(page.getByTestId('reminder-problem')).toContainText('النص');
  expect(writes).toHaveLength(0);
});

test('إيميل تجريبي: عنوان غلط بيترفض، والصح بيبعت للدالة بالكلام الحالي ولعنوان واحد بس', async ({ page }) => {
  const { calls } = await setUp(page);
  await expect(tab(page)).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('reminder-headline').fill('عنوان للتجربة');
  await page.getByTestId('reminder-test-email').fill('not-an-email');
  await page.getByTestId('reminder-test-send').click();
  await expect(page.getByTestId('reminder-test-problem')).toBeVisible();
  expect(calls.filter((c) => c.action === 'test')).toHaveLength(0);

  await page.getByTestId('reminder-test-email').fill('  me@example.test ');
  await page.getByTestId('reminder-test-send').click();
  await expect.poll(() => calls.filter((c) => c.action === 'test').length).toBe(1);
  const sent = calls.find((c) => c.action === 'test')!;
  expect(sent.to).toBe('me@example.test');
  expect(sent.texts).toMatchObject({ headline: 'عنوان للتجربة' });
  await expect(page.getByTestId('reminder-test-problem')).toHaveCount(0);
});

test('لو الجداول لسه ما اتفعّلتش: رسالة واضحة بدل شاشة فاضية', async ({ page }) => {
  await setUp(page, row(), { missing: true });
  await expect(page.getByTestId('reminder-error')).toContainText('ما اتفعّلتش', { timeout: 20_000 });
  await expect(tab(page)).toHaveCount(0);
});
