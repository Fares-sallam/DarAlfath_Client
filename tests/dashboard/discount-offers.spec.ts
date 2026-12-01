import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «إدارة الكوبونات والخصم» ← «الخصومات والعروض»: a discount (a percentage, an amount, or «buy N get M free») on hand-picked books and/or
// on a section / series / category, for a period, on the website, the app or both. The page shows the draft on book cards before
// anything is saved. Hermetic: every Supabase call is answered here and writes are only recorded (the SQL itself is tested against
// the database, see supabase/migrations/20261224_discount_offers.sql).

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

const BOOKS = [
  { id: 'b1', title: 'كتاب النحو', author: 'مؤلف أ', cover_url: null, is_active: true, type: 'ورقي', price: 100 },
  { id: 'b2', title: 'كتاب الإملاء', author: 'مؤلف ب', cover_url: null, is_active: true, type: 'ورقي', price: 50 },
  { id: 'b3', title: 'كتاب التجويد', author: 'مؤلف ج', cover_url: null, is_active: true, type: 'ورقي', price: 30 },
  { id: 'b4', title: 'كتاب مخفي', author: null, cover_url: null, is_active: false, type: 'ورقي', price: 20 },
];
// the series s1 holds the first two books and its category c1 the third (so the series covers all three)
const NODE_BOOKS: Record<string, string[]> = { s1: ['b1', 'b2', 'b3'], c1: ['b3'], s2: [] };

const node = (id: string, over: Record<string, unknown> = {}) => ({
  id, parent_id: null, type: 'category', name_ar: id, name_en: null, slug: id, description_ar: null, description_en: null,
  image_url: null, icon: null, color: null, is_active: true, featured: false, show_web: true, show_app: true,
  sort_web: 0, sort_app: 0, show_in_menu_web: false, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  legacy_table: null, legacy_id: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
});
const NODES = [
  node('s1', { type: 'series', name_ar: 'سلسلة اللغة العربية', slug: 'arabic', sort_web: 0 }),
  node('c1', { parent_id: 's1', name_ar: 'التجويد', slug: 'tajweed', sort_web: 0 }),
  node('s2', { type: 'series', name_ar: 'سلسلة فارغة', slug: 'empty', sort_web: 1 }),
];
const COUNTS = [
  { node_id: 's1', books_direct: 2, books_total: 3 }, { node_id: 'c1', books_direct: 1, books_total: 1 }, { node_id: 's2', books_direct: 0, books_total: 0 },
];

const offerRow = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: id, kind: 'percent', value: 20, buy_qty: null, get_qty: null, get_discount: null, same_product_only: true, include_digital: false,
  allow_coupon: true, channel: 'all', country_id: null, starts_at: iso(-1), ends_at: iso(10), is_active: true, created_at: '2026-11-30T00:00:00Z',
  discount_offer_targets: [{ product_id: 'b1', node_id: null }, { product_id: null, node_id: 's1' }], ...over,
});

interface Write { method: string; url: string; body: any }
interface Rpc { name: string; body: any }

async function setUp(page: Page, offers: unknown[] | 'missing') {
  const writes: Write[] = [];
  const rpcs: Rpc[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url);
    if (rpc) {
      const body = req.postDataJSON();
      rpcs.push({ name: rpc[1], body });
      if (rpc[1] === 'catalog_node_counts') return json(route, COUNTS);
      if (rpc[1] === 'save_discount_offer') return json(route, 'new-offer-id');
      if (rpc[1] === 'offer_preview') {
        const ids = new Set<string>(body.p_product_ids ?? []);
        for (const n of body.p_node_ids ?? []) for (const b of NODE_BOOKS[n] ?? []) ids.add(b);
        return json(route, BOOKS.filter((b) => ids.has(b.id) && b.is_active).map((b) => {
          const cur = b.price;
          const next = body.p_kind === 'percent' ? Math.max(Math.round(cur * (1 - body.p_value / 100) * 100) / 100, 1)
            : body.p_kind === 'amount' ? Math.max(cur - body.p_value, 1) : cur;
          return {
            product_id: b.id, title: b.title, cover_url: null, variant_id: `v-${b.id}`, variant_name: 'ورقي', is_digital: false,
            list_price: cur, current_price: cur, new_price: Math.min(cur, next),
          };
        }));
      }
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rest/v1/discount_offers')) {
      if (get) {
        return offers === 'missing'
          ? json(route, { code: 'PGRST205', message: "Could not find the table 'public.discount_offers' in the schema cache" }, 404)
          : json(route, offers);
      }
      writes.push({ method: req.method(), url, body: req.method() === 'DELETE' ? null : req.postDataJSON() });
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rest/v1/catalog_nodes') && get) return json(route, NODES);
    if (url.includes('/rest/v1/products') && get) return json(route, BOOKS);
    if (url.includes('/rest/v1/coupons') && get) return json(route, []);
    return route.fallback();
  });
  return { writes, rpcs };
}

