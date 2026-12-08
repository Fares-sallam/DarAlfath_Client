import { test, expect, type Page } from '../fixtures';

// The top menu marks the page being looked at, and only it. Every link to /books?node=… is the same PATH, and NavLink marks
// by path, so opening one section shaded the whole row and the visitor could not tell which one was open. Now only the entry
// that is the page (or holds it: a section stays marked on one of its categories) is marked. Answered by the test; nothing is written.

const NOW = '2026-01-01T00:00:00Z';
const node = (over: Record<string, unknown>) => ({
  id: 'x', parent_id: null, type: 'section', name_ar: 'عنصر', name_en: null, slug: 'x',
  description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0,
  show_in_menu_web: true, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'title', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 12, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: NOW, updated_at: NOW, ...over,
});
const menu = (over: Record<string, unknown>) => ({
  id: 'm', channel: 'web', parent_id: null, kind: 'node', node_id: null, label_ar: null, label_en: null, url: null,
  sort_order: 0, visible: true, auto_children: false, created_at: NOW, updated_at: NOW, ...over,
});
const link = (product_id: string, node_id: string) => ({ product_id, node_id, is_primary: false, sort_order: 0 });

const NODES = [
  node({ id: 'A', name_ar: 'قسم أ', slug: 'a', sort_web: 0 }),
  node({ id: 'A1', parent_id: 'A', type: 'category', name_ar: 'تصنيف داخل أ', slug: 'a1' }),
  node({ id: 'B', name_ar: 'قسم ب', slug: 'b', sort_web: 1 }),
  node({ id: 'B1', parent_id: 'B', type: 'category', name_ar: 'تصنيف داخل ب', slug: 'b1' }),
  node({ id: 'C', name_ar: 'قسم ج', slug: 'c', sort_web: 2 }),
  node({ id: 'D', name_ar: 'قسم د', slug: 'd', sort_web: 3 }),
];
const LINKS = [link('p1', 'A1'), link('p2', 'B1'), link('p3', 'C'), link('p4', 'D')];
const ITEMS = [
  menu({ id: 'home', kind: 'home', sort_order: 0 }),
  menu({ id: 'm-a', node_id: 'A', auto_children: true, sort_order: 1 }),
  menu({ id: 'm-b', node_id: 'B', auto_children: true, sort_order: 2 }),
  menu({ id: 'm-c', node_id: 'C', sort_order: 3 }),
  menu({ id: 'm-g', kind: 'group', label_ar: 'مجموعة الأقسام', sort_order: 4 }),
  menu({ id: 'm-d', parent_id: 'm-g', node_id: 'D', sort_order: 0 }),
  menu({ id: 'contact', kind: 'contact', sort_order: 5 }),
];

async function stubMenu(page: Page) {
  await page.route('**/rest/v1/menu_items*', (route) => route.fulfill({ json: ITEMS }));
  await page.route('**/rest/v1/catalog_nodes*', (route) => route.fulfill({ json: NODES }));
  await page.route('**/rest/v1/product_nodes*', (route) => route.fulfill({ json: LINKS }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: ['p1', 'p2', 'p3', 'p4'].map((product_id, i) => ({
        product_id, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'x', category_name: 'x',
        country_code: 'EG', min_price: 50, max_price: 50, starting_price: 50, images: [],
      })),
    }));
  await page.route('**/rest/v1/site_content_settings*', (route) => route.fulfill({ json: { all_books_in_bar: true, intro_videos_title: null } }));
  await page.setViewportSize({ width: 1440, height: 900 });
}

const bar = (page: Page) => page.locator('.site-header__nav');
/** The labels of the top-level entries that are marked. */
const marked = (page: Page) =>
  bar(page).locator(':scope > a.active, :scope > .nav-dropdown > .nav-dropdown__trigger.active')
    .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()));
const ready = async (page: Page) => { await expect(bar(page).locator('.nav-dropdown')).toHaveCount(4, { timeout: 20_000 }); };

test('على صفحة قسم واحد: بس هو متعلّم في الشريط، مش كل الأقسام', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/books?node=A');
  await ready(page);
  expect(await marked(page)).toEqual(['قسم أ']);
  // the browser and screen readers are told the same: one current page, not five
  await expect(bar(page).locator('[aria-current="page"]')).toHaveCount(1);
  await expect(bar(page).locator('.nav-dropdown__trigger.active')).toHaveCount(1);
});

test('على تصنيف جوه قسم: القسم اللي فيه متعلّم، والباقي لأ', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/books?node=B1');
  await ready(page);
  expect(await marked(page)).toEqual(['قسم ب']);
});

test('قسم من غير أبناء (قايمة كتبه بس) بيتعلّم لوحده', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/books?node=C');
  await ready(page);
  expect(await marked(page)).toEqual(['قسم ج']);
});

