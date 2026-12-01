import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';
import { fakeFrames, lastMessage } from '../support/fakeFrames';

// «إدارة الكتب ← ترتيب الكتب»: every book with its number, a number typed (or the arrows) moves the book there and pushes the others
// down, the unsaved order is drawn on the real website, and «حفظ الترتيب» sends the WHOLE list in one call. Hermetic: every Supabase call is
// answered here, writes are only recorded.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

// five books; by title they run أ، ب، ت، ث، ج
const BOOKS = [
  { id: 'b1', title: 'أ كتاب', author: 'مؤلف ١', cover_url: null, is_active: true, type: 'ورقي' },
  { id: 'b2', title: 'ب كتاب', author: 'مؤلف ٢', cover_url: null, is_active: true, type: 'ورقي' },
  { id: 'b3', title: 'ت كتاب', author: 'مؤلف ٣', cover_url: null, is_active: true, type: 'ورقي' },
  { id: 'b4', title: 'ث كتاب', author: 'مؤلف ٤', cover_url: null, is_active: false, type: 'ورقي' },
  { id: 'b5', title: 'ج كتاب', author: 'مؤلف ٥', cover_url: null, is_active: true, type: 'ورقي' },
];
const node = (id: string, over: Record<string, unknown> = {}) => ({
  id, parent_id: null, type: 'category', name_ar: id, name_en: null, slug: id, description_ar: null, description_en: null,
  image_url: null, icon: null, color: null, is_active: true, featured: false, show_web: true, show_app: true,
  sort_web: 0, sort_app: 0, show_in_menu_web: false, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 12, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
});
const NODES = [node('s1', { type: 'series', name_ar: 'سلسلة أ', slug: 'series-a' }), node('c1', { parent_id: 's1', name_ar: 'تصنيف 1', slug: 'cat-1' })];

interface Call { ids: string[] }

async function setUp(page: Page, saved: { product_id: string; display_rank: number }[] = [], failWith?: string) {
  const calls: Call[] = [];
  let rows = saved;
  await signInAsFakeOwner(page);
  await fakeFrames(page);
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const get = req.method() === 'GET' || req.method() === 'HEAD';
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url);
    if (rpc) {
      if (rpc[1] === 'set_book_display_order') {
        if (failWith) return json(route, { message: failWith, code: '42501' }, 403);
        const ids = (req.postDataJSON() as { p_ids: string[] }).p_ids;
        calls.push({ ids });
        rows = ids.map((product_id, i) => ({ product_id, display_rank: i + 1 }));
        return json(route, ids.length);
      }
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rest/v1/book_display_order') && get) return json(route, rows);
    if (url.includes('/rest/v1/catalog_nodes') && get) return json(route, NODES);
    if (/\/rest\/v1\/products(\?|$)/.test(url) && get) return json(route, BOOKS);
    if (get && /\/rest\/v1\/(product_nodes|menu_items|home_layout|store_departments)/.test(url)) return json(route, []);
    return route.fallback();
  });
  return { calls };
}

const rowIds = (page: Page) => page.getByTestId('order-row').evaluateAll((els) => els.map((el) => el.getAttribute('data-book-id')));
const rankOf = (page: Page, id: string) => page.locator(`[data-testid="order-row"][data-book-id="${id}"]`).getByTestId('rank-input');
const type = async (page: Page, id: string, value: string) => {
  const box = rankOf(page, id);
  await box.fill(value);
  await box.press('Enter');
};
const draftSent = async (page: Page) => (await lastMessage(page, 'site'))?.bookOrder;

test('الصفحة في إدارة الكتب: تبويبان، وكل الكتب أبجديًا لحد ما تترقّم، والمعاينة من غير تعديل', async ({ page }) => {
  await setUp(page);
  await page.goto('/books/order');
  await expect(page.getByTestId('books-tabs')).toBeVisible();
  await expect(page.getByTestId('books-tab-order')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('order-row')).toHaveCount(5);
  expect(await rowIds(page)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5']);
  await expect(rankOf(page, 'b3')).toHaveValue('3');
  await expect(page.getByTestId('order-fresh')).toBeVisible();
  await expect(page.getByTestId('order-dirty')).toHaveCount(0);
  await expect.poll(() => draftSent(page)).toBeNull();
  // the inactive book is marked, and the other tab goes back to the list
  await expect(page.locator('[data-book-id="b4"]').getByText('غير مفعّل')).toBeVisible();
  await page.getByTestId('books-tab-list').click();
  await expect(page).toHaveURL(/\/books$/);
});

test('كتابة رقم بتنقل الكتاب هناك وباقي الكتب بتتزحزح، والمعاينة بتشوفه قبل الحفظ، والحفظ بيبعت القايمة كلها مرة واحدة', async ({ page }) => {
  const { calls } = await setUp(page);
  await page.goto('/books/order');
  await expect(page.getByTestId('order-row')).toHaveCount(5);

  await type(page, 'b4', '1');
  expect(await rowIds(page)).toEqual(['b4', 'b1', 'b2', 'b3', 'b5']);
  await expect(page.getByTestId('order-dirty')).toBeVisible();
  await expect.poll(() => draftSent(page)).toEqual({ b4: 1, b1: 2, b2: 3, b3: 4, b5: 5 });
  expect(calls).toEqual([]);

  await page.getByTestId('order-save').click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].ids).toEqual(['b4', 'b1', 'b2', 'b3', 'b5']);
  await expect(page.getByTestId('order-dirty')).toHaveCount(0);
  expect(await rowIds(page)).toEqual(['b4', 'b1', 'b2', 'b3', 'b5']);
  await expect(page.getByTestId('order-fresh')).toHaveCount(0);
  await expect.poll(() => draftSent(page)).toBeNull();
});

