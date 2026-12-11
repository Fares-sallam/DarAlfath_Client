import { test, expect, type Page } from '../fixtures';

// The store's first download holds only what a visitor lands on (home, the book list, a book). The other pages are fetched when
// first visited (the cart and checkout in the background once the page has settled). These tests keep that true, keep every
// split page working, and keep a stale tab (whose old files a release has removed) from ending on a blank page or in a reload loop.
// Real data is read; nothing is written.

/** The module requests for the pages that must stay out of a landing visit's first download. */
const PAGE_FILES = ['AccountPage', 'OrdersPage', 'OrderEditPage', 'DownloadsPage', 'PoliciesPage', 'ContactPage', 'PaymentResultPage', 'OffersPage', 'CategoriesPage', 'DepartmentsPage', 'MenuGroupPage', 'CartReminderUnsubscribePage'];
const PREFETCHED = ['CartPage', 'CheckoutPage', 'WishlistPage'];

function trackPageModules(page: Page) {
  const seen: string[] = [];
  page.on('request', (request) => {
    const match = request.url().match(/\/(?:src\/pages\/|assets\/)([A-Za-z]+Page)(?:[-.][^/?]*)?(?:\.tsx|\.js)/);
    if (match) seen.push(match[1]);
  });
  return seen;
}

test.describe('الصفحات الثانوية مش في التحميل الأول', () => {
  for (const [label, url] of [['الرئيسية', '/'], ['قايمة الكتب', '/books']] as const) {
    test(`${label}: مفيهاش أكواد الحساب والطلبات والسياسات والتواصل... حتى بعد ما الصفحة تهدا`, async ({ page }) => {
      const seen = trackPageModules(page);
      await page.goto(url);
      await expect(page.locator('.book-card').first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(6000); // past the idle moment when the purchase pages are fetched
      for (const name of PAGE_FILES) expect(seen, `${name} must not be downloaded by a visit to ${url}`).not.toContain(name);
    });
  }

  test('الرئيسية: السلة والدفع والمفضلة بتتحمّل في الخلفية بعد ما الصفحة تهدا، مش قبلها', async ({ page }) => {
    const seen = trackPageModules(page);
    await page.goto('/');
    await expect(page.locator('.book-card').first()).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => PREFETCHED.every((name) => seen.includes(name)), { timeout: 15_000 }).toBe(true);
  });

  test('اتصال موفّر للبيانات: مفيش تحميل مسبق في الخلفية', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g' } }));
    const seen = trackPageModules(page);
    await page.goto('/');
    await expect(page.locator('.book-card').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(6000);
    for (const name of PREFETCHED) expect(seen).not.toContain(name);
  });
});

test.describe('كل صفحة مؤجلة بتفتح وبتشتغل', () => {
  const ROUTES: [string, string][] = [
    ['/cart', 'سلة'], ['/wishlist', 'مفضلة'], ['/policies', 'سياس'], ['/contact', 'تواصل'], ['/offers', ''], ['/categories', ''],
    ['/departments', ''], ['/payment/result', ''], ['/unsubscribe-cart', ''], ['/account', ''], ['/account/orders', ''], ['/account/downloads', ''],
    ['/checkout', ''], ['/group/does-not-exist', ''],
  ];
  for (const [route, text] of ROUTES) {
    test(`${route}: بتفتح بعد التحميل المباشر، من غير خطأ، والفوتر ظاهر`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(route);
      await expect(page.locator('.site-footer')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.page-fallback')).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator('main, .app-shell').first()).toBeVisible();
      if (text) await expect(page.locator('body')).toContainText(text);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  }

  test('من الرئيسية للسلة بالضغط على لينك: الصفحة بتظهر من غير تحميل كامل جديد', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.book-card').first()).toBeVisible({ timeout: 20_000 });
    let loads = 0;
    page.on('load', () => { loads += 1; });
    await page.locator('a[href$="/cart"]').first().evaluate((link: HTMLElement) => link.click());
    await expect(page).toHaveURL(/cart$/);
    await expect(page.locator('body')).toContainText('سلة');
    await expect(page.locator('.page-fallback')).toHaveCount(0);
    expect(loads).toBe(0);
  });
});

test.describe('تاب قديم بعد إصدار جديد: ملفات الصفحة اتمسحت', () => {
  const POLICY_MODULE = /\/src\/pages\/PoliciesPage\.tsx/;

  test('أول فشل: الصفحة بتتحمّل مرة واحدة من جديد وتفتح عادي', async ({ page }) => {
    let failed = false;
    await page.route(POLICY_MODULE, async (route) => {
      if (!failed) { failed = true; return route.abort(); }
      return route.continue();
    });
    await page.goto('/policies');
    await expect(page.locator('body')).toContainText('سياس', { timeout: 20_000 });
    expect(failed).toBe(true);
  });

  test('فشل متكرر: مفيش لفّة تحميل لا نهائية (إعادة تحميل واحدة بس)', async ({ page }) => {
    let attempts = 0;
    await page.route(POLICY_MODULE, (route) => { attempts += 1; return route.abort(); });
    let loads = 0;
    page.on('load', () => { loads += 1; });
    await page.goto('/policies');
    await page.waitForTimeout(8000);
    expect(loads).toBeLessThanOrEqual(2); // the visit and ONE reload
    expect(attempts).toBe(2);
    // and the visitor is told, with a way to retry, instead of being left on a blank page
    await expect(page.locator('.page-load-error')).toBeVisible();
    await expect(page.locator('.page-load-error button')).toBeVisible();
    await expect(page.locator('.site-header')).toBeVisible();
  });
});

test('بدون إنترنت: صفحة ما اتحمّلتش بتظهر رسالة وزر إعادة المحاولة، ومفيش إعادة تحميل', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('.book-card').first()).toBeVisible({ timeout: 20_000 });
  let loads = 0;
  page.on('load', () => { loads += 1; });
  await page.route(/\/src\/pages\/ContactPage\.tsx/, (route) => route.abort());
  await context.setOffline(true);
  await page.evaluate(() => { window.history.pushState({}, '', '/contact'); window.dispatchEvent(new PopStateEvent('popstate')); }).catch(() => undefined);
  await expect(page.locator('.page-load-error')).toBeVisible({ timeout: 10_000 });
  expect(loads).toBe(0);
  await context.setOffline(false);
});

test.describe('تحميل الصفحة المؤجلة مبيحرّكش الصفحة', () => {
  test('تحميل مباشر لصفحة والكود بيتأخر ثانية ونص: الإزاحة أقل من 0.1', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((list) => { for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.route(/\/src\/pages\/PoliciesPage\.tsx/, async (route) => { await new Promise((resolve) => setTimeout(resolve, 1500)); await route.continue(); });
    await page.goto('/policies');
    await expect(page.locator('body')).toContainText('سياس', { timeout: 20_000 });
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.1);
  });

  test('الفوتر مش بيظهر فوق مكان الصفحة وهي لسه بتتحمّل: المساحة المحجوزة 70% من الشاشة', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route(/\/src\/pages\/PoliciesPage\.tsx/, async (route) => { await new Promise((resolve) => setTimeout(resolve, 2500)); await route.continue(); });
    await page.goto('/policies');
    const fallback = page.locator('.page-fallback');
    await expect(fallback).toBeVisible();
    const box = (await fallback.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(844 * 0.7 - 1);
  });
});