test('عنوان مجموعة (من غير رابط) بيتعلّم لما الصفحة جوا أحد أقسامه', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/books?node=D');
  await ready(page);
  const group = bar(page).locator('.nav-dropdown__trigger--group');
  await expect(group).toHaveClass(/active/);
  await expect(bar(page).locator('.nav-dropdown__trigger.active')).toHaveCount(1);
});

test('الفلاتر التانية (الترتيب والبحث) مبتشيلش التعليم، وصفحة «كل الكتب» ملهاش عنصر معلّم', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/books?node=A&sort=title');
  await ready(page);
  expect(await marked(page)).toEqual(['قسم أ']);

  await page.goto('/books');
  await ready(page);
  expect(await marked(page)).toEqual([]);
});

test('الرئيسية وتواصل معنا بيتعلّموا في صفحتهم بس', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/contact');
  await ready(page);
  expect(await marked(page)).toEqual(['تواصل معنا']);
});

test('اللون على الشريط بيتغيّر مع الصفحة: القسم المعلّم بس عليه الخلفية', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/books?node=A');
  await ready(page);
  const shade = (label: string) =>
    bar(page).locator('.nav-dropdown__trigger', { hasText: label }).evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(await shade('قسم أ')).not.toBe('none');
  expect(await shade('قسم ب')).toBe('none');
  expect(await shade('قسم ج')).toBe('none');
});

// ── stronger checks: real clicks, history, the strip under the header, the phone menu, the dark theme, the real shop ──

const pills = (page: Page) => page.locator('nav.category-bar .category-bar__pill');
const markedPills = (page: Page) =>
  pills(page).evaluateAll((els) => els.filter((el) => el.classList.contains('active')).map((el) => (el.textContent ?? '').trim()));

test('بالضغط الحقيقي: كل ضغطة بتنقل التعليم لقسمها وبس، والرجوع بيرجّعه، وتحريك الماوس بعيد مبيغيّرش حاجة', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/');
  await ready(page);
  expect(await marked(page)).toEqual(['الرئيسية']);

  const click = async (label: string) => {
    await bar(page).locator('.nav-dropdown__trigger', { hasText: label }).first().click();
  };
  await click('قسم أ');
  await expect(page).toHaveURL(/\/books\?node=A$/);
  expect(await marked(page)).toEqual(['قسم أ']);

  await page.mouse.move(700, 600); // away from the bar: the focus the click left on the link must not look like a mark
  await page.waitForTimeout(700);
  expect(await marked(page)).toEqual(['قسم أ']);

  await click('قسم ب');
  await expect(page).toHaveURL(/\/books\?node=B$/);
  expect(await marked(page)).toEqual(['قسم ب']);

  await click('قسم ج');
  await expect(page).toHaveURL(/\/books\?node=C$/);
  expect(await marked(page)).toEqual(['قسم ج']);

  await page.goBack();
  await expect(page).toHaveURL(/\/books\?node=B$/);
  expect(await marked(page)).toEqual(['قسم ب']);
  await page.goBack();
  expect(await marked(page)).toEqual(['قسم أ']);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  expect(await marked(page)).toEqual(['الرئيسية']);
});

test('الضغط على صف جوه القايمة (تصنيف) بيعلّم القسم اللي فيه، وبيفضل واحد بس', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/');
  await ready(page);
  const dropdown = bar(page).locator('.nav-dropdown', { hasText: 'قسم ب' }).first();
  await dropdown.hover();
  await dropdown.locator('.nav-dropdown__row', { hasText: 'تصنيف داخل ب' }).click();
  await expect(page).toHaveURL(/node=B1/);
  expect(await marked(page)).toEqual(['قسم ب']);
  // screen readers: the section HOLDS the page ("true"), it is not the page itself ("page")
  await expect(bar(page).locator('[aria-current="page"]')).toHaveCount(0);
  await expect(bar(page).locator('[aria-current="true"]')).toHaveCount(1);
  await expect(bar(page).locator('[aria-current="true"]')).toContainText('قسم ب');
});

test('شريط التصنيفات اللي تحت: التصنيف المفتوح بس هو المعلّم، وبيعلّم القسم اللي فوق كمان', async ({ page }) => {
  await stubMenu(page);
  await page.goto('/');
  await ready(page);
  await expect(pills(page)).toHaveText(['كل الكتب', 'كل التصنيفات', 'تصنيف داخل أ', 'تصنيف داخل ب']);
  expect(await markedPills(page)).toEqual([]);

  await pills(page).filter({ hasText: 'تصنيف داخل أ' }).click();
  await expect(page).toHaveURL(/\/books\?category=a1$/);
  expect(await markedPills(page)).toEqual(['تصنيف داخل أ']);
  await expect(page.locator('nav.category-bar [aria-current="page"]')).toHaveCount(1);
  // the section above holds that category: marked in the top row too, and only it
  expect(await marked(page)).toEqual(['قسم أ']);

  await pills(page).filter({ hasText: 'تصنيف داخل ب' }).click();
  expect(await markedPills(page)).toEqual(['تصنيف داخل ب']);
  expect(await marked(page)).toEqual(['قسم ب']);

  await pills(page).filter({ hasText: 'كل الكتب' }).click();
  await expect(page).toHaveURL(/\/books$/);
  expect(await markedPills(page)).toEqual(['كل الكتب']);
  expect(await marked(page)).toEqual([]);

  await pills(page).filter({ hasText: 'كل التصنيفات' }).click();
  await expect(page).toHaveURL(/\/categories$/);
  expect(await markedPills(page)).toEqual(['كل التصنيفات']);
});

