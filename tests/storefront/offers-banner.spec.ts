import { test, expect, type Page } from '../fixtures';
import { countdown, groupLiveOffers, offerLine, pickBannerOffers, sampleCards, withBooks, type OfferGroup } from '../../src/lib/offerBoard';
import type { LiveOfferRow } from '../../src/lib/offers';
import { parsePreviewMessage } from '../../src/lib/homePreview';
import type { ProductItem } from '../../src/types/store';

// The offers strip of the home page (a block of «الصفحة الرئيسية» in the dashboard) and the /offers page it links to.
// The first part is pure logic (which offers a strip draws, the countdown words); the rest is hermetic: the layout, the catalog and
// the live offers are answered here, nothing is written.

const NOW = new Date('2026-12-10T12:00:00Z');
const hoursFrom = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

const row = (over: Partial<LiveOfferRow> = {}): LiveOfferRow => ({
  offer_id: 'o1', name: 'خصم الشتاء', kind: 'percent', value: 20, buy_qty: null, get_qty: null, get_discount: null, same_product_only: true,
  include_digital: false, allow_coupon: true, channel: 'all', country_id: null, ends_at: null, product_id: 'b1', ...over,
});
const group = (id: string, endsAt: string | null = null, productIds: string[] = ['b1']): OfferGroup => ({
  id, name: `عرض ${id}`, productIds,
  offer: { id, name: `عرض ${id}`, kind: 'percent', value: 10, buyQty: null, getQty: null, getDiscount: 100, sameProductOnly: true, includeDigital: false, allowCoupon: true, endsAt },
});

test.describe('groupLiveOffers', () => {
  test('عرض واحد بكتبه كلها، والأقرب انتهاءً أولًا والبلا موعد في الآخر', () => {
    const groups = groupLiveOffers([
      row({ offer_id: 'late', name: 'ب', ends_at: hoursFrom(100), product_id: 'b1' }),
      row({ offer_id: 'late', name: 'ب', ends_at: hoursFrom(100), product_id: 'b2' }),
      row({ offer_id: 'open', name: 'أ', ends_at: null, product_id: 'b1' }),
      row({ offer_id: 'soon', name: 'ج', ends_at: hoursFrom(5), product_id: 'b3' }),
    ], null);
    expect(groups.map((g) => g.id)).toEqual(['soon', 'late', 'open']);
    expect(groups.find((g) => g.id === 'late')?.productIds).toEqual(['b1', 'b2']);
  });

  test('عروض التطبيق بس ما تظهرش على الموقع، وعرض بلد تانية كمان', () => {
    const groups = groupLiveOffers([
      row({ offer_id: 'app', channel: 'app' }),
      row({ offer_id: 'web', channel: 'web' }),
      row({ offer_id: 'eg', country_id: 'country-eg' }),
      row({ offer_id: 'sa', country_id: 'country-sa' }),
    ], 'country-eg');
    expect(groups.map((g) => g.id).sort()).toEqual(['eg', 'web']);
  });

  test('الكتاب المكرر في صفوف العرض ما يتعدّش مرتين', () => {
    const [g] = groupLiveOffers([row(), row(), row({ product_id: 'b2' })], null);
    expect(g.productIds).toEqual(['b1', 'b2']);
  });
});

