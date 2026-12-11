import { test, expect, type Locator, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner, OWNER_EMAIL } from '../support/fakeOwner';

// The dashboard's side menu is grouped: «الرئيسية» alone at the top, then «متجري» (running the shop: orders, shipping, customers, stock,
// books, series and categories, discounts and coupons, payment attempts, ratings) and «إدارة المتجر» (everything else). Hermetic: no real
// sign-in, every Supabase call is answered here. The padlocks, the «مشرف» badges, the counters and the links are checked to be exactly
// what they were: only the grouping is new.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const MY_STORE: [label: string, path: string][] = [
  ['إدارة الطلبات', '/orders'], ['إدارة الشحن', '/shipping'], ['إدارة العملاء', '/customers'], ['إدارة المخزون', '/inventory'],
  ['إدارة الكتب', '/books'], ['السلاسل والتصنيفات', '/catalog'], ['إدارة الكوبونات والخصم', '/coupons'], ['محاولات الدفع', '/payments'],
  ['تقييمات العملاء', '/reviews'],
];
const STORE_ADMIN: [label: string, path: string][] = [
  ['صور الصفحة الرئيسية', '/hero-slides'], ['فيديوهات "من الدار"', '/intro-videos'], ['إدارة الإعلانات والأشرطة', '/ads-strips'],
  ['إدارة الصفحة والروابط', '/links-page'], ['مظهر المتجر', '/appearance'], ['التحكم في التطبيق', '/app-control'], ['الإعدادات', '/settings'],
  ['لوحة التحليلات', '/analytics'], ['إعدادات المشرفين', '/admins'], ['سجل النشاط', '/activity'],
];

const top = (page: Page) => page.getByTestId('nav-top');
const group = (page: Page, id: 'my-store' | 'store-admin') => page.getByTestId(`nav-group-${id}`);
const labels = (where: Locator) => where.locator('a span.flex-1').allInnerTexts().then((t) => t.map((s) => s.trim()));
const hrefs = (where: Locator) => where.locator('a').evaluateAll((els) => els.map((el) => el.getAttribute('href')));
const lock = (page: Page, id: string) => page.getByTestId(`nav-lock-${id}`);

async function signedIn(page: Page, email = OWNER_EMAIL) {
  await signInAsFakeOwner(page, email);
  await page.goto('/');
  await expect(top(page)).toBeVisible();
}