const saved = (rpcs: Rpc[]) => rpcs.filter((r) => r.name === 'save_discount_offer');

test('الصفحة اسمها «إدارة الكوبونات والخصم»، وفيها تبويبين، والافتراضي كوبونات الخصم', async ({ page }) => {
  await setUp(page, []);
  await page.goto('/coupons');
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'إدارة الكوبونات والخصم' })).toHaveCount(1);
  await expect(page.getByTestId('coupons-tab-codes')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('coupons-tab-offers')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('link', { name: 'إدارة الكوبونات والخصم' }).first()).toBeVisible();
  await expect(page.getByTestId('offers-tab')).toHaveCount(0);

  await page.getByTestId('coupons-tab-offers').click();
  await expect(page).toHaveURL(/tab=offers/);
  await expect(page.getByTestId('offers-tab')).toBeVisible();
  await page.getByTestId('coupons-tab-codes').click();
  await expect(page).not.toHaveURL(/tab=offers/);
  await expect(page.getByTestId('offers-tab')).toHaveCount(0);
});

test('القائمة: كل عرض بحالته من مدته، والعدّادات بتفلتر', async ({ page }) => {
  await setUp(page, [
    offerRow('جاري', {}),
    offerRow('قادم', { starts_at: iso(5), ends_at: iso(9), kind: 'amount', value: 10 }),
    offerRow('منتهي', { starts_at: iso(-9), ends_at: iso(-2) }),
    offerRow('موقوف', { is_active: false }),
    offerRow('اشتري', { kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, get_discount: 100, same_product_only: true, ends_at: null, channel: 'web', allow_coupon: false, discount_offer_targets: [{ product_id: null, node_id: 's1' }] }),
  ]);
  await page.goto('/coupons?tab=offers');
  const card = (name: string) => page.getByTestId('offer-card').filter({ has: page.getByTestId('offer-name').getByText(name, { exact: true }) });
  await expect(page.getByTestId('offer-card')).toHaveCount(5);

  await expect(card('جاري').getByTestId('offer-status')).toHaveText('جاري');
  await expect(card('جاري').getByTestId('offer-headline')).toHaveText('خصم 20٪');
  await expect(card('جاري').getByTestId('offer-targets-summary')).toHaveText('كتاب واحد + عنصر واحد من الكتالوج');
  await expect(card('قادم').getByTestId('offer-status')).toHaveText('قادم');
  await expect(card('قادم').getByTestId('offer-headline')).toContainText('خصم 10');
  await expect(card('منتهي').getByTestId('offer-status')).toHaveText('منتهي');
  await expect(card('موقوف').getByTestId('offer-status')).toHaveText('موقوف');
  await expect(card('اشتري').getByTestId('offer-headline')).toContainText('اشتري 2 وخذ 1 مجانًا');
  await expect(card('اشتري').getByTestId('offer-headline')).toContainText('على نفس الكتاب');
  await expect(card('اشتري').getByTestId('offer-channel')).toHaveText('الموقع فقط');
  await expect(card('اشتري').getByTestId('offer-period')).toContainText('بدون نهاية');
  // the coupon choice shows on every card
  await expect(card('اشتري').getByTestId('offer-no-coupon')).toHaveText('بدون كوبون');
  await expect(card('جاري').getByTestId('offer-coupon-allowed')).toHaveText('يسمح بالكوبون');

  await expect(page.getByTestId('offers-card-running')).toContainText('2'); // «جاري» and «اشتري» (no end)
  await expect(page.getByTestId('offers-card-ended')).toContainText('1');
  await page.getByTestId('offers-card-ended').click();
  await expect(page.getByTestId('offer-card')).toHaveCount(1);
  await expect(card('منتهي')).toBeVisible();
  await page.getByTestId('offers-card-ended').click();
  await expect(page.getByTestId('offer-card')).toHaveCount(5);
});