test.describe('pickBannerOffers', () => {
  const all = [group('a', hoursFrom(10)), group('b', hoursFrom(20)), group('c', null), group('d', hoursFrom(30)), group('e', hoursFrom(40)), group('f', hoursFrom(50))];

  test('كل العروض الشغّالة: بالترتيب اللي جاءت بيه وبحد أقصى 4 لو ما اتحددش عدد', () => {
    expect(pickBannerOffers(all, { source: 'all', offerIds: [] }, null, NOW).map((g) => g.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(pickBannerOffers(all, { source: 'all', offerIds: [] }, 2, NOW).map((g) => g.id)).toEqual(['a', 'b']);
    expect(pickBannerOffers(all, { source: 'all', offerIds: [] }, 99, NOW)).toHaveLength(6);
  });

  test('عروض مختارة: بترتيبك أنت، وعرض انتهى أو اتقفل أو اتمسح يسقط من غير ما يوقّع الباقي', () => {
    const picked = pickBannerOffers(all, { source: 'picked', offerIds: ['f', 'gone', 'a'] }, null, NOW);
    expect(picked.map((g) => g.id)).toEqual(['f', 'a']);
    const ended = [group('x', hoursFrom(-1)), group('y', hoursFrom(1))];
    expect(pickBannerOffers(ended, { source: 'all', offerIds: [] }, null, NOW).map((g) => g.id)).toEqual(['y']);
    expect(pickBannerOffers(ended, { source: 'picked', offerIds: ['x'] }, null, NOW)).toEqual([]);
  });
});

test.describe('withBooks', () => {
  test('بتشيل العرض اللي مفيش من كتبه ظاهر للزائر (كتالوج البلد مختلف)', () => {
    const book = (id: string) => ({ product_id: id, title: id }) as ProductItem;
    const cards = withBooks([group('a', null, ['b1', 'b2']), group('b', null, ['zzz'])], new Map([['b1', book('b1')], ['b2', book('b2')]]));
    expect(cards).toHaveLength(1);
    expect(cards[0].books.map((b) => b.product_id)).toEqual(['b1', 'b2']);
  });
});

test.describe('countdown', () => {
  test('أيام وساعات، ثم ساعات ودقائق، ثم دقائق، وبلا كلام لعرض مفتوح أو منتهي', () => {
    expect(countdown(hoursFrom(52), NOW)).toEqual({ text: 'ينتهي بعد يومين و4 ساعات', urgent: false });
    expect(countdown(hoursFrom(24), NOW)).toEqual({ text: 'ينتهي بعد يوم', urgent: false });
    expect(countdown(hoursFrom(5.5), NOW)).toEqual({ text: 'ينتهي بعد 5 ساعات و30 دقيقة', urgent: true });
    expect(countdown(hoursFrom(2), NOW)).toEqual({ text: 'ينتهي بعد ساعتين', urgent: true });
    expect(countdown(hoursFrom(0.25), NOW)).toEqual({ text: 'ينتهي بعد 15 دقيقة', urgent: true });
    expect(countdown(hoursFrom(0.01), NOW)?.text).toBe('ينتهي بعد دقيقة');
    expect(countdown(hoursFrom(13 * 24 + 12), NOW)?.text).toBe('ينتهي بعد 13 يوم و12 ساعة');
    expect(countdown(hoursFrom(3 * 24 + 3), NOW)?.text).toBe('ينتهي بعد 3 أيام و3 ساعات');
    expect(countdown(null, NOW)).toBeNull();
    expect(countdown(hoursFrom(-1), NOW)).toBeNull();
    expect(countdown('not a date', NOW)).toBeNull();
  });
});

test.describe('offerLine', () => {
  test('خصم بنسبة أو بمبلغ، واشتري وخذ مجانًا أو بخصم', () => {
    const o = group('a').offer;
    expect(offerLine({ ...o, kind: 'percent', value: 20 })).toBe('خصم 20٪');
    expect(offerLine({ ...o, kind: 'amount', value: 15 })).toBe('خصم 15 ج.م على كل نسخة');
    expect(offerLine({ ...o, kind: 'buy_get', buyQty: 2, getQty: 1, getDiscount: 100 })).toBe('اشتري 2 وخذ 1 مجانًا');
    expect(offerLine({ ...o, kind: 'buy_get', buyQty: 3, getQty: 1, getDiscount: 50 })).toBe('اشتري 3 وخذ 1 بخصم 50٪');
  });
});

test('sampleCards: عرضين تجريبيين بكتب من المتجر، وتنتهي بعد الآن', () => {
  const books = ['b1', 'b2', 'b3', 'b4'].map((id) => ({ product_id: id, title: id }) as ProductItem);
  const cards = sampleCards(NOW, books);
  expect(cards).toHaveLength(2);
  expect(cards[0].books).toHaveLength(3);
  expect(cards[1].books).toHaveLength(1);
  for (const c of cards) expect(Date.parse(c.offer.endsAt as string)).toBeGreaterThan(NOW.getTime());
});

// ── in the browser ────────────────────────────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
const layoutRow = (key: string, kind: string, order: number, over: Row = {}): Row => ({
  section_key: key, kind, node_id: null, title_ar: null, subtitle_ar: null, item_limit: null, visible: true, sort_order: order, config: {}, ...over,
});
const bannerRow = (banner: Row = {}, over: Row = {}): Row => layoutRow('block:offers1', 'offers-banner', 1, { config: { banner }, ...over });

const BOOKS = ['b1', 'b2', 'b3', 'b4'];
const VARIANTS = BOOKS.map((product_id) => ({
  variant_id: `${product_id}-p`, product_id, variant_name: 'ورقي', variant_type: 'مادي', price: 100, old_price: 100, new_price: 100,
  is_digital: false, is_available: true, available_stock: 20, country_code: 'EG', currency_symbol: 'ج.م',
}));

/** Live offers as the view serves them (one row per offer and book). */
const live = (offerId: string, name: string, products: string[], over: Row = {}): Row[] =>
  products.map((product_id) => ({
    offer_id: offerId, name, kind: 'percent', value: 20, buy_qty: null, get_qty: null, get_discount: null, same_product_only: true,
    include_digital: false, allow_coupon: true, channel: 'all', country_id: null, ends_at: new Date(Date.now() + 30 * 3_600_000).toISOString(), product_id, ...over,
  }));

async function stub(page: Page, layout: Row[], offers: Row[]) {
  await page.route('**/rest/v1/home_layout*', (route) => route.fulfill({ json: layout }));
  await page.route('**/rest/v1/catalog_nodes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/product_nodes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/storefront_appearance*', (route) => route.fulfill({ json: [{ id: 1 }] }));
  await page.route('**/rest/v1/home_best_sellers*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/intro_videos*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/home_feature_boxes*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/discount_offers_live*', (route) => route.fulfill({ json: offers }));
  await page.route('**/rest/v1/product_variants_public*', (route) => route.fulfill({ json: VARIANTS }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: BOOKS.map((product_id, i) => ({
        product_id, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'c', category_name: 'تصنيف', type: 'ورقي', country_code: 'EG',
        min_price: 100, max_price: 100, starting_price: 100, max_discount_pct: 0, old_price: 100, created_at: `2026-0${i + 1}-01T00:00:00Z`, images: [], currency_symbol: 'ج.م',
      })),
    }));
}

const banner = (page: Page) => page.getByTestId('offers-banner');
const cards = (page: Page) => page.getByTestId('offers-card');

test('البانر: كارت لكل عرض، بنوعه ووقته المتبقي وعدد كتبه، وزرار بيفتح العرض في صفحة العروض', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow()], [
    ...live('o-pct', 'خصم الشتاء', ['b1', 'b2']),
    ...live('o-bogo', 'اشتري 2 وخد التالت', ['b3'], { kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, get_discount: 100 }),
  ]);
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toContainText('عروض شغّالة دلوقتي');
  await expect(banner(page)).toContainText('خصومات لفترة محدودة، لحقها قبل ما تخلص');
  await expect(cards(page)).toHaveCount(2);
  const first = cards(page).filter({ hasText: 'خصم الشتاء' });
  await expect(first).toContainText('خصم 20٪');
  await expect(first.getByTestId('offers-card-time')).toContainText('ينتهي بعد يوم');
  await expect(first.getByTestId('offers-card-count')).toHaveText('على 2 كتاب');
  await expect(first.getByTestId('offers-card-button')).toHaveText('شوف الكتب');
  await expect(first.getByTestId('offers-card-button')).toHaveAttribute('href', /\/offers#o-o-pct$/);
  const second = cards(page).filter({ hasText: 'اشتري 2 وخد التالت' });
  await expect(second).toContainText('اشتري 2 وخذ 1 مجانًا');
  await expect(second.getByTestId('offers-card-count')).toHaveText('على كتاب واحد');
  await expect(page.getByTestId('offers-banner-all')).toHaveAttribute('href', /\/offers$/);
  await expect(page.getByTestId('offers-banner-sample')).toHaveCount(0);
});

