import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';
import { fakeFrames, lastMessage } from '../support/fakeFrames';

// «السلاسل والتصنيفات ← صفحات الأقسام» block 4, the «حجم الكروت» slider next to the seconds one: percent of the usual size, 60–160.
// Shown only while the strip is on, rides along with the live preview before «حفظ», is written ONLY when it was changed (so every older
// save keeps writing exactly what it wrote), and a value outside 60–160 blocks saving. Hermetic: every Supabase call is answered here,
// writes are only recorded.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const node = (id: string, over: Record<string, unknown> = {}) => ({
  id, parent_id: null, type: 'category', name_ar: id, name_en: null, slug: id, description_ar: null, description_en: null,
  image_url: null, icon: null, color: null, is_active: true, featured: false, show_web: true, show_app: true,
  sort_web: 0, sort_app: 0, show_in_menu_web: false, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, intro_media: 'auto', intro_image_url: null, intro_align: 'right', intro_font_px: 16,
  intro_pad_right: 0, intro_pad_left: 0, intro_text_pos: 'side', page_layout: 'auto', strips_limit: 12, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
});
const COUNTS = [
  { node_id: 's1', books_direct: 0, books_total: 3 }, { node_id: 's2', books_direct: 0, books_total: 0 },
  { node_id: 'c1', books_direct: 3, books_total: 3 }, { node_id: 'c2', books_direct: 0, books_total: 0 },
];

interface Write { method: string; url: string; body: any }

async function setUp(page: Page, s1: Record<string, unknown> = {}, s2: Record<string, unknown> = {}) {
  const writes: Write[] = [];
  const nodes = [
    node('s1', { type: 'series', name_ar: 'سلسلة أ', slug: 'series-a', sort_web: 0, ...s1 }),
    node('s2', { type: 'series', name_ar: 'سلسلة ب', slug: 'series-b', sort_web: 1, ...s2 }),
    node('c1', { parent_id: 's1', name_ar: 'تصنيف 1', slug: 'cat-1', sort_web: 0, image_url: 'https://img.test/old.png' }),
    node('c2', { parent_id: 's1', name_ar: 'تصنيف 2', slug: 'cat-2', sort_web: 1 }),
  ];
  await signInAsFakeOwner(page);
  await fakeFrames(page);
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url);
    if (rpc) return rpc[1] === 'catalog_node_counts' ? json(route, COUNTS) : route.fulfill({ status: 204, body: '' });
    if (url.includes('/rest/v1/catalog_nodes')) {
      if (get) return json(route, nodes);
      writes.push({ method: req.method(), url, body: req.method() === 'DELETE' ? null : req.postDataJSON() });
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rest/v1/product_nodes') && get) return json(route, []);
    if (url.includes('/rest/v1/menu_items') && get) return json(route, []);
    if (url.includes('/rest/v1/home_layout') && get) return json(route, []);
    if (url.includes('/rest/v1/store_departments') && get) return json(route, []);
    if (url.includes('/rest/v1/products') && get) return json(route, []);
    return route.fallback();
  });
  return { writes };
}

const turn = (page: Page, label: string) => page.locator(`label[title="${label}"]`).click();
const fieldsOf = async (page: Page) => (await lastMessage(page, 'site'))?.nodePage?.fields;
const sizeNumber = (page: Page) => page.getByTestId('field-child-size');
const sizeSlider = (page: Page) => page.getByRole('slider', { name: 'حجم الكروت' });
const ON = { child_strip_show: true };

test('المقبض موجود لما الشريط شغّال بس (بمدة الحركة شغّالة أو مقفولة)، وافتراضيه 100 والمدى 60–160 بخطوة 5', async ({ page }) => {
  await setUp(page);
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(page.getByTestId('pages-children')).toBeVisible();
  await expect(sizeNumber(page)).toHaveCount(0);
  await expect(sizeSlider(page)).toHaveCount(0);

  await turn(page, 'إظهار شريط التصنيفات الفرعية');
  await expect(sizeNumber(page)).toHaveValue('100');
  await expect(sizeSlider(page)).toHaveValue('100');
  await expect(sizeSlider(page)).toHaveAttribute('min', '60');
  await expect(sizeSlider(page)).toHaveAttribute('max', '160');
  await expect(sizeSlider(page)).toHaveAttribute('step', '5');
  await expect(sizeNumber(page)).toHaveAttribute('min', '60');
  await expect(sizeNumber(page)).toHaveAttribute('max', '160');
  await expect(page.getByTestId('field-child-secs')).toBeVisible();

  // it does not depend on the movement: with «يتحرك لوحده» off the seconds go away and the size stays
  await turn(page, 'يتحرك لوحده');
  await expect(page.getByTestId('field-child-secs')).toHaveCount(0);
  await expect(sizeNumber(page)).toBeVisible();

  await turn(page, 'إظهار شريط التصنيفات الفرعية');
  await expect(sizeNumber(page)).toHaveCount(0);
});

test('تشغيل الشريط من غير لمس الحجم: المعاينة بتشيل 100 والحفظ بيكتب التشغيل بس (زي ما كان بالظبط)', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.goto('/catalog?tab=pages&node=s1');
  await turn(page, 'إظهار شريط التصنيفات الفرعية');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(100);
  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({ child_strip_show: true });
});