test('خصم نسبة على سلسلة كاملة: المعاينة على الكروت قبل الحفظ، والحفظ بالنسبة والمدة والقناة', async ({ page }) => {
  const { rpcs } = await setUp(page, []);
  await page.goto('/coupons?tab=offers');
  await expect(page.getByTestId('offers-empty')).toBeVisible();
  await page.getByTestId('offers-add').click();
  await expect(page.getByTestId('offer-editor')).toBeVisible();
  await expect(page.getByTestId('offer-preview-empty')).toBeVisible();

  await page.getByTestId('offer-field-name').fill('خصم الجمعة البيضاء');
  await page.getByTestId('offer-field-value').fill('20');
  // choosing the series: it covers its own books and everything under it
  await page.getByTestId('offer-node-row').filter({ hasText: 'سلسلة اللغة العربية' }).click();
  await expect(page.getByTestId('offer-node-chip')).toHaveCount(1);

  await expect(page.getByTestId('offer-preview-count')).toContainText('خصم 20٪');
  await expect(page.getByTestId('offer-preview-count')).toContainText('3 كتب');
  const tiles = page.getByTestId('offer-preview-tile');
  await expect(tiles).toHaveCount(3);
  const nahw = tiles.filter({ hasText: 'كتاب النحو' });
  await expect(nahw.getByTestId('offer-preview-badge')).toHaveText('-20٪');
  await expect(nahw.getByTestId('offer-preview-after')).toContainText('80');
  await expect(nahw.getByTestId('offer-preview-before')).toHaveText('100');
  // nothing is saved by looking
  expect(saved(rpcs)).toHaveLength(0);

  await page.getByTestId('offer-channel-web').click();
  await expect(page.getByTestId('offer-channel-warning')).toBeVisible();
  await page.getByTestId('offer-channel-all').click();
  await expect(page.getByTestId('offer-channel-warning')).toHaveCount(0);
  await page.getByTestId('offer-ends').fill('2099-12-31T23:59');

  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(1);
  const body = saved(rpcs)[0].body;
  expect(body.p_id).toBeNull();
  expect(body.p_node_ids).toEqual(['s1']);
  expect(body.p_product_ids).toEqual([]);
  expect(body.p_data).toMatchObject({ name: 'خصم الجمعة البيضاء', kind: 'percent', value: 20, buy_qty: null, get_qty: null, channel: 'all', is_active: true, include_digital: false });
  expect(body.p_data.ends_at).toBe(new Date('2099-12-31T23:59').toISOString());
  await expect(page.getByTestId('offer-editor')).toHaveCount(0);
});

