import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '../fixtures';

// The size of the cards of the sub-categories strip («حجم الكروت» in the dashboard, child_strip_size = percent of the usual size).
// Measured in a real browser, in numbers: the card, its picture and its name grow and shrink together, nothing else on the page
// moves, the usual size draws exactly what the strip always drew, the strip still moves one card at a time, and the dashboard's
// draft cannot push the strip outside 60–160 with hostile values. The tree is answered by the test; nothing is written.

const NOW = '2026-01-01T00:00:00Z';
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SER = uid(1);
const SER2 = uid(2);
const cat = (n: number) => uid(100 + n);
const cat2 = (n: number) => uid(300 + n);
const node = (over: Record<string, unknown>) => ({
  id: 'x', parent_id: null, type: 'category', name_ar: 'عنصر', name_en: null, slug: 'x',
  description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0,
  show_in_menu_web: true, show_in_bar_web: true, show_in_bar_app: true, hide_when_empty: true,
  books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 20, show_as_strip: true,
  legacy_table: null, legacy_id: null, created_at: NOW, updated_at: NOW, ...over,
});

// the fifth category has a long name, to see it wrap inside the card at every size
const CATS = Array.from({ length: 9 }, (_, i) =>
  node({ id: cat(i + 1), parent_id: SER, name_ar: i === 4 ? 'تصنيف باسم طويل جدًا جدًا يتكرر كثيرًا' : `تصنيف ${i + 1}`, slug: `c${i + 1}`, sort_web: i, image_url: i === 0 ? 'https://img.test/c1.svg' : null }));
const CATS2 = Array.from({ length: 3 }, (_, i) => node({ id: cat2(i + 1), parent_id: SER2, name_ar: `فرع ${i + 1}`, slug: `d${i + 1}`, sort_web: i }));
const LINKS = [
  ...CATS.map((c, i) => ({ product_id: `b${i + 1}`, node_id: c.id, is_primary: false, sort_order: 0 })),
  ...CATS2.map((c, i) => ({ product_id: `b${i + 1}`, node_id: c.id, is_primary: false, sort_order: 0 })),
];
const BOOKS = Array.from({ length: 9 }, (_, i) => `b${i + 1}`);

async function stub(page: Page, over: Record<string, unknown> = {}, over2: Record<string, unknown> = {}) {
  const nodes = [
    node({ id: SER, type: 'series', name_ar: 'سلسلة الاختبار', slug: 'ser', intro_ar: 'نبذة عن السلسلة.', ...over }),
    ...CATS,
    node({ id: SER2, type: 'series', name_ar: 'سلسلة تانية', slug: 'ser2', sort_web: 5, intro_ar: 'نبذة تانية.', ...over2 }),
    ...CATS2,
  ];
  await page.route('**/rest/v1/catalog_nodes*', (route) => (route.request().method() !== 'GET' ? route.fallback() : route.fulfill({ json: nodes })));
  await page.route('**/rest/v1/product_nodes*', (route) => (route.request().method() !== 'GET' ? route.fallback() : route.fulfill({ json: LINKS })));
  await page.route('**/rest/v1/menu_items*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/store_departments*', (route) => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/products_public_catalog*', (route) =>
    route.fulfill({
      json: BOOKS.map((product_id, i) => ({
        product_id, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'x', category_name: 'x',
        country_code: 'EG', min_price: 50, max_price: 50, starting_price: 50, images: [],
      })),
    }));
  await page.route('https://img.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#2aa3ab"/></svg>' }));
}

const strip = (page: Page) => page.getByTestId('child-strip');
const cards = (page: Page) => page.getByTestId('child-card');
const send = (page: Page, message: Record<string, unknown>) => page.evaluate((m) => window.postMessage({ type: 'daralfath:display-preview', ...m }, window.location.origin), message);
const on = { child_strip_show: true, child_strip_auto: true, child_strip_secs: 1 };
// what the card's width was before the size existed: clamp(116px, 30vw, 156px)
const usualWidth = (vw: number) => Math.min(156, Math.max(116, vw * 0.3));