test('داخل قسم من الرابط القديم ?series= أو ?node= لنفس العنصر: نفس التعليم', async ({ page }) => {
  await stubMenu(page);
  for (const url of ['/books?node=A', '/books?series=A', '/books?category=a&node=zzz-ignored']) {
    await page.goto(url);
    await ready(page);
    const got = await marked(page);
    // ?series=A and ?node=A name the same item; the last one names a slug ("a") that is the section's own
    expect(got, url).toEqual(['قسم أ']);
  }
});

test('الموبايل: في قايمة الدرج عنصر واحد بس معلّم (الصفحة الحالية)، وفرعه مفتوح', async ({ page }) => {
  await stubMenu(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/books?node=B1');
  await expect(page.getByTestId('mobile-menu')).toBeAttached({ timeout: 20_000 });
  await page.getByRole('button', { name: 'فتح القائمة' }).click();
  await expect(page.locator('.mobile-nav-overlay')).toHaveClass(/mobile-nav-overlay--open/);

  const menu = page.getByTestId('mobile-menu');
  // before the fix every /books?node=… link in the drawer was marked together
  await expect(menu.locator('.active')).toHaveCount(1);
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(menu.locator('.active')).toHaveText('تصنيف داخل ب');
  await expect(menu.locator('.mobile-menu__branch', { hasText: 'قسم ب' }).first()).toHaveAttribute('data-open', 'true');
  await expect(menu.locator('.mobile-menu__branch', { hasText: 'قسم أ' }).first()).toHaveAttribute('data-open', 'false');
});

test('الوضع الليلي: المعلّم له خلفية ولون مختلفين عن الباقي، والباقي من غير خلفية', async ({ page }) => {
  await stubMenu(page);
  await page.addInitScript(() => localStorage.setItem('daralfath-theme', 'dark'));
  await page.goto('/books?node=A');
  await ready(page);
  await expect(page.locator('html')).toHaveClass(/dark/);
  const look = (label: string) =>
    bar(page).locator('.nav-dropdown__trigger', { hasText: label }).evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundImage, color: cs.color };
    });
  const mine = await look('قسم أ');
  const other = await look('قسم ب');
  expect(mine.bg).not.toBe('none');
  expect(other.bg).toBe('none');
  expect(await look('قسم ج')).toEqual(other);
});

test('على بيانات المتجر الحقيقية: كل قسم وكل صف جوه قايمته بيعلّم قسمه هو بس (قراءة فقط، من غير تعديل أي حاجة)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const triggers = bar(page).locator(':scope > .nav-dropdown > a.nav-dropdown__trigger');
  await expect.poll(() => triggers.count(), { timeout: 30_000 }).toBeGreaterThan(1);

  // every top-level entry: its own page marks it and nothing else
  const tops = await triggers.evaluateAll((els) => els.map((el) => ({ label: (el.textContent ?? '').trim(), href: el.getAttribute('href') ?? '' })));
  expect(tops.length).toBeGreaterThan(1);
  for (const top of tops) {
    await page.goto(top.href);
    await expect.poll(() => triggers.count(), { timeout: 30_000 }).toBeGreaterThan(1);
    expect(await marked(page), `on ${top.href}`).toEqual([top.label]);
    expect(await bar(page).locator('[aria-current="page"]').count(), `aria-current on ${top.href}`).toBe(1);
  }

  // rows inside the first menus: opening one marks the entry that holds it, and only that one
  const inside: { holder: string; href: string }[] = [];
  for (const top of tops.slice(0, 3)) {
    await page.goto('/');
    await expect.poll(() => triggers.count(), { timeout: 30_000 }).toBeGreaterThan(1);
    const rows = await bar(page).locator('.nav-dropdown', { has: page.locator(`a.nav-dropdown__trigger[href="${top.href}"]`) })
      .locator('.nav-dropdown__menu a.nav-dropdown__row')
      .evaluateAll((els) => els.slice(0, 4).map((el) => el.getAttribute('href') ?? '').filter((h) => h.startsWith('/books')));
    for (const href of rows) inside.push({ holder: top.label, href });
  }
  expect(inside.length, 'the shop has menus with rows').toBeGreaterThan(0);
  for (const row of inside) {
    await page.goto(row.href);
    await expect.poll(() => triggers.count(), { timeout: 30_000 }).toBeGreaterThan(1);
    expect(await marked(page), `on ${row.href}`).toEqual([row.holder]);
  }
});