test('البانر: ما فيش عرض شغّال = ما يترسمش ولا يسيب فاصل، والباقي يفضل في مكانه', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow(), layoutRow('new-arrivals', 'new-arrivals', 2)], []);
  await page.goto('/');
  await expect(page.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('new-arrivals')).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveCount(0);
  await expect(page.locator('[data-block-key="block:offers1"]')).toHaveCount(0);
});

test('البانر: عرض كل كتبه مش في كتالوج بلدك ما يظهرش', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow()], [
    ...live('o-ghost', 'عرض كتب مش عندك', ['zzz']),
    ...live('o-real', 'عرض حقيقي', ['b1']),
  ]);
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(cards(page)).toHaveCount(1);
  await expect(banner(page)).toContainText('عرض حقيقي');
  await expect(banner(page)).not.toContainText('عرض كتب مش عندك');
});

test('البانر: بيتحط في مكانه بين الرفوف حسب الترتيب', async ({ page }) => {
  await stub(page, [
    layoutRow('departments', 'departments', 0),
    layoutRow('new-arrivals', 'new-arrivals', 1),
    bannerRow({}, { sort_order: 2 }),
    layoutRow('best-sellers', 'best-sellers', 3),
  ], live('o1', 'عرض', ['b1']));
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  const keys = await page.locator('.page-sections--home [data-block-key]').evaluateAll((els) => els.map((el) => el.getAttribute('data-block-key')));
  const at = (k: string) => keys.indexOf(k);
  expect(at('block:offers1')).toBeGreaterThan(at('new-arrivals'));
  if (at('best-sellers') >= 0) expect(at('block:offers1')).toBeLessThan(at('best-sellers'));
});