test('الأرقام العربية بتتقرا، ورقم غلط بيرجع للقديم، ورقم أكبر من العدد بيخلّي الكتاب آخر واحد', async ({ page }) => {
  const { calls } = await setUp(page);
  await page.goto('/books/order');
  await type(page, 'b1', '٣');
  expect(await rowIds(page)).toEqual(['b2', 'b3', 'b1', 'b4', 'b5']);

  await type(page, 'b2', 'abc');
  await expect(rankOf(page, 'b2')).toHaveValue('1');
  await type(page, 'b2', '0');
  await expect(rankOf(page, 'b2')).toHaveValue('1');
  expect(await rowIds(page)).toEqual(['b2', 'b3', 'b1', 'b4', 'b5']);

  await type(page, 'b2', '99');
  expect(await rowIds(page)).toEqual(['b3', 'b1', 'b4', 'b5', 'b2']);
  expect(calls).toEqual([]);
});

/** Drops a row's grip above or below another row (the top or the bottom quarter of it). */
async function dragOnto(page: Page, id: string, onto: string, zone: 'before' | 'after') {
  const row = page.locator(`[data-testid="order-row"][data-book-id="${onto}"]`);
  const box = (await row.boundingBox())!;
  await page.locator(`[data-testid="order-row"][data-book-id="${id}"]`).getByTestId('drag-handle')
    .dragTo(row, { targetPosition: { x: box.width / 2, y: zone === 'before' ? 4 : box.height - 4 } });
}

test('السحب بالمقبض بدل الأسهم: فوق الكتاب أو تحته، والمقبض بالكيبورد، وتراجع بيرجع المحفوظ', async ({ page }) => {
  await setUp(page, BOOKS.map((b, i) => ({ product_id: b.id, display_rank: i + 1 })));
  await page.goto('/books/order');
  await expect(page.getByTestId('order-row')).toHaveCount(5);
  await expect(page.getByTestId('order-undo')).toBeDisabled();
  // the arrows are gone: every row has a grip instead
  await expect(page.getByTestId('order-up')).toHaveCount(0);
  await expect(page.getByTestId('order-down')).toHaveCount(0);
  await expect(page.getByTestId('drag-handle')).toHaveCount(5);

  await dragOnto(page, 'b3', 'b1', 'before');
  expect(await rowIds(page)).toEqual(['b3', 'b1', 'b2', 'b4', 'b5']);
  await expect(page.locator('[data-book-id="b3"]').getByTestId('chip-was')).toHaveText('كان 3');
  await expect(rankOf(page, 'b3')).toHaveValue('1');
  await expect(page.getByTestId('order-dirty')).toBeVisible();
  await expect.poll(() => draftSent(page)).toEqual({ b3: 1, b1: 2, b2: 3, b4: 4, b5: 5 });

  await dragOnto(page, 'b1', 'b5', 'after');
  expect(await rowIds(page)).toEqual(['b3', 'b2', 'b4', 'b5', 'b1']);

  // the keyboard works on the grip too: focus it, then the up and down arrows
  const grip = page.locator('[data-book-id="b2"]').getByTestId('drag-handle');
  await grip.focus();
  await grip.press('ArrowUp');
  expect(await rowIds(page)).toEqual(['b2', 'b3', 'b4', 'b5', 'b1']);

  await page.getByTestId('order-undo').click();
  expect(await rowIds(page)).toEqual(['b1', 'b2', 'b3', 'b4', 'b5']);
  await expect(page.getByTestId('order-dirty')).toHaveCount(0);
});