test('القايمة فيها مجموعتين بعنوانين: «متجري» وبعدها «إدارة المتجر»، و«الرئيسية» لوحدها فوقهم', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signedIn(page);

  expect(await labels(top(page))).toEqual(['الرئيسية']);
  await expect(page.getByTestId('nav-group-title')).toHaveText(['متجري', 'إدارة المتجر']);
  // each title names its own group (the accessible name of the group)
  await expect(group(page, 'my-store')).toHaveAttribute('aria-labelledby', 'nav-group-title-my-store');
  await expect(page.getByRole('group', { name: 'متجري' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'إدارة المتجر' })).toBeVisible();
  // the old single heading is gone: no entry is left outside the three blocks
  await expect(page.locator('aside nav > div')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('«متجري» فيها: الطلبات والشحن والعملاء والمخزون والكتب والسلاسل والتصنيفات والخصم والكوبونات ومحاولات الدفع وتقييم العملاء، بالترتيب ده', async ({ page }) => {
  await signedIn(page);
  expect(await labels(group(page, 'my-store'))).toEqual(MY_STORE.map(([l]) => l));
  expect(await hrefs(group(page, 'my-store'))).toEqual(MY_STORE.map(([, p]) => p));
});

test('«إدارة المتجر» فيها الباقي كله، والروابط على عناوينها', async ({ page }) => {
  await signedIn(page);
  expect(await labels(group(page, 'store-admin'))).toEqual(STORE_ADMIN.map(([l]) => l));
  expect(await hrefs(group(page, 'store-admin'))).toEqual(STORE_ADMIN.map(([, p]) => p));
});

test('كل صفحة ظاهرة مرة واحدة بس: ٢٠ رابط، من غير تكرار ولا ناقص', async ({ page }) => {
  await signedIn(page);
  const all = await page.locator('aside nav a').evaluateAll((els) => els.map((el) => el.getAttribute('href')));
  expect(all).toHaveLength(20);
  expect(new Set(all).size).toBe(20);
  expect([...all].sort()).toEqual(['/', ...MY_STORE.map(([, p]) => p), ...STORE_ADMIN.map(([, p]) => p)].sort());
});

test('الترتيب على الشاشة من فوق لتحت: الرئيسية، عنوان متجري وصفحاته، عنوان إدارة المتجر وصفحاته، وبينهم خط فاصل', async ({ page }) => {
  await signedIn(page);
  const y = (loc: Locator) => loc.first().evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const homeY = await y(top(page).locator('a'));
  const mineTitle = await y(page.locator('#nav-group-title-my-store'));
  const mineFirst = await y(group(page, 'my-store').locator('a').first());
  const mineLast = await group(page, 'my-store').locator('a').last().evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const adminTitle = await y(page.locator('#nav-group-title-store-admin'));
  const adminFirst = await y(group(page, 'store-admin').locator('a').first());
  const seq = [homeY, mineTitle, mineFirst, mineLast, adminTitle, adminFirst];
  expect(seq).toEqual([...seq].sort((a, b) => a - b));
  expect(new Set(seq).size).toBe(seq.length);
  // a thin line above each group's title, none above the top entry
  await expect(top(page)).toHaveCSS('border-top-width', '0px');
  await expect(group(page, 'my-store')).toHaveCSS('border-top-width', '1px');
  await expect(group(page, 'store-admin')).toHaveCSS('border-top-width', '1px');
});

test('الضغط على صفحة بيفتحها ويعلّم الصفحة دي بس (حتى لو الصفحة فيها ?order=)', async ({ page }) => {
  await signedIn(page);
  await group(page, 'my-store').getByRole('link', { name: /إدارة الكتب/ }).click();
  await expect(page).toHaveURL(/\/books$/);
  await expect(page.locator('aside nav a.nav-item-active')).toHaveCount(1);
  await expect(group(page, 'my-store').locator('a.nav-item-active')).toContainText('إدارة الكتب');

  await group(page, 'store-admin').getByRole('link', { name: /مظهر المتجر/ }).click();
  await expect(page).toHaveURL(/\/appearance$/);
  await expect(page.locator('aside nav a.nav-item-active')).toHaveCount(1);
  await expect(group(page, 'store-admin').locator('a.nav-item-active')).toContainText('مظهر المتجر');

  await page.goto('/orders?order=ORD-SIDE-1');
  await expect(group(page, 'my-store').locator('a.nav-item-active')).toContainText('إدارة الطلبات');
  await expect(page.locator('aside nav a.nav-item-active')).toHaveCount(1);
});

test('القفل وعلامة «مشرف» زي ما كانوا: «مشرف» على كل صفحة إلا الرئيسية والإعدادات، والمالك كل أقفاله مفتوحة', async ({ page }) => {
  await signedIn(page);
  await expect(page.locator('aside nav .badge-admin')).toHaveCount(18);
  await expect(top(page).locator('.badge-admin')).toHaveCount(0);
  await expect(group(page, 'store-admin').getByRole('link', { name: /الإعدادات/ }).locator('.badge-admin')).toHaveCount(0);
  await expect(page.locator('aside nav [data-testid^="nav-lock-"]')).toHaveCount(20);
  await expect(page.locator('aside nav [data-locked="true"]')).toHaveCount(0);
});

test('مشرف بصلاحية الطلبات بس: قفل الطلبات ومحاولات الدفع مفتوح (جوه متجري)، وباقي المجموعتين مقفول', async ({ page }) => {
  await signInAsFakeOwner(page, 'staff@example.com');
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const wantsObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fallback();
    const answer = (row: unknown) => json(route, wantsObject ? row : [row]);
    if (req.url().includes('/rest/v1/profiles')) return answer({ id: '11111111-1111-4111-8111-111111111111', full_name: 'Staff', role: 'manager', avatar_url: null, is_active: true });
    if (req.url().includes('/rest/v1/admin_settings')) {
      return answer({
        country_id: null, can_manage_products: false, can_manage_orders: true, can_manage_users: false, can_manage_admins: false, can_manage_inventory: false,
        can_manage_coupons: false, can_manage_shipping: false, can_view_analytics: false, can_export: false, can_view_activity_log: false,
        can_manage_settings: false, can_manage_home_media: false, can_manage_appearance: false, can_manage_links_page: false,
      });
    }
    return route.fallback();
  });
  await page.goto('/');
  await expect(top(page)).toBeVisible();

  const open = group(page, 'my-store').locator('[data-locked="false"]');
  await expect(open).toHaveCount(2);
  await expect(group(page, 'my-store').getByTestId('nav-lock-orders')).toHaveAttribute('data-locked', 'false');
  await expect(group(page, 'my-store').getByTestId('nav-lock-payments')).toHaveAttribute('data-locked', 'false');
  await expect(group(page, 'my-store').locator('[data-locked="true"]')).toHaveCount(7);
  await expect(group(page, 'store-admin').locator('[data-locked="false"]')).toHaveCount(0);
  await expect(group(page, 'store-admin').locator('[data-locked="true"]')).toHaveCount(10);
  await expect(lock(page, 'home')).toHaveAttribute('data-locked', 'false');
});

