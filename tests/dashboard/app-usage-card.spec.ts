import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «عملاء التطبيق»: one card on the home and on «إدارة العملاء», fed by the database function app_usage_stats().
// Hermetic: no real sign-in; the function's answer is made up here and nothing is written.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const STATS = {
  customers_total: 28, app_customers: 16, android: 15, ios: 1, both: 0, active_7d: 14, active_30d: 16,
  new_30d: 16, notifications: 9, staff_in_app: 3, staff_android: 1, staff_ios: 2, generated_at: '2026-11-30T05:54:10Z',
};

async function setUp(page: Page, answer: { status: number; body: unknown }) {
  const calls = { stats: 0 };
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/rpc/app_usage_stats**', (route) => {
    calls.stats += 1;
    return json(route, answer.body, answer.status);
  });
  return calls;
}

for (const [name, path] of [['الرئيسية', '/'], ['إدارة العملاء', '/customers']] as const) {
  test(`${name}: كارت عملاء التطبيق بيعرض العدد والنسبة والمنصتين والنشطين`, async ({ page }) => {
    await setUp(page, { status: 200, body: STATS });
    await page.goto(path);

    const card = page.getByTestId('app-usage-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.getByTestId('app-usage-total')).toHaveAttribute('data-value', '16');
    await expect(card.getByTestId('app-usage-share')).toContainText('28');
    await expect(card.getByTestId('app-usage-share')).toContainText('57');
    await expect(card.getByTestId('app-usage-android')).toHaveAttribute('data-value', '15');
    await expect(card.getByTestId('app-usage-ios')).toHaveAttribute('data-value', '1');
    await expect(card.getByTestId('app-usage-active7')).toHaveAttribute('data-value', '14');
    await expect(card.getByTestId('app-usage-new30')).toHaveAttribute('data-value', '16');
    // staff are shown apart, by platform, so it is clear they are not in the number
    await expect(card.getByTestId('app-usage-staff')).toHaveAttribute('data-value', '3');
    await expect(card.getByTestId('app-usage-staff-android')).toHaveAttribute('data-value', '1');
    await expect(card.getByTestId('app-usage-staff-ios')).toHaveAttribute('data-value', '2');
    await expect(card.getByTestId('app-usage-staff')).toContainText('مش محسوبين');
    await expect(card.getByTestId('app-usage-note')).toContainText('تقريبي');
  });
}

test('سطر «سجّلوا من التطبيق» مش بيظهر قبل ما التطبيق نفسه يبدأ يبلّغ (علشان ما يبانش صفر مضلّل)', async ({ page }) => {
  await setUp(page, { status: 200, body: STATS });
  await page.goto('/');
  await expect(page.getByTestId('app-usage-total')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('app-usage-registered')).toHaveCount(0);
});

test('لو التطبيق بلّغ عن عملاء بيظهر كام واحد سجّل حسابه من التطبيق', async ({ page }) => {
  await setUp(page, { status: 200, body: { ...STATS, recorded: 4, registered_in_app: 2 } });
  await page.goto('/customers');
  const line = page.getByTestId('app-usage-registered');
  await expect(line).toBeVisible({ timeout: 20_000 });
  await expect(line).toHaveAttribute('data-value', '2');
  await expect(line).toContainText('سجّلوا حساباتهم من التطبيق');
});

test('لو الدالة مش متفعّلة لسه الكارت بيقول تعذّر التحميل من غير ما الصفحة تقع', async ({ page }) => {
  await setUp(page, { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.app_usage_stats' } });
  await page.goto('/');

  await expect(page.getByTestId('app-usage-error')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('app-usage-total')).toHaveCount(0);
  await expect(page.getByTestId('app-usage-android')).toHaveCount(0);
  // the rest of the home is still there
  await expect(page.getByText('إجمالي العملاء')).toBeVisible();
});

test('الكارت بيسأل الدالة مرة واحدة في الصفحة، والتحديث في إدارة العملاء بيسألها تاني', async ({ page }) => {
  const calls = await setUp(page, { status: 200, body: STATS });
  await page.goto('/customers');
  await expect(page.getByTestId('app-usage-total')).toBeVisible({ timeout: 20_000 });
  expect(calls.stats).toBe(1);

  await page.getByTitle('تحديث').click();
  await expect.poll(() => calls.stats).toBe(2);
});