test('البانر: عروض مختارة بترتيبك، وعدد أقصى', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ source: 'picked', offer_ids: ['9b9b9b9b-0000-4000-8000-000000000002', '9b9b9b9b-0000-4000-8000-000000000001'] })], [
    ...live('9b9b9b9b-0000-4000-8000-000000000001', 'الأول', ['b1']),
    ...live('9b9b9b9b-0000-4000-8000-000000000002', 'التاني', ['b2']),
    ...live('9b9b9b9b-0000-4000-8000-000000000003', 'التالت (مش مختار)', ['b3']),
  ]);
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).nth(0)).toContainText('التاني');
  await expect(cards(page).nth(1)).toContainText('الأول');

  const limited = await page.context().newPage();
  await stub(limited, [layoutRow('departments', 'departments', 0), bannerRow({}, { item_limit: 1 })], [
    ...live('o1', 'أ', ['b1']), ...live('o2', 'ب', ['b2']), ...live('o3', 'ج', ['b3']),
  ]);
  await limited.goto('/');
  await expect(limited.getByTestId('offers-card')).toHaveCount(1, { timeout: 20_000 });
});

test('البانر: كلامك وزرارك وتحكماتك (الوقت، عدد الكتب، رابط كل العروض) واللون', async ({ page }) => {
  await stub(page, [
    layoutRow('departments', 'departments', 0),
    bannerRow({ countdown: false, books_count: false, show_all_link: false, button_label: 'اطلب دلوقتي', tone: 'dark' }, { title_ar: 'عروض الجمعة', subtitle_ar: 'لحد آخر اليوم' }),
  ], live('o1', 'عرض الجمعة', ['b1', 'b2']));
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toContainText('عروض الجمعة');
  await expect(banner(page)).toContainText('لحد آخر اليوم');
  await expect(banner(page)).toHaveAttribute('data-tone', 'dark');
  await expect(page.getByTestId('offers-card-button')).toHaveText('اطلب دلوقتي');
  await expect(page.getByTestId('offers-card-time')).toHaveCount(0);
  await expect(page.getByTestId('offers-card-count')).toHaveCount(0);
  await expect(page.getByTestId('offers-banner-all')).toHaveCount(0);
  const bg = await banner(page).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(11, 27, 48)');
});

test('البانر: مقفول أو على الموبايل بس والزائر على كمبيوتر = ما يظهرش', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({}, { devices: 'mobile' })], live('o1', 'عرض', ['b1']));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveCount(0);

  const off = await page.context().newPage();
  await stub(off, [layoutRow('departments', 'departments', 0), bannerRow({}, { visible: false })], live('o1', 'عرض', ['b1']));
  await off.goto('/');
  await expect(off.locator('.page-sections--home')).toBeVisible({ timeout: 20_000 });
  await expect(off.getByTestId('offers-banner')).toHaveCount(0);
});

test('البانر على الموبايل: الكروت صف واحد بتسحبه، من غير سكرول أفقي للصفحة', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow()], [
    ...live('o1', 'أ', ['b1']), ...live('o2', 'ب', ['b2']), ...live('o3', 'ج', ['b3']),
  ]);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  const m = await page.evaluate(() => {
    const strip = document.querySelector('.offers-banner__cards') as HTMLElement;
    return { page: document.documentElement.scrollWidth - window.innerWidth, strip: strip.scrollWidth - strip.clientWidth, overflowX: getComputedStyle(strip).overflowX };
  });
  expect(m.page).toBeLessThanOrEqual(0);
  expect(m.strip).toBeGreaterThan(0);
  expect(m.overflowX).toBe('auto');
});

test('معاينة اللوحة: لو ما فيش عرض شغّال بيتعرض عرضين تجريبيين متعلّم عليهم، ومع عرض حقيقي بيتعرض الحقيقي', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow()], []);
  await page.goto('/?preview=home');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('offers-banner-sample')).toBeVisible();
  await expect(cards(page)).toHaveCount(2);

  const real = await page.context().newPage();
  await stub(real, [layoutRow('departments', 'departments', 0), bannerRow()], live('o1', 'عرض حقيقي', ['b1']));
  await real.goto('/?preview=home');
  await expect(real.getByTestId('offers-banner')).toBeVisible({ timeout: 20_000 });
  await expect(real.getByTestId('offers-banner-sample')).toHaveCount(0);
  await expect(real.getByTestId('offers-card')).toHaveCount(1);
});

test('صفحة العروض: قسم لكل عرض بكتبه، وملاحظة لما الكوبون ممنوع، وكل عرض بيتفتح من لينكه', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0)], [
    ...live('o-a', 'خصم الشتاء', ['b1', 'b2']),
    ...live('o-b', 'اشتري 2 وخد التالت', ['b3'], { kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, allow_coupon: false }),
  ]);
  await page.goto('/offers');
  await expect(page.getByRole('heading', { name: 'العروض', level: 1 })).toBeVisible({ timeout: 20_000 });
  const groups = page.getByTestId('offers-group');
  await expect(groups).toHaveCount(2);
  const a = groups.filter({ hasText: 'خصم الشتاء' });
  await expect(a).toContainText('خصم 20٪');
  await expect(a.getByTestId('offers-group-time')).toContainText('ينتهي بعد');
  await expect(a.locator('.book-card')).toHaveCount(2);
  await expect(a.getByTestId('offers-group-no-coupon')).toHaveCount(0);
  const b = groups.filter({ hasText: 'اشتري 2 وخد التالت' });
  await expect(b.getByTestId('offers-group-no-coupon')).toContainText('كود الخصم مش بيشتغل');
  await expect(b).toContainText('العرض على نسخ نفس الكتاب');
  await expect(b.locator('.book-card')).toHaveCount(1);

  // a link to one offer lands on its section
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/offers#o-o-b');
  await expect(page.locator('#o-o-b')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => page.locator('#o-o-b').evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(200);
});

