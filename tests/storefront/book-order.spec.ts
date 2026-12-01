import { test, expect, type Page } from '../fixtures';

// «ترتيب الكتب»: one number per book from the dashboard that orders the books wherever they are listed. A category that holds only
// some of the books shows them by their numbers (11, 20, 21, 45 ...), a book with no number follows every numbered one, nothing
// changes while no book is numbered, and the dashboard's unsaved draft decides the order in the preview. The catalog, the tree and
// the numbers are answered by the test; nothing is written anywhere.

const NOW = '2026-01-01T00:00:00Z';
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SER = uid(1);
const CAT = uid(2);
const node = (over: Record<string, unknown>) => ({
  id: 'x', parent_id: null, type: 'category', name_ar: 'عنصر', name_en: null, slug: 'x',
  description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0,
  show_in_menu_web: true, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 20, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: NOW, updated_at: NOW, ...over,
});

// six books; their titles run alphabetically أ، ب، ت، ث، ج، ح (so "no numbers" shows them in that order)
const TITLES: Record<number, string> = { 1: 'أ', 2: 'ب', 3: 'ت', 4: 'ث', 5: 'ج', 6: 'ح' };
const book = (n: number) => uid(100 + n);
const BOOKS = [1, 2, 3, 4, 5, 6].map(book);
// the category holds only books 2, 3, 5 and 6
const IN_CAT = [2, 3, 5, 6].map(book);

async function stub(page: Page, ranks: { product_id: string; display_rank: number }[] | 'error') {
  const nodes = [node({ id: SER, type: 'series', name_ar: 'سلسلة', slug: 'ser' }), node({ id: CAT, parent_id: SER, name_ar: 'تصنيف', slug: 'cat' })];
  await page.route('**/rest/v1/catalog_nodes*', (route) => (route.request().method() !== 'GET' ? route.fallback() : route.fulfill({ json: nodes })));
  // the links carry their own (contrary) saved order: book 6 first, then 5, 3, 2
  await page.route('**/rest/v1/product_nodes*', (route) =>
    route.request().method() !== 'GET'
      ? route.fallback()
      : route.fulfill({ json: IN_CAT.slice().reverse().map((product_id, i) => ({ product_id, node_id: CAT, is_primary: false, sort_order: i })) }));
  await page.route('**/rest/v1/menu_items*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/store_departments*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: BOOKS.map((product_id, i) => ({
        product_id, title: TITLES[i + 1], author: 'مؤلف', category_slug: 'x', category_name: 'x',
        country_code: 'EG', min_price: 50, max_price: 50, starting_price: 50, images: [],
      })),
    }));
  await page.route('**/rest/v1/book_display_order*', (route) =>
    route.request().method() !== 'GET'
      ? route.fallback()
      : ranks === 'error' ? route.fulfill({ status: 404, json: { message: 'relation does not exist' } }) : route.fulfill({ json: ranks }));
}

const rank = (n: number, display_rank: number) => ({ product_id: book(n), display_rank });
const cards = (page: Page) => page.locator('.books-grid--catalog article.book-card');
const titles = (page: Page) => cards(page).evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') ?? '').replace(/^فتح صفحة\s*/, '').trim()));
const open = async (page: Page, path: string) => {
  await page.goto(path);
  await expect(cards(page).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle');
};

test('منطق الترتيب: الأرقام المتباعدة تظهر بالترتيب، ومن غير رقم يتأخر، والتعادل يحافظ على الترتيب', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(async () => {
    const o = await import('/src/lib/bookOrder.ts');
    const n = await import('/src/lib/nodePage.ts');
    const f = await import('/src/lib/catalogFilters.ts');
    const book = (id: string, display_rank: number | null, title: string) => ({ id, product_id: id, title, author: 'a', display_rank, created_at: null });
    // the owner's example: 20, 21, 11 and 45 in one category
    const books = [book('a45', 45, 'أ'), book('a20', 20, 'ب'), book('a11', 11, 'ت'), book('a21', 21, 'ث'), book('plain', null, 'ج')];
    const links = [{ product_id: 'plain', node_id: 'n', is_primary: false, sort_order: 0 }, { product_id: 'a45', node_id: 'n', is_primary: false, sort_order: 1 }];
    const base = f.parseFilters(new URLSearchParams());
    return {
      byRank: o.orderByRank(books as any).map((b: any) => b.id),
      inNode: n.orderBooks(books as any, 'n', links as any, 'manual').map((b: any) => b.id),
      alphabeticalNode: n.orderBooks(books as any, 'n', links as any, 'title').map((b: any) => b.id),
      onPage: f.applyFilters(books as any, base).map((b: any) => b.id),
      noNumbers: f.applyFilters(books.map((b) => ({ ...b, display_rank: null })) as any, base).map((b: any) => b.id),
      defaultSort: base.sort,
    };
  });
  expect(r.byRank).toEqual(['a11', 'a20', 'a21', 'a45', 'plain']);
  expect(r.inNode).toEqual(['a11', 'a20', 'a21', 'a45', 'plain']);              // numbers beat the node's own saved order
  expect(r.alphabeticalNode).toEqual(['a45', 'a20', 'a11', 'a21', 'plain']);    // a node set to «أبجدي» stays alphabetical
  expect(r.onPage).toEqual(['a11', 'a20', 'a21', 'a45', 'plain']);
  expect(r.noNumbers).toEqual(['a45', 'a20', 'a11', 'a21', 'plain']);           // nothing numbered: alphabetical, as before
  expect(r.defaultSort).toBe('order');
});