test('عدّادات «إدارة الطلبات» و«تقييمات العملاء» لسه جنب اسمهم جوه «متجري»', async ({ page }) => {
  await signInAsFakeOwner(page);
  // every counting request answers "3": the counters are numbers beside the entries, wherever the entries are
  await page.route('**/rest/v1/**', async (route) => {
    if (route.request().method() !== 'HEAD') return route.fallback();
    return route.fulfill({ status: 200, headers: { 'content-range': '0-0/3', 'access-control-expose-headers': 'content-range' }, body: '' });
  });
  await page.goto('/');
  await expect(top(page)).toBeVisible();
  const ordersBadge = group(page, 'my-store').getByTestId('orders-badge');
  const reviewsBadge = group(page, 'my-store').getByTestId('pending-reviews-badge');
  await expect(ordersBadge).toBeVisible();
  await expect(reviewsBadge).toBeVisible();
  await expect(ordersBadge).toHaveText(/^[1-9]\d*$/);
  await expect(reviewsBadge).toHaveText(/^[1-9]\d*$/);
  await expect(group(page, 'store-admin').getByTestId('orders-badge')).toHaveCount(0);
  await expect(group(page, 'store-admin').getByTestId('pending-reviews-badge')).toHaveCount(0);
  // and each sits in its own entry's row
  await expect(group(page, 'my-store').getByRole('link', { name: /إدارة الطلبات/ }).getByTestId('orders-badge')).toHaveCount(1);
  await expect(group(page, 'my-store').getByRole('link', { name: /تقييمات العملاء/ }).getByTestId('pending-reviews-badge')).toHaveCount(1);
});

test('الموبايل: القايمة مقفولة، زرار القايمة بيفتحها بالمجموعتين، والضغط على صفحة بيفتحها ويقفل القايمة', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signInAsFakeOwner(page);
  await page.goto('/');
  const aside = page.locator('aside');
  await expect(aside).toHaveCount(1);
  const offscreen = () => aside.evaluate((el) => el.getBoundingClientRect().left >= window.innerWidth - 1);
  await expect.poll(offscreen).toBe(true);                               // closed: out of view to the right

  await page.getByTestId('menu-toggle').click();
  await expect.poll(offscreen).toBe(false);
  await expect(page.getByTestId('nav-group-title')).toHaveText(['متجري', 'إدارة المتجر']);
  expect(await labels(group(page, 'my-store'))).toEqual(MY_STORE.map(([l]) => l));

  await group(page, 'my-store').getByRole('link', { name: /إدارة الشحن/ }).click();
  await expect(page).toHaveURL(/\/shipping$/);
  await expect.poll(offscreen).toBe(true);                               // closed again after the choice
});

test('الموبايل: الضغط برّه القايمة بيقفلها من غير ما يفتح صفحة', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signInAsFakeOwner(page);
  await page.goto('/');
  const aside = page.locator('aside');
  const offscreen = () => aside.evaluate((el) => el.getBoundingClientRect().left >= window.innerWidth - 1);
  await page.getByTestId('menu-toggle').click();
  await expect.poll(offscreen).toBe(false);
  await page.mouse.click(20, 400);                                       // the dark area on the left of the 288px drawer
  await expect.poll(offscreen).toBe(true);
  await expect(page).toHaveURL(/\/$/);
});

test('الموبايل: الضغط على الصفحة اللي إنت فيها أصلًا بيقفل القايمة برضه (مفيش تنقّل يقفلها لوحده)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signInAsFakeOwner(page);
  await page.goto('/shipping');
  const aside = page.locator('aside');
  const offscreen = () => aside.evaluate((el) => el.getBoundingClientRect().left >= window.innerWidth - 1);
  await page.getByTestId('menu-toggle').click();
  await expect.poll(offscreen).toBe(false);
  await group(page, 'my-store').getByRole('link', { name: /إدارة الشحن/ }).click();
  await expect(page).toHaveURL(/\/shipping$/);
  await expect.poll(offscreen).toBe(true);
});

test('شاشة قصيرة: القايمة بتتمرّر من جوه، وزرار تسجيل الخروج فضل ظاهر، وآخر صفحة توصلها', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await signedIn(page);
  const nav = page.locator('aside nav');
  const scrolls = await nav.evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(scrolls).toBe(true);
  await expect(page.getByRole('button', { name: /تسجيل خروج/ })).toBeInViewport();
  await group(page, 'store-admin').getByRole('link', { name: /سجل النشاط/ }).scrollIntoViewIfNeeded();
  await expect(group(page, 'store-admin').getByRole('link', { name: /سجل النشاط/ })).toBeInViewport();
});
