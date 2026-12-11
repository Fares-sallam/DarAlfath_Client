import { test, expect, type Page, type Route } from '../fixtures';
import { heroImageSources } from '../../src/lib/heroImage';

// The store's home page must not jump while it loads, whatever order its requests come back in, and the banner must never be the
// thing that breaks it: its box is reserved before data and picture arrive, an odd picture shape cannot overflow or crop it, a
// failing size-optimised URL falls back to the original, and one slow or failing request cannot hold the whole page back.
// The banner slides, their pictures and some endpoints are answered here; books and categories are the real ones (read only).

const HOST = 'https://stub.supabase.co';
const slide = (n = 0, over: Record<string, unknown> = {}) => ({
  id: `s${n}`, title: `بانر ${n}`, link_url: null, sort_order: n,
  image_url: `${HOST}/storage/v1/object/public/hero-images/desktop-${n}.png`,
  image_url_mobile: `${HOST}/storage/v1/object/public/hero-images/mobile-${n}.jpg`,
  image_url_dark: null, image_url_mobile_dark: null, ...over,
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const tolerant = (handler: (route: Route) => Promise<unknown>) => async (route: Route) => {
  try { await handler(route); } catch { await route.continue().catch(() => undefined); }
};
const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#486"/></svg>`;

const mockSlides = (page: Page, slides: unknown[], delay = 0) =>
  page.route('**/rest/v1/home_hero_slides*', tolerant(async (route) => {
    if (delay) await later(delay);
    await json(route, slides);
  }));

/** The banner pictures (original or size-optimised), shaped like the real exports: wide for the desktop file, square for the phone. */
function serveHero(page: Page, opts: { delay?: number; failTransforms?: boolean; shape?: [number, number] } = {}) {
  const urls: string[] = [];
  void page.route(/\/storage\/v1\/(object\/public|render\/image(\/public)?)\/hero-images\//, tolerant(async (route) => {
    const url = route.request().url();
    urls.push(url);
    if (opts.failTransforms && url.includes('/render/image/')) return route.fulfill({ status: 500, body: 'nope' });
    if (opts.delay) await later(opts.delay);
    const [w, h] = opts.shape ?? (url.includes('mobile') ? [1200, 1200] : [1920, 823]);
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: svg(w, h) });
  }));
  return urls;
}

const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};

type Shift = { value: number; at: number; moved: string[] };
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
const shiftReport = (page: Page) =>
  page.evaluate(() => {
    const shifts = (window as unknown as { __shifts: Shift[] }).__shifts;
    return { score: shifts.reduce((sum, s) => sum + s.value, 0), shifts };
  });

