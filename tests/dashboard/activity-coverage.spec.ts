import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «سجل النشاط» must say how much of the log it shows (it used to read the latest 500 rows and say nothing), offer the rest, name the
// tables that are not logged (the database's audit_health(); silent when all is well), and speak of the tables that joined the log on 2026-12-05 in words.
// Hermetic: no real sign-in; the view and the health function are answered here, every request is recorded.

test.use({ storageState: { cookies: [], origins: [] } });

const TOTAL = 1234;
const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, user_id: 'u-admin', user_email: 'staff@example.test', action: 'UPDATE', table_name: 'products', record_id: `${id}-record-0000`, old_data: null, new_data: null,
  ip_address: null, created_at: '2026-12-05T09:00:00Z', actor_name: 'Staff Member', actor_avatar: null, actor_role: 'admin', ...over,
});
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(`r${i}`, { table_name: i === 0 ? 'shipping_rates' : i === 1 ? 'home_hero_slides' : 'products' }));

const HEALTH_OK = { unlogged: [], logged_tables: 56, exempt_tables: 26, failures_30d: 0, last_failure: null };

async function setUp(page: Page, health: unknown = HEALTH_OK) {
  const asked: string[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/rpc/audit_health', (route) =>
    health === 'missing' ? json(route, { code: 'PGRST202', message: 'Could not find the function' }, 404) : json(route, health));
  await page.route('**/rest/v1/audit_logs_by_kind**', (route) => {
    const url = route.request().url();
    asked.push(url);
    const limit = Number(/[?&]limit=(\d+)/.exec(url)?.[1] ?? 0);
    const n = limit >= 1000 ? 6 : 3;                       // what the server "has" for that window; the full count is TOTAL
    return json(route, rows(n), 200, { 'content-range': `0-${n - 1}/${TOTAL}`, 'access-control-expose-headers': 'content-range' });
  });
  return asked;
}
const limitOf = (url: string) => Number(/[?&]limit=(\d+)/.exec(url)?.[1]);

test('السجل بيقول معروض كام من كام، وزرار «عرض 500 سجل كمان» بيجيب الباقي بدل ما يخفيه', async ({ page }) => {
  const asked = await setUp(page);
  await page.goto('/activity');
  await expect(page.locator('tbody tr.table-row')).toHaveCount(3);
  await expect(page.getByTestId('activity-loaded-text')).toHaveText(`معروض 3 من ${TOTAL} سجل (الأحدث أولًا)`);
  expect(asked.map(limitOf)).toEqual([500]);

  await page.getByTestId('activity-load-more').click();
  await expect(page.locator('tbody tr.table-row')).toHaveCount(6);
  await expect(page.getByTestId('activity-loaded-text')).toHaveText(`معروض 6 من ${TOTAL} سجل (الأحدث أولًا)`);
  expect(asked.map(limitOf).at(-1)).toBe(1000);
});

test('لما تبدّل لتبويب العملاء، الحد بيرجع 500 (مش بيفضل على اللي فتحته)', async ({ page }) => {
  const asked = await setUp(page);
  await page.goto('/activity');
  await page.getByTestId('activity-load-more').click();
  await expect.poll(() => asked.map(limitOf).at(-1)).toBe(1000);
  await page.getByTestId('activity-tab-customer').click();
  await expect.poll(() => asked.map(limitOf).at(-1)).toBe(500);
  expect(asked.at(-1)).toContain('actor_kind=eq.customer');
});

test('لو كل اللي في الصفحة هو كل السجل: مفيش زرار «عرض المزيد»', async ({ page }) => {
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/audit_logs_by_kind**', (route) => json(route, rows(3), 200, { 'content-range': '0-2/3', 'access-control-expose-headers': 'content-range' }));
  await page.goto('/activity');
  await expect(page.getByTestId('activity-loaded-text')).toHaveText('3 سجل');
  await expect(page.getByTestId('activity-load-more')).toHaveCount(0);
});

test('لما كل الجداول متسجّلة: مفيش أي رسالة تغطية في الصفحة (التحذير بس بيظهر لو فيه مشكلة)', async ({ page }) => {
  await setUp(page);
  await page.goto('/activity');
  await expect(page.locator('tbody tr.table-row').first()).toBeVisible();
  await expect(page.getByTestId('audit-health')).toHaveCount(0);
  await expect(page.getByText('السجل بيغطي كل حاجة')).toHaveCount(0);
});

test('شريط التغطية: أحمر ويسمّي الجداول اللي مش متسجّلة بالعربي', async ({ page }) => {
  await setUp(page, { ...HEALTH_OK, unlogged: ['shipping_rates', 'some_new_table'] });
  await page.goto('/activity');
  const strip = page.getByTestId('audit-health');
  await expect(strip).toHaveAttribute('data-level', 'bad');
  await expect(strip).toContainText('2 جداول');
  await expect(strip).toContainText('أسعار الشحن، some_new_table');
});

test('شريط التغطية: كهرماني لو فيه تغيير اتحفظ ومتسجّلش', async ({ page }) => {
  await setUp(page, { ...HEALTH_OK, failures_30d: 2, last_failure: '2026-12-05T01:00:00Z' });
  await page.goto('/activity');
  await expect(page.getByTestId('audit-health')).toHaveAttribute('data-level', 'warn');
  await expect(page.getByTestId('audit-health')).toContainText('2 تغييرات');
});

test('لو الدالة لسه مش على قاعدة البيانات: مفيش شريط، والسجل نفسه بيفتح عادي', async ({ page }) => {
  await setUp(page, 'missing');
  await page.goto('/activity');
  await expect(page.locator('tbody tr.table-row')).toHaveCount(3);
  await expect(page.getByTestId('audit-health')).toHaveCount(0);
});

test('الجداول اللي دخلت السجل النهارده ليها أسماء عربي في الصفحة', async ({ page }) => {
  await setUp(page);
  await page.goto('/activity');
  await expect(page.locator('tbody tr.table-row').first()).toBeVisible();
  await expect(page.getByText('أسعار الشحن').first()).toBeVisible();
  await expect(page.getByText('صور الصفحة الرئيسية').first()).toBeVisible();
});