test('السحب وفيه فلتر: المكان بيتحسب في القايمة كلها مش في اللي ظاهر بس', async ({ page }) => {
  // b3 is number 1 and b1 number 2; the others have no number, and only they are shown
  const { calls } = await setUp(page, [{ product_id: 'b3', display_rank: 1 }, { product_id: 'b1', display_rank: 2 }]);
  await page.goto('/books/order');
  await expect(page.getByTestId('order-row')).toHaveCount(5);
  await page.getByTestId('order-show-unnumbered').click();
  expect(await rowIds(page)).toEqual(['b2', 'b4', 'b5']);
  await dragOnto(page, 'b5', 'b2', 'before');
  expect(await rowIds(page)).toEqual(['b5', 'b2', 'b4']);
  await page.getByTestId('order-show-all').click();
  expect(await rowIds(page)).toEqual(['b3', 'b1', 'b5', 'b2', 'b4']);
  await page.getByTestId('order-save').click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].ids).toEqual(['b3', 'b1', 'b5', 'b2', 'b4']);
});

test('كتب جديدة من غير رقم: بتيجي بعد المرقّمة، وفيه تنبيه وفلتر، والحفظ بيرقّمها', async ({ page }) => {
  // b3 is number 1, b1 is number 2; the other three were added after the last save
  const { calls } = await setUp(page, [{ product_id: 'b3', display_rank: 1 }, { product_id: 'b1', display_rank: 2 }]);
  await page.goto('/books/order');
  await expect(page.getByTestId('order-row')).toHaveCount(5);
  expect(await rowIds(page)).toEqual(['b3', 'b1', 'b2', 'b4', 'b5']);
  await expect(page.getByTestId('order-new-books')).toContainText('3 كتب جديدة');
  await expect(page.getByTestId('chip-unnumbered')).toHaveCount(3);
  await page.getByTestId('order-show-unnumbered').click();
  expect(await rowIds(page)).toEqual(['b2', 'b4', 'b5']);
  await page.getByTestId('order-show-all').click();
  // nothing was edited, but the new books still need their numbers: saving is open
  await expect(page.getByTestId('order-dirty')).toHaveCount(0);
  await page.getByTestId('order-save').click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].ids).toEqual(['b3', 'b1', 'b2', 'b4', 'b5']);
  await expect(page.getByTestId('order-new-books')).toHaveCount(0);
});

test('البحث بالاسم أو المؤلف، والأرقام بتفضل أرقامها في كل الكتب', async ({ page }) => {
  await setUp(page);
  await page.goto('/books/order');
  await page.getByTestId('order-search').fill('ت كتاب');
  expect(await rowIds(page)).toEqual(['b3']);
  await expect(rankOf(page, 'b3')).toHaveValue('3');
  await page.getByTestId('order-search').fill('مؤلف ٥');
  expect(await rowIds(page)).toEqual(['b5']);
  await page.getByTestId('order-search').fill('مفيش كتاب بالاسم ده');
  await expect(page.getByTestId('order-empty')).toBeVisible();
});

test('المعاينة: بتفتح كل الكتب أو صفحة قسم/سلسلة/تصنيف', async ({ page }) => {
  await setUp(page);
  await page.goto('/books/order');
  await expect.poll(async () => (await lastMessage(page, 'site'))?.navigate).toBe('/books');
  await page.getByTestId('order-target').selectOption('s1');
  await expect.poll(async () => (await lastMessage(page, 'site'))?.navigate).toBe('/books?series=s1');
  await page.getByTestId('order-target').selectOption('c1');
  await expect.poll(async () => (await lastMessage(page, 'site'))?.navigate).toBe('/books?node=c1');
});

test('إلغاء كل الأرقام: بيسأل الأول، وبيبعت قايمة فاضية', async ({ page }) => {
  const { calls } = await setUp(page, [{ product_id: 'b2', display_rank: 1 }]);
  await page.goto('/books/order');
  page.once('dialog', (d) => void d.dismiss());
  await page.getByTestId('order-clear').click();
  expect(calls).toEqual([]);
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('order-clear').click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].ids).toEqual([]);
  await expect(page.getByTestId('order-clear')).toHaveCount(0);
  await expect(page.getByTestId('order-fresh')).toBeVisible();
});

test('لو الحفظ اتمنع: بيقول ليه، والتعديل يفضل مش محفوظ', async ({ page }) => {
  await setUp(page, [], 'not allowed');
  await page.goto('/books/order');
  await type(page, 'b2', '1');
  await page.getByTestId('order-save').click();
  await expect(page.getByText('مش مسموح لحسابك يحفظ ترتيب الكتب.')).toBeVisible();
  await expect(page.getByTestId('order-dirty')).toBeVisible();
  expect(await rowIds(page)).toEqual(['b2', 'b1', 'b3', 'b4', 'b5']);
});