test('خصم بمبلغ على كتب بعينها: البحث والإضافة والإزالة، وإضافة كل النتائج', async ({ page }) => {
  const { rpcs } = await setUp(page, []);
  await page.goto('/coupons?tab=offers');
  await page.getByTestId('offers-add').click();
  await page.getByTestId('offer-kind-amount').click();
  await page.getByTestId('offer-field-name').fill('عشرة جنيه');
  await page.getByTestId('offer-field-value').fill('10');

  // the hidden book never shows up; picking by name
  await expect(page.getByTestId('offer-book-result')).toHaveCount(3);
  await page.getByTestId('offer-book-search').fill('الإملاء');
  await expect(page.getByTestId('offer-book-result')).toHaveCount(1);
  await page.getByTestId('offer-book-result').click();
  await expect(page.getByTestId('offer-book-chip')).toHaveCount(1);
  await expect(page.getByTestId('offer-preview-tile')).toHaveCount(1);
  await expect(page.getByTestId('offer-preview-after')).toContainText('40'); // 50 - 10
  await expect(page.getByTestId('offer-preview-badge')).toHaveText('-20٪');

  await page.getByTestId('offer-book-search').fill('كتاب');
  await page.getByTestId('offer-add-all-results').click();
  await expect(page.getByTestId('offer-book-chip')).toHaveCount(3);
  await page.getByRole('button', { name: 'إزالة كتاب التجويد' }).click();
  await expect(page.getByTestId('offer-book-chip')).toHaveCount(2);

  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(1);
  expect(saved(rpcs)[0].body.p_product_ids.sort()).toEqual(['b1', 'b2']);
  expect(saved(rpcs)[0].body.p_data).toMatchObject({ kind: 'amount', value: 10 });
});

test('اشتري واحصل: العدد من عندك، والنسخة التالية مجانًا أو بخصم، على نفس الكتاب، والمثال بالأرقام', async ({ page }) => {
  const { rpcs } = await setUp(page, []);
  await page.goto('/coupons?tab=offers');
  await page.getByTestId('offers-add').click();
  await page.getByTestId('offer-kind-buy_get').click();
  await expect(page.getByTestId('offer-field-value')).toHaveCount(0);
  await page.getByTestId('offer-field-name').fill('اشتري 2 وخد التالت');
  await page.getByTestId('offer-node-row').filter({ hasText: 'سلسلة اللغة العربية' }).click();

  // the defaults: buy 2, get 1, free, on the same book
  await expect(page.getByTestId('offer-field-buy')).toHaveValue('2');
  await expect(page.getByTestId('offer-field-get')).toHaveValue('1');
  await expect(page.getByTestId('offer-field-discount')).toHaveValue('100');
  await expect(page.getByRole('checkbox', { name: 'على نفس الكتاب فقط' })).toBeChecked();
  await expect(page.getByTestId('offer-preview-count')).toContainText('اشتري 2 وخذ 1 مجانًا');
  // 3 copies of the cheapest covered book (30) cost 60 instead of 90
  await expect(page.getByTestId('offer-preview-example')).toContainText('3 نسخ من نفس الكتاب');
  await expect(page.getByTestId('offer-preview-example')).toContainText('60 ج.م بدل 90 ج.م');
  await expect(page.getByTestId('offer-preview-badge')).toHaveCount(0);

  // any number: buy 5, the sixth at half price (5 x 30 + 15 = 165 instead of 180)
  await page.getByTestId('offer-field-buy').fill('5');
  await page.getByTestId('offer-discount-preset-50').click();
  await expect(page.getByTestId('offer-field-discount')).toHaveValue('50');
  await expect(page.getByTestId('offer-preview-count')).toContainText('اشتري 5 وخذ 1 بخصم 50٪');
  await expect(page.getByTestId('offer-preview-example')).toContainText('6 نسخ');
  await expect(page.getByTestId('offer-preview-example')).toContainText('165 ج.م بدل 180 ج.م');

  // buy 2, the third at 20% off (30 + 30 + 24 = 84)
  await page.getByTestId('offer-field-buy').fill('2');
  await page.getByTestId('offer-field-discount').fill('20');
  await expect(page.getByTestId('offer-preview-count')).toContainText('اشتري 2 وخذ 1 بخصم 20٪');
  await expect(page.getByTestId('offer-preview-example')).toContainText('84 ج.م بدل 90 ج.م');

  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(1);
  expect(saved(rpcs)[0].body.p_data).toMatchObject({
    kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1, get_discount: 20, same_product_only: true, allow_coupon: true,
  });
  expect(saved(rpcs)[0].body.p_node_ids).toEqual(['s1']);
});