test('صفحة العروض: مفيش عروض = رسالة وزرار للكتب، وعرض منتهي ما يظهرش', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0)], []);
  await page.goto('/offers');
  await expect(page.getByTestId('offers-empty')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('offers-empty').getByRole('link', { name: 'تصفّح كل الكتب' })).toBeVisible();

  const ended = await page.context().newPage();
  await stub(ended, [layoutRow('departments', 'departments', 0)], live('o-old', 'عرض انتهى', ['b1'], { ends_at: new Date(Date.now() - 3_600_000).toISOString() }));
  await ended.goto('/offers');
  await expect(ended.getByTestId('offers-empty')).toBeVisible({ timeout: 20_000 });
  await expect(ended.getByTestId('offers-group')).toHaveCount(0);
});

// ── the shapes and sizes the owner picks ──────────────────────────────────────────────────────────────────────────────────

// ending soonest first: o2 (20 h), o1 (60 h), then o3 (no end)
const THREE = [
  ...live('o1', 'خصم الشتاء', ['b1', 'b2'], { ends_at: new Date(Date.now() + 60 * 3_600_000).toISOString() }),
  ...live('o2', 'اشتري 2 وخد التالت', ['b3'], { kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, ends_at: new Date(Date.now() + 20 * 3_600_000).toISOString() }),
  ...live('o3', 'خصم 15 جنيه', ['b4'], { kind: 'amount', value: 15, ends_at: null }),
];

test('الشكل القديم (من غير layout) = كروت متوسطة، زي ما كان', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow()], THREE);
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'cards');
  await expect(banner(page)).toHaveAttribute('data-size', 'md');
  await expect(cards(page)).toHaveCount(3);
});

test('السلايدر: عرض كبير واحد ظاهر، والتاني يظهر بالسهم والنقط، وبيتغيّر لوحده', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'slider', size: 'lg', speed: 'fast' })], THREE);
  await page.goto('/');
  const slider = page.getByTestId('offers-slider');
  await expect(slider).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'slider');
  await expect(cards(page)).toHaveCount(0);
  const slides = page.getByTestId('offers-slide');
  await expect(slides).toHaveCount(3);
  const shown = () => slides.evaluateAll((els) => els.map((el) => el.getAttribute('data-state')));
  expect(await shown()).toEqual(['active', 'future', 'future']);
  // only the shown slide is visible, and only its button can be reached
  await expect(slides.nth(0)).toBeVisible();
  await expect(slides.nth(1)).toBeHidden();
  // by hand: the arrow, and a dot
  await page.getByTestId('offers-slider-next').click();
  expect(await shown()).toEqual(['past', 'active', 'future']);
  await expect(slides.nth(1)).toBeVisible();
  await expect(slides.nth(0)).toBeHidden();
  await page.getByTestId('offers-slider-dot').nth(2).click();
  expect(await shown()).toEqual(['past', 'past', 'active']);
  await page.getByTestId('offers-slider-next').click();           // after the last it starts again
  expect(await shown()).toEqual(['active', 'future', 'future']);
  await page.getByTestId('offers-slider-prev').click();           // and back from the first goes to the last
  expect(await shown()).toEqual(['past', 'past', 'active']);
  // the shown slide's button opens its offer
  await expect(slides.nth(2).getByTestId('offers-slide-button')).toHaveAttribute('href', /\/offers#o-o3$/);
});

test('السلايدر: بيتغيّر لوحده كل كام ثانية، ويقف تحت الماوس', async ({ page }) => {
  await page.clock.install();
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'slider', speed: 'fast' })], THREE);
  await page.goto('/');
  const slides = page.getByTestId('offers-slide');
  await expect(slides).toHaveCount(3, { timeout: 20_000 });
  const shown = () => slides.evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-state') === 'active'));
  expect(await shown()).toBe(0);
  await page.clock.runFor(4_200);                                  // «fast» = 4 seconds
  expect(await shown()).toBe(1);
  await page.getByTestId('offers-slider').hover();
  await page.clock.runFor(12_000);
  expect(await shown()).toBe(1);                                   // paused while the pointer is on it
  await page.mouse.move(2, 2);
  await page.clock.runFor(4_200);
  expect(await shown()).toBe(2);
});

