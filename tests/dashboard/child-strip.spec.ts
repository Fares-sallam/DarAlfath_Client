import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';
import { fakeFrames, lastMessage } from '../support/fakeFrames';

// «السلاسل والتصنيفات ← صفحات الأقسام» block 4: the strip of a page's sub-categories with their pictures. A switch per page (off by
// default), whether it moves by itself and how often, and one picture per sub-category; the live preview shows the unsaved choice and
// nothing is written until «حفظ». Hermetic: every Supabase call is answered here, writes are only recorded.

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
const NODES = [
  node('s1', { type: 'series', name_ar: 'سلسلة أ', slug: 'series-a', sort_web: 0 }),
  node('s2', { type: 'series', name_ar: 'سلسلة ب', slug: 'series-b', sort_web: 1 }),
  node('c1', { parent_id: 's1', name_ar: 'تصنيف 1', slug: 'cat-1', sort_web: 0, image_url: 'https://img.test/old.png' }),
  node('c2', { parent_id: 's1', name_ar: 'تصنيف 2', slug: 'cat-2', sort_web: 1 }),
];
const COUNTS = [
  { node_id: 's1', books_direct: 0, books_total: 3 }, { node_id: 's2', books_direct: 0, books_total: 0 },
  { node_id: 'c1', books_direct: 3, books_total: 3 }, { node_id: 'c2', books_direct: 0, books_total: 0 },
];

interface Write { method: string; url: string; body: any }

async function setUp(page: Page) {
  const writes: Write[] = [];
  await signInAsFakeOwner(page);
  await fakeFrames(page);
  await page.route('**/storage/v1/object/series-images/**', (route) => route.fulfill({ status: 200, json: { Key: 'series-images/x.png' } }));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url);
    if (rpc) return rpc[1] === 'catalog_node_counts' ? json(route, COUNTS) : route.fulfill({ status: 204, body: '' });
    if (url.includes('/rest/v1/catalog_nodes')) {
      if (get) return json(route, NODES);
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

/** The dashboard's switch is a label around a hidden checkbox: click the label, as a person does. */
const turn = (page: Page, label: string) => page.locator(`label[title="${label}"]`).click();
const fieldsOf = async (page: Page) => (await lastMessage(page, 'site'))?.nodePage?.fields;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64');

test('الشريط مقفول افتراضيًا، والتشغيل بيظهر في المعاينة قبل الحفظ، وبيتحفظ على الصفحة دي بس', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.goto('/catalog?tab=pages&node=s1');
  await expect(page.getByTestId('pages-children')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'إظهار شريط التصنيفات الفرعية' })).not.toBeChecked();
  await expect(page.getByTestId('child-strip-off-note')).toBeVisible();
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_show).toBe(false);

  await turn(page, 'إظهار شريط التصنيفات الفرعية');
  await expect(page.getByTestId('child-strip-off-note')).toHaveCount(0);
  await expect(page.getByTestId('pages-dirty')).toBeVisible();
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_show).toBe(true);
  // the defaults ride along: it moves by itself, every second
  expect(await fieldsOf(page)).toMatchObject({ child_strip_auto: true, child_strip_secs: 1 });
  expect(writes).toEqual([]);

  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].url).toContain('id=eq.s1');
  expect(writes[0].body).toEqual({ child_strip_show: true });
});

test('الحركة التلقائية والمدة: بتتبعت للمعاينة وبتتحفظ، وقيمة بره 1–10 مبتتحفظش', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.goto('/catalog?tab=pages&node=s1');
  await turn(page, 'إظهار شريط التصنيفات الفرعية');

  await page.getByTestId('field-child-secs').fill('4');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_secs).toBe(4);
  await page.getByTestId('field-child-secs').fill('0');
  await expect(page.getByTestId('child-secs-problem')).toBeVisible();
  await expect(page.getByTestId('pages-save')).toBeDisabled();
  await page.getByTestId('field-child-secs').fill('3');
  await expect(page.getByTestId('child-secs-problem')).toHaveCount(0);

  await turn(page, 'يتحرك لوحده');
  await expect.poll(async () => (await fieldsOf(page))?.child_strip_auto).toBe(false);
  await expect(page.getByTestId('field-child-secs')).toHaveCount(0);

  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toEqual({ child_strip_show: true, child_strip_auto: false, child_strip_secs: 3 });
});

test('صور التصنيفات: كل تصنيف بصورته، الرفع والإزالة بيظهروا في المعاينة، وبيتحفظوا على التصنيف نفسه', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.goto('/catalog?tab=pages&node=s1');
  const rows = page.getByTestId('child-picture-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('تصنيف 1');
  await expect(rows.nth(0)).toContainText('3 كتاب');
  await expect(rows.nth(0).locator('img')).toHaveAttribute('src', 'https://img.test/old.png');
  // an empty sub-category is told it will not show
  await expect(rows.nth(1).getByTestId('child-hidden-chip')).toContainText('مفيهوش كتب');
  await expect(page.getByTestId('pages-dirty')).toHaveCount(0);

  await page.getByTestId('child-picture-c2-file').setInputFiles({ name: 'c2.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('child-picture-c2-remove')).toBeVisible();
  await page.getByTestId('child-picture-c1-remove').click();
  await expect(page.getByTestId('pages-dirty')).toBeVisible();
  await expect.poll(async () => (await fieldsOf(page))?.child_images?.c2).toMatch(/series-images/);
  expect((await fieldsOf(page)).child_images.c1).toBeNull();
  expect(writes).toEqual([]);

  await page.getByTestId('pages-save').click();
  await expect.poll(() => writes.length).toBe(2);
  const byId = Object.fromEntries(writes.map((w) => [/id=eq\.([a-z0-9]+)/.exec(w.url)![1], w.body]));
  expect(byId.c1).toEqual({ image_url: null });
  expect(byId.c2.image_url).toMatch(/series-images/);
  expect(writes.every((w) => w.method === 'PATCH')).toBe(true);
  // the page itself (s1) was not touched: only the two sub-categories' pictures changed
  expect(writes.some((w) => w.url.includes('id=eq.s1'))).toBe(false);
});

test('«تراجع» بيرجّع الصور والتشغيل، وصفحة من غير تصنيفات بتقول إن مفيش شريط', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.goto('/catalog?tab=pages&node=s1');
  await turn(page, 'إظهار شريط التصنيفات الفرعية');
  await page.getByTestId('child-picture-c1-remove').click();
  await page.getByTestId('pages-reset').click();
  await expect(page.getByTestId('pages-dirty')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'إظهار شريط التصنيفات الفرعية' })).not.toBeChecked();
  await expect(page.getByTestId('child-picture-row').nth(0).locator('img')).toHaveAttribute('src', 'https://img.test/old.png');
  expect(writes).toEqual([]);

  await page.goto('/catalog?tab=pages&node=s2');
  await expect(page.getByTestId('child-none')).toBeVisible();
  await expect(page.getByTestId('child-picture-row')).toHaveCount(0);
});