test('اشتري واحصل: خلط كتب مختلفة اختياري، والنسبة لازم تكون بين 1 و100', async ({ page }) => {
  const { rpcs } = await setUp(page, []);
  await page.goto('/coupons?tab=offers');
  await page.getByTestId('offers-add').click();
  await page.getByTestId('offer-kind-buy_get').click();
  await page.getByTestId('offer-field-name').fill('خلط');
  await page.getByTestId('offer-node-row').filter({ hasText: 'سلسلة اللغة العربية' }).click();

  await page.getByTestId('offer-field-discount').fill('120');
  await page.getByTestId('offer-save').click();
  await expect(page.getByTestId('offer-problem')).toContainText('بين 1 و100');
  expect(saved(rpcs)).toHaveLength(0);
  await page.getByTestId('offer-field-discount').fill('0');
  await page.getByTestId('offer-save').click();
  await expect(page.getByTestId('offer-problem')).toContainText('بين 1 و100');
  await page.getByTestId('offer-field-buy').fill('51');
  await page.getByTestId('offer-field-discount').fill('100');
  await page.getByTestId('offer-save').click();
  await expect(page.getByTestId('offer-problem')).toContainText('1 إلى 50');
  expect(saved(rpcs)).toHaveLength(0);

  await page.getByTestId('offer-field-buy').fill('50');
  await page.locator('label[title="على نفس الكتاب فقط"]').click();
  await expect(page.getByRole('checkbox', { name: 'على نفس الكتاب فقط' })).not.toBeChecked();
  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(1);
  expect(saved(rpcs)[0].body.p_data).toMatchObject({ buy_qty: 50, get_discount: 100, same_product_only: false });
});

test('الكوبون مع العرض: مسموح افتراضيًا، وبيتقفل بمفتاح، والاختيار بيتحفظ وبيظهر على الكارت', async ({ page }) => {
  const { rpcs } = await setUp(page, [offerRow('قديم', { allow_coupon: false })]);
  await page.goto('/coupons?tab=offers');
  await page.getByTestId('offers-add').click();
  await page.getByTestId('offer-field-name').fill('بدون كوبون');
  await page.getByTestId('offer-field-value').fill('15');
  await page.getByTestId('offer-book-result').first().click();

  const choice = page.getByTestId('offer-coupon-choice');
  await expect(choice.getByRole('checkbox', { name: 'يسمح باستخدام كوبون مع العرض' })).toBeChecked();
  await expect(page.getByTestId('offer-coupon-hint')).toContainText('يقدر يكتب كود كوبون');
  await choice.locator('label[title="يسمح باستخدام كوبون مع العرض"]').click();
  await expect(choice.getByRole('checkbox', { name: 'يسمح باستخدام كوبون مع العرض' })).not.toBeChecked();
  await expect(page.getByTestId('offer-coupon-hint')).toContainText('كوبون الطلب كله');
  await expect(page.getByTestId('offer-coupon-hint')).toContainText('كوبون كتاب بعينه');

  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(1);
  expect(saved(rpcs)[0].body.p_data.allow_coupon).toBe(false);

  // an existing offer opens with its own choice, and a copy keeps it
  await page.getByTestId('offer-card').filter({ hasText: 'قديم' }).getByTestId('offer-edit').click();
  await expect(page.getByTestId('offer-coupon-choice').getByRole('checkbox')).not.toBeChecked();
});