test('صفحة الكتب: تفتح بترتيب الدار، والكتب اللي ليها رقم الأول مهما كان الأبجدي', async ({ page }) => {
  // book 6 (the last by title) is number 1, book 3 is number 5; the others have no number
  await stub(page, [rank(6, 1), rank(3, 5)]);
  await open(page, '/books');
  expect(await titles(page)).toEqual(['ح', 'ت', 'أ', 'ب', 'ث', 'ج']);
  await expect(page.getByLabel('الترتيب')).toHaveValue('order');
  // choosing the alphabet is a different order, kept in the address
  await page.getByLabel('الترتيب').selectOption('title');
  await expect(page).toHaveURL(/sort=title/);
  expect(await titles(page)).toEqual(['أ', 'ب', 'ت', 'ث', 'ج', 'ح']);
});

test('صفحة التصنيف: الكتب اللي فيه بأرقامها (11 ثم 20 ثم 21 ثم 45)، حتى لو مفيش أول عشرة', async ({ page }) => {
  // the category holds books 2, 3, 5, 6; their shop-wide numbers are 45, 11, 21, 20
  await stub(page, [rank(2, 45), rank(3, 11), rank(5, 21), rank(6, 20), rank(1, 1)]);
  await open(page, `/books?node=${CAT}`);
  expect(await titles(page)).toEqual(['ت', 'ح', 'ج', 'ب']);
});

test('مفيش أرقام (أو الجدول لسه مش موجود): الترتيب زي ما كان بالظبط', async ({ page }) => {
  await stub(page, []);
  await open(page, '/books');
  expect(await titles(page)).toEqual(['أ', 'ب', 'ت', 'ث', 'ج', 'ح']);

  const missing = await page.context().newPage();
  await stub(missing, 'error');
  await open(missing, '/books');
  expect(await titles(missing)).toEqual(['أ', 'ب', 'ت', 'ث', 'ج', 'ح']);
});

test('المعاينة: الترتيب اللي بتعدّله اللوحة بيظهر قبل الحفظ، ويرجع للمحفوظ لما تلغيه', async ({ page }) => {
  await stub(page, [rank(1, 1)]);
  await open(page, '/books?preview=display');
  expect(await titles(page)).toEqual(['أ', 'ب', 'ت', 'ث', 'ج', 'ح']);
  const send = (bookOrder: unknown) => page.evaluate((m) => window.postMessage({ type: 'daralfath:display-preview', bookOrder: m }, window.location.origin), bookOrder);
  // an unsaved draft: book 6 first, then 4; everything else unnumbered. A junk id and a bad number are ignored.
  await send({ [book(6)]: 1, [book(4)]: 2, 'not-an-id': 3, [book(2)]: 0 });
  await expect.poll(() => titles(page)).toEqual(['ح', 'ث', 'أ', 'ب', 'ت', 'ج']);
  await send(null);
  await expect.poll(() => titles(page)).toEqual(['أ', 'ب', 'ت', 'ث', 'ج', 'ح']);
});