test('السلايدر: من غير حركة تلقائية ما بيتحركش، وعرض واحد بس مفيش له أسهم', async ({ page }) => {
  await page.clock.install();
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'slider', speed: 'off' })], THREE);
  await page.goto('/');
  const slides = page.getByTestId('offers-slide');
  await expect(slides).toHaveCount(3, { timeout: 20_000 });
  await page.clock.runFor(60_000);
  expect(await slides.evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-state') === 'active'))).toBe(0);
  await expect(page.locator('.offers-slider__progress')).toHaveCount(0);

  const one = await page.context().newPage();
  await stub(one, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'slider' })], live('o1', 'عرض واحد', ['b1']));
  await one.goto('/');
  await expect(one.getByTestId('offers-slide')).toHaveCount(1, { timeout: 20_000 });
  await expect(one.getByTestId('offers-slider-next')).toHaveCount(0);
  await expect(one.getByTestId('offers-slider-dot')).toHaveCount(0);
});

test('الشريط المتحرك: العروض بتجري فيه، وبيقف تحت الماوس، وكل عرض لينك لصفحة العروض', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'ticker', size: 'sm', speed: 'normal' })], THREE);
  await page.goto('/');
  const ticker = page.getByTestId('offers-ticker');
  await expect(ticker).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'ticker');
  await expect(ticker).toHaveAttribute('data-moving', 'true');
  await expect(cards(page)).toHaveCount(0);
  const items = page.getByTestId('offers-ticker-item');
  await expect(items).toHaveCount(3);
  await expect(items.first()).toHaveAttribute('href', /\/offers#o-o2$/);
  await expect(items.first()).toContainText('اشتري 2 وخذ 1 مجانًا');
  await expect(items.first()).toContainText('اشتري 2 وخد التالت');
  await expect(items.nth(1)).toContainText('خصم 20٪');
  // it runs (one lap takes at least 8 seconds) and the second set is only an echo for the loop: hidden from screen readers
  const track = page.locator('.offers-ticker__track');
  const css = await track.evaluate((el) => { const s = getComputedStyle(el); return { name: s.animationName, dur: parseFloat(s.animationDuration), state: s.animationPlayState }; });
  expect(css.name).toBe('offers-marquee');
  expect(css.dur).toBeGreaterThanOrEqual(8);
  expect(css.state).toBe('running');
  await expect(page.locator('.offers-ticker__set').nth(1)).toHaveAttribute('aria-hidden', 'true');
  await ticker.hover();
  expect(await track.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe('paused');
});

test('الشريط المتحرك: عرض واحد بيتكرر لحد ما يملا الشريط، ومن غير حركة بيبقى صف تسحبه', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'ticker' })], live('o1', 'عرض واحد', ['b1']));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByTestId('offers-ticker')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => page.locator('.offers-ticker__set').first().evaluate((el) => (el as HTMLElement).scrollWidth >= (el.closest('.offers-ticker') as HTMLElement).clientWidth)).toBe(true);

  const still = await page.context().newPage();
  await stub(still, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'ticker', speed: 'off' })], THREE);
  await still.goto('/');
  await expect(still.getByTestId('offers-ticker')).toHaveAttribute('data-moving', 'false', { timeout: 20_000 });
  await expect(still.locator('.offers-ticker__set')).toHaveCount(1);
  expect(await still.locator('.offers-ticker__track').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
});

test('الشريط الصغير المتبدّل: عرض واحد في الشريط والتاني يحل مكانه، ويقف تحت الماوس', async ({ page }) => {
  await page.clock.install();
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'bar', size: 'sm', speed: 'fast' })], THREE);
  await page.goto('/');
  const bar = page.getByTestId('offers-bar');
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'bar');
  const slots = bar.locator('.offers-bar__slot');
  await expect(slots).toHaveCount(3);
  const active = () => slots.evaluateAll((els) => els.findIndex((el) => el.getAttribute('data-state') === 'active'));
  expect(await active()).toBe(0);
  await expect(slots.nth(0)).toContainText('اشتري 2 وخد التالت');
  await page.clock.runFor(4_200);
  expect(await active()).toBe(1);
  await expect(slots.nth(1).getByTestId('offers-bar-item')).toHaveAttribute('href', /\/offers#o-o1$/);
  await bar.hover();
  await page.clock.runFor(10_000);
  expect(await active()).toBe(1);
});

