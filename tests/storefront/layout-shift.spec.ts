import { test, expect, type Page, type Route } from '../fixtures';

// Search Console reports every mobile URL of the store as "poor" for Cumulative Layout Shift (> 0.25); a book page measured 0.9.
// On a phone the footer is tall and, while the page's content is still on its way, it sits right in the first screen; when the
// content arrives it is pushed far down in one go, and the offers strip arriving late pushes the page down as well. These checks
// keep both fixed: the footer holds its place without being painted until the first requests are done (at most 2.5 s), and the
// strip is drawn at once from what the visitor last saw. Books and categories are the real ones; nothing is written anywhere.

const STRIP_CACHE = 'dar-announcements-v1';
const STRIP = [{ id: 'a1', message: 'عرض اختبار على الكتب', link_url: null }];

const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A rewrite cut short by a reload or the end of the test just lets the request go. */
const tolerant = (handler: (route: Route) => Promise<unknown>) => async (route: Route) => {
  try {
    await handler(route);
  } catch {
    await route.continue().catch(() => undefined);
  }
};

/** The real catalog, answered after `ms`: the content of the page arrives late, as it does on a slow phone. */
const slowCatalog = (page: Page, ms: number) =>
  page.route('**/rest/v1/products_public_catalog*', tolerant(async (route) => {
    await later(ms);
    await route.continue();
  }));

type Shift = { value: number; at: number; moved: string[] };

/** Collects the browser's own layout-shift entries (the ones no tap or key press caused) from the very start of the page. */
const trackShifts = (page: Page) =>
  page.addInitScript(() => {
    const shifts: Shift[] = [];
    (window as unknown as { __shifts: Shift[] }).__shifts = shifts;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; startTime: number; sources?: { node: Element | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[] }[]) {
        if (entry.hadRecentInput) continue;
        const moved = (entry.sources ?? []).slice(0, 4).map((s) => `${s.node ? `${s.node.nodeName}.${String((s.node as HTMLElement).className ?? '').slice(0, 30)}` : 'gone'} y${Math.round(s.previousRect.y)}>${Math.round(s.currentRect.y)}`);
        shifts.push({ value: entry.value, at: Math.round(entry.startTime), moved });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

/** The page's layout-shift score so far, with what moved (shown when it is too high). */
const shiftReport = (page: Page) =>
  page.evaluate(() => {
    const shifts = (window as unknown as { __shifts: Shift[] }).__shifts;
    return { score: shifts.reduce((sum, s) => sum + s.value, 0), shifts };
  });

test.describe('إزاحة الصفحة أثناء التحميل (CLS) على الموبايل', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('الفوتر بيحجز مكانه من غير ما يتعرض لحد ما أول طلبات الصفحة تخلص، وبعدها يظهر', async ({ page }) => {
    await slowCatalog(page, 1500);
    await page.goto('/books');
    const footer = page.locator('.site-footer');
    await expect(page.locator('.app-shell')).toHaveClass(/app-shell--booting/);
    await expect(footer).toHaveCSS('visibility', 'hidden');
    expect((await footer.boundingBox())?.height ?? 0).toBeGreaterThan(100); // it still takes its place
    await expect(footer).toBeVisible({ timeout: 8000 });
    await expect(page.locator('.app-shell')).not.toHaveClass(/app-shell--booting/);
  });

  test('لو طلب علّق، الفوتر يظهر بعد ثانيتين ونص بالكتير', async ({ page }) => {
    await page.route('**/rest/v1/products_public_catalog*', tolerant(async (route) => {
      await later(15_000); // never in time
      await route.continue();
    }));
    await page.goto('/books');
    await expect(page.locator('.site-footer')).toHaveCSS('visibility', 'hidden');
    await expect(page.locator('.site-footer')).toBeVisible({ timeout: 6000 });
  });

  test('الشريط بيترسم فورًا من آخر مرة اتشاف، حتى قبل ما الطلب يرجع، وبيتحدّث بعدها', async ({ page }) => {
    await page.route('**/rest/v1/site_announcements*', (route) => json(route, STRIP));
    await page.goto('/books');
    await expect(page.getByTestId('announcement')).toHaveText('عرض اختبار على الكتب');
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STRIP_CACHE)).toEqual(STRIP);

    // next page: the answer takes two seconds, and the strip must already be there; then it follows the answer
    await page.unroute('**/rest/v1/site_announcements*');
    await page.route('**/rest/v1/site_announcements*', tolerant(async (route) => {
      await later(2000);
      await json(route, [{ id: 'a2', message: 'رسالة جديدة', link_url: null }]);
    }));
    await page.reload();
    await expect(page.getByTestId('announcement')).toHaveText('عرض اختبار على الكتب', { timeout: 1500 });
    await expect(page.getByTestId('announcement')).toHaveText('رسالة جديدة', { timeout: 6000 });
  });

  test('مخزون الشريط التالف أو المقفول مش بيعطّل الصفحة', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, '{not json'), STRIP_CACHE);
    await page.route('**/rest/v1/site_announcements*', (route) => json(route, []));
    await page.goto('/books');
    await expect(page.locator('.site-footer')).toBeVisible({ timeout: 8000 });
    await expect(page.getByTestId('announcement')).toHaveCount(0);
  });

  test('الفوتر مبيعملش ريندر للقالب كله مع كل طلب: عدد التايمرات وقت تحميل الرئيسية يفضل صغير', async ({ page }) => {
    // Subscribing the layout to "is anything loading" re-rendered header, bars and footer on every request start and end (44 times)
    // and re-notified every query on the page: ~7,000 zero-delay timers in the first 3 s instead of ~26, and the hero test froze.
    await page.addInitScript(() => {
      const w = window as unknown as { __zero: number; setTimeout: (...a: unknown[]) => number };
      w.__zero = 0;
      const original = w.setTimeout.bind(window);
      (window as unknown as { setTimeout: unknown }).setTimeout = (fn: unknown, delay?: number, ...rest: unknown[]) => {
        if (!delay) w.__zero += 1;
        return original(fn as never, delay, ...rest);
      };
    });
    await page.goto('/');
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => (window as unknown as { __zero: number }).__zero)).toBeLessThan(1000);
  });

  test('صفحة كتاب والمحتوى بيوصل متأخر: مفيش إزاحة مرئية (أقل من 0.1)', async ({ page }) => {
    await page.route('**/rest/v1/site_announcements*', (route) => json(route, STRIP));
    await page.goto('/books');
    await page.getByRole('button', { name: /^فتح صفحة/ }).first().click();
    await page.waitForURL(/\/book\//);
    await expect(page.locator('.bk3-var, .bk3-bundle__item').first()).toBeVisible({ timeout: 15_000 });

    // the same book page opened again, its data arriving a second and a bit late (a phone on a slow line)
    await trackShifts(page);
    for (const table of ['products_public_catalog', 'product_variants_public', 'product_bundle_items']) {
      await page.route(`**/rest/v1/${table}*`, tolerant(async (route) => {
        await later(1200);
        await route.continue();
      }));
    }
    await page.reload();
    await expect(page.locator('.bk3-var, .bk3-bundle__item').first()).toBeVisible({ timeout: 15_000 }); // the book has arrived
    await expect(page.locator('.site-footer')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(800);
    const { score, shifts } = await shiftReport(page);
    expect(score, JSON.stringify(shifts)).toBeLessThan(0.1);
  });
});