const heroBox = (page: Page) => page.locator('.home-hero-panel__viewport');
const imageLoaded = (page: Page) =>
  expect.poll(() => page.locator('.home-hero-panel__img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0).catch(() => false), { timeout: 12_000 }).toBe(true);

test.describe('البانر: بيحجز مكانه وشكله ما بيتغيرش', () => {
  for (const [width, ratio] of [[360, 1], [390, 1], [430, 1], [640, 1], [641, 7 / 3], [768, 7 / 3], [1366, 7 / 3], [1920, 7 / 3]] as const) {
    test(`مساحة البانر محجوزة قبل ما بياناته وصورته توصل ومبتتحركش لما توصل (${width}px، ${ratio === 1 ? 'مربع' : '7:3'})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await trackShifts(page);
      await mockSlides(page, [slide()], 1200);
      serveHero(page, { delay: 1200 });
      await page.goto('/');
      await expect(heroBox(page)).toBeVisible();
      const before = (await heroBox(page).boundingBox())!;
      expect(before.width / before.height).toBeCloseTo(ratio, 1);
      await imageLoaded(page);
      await page.waitForTimeout(600);
      const after = (await heroBox(page).boundingBox())!;
      expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1);
      // (the banner slides in with a transform, which moves its box without being a layout shift; the browser's own record is the judge)
      const { shifts } = await shiftReport(page);
      expect(JSON.stringify(shifts)).not.toContain('home-hero-panel');
    });
  }

  for (const [w, h] of [[100, 300], [3000, 100], [1, 1], [4000, 4000]] as const) {
    for (const width of [390, 1366]) {
      test(`صورة بنسبة غريبة ${w}×${h} متتقصش ومبتكبّرش البانر ولا بتعمل تمرير أفقي (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await mockSlides(page, [slide()]);
        serveHero(page, { shape: [w, h] });
        await page.goto('/');
        await imageLoaded(page);
        const box = (await heroBox(page).boundingBox())!;
        // layout sizes (offset*), not painted ones: the picture "breathes" with a scale transform, clipped by the box
        const fit = await page.locator('.home-hero-panel__img').evaluate((img: HTMLImageElement) => {
          const frame = img.closest('.home-hero-panel__viewport') as HTMLElement;
          return { w: img.offsetWidth, h: img.offsetHeight, frameW: frame.clientWidth, frameH: frame.clientHeight, fit: getComputedStyle(img).objectFit };
        });
        expect(fit.w).toBeLessThanOrEqual(fit.frameW + 1);
        expect(fit.h).toBeLessThanOrEqual(fit.frameH + 1);
        expect(fit.fit).toBe('contain');
        expect(box.width / box.height).toBeCloseTo(width <= 640 ? 1 : 7 / 3, 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }

  test('من غير بانرات: المربع المحجوز بيختفي بعد ما الطلب يرجع فاضي ومفيش فراغ', async ({ page }) => {
    await mockSlides(page, [], 800);
    await page.goto('/');
    await expect(heroBox(page)).toBeVisible();
    await expect(page.locator('.home-hero-panel')).toHaveCount(0, { timeout: 6000 });
  });

  test('طلب البانرات معلّق: الأقسام والفوتر بيظهروا برضو، والمربع بيفضل محجوز', async ({ page }) => {
    await page.route('**/rest/v1/home_hero_slides*', tolerant(async (route) => { await later(60_000); await route.continue(); }));
    await page.goto('/');
    await expect(page.locator('.page-sections--home .book-card').first()).toBeVisible({ timeout: 6000 });
    await expect(page.locator('.site-footer')).toBeVisible();
  });
});

test.describe('البانر: صورة واحدة بس، بنفس الرابط المحجوز، وبتفشل بشياكة', () => {
  const full = slide(0, { image_url_dark: `${HOST}/storage/v1/object/public/hero-images/desktop-dark.png`, image_url_mobile_dark: `${HOST}/storage/v1/object/public/hero-images/mobile-dark.jpg` });
  for (const [label, width, dark] of [['موبايل فاتح', 390, false], ['كمبيوتر فاتح', 1366, false], ['موبايل داكن', 390, true], ['كمبيوتر داكن', 1366, true]] as const) {
    test(`${label}: طلب واحد بس لصورة البانر، بالرابط اللي بتحسبه الواجهة، ومن غير أي طلب للأصل`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 900 });
      if (dark) await page.addInitScript(() => localStorage.setItem('daralfath-theme', 'dark'));
      await mockSlides(page, [full]);
      const urls = serveHero(page);
      await page.goto('/');
      await imageLoaded(page);
      await page.waitForTimeout(2500); // still before the first auto-advance
      const expected = heroImageSources(full as never, dark);
      const want = width <= 640 ? expected.mobile : expected.desktop;
      expect([...new Set(urls)]).toEqual([want]);
      expect(await page.locator('.home-hero-panel__img').evaluate((img: HTMLImageElement) => img.currentSrc)).toBe(want);
      expect(errors).toEqual([]);
    });
  }

  test('لو رابط التحجيم فشل (500) البانر بيرجع للصورة الأصلية ومبيفضلش فاضي', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockSlides(page, [slide()]);
    const urls = serveHero(page, { failTransforms: true });
    await page.goto('/');
    await imageLoaded(page);
    const shown = await page.locator('.home-hero-panel__img').evaluate((img: HTMLImageElement) => img.currentSrc);
    expect(shown).toContain('/storage/v1/object/public/hero-images/mobile-0.jpg');
    expect(urls.some((u) => u.includes('/render/image/'))).toBe(true); // it did try the optimised one first
  });
});

test.describe('الرئيسية: مفيش تمرير أفقي على أي عرض', () => {
  for (const width of [320, 375, 390, 430, 641, 768, 1024, 1366, 1920]) {
    test(`مفيش تمرير أفقي (${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.locator('.page-sections--home .book-card').first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('الرئيسية: طلب واحد بطيء أو فاشل مبيوقفش الصفحة كلها', () => {
  for (const table of ['intro_videos', 'home_best_sellers', 'home_feature_boxes', 'site_content_settings', 'store_departments', 'discount_offers_live', 'home_layout']) {
    test(`طلب ${table} معلّق للأبد: الأقسام بتظهر في 5 ثواني`, async ({ page }) => {
      await page.route(`**/rest/v1/${table}*`, tolerant(async (route) => { await later(60_000); await route.continue(); }));
      await page.goto('/');
      await expect(page.locator('.page-sections--home .book-card').first()).toBeVisible({ timeout: 5000 });
    });
  }
  for (const table of ['intro_videos', 'home_best_sellers', 'home_feature_boxes', 'store_departments']) {
    test(`طلب ${table} بيفشل (500): الأقسام بتظهر في 6 ثواني`, async ({ page }) => {
      await page.route(`**/rest/v1/${table}*`, (route) => json(route, { message: 'boom' }, 500));
      await page.goto('/');
      await expect(page.locator('.page-sections--home .book-card').first()).toBeVisible({ timeout: 6000 });
    });
  }
});

test.describe('شريط الإعلانات: المكان المحجوز مظبوط ومبيسيبش فراغ', () => {
  test('من غير إعلانات: الشريط والمكان المحجوز بيختفوا (مفيش فراغ 38px)', async ({ page }) => {
    await page.route('**/rest/v1/site_announcements*', tolerant(async (route) => { await later(600); await json(route, []); }));
    await page.goto('/');
    await expect(page.locator('.page-sections--home .book-card').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.announcement-bar')).toHaveCount(0);
  });

  test('بإعلان واحد: المكان المحجوز بنفس ارتفاع الشريط الحقيقي (فرق بكسل واحد بالكتير)', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('dar-announcements-v1'));
    await page.route('**/rest/v1/site_announcements*', tolerant(async (route) => { await later(1500); await json(route, [{ id: 'a1', message: 'عرض اختبار', link_url: null }]); }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const placeholder = page.locator('.announcement-bar--loading');
    await expect(placeholder).toBeVisible();
    const reserved = (await placeholder.boundingBox())!.height;
    await expect(page.locator('.announcement-bar:not(.announcement-bar--loading)')).toBeVisible({ timeout: 8000 });
    const real = (await page.locator('.announcement-bar').boundingBox())!.height;
    expect(Math.abs(real - reserved)).toBeLessThanOrEqual(1);
  });
});

test.describe('الرئيسية: الإزاحة تحت أي ترتيب لوصول الطلبات', () => {
  const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const TABLES = ['home_hero_slides', 'products_public_catalog', 'site_announcements', 'home_layout', 'catalog_nodes', 'product_nodes', 'home_best_sellers', 'home_feature_boxes', 'intro_videos', 'store_departments', 'site_content_settings', 'product_variants_public', 'discount_offers_live', 'menu_items', 'categories', 'book_series'];

  for (const [seed, width, height] of [[11, 390, 844], [22, 390, 844], [33, 360, 740], [44, 430, 932], [55, 1366, 768]] as const) {
    test(`ترتيب عشوائي لوصول الطلبات (بذرة ${seed}، ${width}×${height}): الإزاحة أقل من 0.1`, async ({ page }) => {
      const next = rng(seed);
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => localStorage.removeItem('dar-announcements-v1'));
      await trackShifts(page);
      const errors = watchErrors(page);
      for (const table of TABLES) {
        const delay = Math.round(next() * 1600);
        if (table === 'home_hero_slides') await mockSlides(page, [slide()], delay);
        else if (table === 'site_announcements') await page.route(`**/rest/v1/${table}*`, tolerant(async (route) => { await later(delay); await json(route, [{ id: 'a1', message: 'عرض اختبار', link_url: null }]); }));
        else await page.route(`**/rest/v1/${table}*`, tolerant(async (route) => { await later(delay); await route.continue(); }));
      }
      serveHero(page, { delay: Math.round(next() * 1500) });
      await page.goto('/');
      await expect(page.locator('.site-footer')).toBeVisible({ timeout: 12_000 });
      await expect(page.locator('.page-sections--home .book-card').first()).toBeVisible({ timeout: 12_000 });
      await page.waitForTimeout(1500);
      const { score, shifts } = await shiftReport(page);
      expect(score, JSON.stringify(shifts)).toBeLessThan(0.1);
      expect(errors).toEqual([]);
    });
  }
});