test('الأحجام: الصغير أقل ارتفاعًا من المتوسط وهو أقل من الكبير (الشريط والسلايدر)', async ({ page }) => {
  const height = async (layout: string, size: string) => {
    const p = await page.context().newPage();
    await stub(p, [layoutRow('departments', 'departments', 0), bannerRow({ layout, size, speed: 'off' })], THREE);
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.goto('/');
    await expect(p.getByTestId('offers-banner')).toBeVisible({ timeout: 20_000 });
    const h = await p.getByTestId('offers-banner').evaluate((el) => el.getBoundingClientRect().height);
    await p.close();
    return h;
  };
  for (const layout of ['slider', 'bar', 'ticker']) {
    const [sm, md, lg] = [await height(layout, 'sm'), await height(layout, 'md'), await height(layout, 'lg')];
    expect(sm, layout).toBeLessThan(md);
    expect(md, layout).toBeLessThan(lg);
  }
});

test('كل الأشكال على الموبايل من غير سكرول أفقي للصفحة', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const layout of ['cards', 'slider', 'ticker', 'bar']) {
    const p = await page.context().newPage();
    await p.setViewportSize({ width: 390, height: 800 });
    await stub(p, [layoutRow('departments', 'departments', 0), bannerRow({ layout })], THREE);
    await p.goto('/');
    await expect(p.getByTestId('offers-banner')).toBeVisible({ timeout: 20_000 });
    await p.waitForTimeout(400);
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), layout).toBeLessThanOrEqual(0);
    await p.close();
  }
});

test('المعاينة بعروض تجريبية شغّالة بكل الأشكال', async ({ page }) => {
  for (const layout of ['slider', 'ticker', 'bar']) {
    const p = await page.context().newPage();
    await stub(p, [layoutRow('departments', 'departments', 0), bannerRow({ layout })], []);
    await p.goto('/?preview=home');
    await expect(p.getByTestId('offers-banner')).toHaveAttribute('data-layout', layout, { timeout: 20_000 });
    await expect(p.getByTestId('offers-banner-sample')).toBeVisible();
    await p.close();
  }
});

// ── a shape of its own for phones ─────────────────────────────────────────────────────────────────────────────────────────

test('شكل مختلف للموبايل: سلايدر كبير على الكمبيوتر وشريط صغير متحرك على الموبايل، وبيتبدّل مع عرض الشاشة', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'slider', size: 'lg', speed: 'off', mobile: { layout: 'ticker', size: 'sm', speed: 'normal' } })], THREE);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'slider');
  await expect(banner(page)).toHaveAttribute('data-size', 'lg');
  await expect(page.getByTestId('offers-slider')).toBeVisible();
  await expect(page.getByTestId('offers-ticker')).toHaveCount(0);

  // the same page on a phone: the phone's own shape (and size), no reload
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'ticker');
  await expect(banner(page)).toHaveAttribute('data-size', 'sm');
  await expect(page.getByTestId('offers-ticker')).toBeVisible();
  await expect(page.getByTestId('offers-slider')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // and back
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'slider');
});

test('من غير شكل للموبايل: نفس الشكل على الموبايل والكمبيوتر', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ layout: 'bar', size: 'sm', speed: 'off' })], THREE);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(banner(page)).toHaveAttribute('data-layout', 'bar', { timeout: 20_000 });
    await expect(banner(page)).toHaveAttribute('data-size', 'sm');
  }
});

test('شكل الموبايل مع «الجهاز»: بانر للموبايل بس بشكل الموبايل، وبانر للكمبيوتر بس بشكله', async ({ page }) => {
  await stub(page, [
    layoutRow('departments', 'departments', 0),
    layoutRow('block:big', 'offers-banner', 1, { devices: 'desktop', config: { banner: { layout: 'slider', speed: 'off' } } }),
    layoutRow('block:slim', 'offers-banner', 2, { devices: 'mobile', config: { banner: { layout: 'ticker', size: 'sm' } } }),
  ], THREE);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(banner(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-layout', 'slider');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(banner(page)).toHaveCount(1);
  await expect(banner(page)).toHaveAttribute('data-layout', 'ticker');
});

// ── the owner's own colours, for the light and the dark mode ──────────────────────────────────────────────────────────────

const OWN = {
  same: false,
  light: { bg: '#fff8e1', fg: '#3e2723', accent: '#c2410c', button: '#3e2723' },
  dark: { bg: '#1a1a2e', fg: '#ffffff', accent: '#ffb454', button: '#2aa3ab' },
};
const css = (page: Page, selector: string, prop: string) => page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

test('ألوانك: الوضع الفاتح بألوانه والداكن بألوانه، والكلام على الزر والشارة بيتقلب لوحده لو اللون فاتح أو غامق', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ colors: OWN })], THREE);
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await expect(banner(page)).toHaveAttribute('data-colors', 'custom');
  // light mode
  expect(await css(page, '.offers-banner', 'background-color')).toBe('rgb(255, 248, 225)');
  expect(await css(page, '.offers-card__name', 'color')).toBe('rgb(62, 39, 35)');
  expect(await css(page, '.offers-card__button', 'background-color')).toBe('rgb(62, 39, 35)');
  expect(await css(page, '.offers-card__button', 'color')).toBe('rgb(255, 255, 255)');         // light words on a dark button
  expect(await css(page, '.offers-card__badge', 'background-color')).toBe('rgb(194, 65, 12)');
  // dark mode (the page's own switch is the `dark` class on <html>)
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  expect(await css(page, '.offers-banner', 'background-color')).toBe('rgb(26, 26, 46)');
  expect(await css(page, '.offers-card__name', 'color')).toBe('rgb(255, 255, 255)');
  expect(await css(page, '.offers-card__button', 'background-color')).toBe('rgb(42, 163, 171)');
  expect(await css(page, '.offers-card__badge', 'background-color')).toBe('rgb(255, 180, 84)');
  expect(await css(page, '.offers-card__badge', 'color')).toBe('rgb(11, 27, 48)');              // dark words on a light orange
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
  expect(await css(page, '.offers-banner', 'background-color')).toBe('rgb(255, 248, 225)');
});