test('تحريك الرقم والسلايدر: المعاينة بتتبعت قبل الحفظ، ومفيش كتابة لحد «حفظ»، والحفظ بيكتب الحجم بس', async ({ page }) => {
  const { writes } = await setUp(page, ON);
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(sizeNumber(page)).toHaveValue('100');
  await expect(page.getByTestId('pages-dirty')).toHaveCount(0);

  await sizeNumber(page).fill('80');
  await expect(sizeSlider(page)).toHaveValue('80');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(80);
  await expect(page.getByTestId('pages-dirty')).toBeVisible();

  await sizeSlider(page).fill('125');
  await expect(sizeNumber(page)).toHaveValue('125');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(125);
  // the rest of what the preview carries did not move
  expect(await fieldsOf(page)).toMatchObject({ child_strip_show: true, child_strip_auto: true, child_strip_secs: 1 });
  expect(writes).toEqual([]);

  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].method).toBe('PATCH');
  expect(writes[0].url).toContain('id=eq.s1');
  expect(writes[0].body).toEqual({ child_strip_size: 125 });
});

test('حدود 60–160: خارجها بيمنع الحفظ ويظهر سبب، وجوّاها (وعلى الحدود) بيسمح، والمعاينة دايمًا جوه الحدود', async ({ page }) => {
  const { writes } = await setUp(page, ON);
  await page.goto('/catalog?tab=pages&node=s1');
  const cases: [string, boolean, number][] = [
    ['59', false, 60], ['60', true, 60], ['61', true, 61], ['159', true, 159], ['160', true, 160], ['161', false, 160],
    ['0', false, 60], ['5', false, 60], ['1000', false, 160], ['-20', false, 60], ['', false, 60],
  ];
  for (const [typed, ok, shown] of cases) {
    await sizeNumber(page).fill(typed);
    await expect.poll(async () => (await fieldsOf(page))?.child_strip_size, { message: `typed "${typed}"` }).toBe(shown);
    if (ok) {
      await expect(page.getByTestId('child-size-problem'), `typed "${typed}"`).toHaveCount(0);
      await expect(page.getByTestId('pages-save'), `typed "${typed}"`).toBeEnabled();
    } else {
      await expect(page.getByTestId('child-size-problem'), `typed "${typed}"`).toBeVisible();
      await expect(page.getByTestId('pages-save'), `typed "${typed}"`).toBeDisabled();
    }
  }
  expect(writes).toEqual([]);
});

test('حجم غلط ممنوع يتحفظ حتى مع تغييرات تانية، وبعد التصحيح كل التغييرات بتتحفظ مع بعض بالمفاتيح اللي اتغيّرت بس', async ({ page }) => {
  const { writes } = await setUp(page, ON);
  await page.goto('/catalog?tab=pages&node=s1');
  await page.getByTestId('field-child-secs').fill('4');
  await sizeNumber(page).fill('300');
  await expect(page.getByTestId('pages-save')).toBeDisabled();
  expect(writes).toEqual([]);

  await sizeNumber(page).fill('70');
  await turn(page, 'يتحرك لوحده');
  await expect(page.getByTestId('pages-save')).toBeEnabled();
  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({ child_strip_auto: false, child_strip_secs: 4, child_strip_size: 70 });
});

test('حجم محفوظ (130): بيتفتح بيه من غير ما يتعلّم تعديل، تغيير مدة الحركة بس مبيكتبش الحجم، و«تراجع» بيرجّعه', async ({ page }) => {
  const { writes } = await setUp(page, { ...ON, child_strip_size: 130 });
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(sizeNumber(page)).toHaveValue('130');
  await expect(sizeSlider(page)).toHaveValue('130');
  await expect(page.getByTestId('pages-dirty')).toHaveCount(0);
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(130);

  await page.getByTestId('field-child-secs').fill('6');
  await expect(page.getByTestId('pages-dirty')).toBeVisible();
  await sizeNumber(page).fill('90');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(90);
  await page.getByTestId('pages-reset').click();
  await expect(page.getByTestId('pages-dirty')).toHaveCount(0);
  await expect(sizeNumber(page)).toHaveValue('130');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(130);
  expect(writes).toEqual([]);

  await page.getByTestId('field-child-secs').fill('6');
  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({ child_strip_secs: 6 });
});

test('كل صفحة بحجمها: الانتقال بين صفحتين بيعرض حجم كل واحدة، ومفيش حاجة بتتكتب', async ({ page }) => {
  const { writes } = await setUp(page, { ...ON, child_strip_size: 130 }, { ...ON, child_strip_size: 70 });
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(sizeNumber(page)).toHaveValue('130');
  await page.goto('/catalog?tab=pages&node=s2');
  await expect(sizeNumber(page)).toHaveValue('70');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_size).toBe(70);
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(sizeNumber(page)).toHaveValue('130');
  expect(writes).toEqual([]);
});

test('عمود مش موجود في قاعدة قديمة (الحجم غايب من الصف): بيتفتح على 100 ومبيكتبش حاجة', async ({ page }) => {
  const { writes } = await setUp(page, ON); // the fixture rows carry no child_strip_size at all
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(sizeNumber(page)).toHaveValue('100');
  await expect(page.getByTestId('pages-dirty')).toHaveCount(0);
  await expect(page.getByTestId('pages-save')).toBeDisabled(); // nothing changed, so nothing to save
  expect(writes).toEqual([]);
});