test('التحقق: بدون اسم أو قيمة أو شيء يشمله العرض ما يتحفظش، وكل مشكلة بتتقال', async ({ page }) => {
  const { rpcs } = await setUp(page, []);
  await page.goto('/coupons?tab=offers');
  await page.getByTestId('offers-add').click();
  await page.getByTestId('offer-save').click();
  await expect(page.getByTestId('offer-problems')).toBeVisible();
  await expect(page.getByTestId('offer-problem')).toHaveCount(3); // name, value, targets
  expect(saved(rpcs)).toHaveLength(0);

  await page.getByTestId('offer-field-name').fill('عرض');
  await page.getByTestId('offer-field-value').fill('120');
  await page.getByTestId('offer-book-result').first().click();
  await expect(page.getByTestId('offer-problem')).toHaveCount(1);
  await expect(page.getByTestId('offer-problem')).toContainText('95');
  await page.getByTestId('offer-save').click();
  expect(saved(rpcs)).toHaveLength(0);

  await page.getByTestId('offer-field-value').fill('15');
  await page.getByTestId('offer-ends').fill('2000-01-01T00:00');
  await page.getByTestId('offer-save').click();
  await expect(page.getByTestId('offer-problem')).toContainText('بعد البداية');
  expect(saved(rpcs)).toHaveLength(0);
});

test('التعديل والتشغيل والإيقاف والحذف', async ({ page }) => {
  const { writes, rpcs } = await setUp(page, [offerRow('عرض قديم'), offerRow('عرض تاني', { kind: 'buy_get', value: null, buy_qty: 2, get_qty: 1 })]);
  await page.goto('/coupons?tab=offers');
  const first = page.getByTestId('offer-card').filter({ hasText: 'عرض قديم' });

  // edit: opens with its own data, saves with its id
  await first.getByTestId('offer-edit').click();
  await expect(page.getByTestId('offer-field-name')).toHaveValue('عرض قديم');
  await expect(page.getByTestId('offer-field-value')).toHaveValue('20');
  await expect(page.getByTestId('offer-book-chip')).toHaveCount(1);
  await expect(page.getByTestId('offer-node-chip')).toHaveCount(1);
  await page.getByTestId('offer-field-value').fill('25');
  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(1);
  expect(saved(rpcs)[0].body.p_id).toBe('عرض قديم');
  expect(saved(rpcs)[0].body.p_data.value).toBe(25);
  expect(saved(rpcs)[0].body.p_product_ids).toEqual(['b1']);
  expect(saved(rpcs)[0].body.p_node_ids).toEqual(['s1']);
  expect(saved(rpcs)[0].body.p_data.allow_coupon).toBe(true);

  // a copy starts paused and without an id
  await first.getByTestId('offer-copy').click();
  await expect(page.getByTestId('offer-field-name')).toHaveValue('عرض قديم (نسخة)');
  await page.getByTestId('offer-save').click();
  await expect.poll(() => saved(rpcs).length).toBe(2);
  expect(saved(rpcs)[1].body.p_id).toBeNull();
  expect(saved(rpcs)[1].body.p_data.is_active).toBe(false);

  // switch off
  await first.locator('label[title="إيقاف العرض"]').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ method: 'PATCH', body: { is_active: false } });
  expect(writes[0].url).toContain('id=eq.');

  // delete asks first
  await first.getByTestId('offer-delete').click();
  await expect(first.getByTestId('offer-delete-confirm')).toBeVisible();
  expect(writes.filter((w) => w.method === 'DELETE')).toHaveLength(0);
  await first.getByRole('button', { name: 'إلغاء' }).click();
  await expect(first.getByTestId('offer-delete-confirm')).toHaveCount(0);
  await first.getByTestId('offer-delete').click();
  await first.getByTestId('offer-delete-yes').click();
  await expect.poll(() => writes.filter((w) => w.method === 'DELETE').length).toBe(1);
});

test('لو جداول الخصومات لسه ما اتفعّلتش: رسالة واضحة والإضافة مقفولة، والكوبونات شغّالة', async ({ page }) => {
  await setUp(page, 'missing');
  await page.goto('/coupons?tab=offers');
  await expect(page.getByTestId('offers-setup-missing')).toBeVisible();
  await expect(page.getByTestId('offers-add')).toBeDisabled();
  await expect(page.getByTestId('offers-error')).toHaveCount(0);
  await page.getByTestId('coupons-tab-codes').click();
  await expect(page.getByRole('button', { name: 'إضافة كوبون' })).toBeVisible();
});