test('نفس الألوان للوضعين: الداكن بياخد ألوان الفاتح، وبدون ألوانك الجاهز (اللون) هو اللي بيشتغل', async ({ page }) => {
  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ colors: { ...OWN, same: true } })], THREE);
  await page.goto('/');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  expect(await css(page, '.offers-banner', 'background-color')).toBe('rgb(255, 248, 225)');
  expect(await css(page, '.offers-card__button', 'background-color')).toBe('rgb(62, 39, 35)');

  const preset = await page.context().newPage();
  await stub(preset, [layoutRow('departments', 'departments', 0), bannerRow({ tone: 'dark' })], THREE);
  await preset.goto('/');
  await expect(preset.getByTestId('offers-banner')).toHaveAttribute('data-colors', 'preset', { timeout: 20_000 });
  expect(await preset.locator('.offers-banner').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(11, 27, 48)');
});

test('ألوان البانر بتشتغل على كل الأشكال (سلايدر وشريط)، وألوان غلط في الإعداد بترجع للجاهز من غير ما تكسر الصفحة', async ({ page }) => {
  for (const layout of ['slider', 'ticker', 'bar']) {
    const p = await page.context().newPage();
    await stub(p, [layoutRow('departments', 'departments', 0), bannerRow({ layout, speed: 'off', colors: OWN })], THREE);
    await p.goto('/');
    await expect(p.getByTestId('offers-banner')).toHaveAttribute('data-layout', layout, { timeout: 20_000 });
    expect(await p.locator('.offers-banner').first().evaluate((el) => getComputedStyle(el).backgroundColor), layout).toBe('rgb(255, 248, 225)');
    await p.close();
  }
  const odd = await page.context().newPage();
  await stub(odd, [layoutRow('departments', 'departments', 0), bannerRow({ tone: 'brand', colors: { same: true, light: { bg: 'not-a-colour', fg: 5, accent: '#12', button: null } } })], THREE);
  await odd.goto('/');
  await expect(odd.getByTestId('offers-banner')).toBeVisible({ timeout: 20_000 });
  expect(await odd.locator('.offers-banner').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(5, 65, 128)');   // the brand preset's #054180
});

test('معاينة اللوحة: رسالة «داكن» بتقلب الصفحة للوضع الداكن من غير ما تحفظ اختيار الزائر، و«فاتح» بترجّعها', async ({ page }) => {
  expect(parsePreviewMessage({ type: 'daralfath:home-preview', rows: [], theme: 'dark' })?.theme).toBe('dark');
  expect(parsePreviewMessage({ type: 'daralfath:home-preview', rows: [], theme: 'light' })?.theme).toBe('light');
  expect(parsePreviewMessage({ type: 'daralfath:home-preview', rows: [], theme: 'purple' })?.theme).toBeNull();
  expect(parsePreviewMessage({ type: 'daralfath:home-preview', rows: [] })?.theme).toBeNull();

  await stub(page, [layoutRow('departments', 'departments', 0), bannerRow({ colors: OWN })], THREE);
  await page.addInitScript(() => localStorage.setItem('daralfath-theme', 'light'));
  await page.goto('/?preview=home');
  await expect(banner(page)).toBeVisible({ timeout: 20_000 });
  const send = (theme: string) => page.evaluate((t) => window.postMessage({ type: 'daralfath:home-preview', rows: null, now: null, country: null, scrollTo: null, theme: t }, window.location.origin), theme);
  await send('dark');
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
  expect(await css(page, '.offers-banner', 'background-color')).toBe('rgb(26, 26, 46)');
  expect(await page.evaluate(() => localStorage.getItem('daralfath-theme'))).toBe('light');          // the visitor's own choice is untouched
  await send('light');
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false);
});