/** Waits until the page stops settling (the header and the hero finish their own entrance), so boxes are measured at rest. */
async function atRest(page: Page) {
  let last = -1;
  let same = 0;
  await expect.poll(async () => {
    const now = await page.evaluate(() => Math.round((document.querySelector('[data-testid="node-hero"]')!.getBoundingClientRect().y + window.scrollY + document.documentElement.scrollHeight) * 100));
    same = now === last ? same + 1 : 0;
    last = now;
    return same >= 6;
  }, { timeout: 10_000, intervals: [100] }).toBe(true);
}

/** The strip as drawn: the card, its picture and name, the page around it; everything in px. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const strip = document.querySelector('[data-testid="child-strip"]') as HTMLElement;
    const card = strip.querySelector('.child-card') as HTMLElement;
    const pic = card.querySelector('.child-card__pic') as HTMLElement;
    const name = card.querySelector('.child-card__name') as HTMLElement;
    const track = strip.querySelector('.scroll-rail__track') as HTMLElement;
    const root = document.documentElement;
    const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y + window.scrollY, w: r.width, h: r.height }; };
    return {
      vw: window.innerWidth,
      rootPx: parseFloat(getComputedStyle(root).fontSize),
      size: Number(strip.getAttribute('data-size')),
      scaleVar: getComputedStyle(strip).getPropertyValue('--child-scale').trim(),
      inlineStyle: strip.getAttribute('style'),
      card: rect(card),
      pic: rect(pic),
      name: rect(name),
      nameFont: parseFloat(getComputedStyle(name).fontSize),
      gap: parseFloat(getComputedStyle(track).columnGap) || 0,
      railOverflow: track.scrollWidth - track.clientWidth,
      docOverflow: root.scrollWidth - root.clientWidth,
      strip: rect(strip),
    };
  });
}

// ── 1. the usual size is exactly what the strip always was ──────────────────────────────────────────────────────────────
for (const vw of [320, 390, 768, 1024, 1280, 1920]) {
  for (const [label, over] of [['العمود مش موجود', {}], ['100 صريحة', { child_strip_size: 100 }], ['null', { child_strip_size: null }]] as const) {
    test(`الحجم العادي (${label}) على عرض ${vw}: نفس مقاسات الشريط القديم بالظبط ومن غير أي style`, async ({ page }) => {
      await stub(page, { ...on, ...over });
      await page.setViewportSize({ width: vw, height: 900 });
      await page.goto(`/books?series=${SER}`);
      await expect(strip(page)).toBeVisible({ timeout: 20_000 });
      const m = await measure(page);
      expect(m.inlineStyle, 'no inline style at the usual size').toBeNull();
      expect(m.scaleVar).toBe('');
      expect(m.size).toBe(100);
      expect(m.card.w).toBeCloseTo(usualWidth(vw), 0);
      expect(m.nameFont).toBeCloseTo(0.92 * m.rootPx, 1);
    });
  }
}

// ── 2. the card, its picture and its name grow and shrink together ──────────────────────────────────────────────────────
for (const vw of [1280, 390, 320]) {
  test(`الحجم بيتحكم في الكارت والصورة والاسم مع بعض (عرض ${vw}): 60 و75 و100 و125 و160`, async ({ page }) => {
    await page.setViewportSize({ width: vw, height: 900 });
    for (const size of [60, 75, 100, 125, 160]) {
      await stub(page, { ...on, child_strip_size: size });
      await page.goto(`/books?series=${SER}`);
      await expect(strip(page)).toBeVisible({ timeout: 20_000 });
      const m = await measure(page);
      const k = size / 100;
      expect(m.size, `size ${size}`).toBe(size);
      expect(m.card.w, `card width at ${size}%`).toBeCloseTo(usualWidth(vw) * k, 0);
      expect(m.pic.w, `picture width at ${size}%`).toBeCloseTo(m.card.w, 0);
      expect(m.pic.h, `picture is still a square at ${size}%`).toBeCloseTo(m.pic.w, 0);
      expect(m.nameFont, `name size at ${size}%`).toBeCloseTo(Math.max(0.75 * m.rootPx, 0.92 * m.rootPx * k), 1);
      // the name stays inside its card (the long one wraps instead of spilling)
      expect(m.name.w, `name box at ${size}%`).toBeLessThanOrEqual(m.card.w + 0.5);
      const spill = await page.evaluate(() => [...document.querySelectorAll('.child-card__name')].filter((el) => el.scrollWidth > el.clientWidth + 1).length);
      expect(spill, `names wider than their card at ${size}%`).toBe(0);
      // the page itself never gets a sideways scroll because of the strip: it scrolls inside its own rail
      expect(m.docOverflow, `page overflow at ${size}%`).toBeLessThanOrEqual(0);
    }
  });
}

test('أصغر حجم: الاسم مقروء (مش أصغر من 12px) وأكبر حجم: الشريط بيتسحب جواه ومفيش سكرول جانبي للصفحة على 320', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await stub(page, { ...on, child_strip_size: 60 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  const small = await measure(page);
  expect(small.nameFont).toBeGreaterThanOrEqual(12 - 0.1);
  expect(small.card.w).toBeLessThan(usualWidth(320));

  await stub(page, { ...on, child_strip_size: 160 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  const big = await measure(page);
  expect(big.card.w).toBeLessThanOrEqual(320);
  expect(big.railOverflow).toBeGreaterThan(100);
  expect(big.docOverflow).toBeLessThanOrEqual(0);
});

// ── 3. nothing else on the page moves ───────────────────────────────────────────────────────────────────────────────────
test('الباقي ما بيتحركش: الهيدر والنبذة وأشرطة الكتب والفوتر زي ما هم، وبينهم وبين الشريط نفس المسافات، ومفيش --child-scale برّه الشريط', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the page's own fade-in would move the boxes while they are measured
  await page.setViewportSize({ width: 1280, height: 900 });
  const around = () => page.evaluate(() => {
    const strip = document.querySelector('[data-testid="child-strip"]') as HTMLElement;
    const at = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, w: r.width, h: r.height, y: r.y + window.scrollY, scale: getComputedStyle(el).getPropertyValue('--child-scale').trim() };
    };
    const s = strip.getBoundingClientRect();
    const books = document.querySelector('[data-testid="node-strip"]') as HTMLElement;
    const b = books.getBoundingClientRect();
    return {
      header: at('header'), hero: at('[data-testid="node-hero"]'), books: at('[data-testid="node-strip"]'), footer: at('footer'),
      stripHeight: s.height, heroToStrip: s.y + window.scrollY - (document.querySelector('[data-testid="node-hero"]')!.getBoundingClientRect().bottom + window.scrollY),
      stripToBooks: b.y + window.scrollY - (s.y + window.scrollY + s.height),
      booksCount: document.querySelectorAll('[data-testid="node-strip"]').length,
      inheritors: [...document.querySelectorAll('*')].filter((el) => !strip.contains(el) && getComputedStyle(el).getPropertyValue('--child-scale').trim() !== '').length,
    };
  });

  const seen: Record<string, Awaited<ReturnType<typeof around>>> = {};
  for (const size of [100, 60, 160]) {
    await stub(page, { ...on, child_strip_size: size });
    await page.goto(`/books?series=${SER}`);
    await expect(strip(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('node-strip').first()).toBeVisible();
    await atRest(page);
    seen[size] = await around();
  }
  const base = seen[100]!;
  for (const size of [60, 160]) {
    const now = seen[size]!;
    expect(now.inheritors, `${size}%: elements outside the strip carrying --child-scale`).toBe(0);
    expect(now.header, `header at ${size}%`).toEqual(base.header);
    expect(now.hero, `node hero at ${size}%`).toEqual(base.hero);
    expect(now.booksCount).toBe(base.booksCount);
    expect(now.books!.x).toBe(base.books!.x);
    expect(now.books!.w).toBe(base.books!.w);
    expect(now.books!.h).toBe(base.books!.h);
    expect(now.heroToStrip).toBeCloseTo(base.heroToStrip, 1);
    expect(now.stripToBooks).toBeCloseTo(base.stripToBooks, 1);
    expect(now.footer!.h).toBe(base.footer!.h);
    // only the strip's own height changes, and the books and the footer move by exactly that much
    const delta = now.stripHeight - base.stripHeight;
    expect(size < 100 ? delta < 0 : delta > 0, `strip height at ${size}%`).toBe(true);
    expect(now.books!.y - base.books!.y).toBeCloseTo(delta, 1);
    expect(now.footer!.y - base.footer!.y).toBeCloseTo(delta, 1);
  }
});

test('الشريط مقفول: الحجم المحفوظ مش بيغيّر حاجة في الصفحة (نفس قياسات الصفحة من غير الحجم)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the page's own fade-in would move the boxes while they are measured
  await page.setViewportSize({ width: 1280, height: 900 });
  const shape = () => page.evaluate(() => {
    const at = (sel: string) => { const r = document.querySelector(sel)!.getBoundingClientRect(); return { x: r.x, y: r.y + window.scrollY, w: r.width, h: r.height }; };
    return { hero: at('[data-testid="node-hero"]'), books: at('[data-testid="node-strip"]'), footer: at('footer'), strips: document.querySelectorAll('[data-testid="child-strip"]').length };
  });
  await stub(page, { child_strip_show: false });
  await page.goto(`/books?series=${SER}`);
  await expect(page.getByTestId('node-hero')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('node-strip').first()).toBeVisible();
  await atRest(page);
  const without = await shape();
  for (const size of [60, 160]) {
    await stub(page, { child_strip_show: false, child_strip_size: size });
    await page.goto(`/books?series=${SER}`);
    await expect(page.getByTestId('node-hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('node-strip').first()).toBeVisible();
    await atRest(page);
    expect(await shape(), `strip off, size ${size}`).toEqual(without);
    expect(without.strips).toBe(0);
  }
});

// ── 4. the sizes saved in the database ─────────────────────────────────────────────────────────────────────────────────
test('قيمة محفوظة غريبة بتتقفل جوه 60–160 وبترجع 100 لو مش رقم', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const cases: [unknown, number][] = [[500, 160], [161, 160], [3, 60], [59, 60], [0, 60], [-20, 60], [100.4, 100], [99.6, 100], ['', 100], [null, 100], ['abc', 100], ['130', 130], [true, 100]];
  for (const [saved, shown] of cases) {
    await stub(page, { ...on, child_strip_size: saved });
    await page.goto(`/books?series=${SER}`);
    await expect(strip(page)).toBeVisible({ timeout: 20_000 });
    expect((await measure(page)).size, `saved ${JSON.stringify(saved)}`).toBe(shown);
  }
});

test('كل صفحة بحجمها هي: الانتقال بين صفحتين من غير تحميل مبيورّثش الحجم', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await stub(page, { ...on, child_strip_size: 60 }, { ...on, child_strip_size: 160 });
  await page.goto(`/books?series=${SER}`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  const first = await measure(page);
  expect(first.size).toBe(60);
  expect(first.card.w).toBeCloseTo(usualWidth(1280) * 0.6, 0);

  await page.evaluate((id) => { window.history.pushState({}, '', `/books?series=${id}`); window.dispatchEvent(new PopStateEvent('popstate')); }, SER2);
  await expect(page.getByRole('heading', { level: 1, name: 'سلسلة تانية' })).toBeVisible();
  await expect(cards(page).first().locator('.child-card__name')).toHaveText('فرع 1');
  const second = await measure(page);
  expect(second.size).toBe(160);
  expect(second.card.w).toBeCloseTo(usualWidth(1280) * 1.6, 0);

  await page.evaluate(() => window.history.back());
  await expect(cards(page).first().locator('.child-card__name')).toHaveText('تصنيف 1');
  expect((await measure(page)).card.w).toBeCloseTo(usualWidth(1280) * 0.6, 0);
});

test('الثيم الليلي: نفس الحجم ونفس ألوان الليلي', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('daralfath-theme', 'dark'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await stub(page, { ...on, child_strip_size: 140 });
  await page.goto(`/books?series=${SER}`);
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  const m = await measure(page);
  expect(m.card.w).toBeCloseTo(usualWidth(1280) * 1.4, 0);
  expect(await cards(page).first().locator('.child-card__name').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(0, 29, 65)');
});

// ── 5. it still moves one card at a time, and a click still opens the category ─────────────────────────────────────────
for (const size of [60, 100, 160]) {
  test(`الحركة التلقائية بحجم ${size}%: أول خطوة كارت واحد بالظبط (عرض الكارت + المسافة)`, async ({ page }) => {
    await stub(page, { ...on, child_strip_size: size });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/books?series=${SER}`);
    await expect(strip(page)).toBeVisible({ timeout: 20_000 });
    const track = strip(page).locator('.scroll-rail__track');
    const read = () => track.evaluate((el) => Math.abs(el.scrollLeft));
    const step = await track.evaluate((el) => (el.firstElementChild as HTMLElement).offsetWidth + (parseFloat(getComputedStyle(el).columnGap) || 0));
    expect(await read()).toBeLessThan(2);

    // the first move that has settled (it moved, then stood still for three readings in a row)
    let last = -1;
    let still = 0;
    let settled = 0;
    await expect.poll(async () => {
      const now = await read();
      still = now === last ? still + 1 : 0;
      last = now;
      if (now > 1 && still >= 3) { settled = now; return true; }
      return false;
    }, { timeout: 6000, intervals: [60] }).toBe(true);
    expect(Math.abs(settled - step), `first step at ${size}% (card + gap = ${step})`).toBeLessThanOrEqual(3);
  });
}

for (const size of [60, 160]) {
  test(`الضغط على كارت بحجم ${size}% بيفتح كتب التصنيف الصح`, async ({ page }) => {
    await stub(page, { ...on, child_strip_auto: false, child_strip_size: size });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/books?series=${SER}`);
    await expect(cards(page).nth(1)).toHaveAttribute('href', `/books?node=${cat(2)}`, { timeout: 20_000 });
    await cards(page).nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/books\\?node=${cat(2)}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'تصنيف 2' })).toBeVisible();
  });
}

// ── 6. the dashboard's draft ───────────────────────────────────────────────────────────────────────────────────────────
test('المعاينة: الحجم بيتغيّر قبل الحفظ، والقيم العدائية مبتأثرش، وبترجع للمحفوظ', async ({ page }) => {
  await stub(page, { ...on, child_strip_size: 130 });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/books?series=${SER}&preview=display`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  const widthNow = async () => (await measure(page)).card.w;
  expect(await widthNow()).toBeCloseTo(usualWidth(1280) * 1.3, 0);

  const draft = async (child_strip_size: unknown, expectedSize: number, why: string) => {
    await send(page, { nodePage: { id: SER, fields: { child_strip_show: true, child_strip_size } } });
    await expect.poll(async () => (await measure(page)).size, { message: why }).toBe(expectedSize);
    expect(await widthNow(), why).toBeCloseTo(usualWidth(1280) * (expectedSize / 100), 0);
  };
  await draft(60, 60, 'the smallest');
  await draft(160, 160, 'the biggest');
  await draft(85, 85, 'in between');
  await draft(80.6, 81, 'rounded to a whole percent');
  await draft(1e9, 160, 'a huge number is held to 160');
  await draft(-50, 60, 'a negative number is held to 60');
  await draft(0, 60, 'zero is held to 60');
  // not numbers (or not finite): the draft says nothing about the size, so the saved 130 stays
  for (const hostile of ['abc', '120', null, true, false, [], {}, NaN, Infinity, -Infinity, '', ' ']) {
    await draft(hostile, 130, `a ${JSON.stringify(hostile)} (${typeof hostile}) must be ignored`);
  }

  // a draft that does not mention the size leaves the saved one, one for another page is ignored, null goes back to the saved page
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: true, child_strip_auto: false } } });
  await expect(strip(page)).toHaveAttribute('data-auto', 'off');
  expect((await measure(page)).size).toBe(130);
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: true, child_strip_size: 70 } } });
  await expect.poll(async () => (await measure(page)).size).toBe(70);
  await send(page, { nodePage: { id: uid(999), fields: { child_strip_show: true, child_strip_size: 160 } } });
  await expect.poll(async () => (await measure(page)).size).toBe(130);
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: true, child_strip_size: 70 } } });
  await expect.poll(async () => (await measure(page)).size).toBe(70);
  await send(page, { nodePage: null });
  await expect.poll(async () => (await measure(page)).size).toBe(130);
});

test('المعاينة: الشريط مقفول في المسودة، فالحجم مبيظهرش ولا بيغيّر حاجة', async ({ page }) => {
  await stub(page, { ...on, child_strip_size: 100 });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/books?series=${SER}&preview=display`);
  await expect(strip(page)).toBeVisible({ timeout: 20_000 });
  await send(page, { nodePage: { id: SER, fields: { child_strip_show: false, child_strip_size: 60 } } });
  await expect(strip(page)).toHaveCount(0);
  await send(page, { nodePage: null });
  await expect(strip(page)).toBeVisible();
  expect((await measure(page)).size).toBe(100);
});

// ── 7. fingerprint of the page at the usual size (compared between the old code and the new code, see STRIP_DUMP) ──────
// With STRIP_DUMP=<label> and STRIP_DUMP_DIR=<folder> this writes what the page looks like with a strip nobody resized:
// every box, every computed style of the strip, and a hash of the pixels of the whole page, in light and dark, at 4 widths.
// Run it once against the old code and once against the new code, then compare the two files: they must be identical.
test.describe('بصمة الصفحة', () => {
  test.skip(!process.env.STRIP_DUMP, 'only when STRIP_DUMP is set');
  test('بصمة الشريط والصفحة بالحجم العادي', async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const out: Record<string, unknown> = {};
    for (const theme of ['light', 'dark']) {
      for (const vw of [320, 390, 768, 1280]) {
        await page.addInitScript((t) => localStorage.setItem('daralfath-theme', t), theme);
        await stub(page, { ...on });
        await page.setViewportSize({ width: vw, height: 900 });
        await page.goto(`/books?series=${SER}`);
        await expect(strip(page)).toBeVisible({ timeout: 20_000 });
        await page.evaluate(() => document.fonts.ready);
        await expect(cards(page).first().locator('img')).toHaveJSProperty('complete', true);
        await atRest(page);
        await page.waitForTimeout(600);
        const facts = await page.evaluate(() => {
          const strip = document.querySelector('[data-testid="child-strip"]') as HTMLElement;
          const props = ['width', 'height', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'padding', 'margin', 'gap', 'columnGap', 'display', 'boxShadow', 'transform', 'transition'];
          const styleOf = (el: Element) => { const s = getComputedStyle(el); return Object.fromEntries(props.map((p) => [p, (s as unknown as Record<string, string>)[p]])); };
          const boxes = [...strip.querySelectorAll('*')].map((el) => { const r = el.getBoundingClientRect(); return [el.className, +r.x.toFixed(2), +(r.y + window.scrollY).toFixed(2), +r.width.toFixed(2), +r.height.toFixed(2)]; });
          const card = strip.querySelector('.child-card')!;
          return {
            html: strip.outerHTML.replace(/ data-size="\d+"/, ''),
            boxes,
            strip: styleOf(strip), card: styleOf(card), pic: styleOf(card.querySelector('.child-card__pic')!), name: styleOf(card.querySelector('.child-card__name')!),
            page: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
          };
        });
        const shot = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
        const stripShot = await strip(page).screenshot({ animations: 'disabled', caret: 'hide' });
        out[`${theme}-${vw}`] = { ...facts, pagePixels: createHash('sha256').update(shot).digest('hex'), stripPixels: createHash('sha256').update(stripShot).digest('hex') };
      }
    }
    const dir = process.env.STRIP_DUMP_DIR!;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/strip-${process.env.STRIP_DUMP}.json`, JSON.stringify(out, null, 1));
  });
});
