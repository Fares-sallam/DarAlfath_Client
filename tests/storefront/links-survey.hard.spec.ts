import { test, expect, type Page, type Route } from '../fixtures';

// «تقييم التجربة» على صفحة الروابط، الحالات الصعبة: ضغطتين على الإرسال، أخطاء السيرفر والشبكة، الحقل المخفي،
// نصوص طويلة وإيموجي ومسافات مخفية، 40 سؤال، أسئلة بنصوص غريبة، فتحها تاني بعد الإرسال، والموبايل.
// الجداول ودالة الإرسال مردود عليها هنا، ومفيش حاجة بتتقرا من قاعدة البيانات أو بتتكتب فيها.

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const SETTINGS = {
  is_enabled: true, title: '', tagline: 'ننشر المعرفة', show_logo: true, button_shape: 'rounded',
  background: 'pattern', footer_text: '', seo_title: '', seo_description: '', share_image_url: null,
};
const surveyBlock = {
  id: '00000000-0000-4000-8000-000000000001', kind: 'survey', sort_order: 10, is_active: true, starts_at: null, ends_at: null,
  title: 'قيّم تجربتك', body: 'رأيك يهمنا', url: null, cta_label: null, image_url: null, icon: 'star', badge: null, coupon_code: null,
  look: { style: 'primary' },
};
const SURVEY = { is_enabled: true, title: 'قيّم تجربتك مع دار الفتح', intro: 'دقيقة واحدة بس', submit_label: 'إرسال رأيي', thanks_title: 'شكرًا لك', thanks_body: 'رأيك وصلنا.' };

type Row = Record<string, unknown>;
const question = (id: string, kind: string, patch: Row = {}): Row => ({
  id, sort_order: 0, kind, label: 'سؤال', help: '', is_required: false, is_active: true, options: [], is_name: false, ...patch,
});
const Q_NAME = '11111111-1111-4111-8111-111111111111';
const Q_BRANCH = '22222222-2222-4222-8222-222222222222';
const Q_STARS = '33333333-3333-4333-8333-333333333333';
const Q_TEXT = '55555555-5555-4555-8555-555555555555';
const BASE: Row[] = [
  question(Q_NAME, 'short_text', { sort_order: 0, label: 'اسمك', is_name: true }),
  question(Q_BRANCH, 'single', { sort_order: 1, label: 'أي فرع زرت لنا؟', is_required: true, options: ['الفرع الرئيسي', 'فرع المعادي'] }),
  question(Q_STARS, 'rating', { sort_order: 2, label: 'كم تقييمك للاستقبال؟', is_required: true }),
  question(Q_TEXT, 'long_text', { sort_order: 3, label: 'اقتراحاتك' }),
];

interface Setup { blocks?: Row[]; questions?: Row[]; survey?: Row; answer?: (route: Route, attempt: number) => Promise<void> | void; configStatus?: number }

async function setUp(page: Page, opts: Setup = {}) {
  const sent: { answers: { q: string; value: unknown }[]; website: string }[] = [];
  let attempt = 0;
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  await page.addInitScript(() => { try { if (!localStorage.getItem('daralfath-theme')) localStorage.setItem('daralfath-theme', 'light'); } catch { /* private mode */ } });
  await page.route('**/rest/v1/links_page_settings*', (route) => json(route, SETTINGS));
  await page.route('**/rest/v1/links_page_blocks*', (route) => json(route, opts.blocks ?? [surveyBlock]));
  await page.route(/\/rest\/v1\/experience_survey\?/, (route) => (opts.configStatus ? json(route, { message: 'down' }, opts.configStatus) : json(route, { ...SURVEY, ...opts.survey })));
  await page.route(/\/rest\/v1\/experience_survey_questions/, (route) => (opts.configStatus ? json(route, { message: 'down' }, opts.configStatus) : json(route, opts.questions ?? BASE)));
  await page.route('**/functions/v1/submit-experience-survey', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    attempt += 1;
    sent.push(route.request().postDataJSON());
    return opts.answer ? opts.answer(route, attempt) : json(route, { ok: true });
  });
  return { sent, problems };
}

const button = (page: Page) => page.getByTestId('survey-button');
const dialog = (page: Page) => page.getByRole('dialog');
const submit = (page: Page) => dialog(page).getByRole('button', { name: 'إرسال رأيي' });
const pick = (page: Page, text: string) => dialog(page).locator('label.lp-opt', { hasText: text }).locator('input').check({ force: true });
const star = (page: Page, n: number) => dialog(page).getByRole('radio', { name: new RegExp(`^${n} من 5`) }).check({ force: true });
async function openAndFillRequired(page: Page) {
  await page.goto('/links');
  await button(page).click();
  await pick(page, 'فرع المعادي');
  await star(page, 4);
}
const slow = (ms: number) => async (route: Route) => { await new Promise((r) => setTimeout(r, ms)); await json(route, { ok: true }); };

test('ضغطتين متتاليتين على الإرسال (أو Enter مرتين) بيبعتوا رد واحد بس', async ({ page }) => {
  const { sent, problems } = await setUp(page, { answer: slow(700) });
  await openAndFillRequired(page);
  await submit(page).dblclick();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent).toHaveLength(1);

  // two submit events in the very same instant (before the screen can redraw): still one request
  await page.getByRole('button', { name: 'إغلاق' }).first().click();
  await button(page).click();
  await pick(page, 'الفرع الرئيسي');
  await star(page, 3);
  await dialog(page).locator('form').evaluate((f) => { (f as HTMLFormElement).requestSubmit(); (f as HTMLFormElement).requestSubmit(); });
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent).toHaveLength(2);

  // Enter pressed twice in a text field
  await page.getByRole('button', { name: 'إغلاق' }).first().click();
  await button(page).click();
  await pick(page, 'الفرع الرئيسي');
  await star(page, 5);
  const name = dialog(page).getByRole('textbox', { name: 'اسمك' });
  await name.fill('منى');
  await name.press('Enter');
  await name.press('Enter');
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent).toHaveLength(3);
  expect(problems).toEqual([]);
});

test('أثناء الإرسال: الزرار مقفول بحالة تحميل، الإغلاق والـEsc مش بيقطعوه، ولما يخلص Esc بيقفل', async ({ page }) => {
  await setUp(page, { answer: slow(900) });
  await openAndFillRequired(page);
  await submit(page).click();
  await expect(dialog(page).getByRole('button', { name: /بنبعت رأيك/ })).toBeDisabled();
  await expect(dialog(page).getByRole('button', { name: 'إغلاق النافذة' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  // the thank-you message takes the focus, so a screen reader reads it and Esc closes from there
  await expect(page.locator('.lp-thanks')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

for (const [name, status, body, expected] of [
  ['429 تحديد المعدل', 429, { error: 'بعتّ ردود كتير في وقت قصير. حاول تاني بعد شوية.' }, 'بعتّ ردود كتير في وقت قصير. حاول تاني بعد شوية.'],
  ['403 الاستبيان اتقفل وانت فاتح النافذة', 403, { error: 'الاستبيان مقفول دلوقتي.' }, 'الاستبيان مقفول دلوقتي.'],
  ['400 سؤال اتغيّر', 400, { error: 'السؤال «أي فرع زرت لنا؟» مطلوب.' }, 'السؤال «أي فرع زرت لنا؟» مطلوب.'],
  ['413 حجم كبير', 413, { error: 'الرد كبير أكتر من اللازم.' }, 'الرد كبير أكتر من اللازم.'],
  ['500 عطل في السيرفر', 500, { error: 'تعذّر حفظ رأيك. حاول مرة أخرى بعد قليل.' }, 'تعذّر حفظ رأيك. حاول مرة أخرى بعد قليل.'],
  ['502 رد مش JSON', 502, 'Bad gateway', 'تعذّر إرسال رأيك. حاول مرة أخرى بعد قليل.'],
] as const) {
  test(`فشل الإرسال (${name}): رسالة واضحة، الإجابات بتفضل، وتقدر تبعت تاني`, async ({ page }) => {
    const { sent } = await setUp(page, {
      answer: (route, attempt) => (attempt === 1
        ? route.fulfill({ status, contentType: typeof body === 'string' ? 'text/plain' : 'application/json', headers: { 'access-control-allow-origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
        : json(route, { ok: true })),
    });
    await openAndFillRequired(page);
    await dialog(page).getByRole('textbox', { name: 'اقتراحاتك' }).fill('أرجو زيادة الفروع');
    await submit(page).click();
    await expect(dialog(page).getByRole('alert')).toHaveText(expected);
    await expect(dialog(page).getByRole('radio', { name: 'فرع المعادي' })).toBeChecked();
    await expect(dialog(page).getByRole('textbox', { name: 'اقتراحاتك' })).toHaveValue('أرجو زيادة الفروع');
    await expect(submit(page)).toBeEnabled();
    await submit(page).click();
    await expect(page.getByTestId('survey-thanks')).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });
}

test('انقطاع الشبكة وقت الإرسال: رسالة عامة، والإجابات بتفضل، وإعادة المحاولة بتنجح', async ({ page }) => {
  const { sent } = await setUp(page, { answer: (route, attempt) => (attempt === 1 ? route.abort('failed') : json(route, { ok: true })) });
  await openAndFillRequired(page);
  await submit(page).click();
  await expect(dialog(page).getByRole('alert')).toContainText('تعذّر');
  await expect(dialog(page).getByRole('radio', { name: 'فرع المعادي' })).toBeChecked();
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent).toHaveLength(2);
});

test('الحقل المخفي: اسمه مش اسم بيتعبّى تلقائيًا، وفاضي لأي عميل حقيقي، ولو سكربت عبّاه بيتبعت زي ما هو', async ({ page }) => {
  const { sent } = await setUp(page);
  await openAndFillRequired(page);
  const hp = page.locator('.lp-hp input');
  await expect(hp).toHaveCount(1);
  const name = await hp.getAttribute('name');
  expect(name).not.toMatch(/website|url|site|name|email|phone|address/i);
  await expect(hp).toHaveAttribute('autocomplete', 'off');
  await expect(hp).toHaveAttribute('tabindex', '-1');
  await expect(page.locator('.lp-hp')).toHaveAttribute('aria-hidden', 'true');
  // the browser's own "fill the form" cannot reach a real person's data into it, and Tab never lands there
  expect(await hp.inputValue()).toBe('');
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent[0].website).toBe('');

  // a script fills it
  await page.getByRole('button', { name: 'إغلاق' }).first().click();
  await button(page).click();
  await pick(page, 'فرع المعادي');
  await star(page, 2);
  await page.locator('.lp-hp input').fill('http://spam.example', { force: true });
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent[1].website).toBe('http://spam.example');
});

test('بعد الإرسال وإغلاق النافذة: فتحها تاني بتدّي استمارة فاضية (من غير إجابات الرد اللي فات)', async ({ page }) => {
  const { sent } = await setUp(page);
  await openAndFillRequired(page);
  await dialog(page).getByRole('textbox', { name: 'اسمك' }).fill('منى');
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  await page.getByRole('button', { name: 'إغلاق' }).first().click();
  await expect(dialog(page)).toHaveCount(0);

  await button(page).click();
  await expect(dialog(page).getByRole('textbox', { name: 'اسمك' })).toHaveValue('');
  await expect(dialog(page).getByRole('radio', { name: 'فرع المعادي' })).not.toBeChecked();
  await expect(dialog(page).getByRole('radio', { name: /^4 من 5/ })).not.toBeChecked();
  await submit(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveCount(2); // the required ones are asked again
  expect(sent).toHaveLength(1);
});

test('نصوص طويلة: الحدود بتتفرض في الحقل (120 / 1000)، والعدّاد بيشتغل، والإيموجي بيتبعت سليم', async ({ page }) => {
  const { sent } = await setUp(page);
  await openAndFillRequired(page);
  const nameBox = dialog(page).getByRole('textbox', { name: 'اسمك' });
  const textBox = dialog(page).getByRole('textbox', { name: 'اقتراحاتك' });
  await nameBox.fill('م'.repeat(300));
  expect((await nameBox.inputValue()).length).toBe(120);
  await textBox.fill('ع'.repeat(1500));
  expect((await textBox.inputValue()).length).toBe(1000);
  await expect(dialog(page).locator('.lp-count')).toHaveText('1000 / 1000');
  await textBox.fill('شكرًا 😀\n\nسطر تاني 👍🏽');
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  const byQ = Object.fromEntries(sent[0].answers.map((a) => [a.q, a.value]));
  expect(byQ[Q_NAME]).toBe('م'.repeat(120));
  expect(byQ[Q_TEXT]).toBe('شكرًا 😀\n\nسطر تاني 👍🏽');
});

test('سؤال مطلوب بنص فاضي أو مسافات أو محارف مخفية: بيتمنع، ومفيش حاجة بتتبعت', async ({ page }) => {
  const { sent } = await setUp(page, { questions: [
    question(Q_NAME, 'short_text', { sort_order: 0, label: 'اسمك', is_required: true, is_name: true }),
    question(Q_TEXT, 'long_text', { sort_order: 1, label: 'اقتراحاتك', is_required: true }),
  ] });
  await page.goto('/links');
  await button(page).click();
  const nameBox = dialog(page).getByRole('textbox', { name: 'اسمك' });
  const textBox = dialog(page).getByRole('textbox', { name: 'اقتراحاتك' });
  for (const junk of ['   ', '​​', '‌ ‍', '﻿', '\t']) {
    await nameBox.fill(junk);
    await textBox.fill(junk);
    await submit(page).click();
    await expect(dialog(page).getByRole('alert')).toHaveCount(2);
  }
  expect(sent).toHaveLength(0);
  await nameBox.fill('منى');
  await textBox.fill('تمام');
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('40 سؤال: النافذة بتسكرول جواها، زرار الإرسال بيفضل واصل، والـ40 بيتبعتوا بترتيبهم', async ({ page }) => {
  const forty = Array.from({ length: 40 }, (_, i) => question(`aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, i % 2 ? 'rating' : 'short_text', { sort_order: 39 - i, label: `سؤال رقم ${i}`, is_required: true }));
  const { sent, problems } = await setUp(page, { questions: forty });
  await page.goto('/links');
  await button(page).click();
  await expect(dialog(page).locator('fieldset')).toHaveCount(40);
  // listed by sort_order (the last one in the data comes first)
  await expect(dialog(page).locator('fieldset').first()).toContainText('سؤال رقم 39');
  await expect(submit(page)).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true); // the page behind never scrolls
  for (let i = 0; i < 40; i += 1) {
    const f = dialog(page).locator(`#lp-q-aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`);
    if (i % 2) await f.getByRole('radio').nth(2).check({ force: true });
    else await f.getByRole('textbox').fill(`إجابة ${i}`);
  }
  await submit(page).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent[0].answers).toHaveLength(40);
  expect(sent[0].answers.map((a) => a.q)).toEqual(forty.slice().sort((a, b) => (a.sort_order as number) - (b.sort_order as number)).map((q) => q.id));
  expect(problems).toEqual([]);
});

test('أسئلة بنصوص غريبة (HTML، 200 حرف، اختيارات مكررة وفاضية وطويلة) بتتعرض كنص من غير ما تكسر الشاشة الصغيرة', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  const { problems } = await setUp(page, { questions: [
    question(Q_BRANCH, 'single', { sort_order: 0, label: '<img src=x onerror="window.__xss=1"> أي فرع؟', help: '<b>اختار</b> واحد', is_required: true,
      options: ['<script>window.__xss=2</script>', 'ب'.repeat(80), ' ', '', 'عادي', 'عادي'] }),
    question(Q_TEXT, 'long_text', { sort_order: 1, label: 'ك'.repeat(200), help: 'ش'.repeat(300) }),
    question('66666666-6666-4666-8666-666666666666', 'multi', { sort_order: 2, label: 'مجموعة', options: ['أ'.repeat(80), 'ب'.repeat(80), 'ج'.repeat(80)] }),
    question('77777777-7777-4777-8777-777777777777', 'short_text', { sort_order: 3, label: '   ' }), // a blank label is not drawn
    question('88888888-8888-4888-8888-888888888888', 'short_text', { sort_order: 4, label: 'مخفي', is_active: false }),
  ] });
  await page.goto('/links');
  await button(page).click();
  await expect(dialog(page).locator('fieldset')).toHaveCount(3);
  await expect(dialog(page)).toContainText('<img src=x onerror="window.__xss=1"> أي فرع؟');
  await expect(dialog(page)).toContainText('<script>window.__xss=2</script>');
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(await dialog(page).locator('img, script').count()).toBe(0);
  // blank options are not drawn; the duplicate keeps one of its two
  await expect(dialog(page).locator('fieldset').first().getByRole('radio')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(problems.filter((p) => !/same key/.test(p))).toEqual([]);
});

test('الكيبورد وحده يكفي: اختيار بالأسهم والمسافة، النجوم، الكتابة، وEnter من حقل الاسم بيبعت', async ({ page }) => {
  const { sent } = await setUp(page);
  await page.goto('/links');
  await button(page).click();
  const radios = dialog(page).locator('fieldset', { hasText: 'أي فرع زرت لنا؟' }).getByRole('radio');
  await radios.first().focus();
  await page.keyboard.press('ArrowDown'); // radios of one group: the arrows move and select
  await expect(radios.nth(1)).toBeChecked();
  const starsRadios = dialog(page).locator('fieldset', { hasText: 'كم تقييمك' }).getByRole('radio');
  await starsRadios.first().focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowDown');
  await expect(starsRadios.nth(4)).toBeChecked();
  const nameBox = dialog(page).getByRole('textbox', { name: 'اسمك' });
  await nameBox.fill('منى');
  await nameBox.press('Enter');
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent[0].answers.map((a) => a.value)).toEqual(['منى', 'فرع المعادي', 5]);
});

test('الاتجاه واللغة: النافذة RTL بالعربي، وزرار الإغلاق والعنوان مربوطين بالقارئ الصوتي', async ({ page }) => {
  await setUp(page);
  await page.goto('/links');
  await button(page).click();
  await expect(page.getByTestId('survey-dialog')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('survey-dialog')).toHaveAttribute('lang', 'ar');
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
  await expect(dialog(page)).toHaveAccessibleName('قيّم تجربتك مع دار الفتح');
  await expect(dialog(page)).toHaveAccessibleDescription('دقيقة واحدة بس');
  await expect(dialog(page).getByRole('button', { name: 'إغلاق النافذة' })).toBeVisible();
});

test('تحميل الإعدادات فشل (500): الزرار مش بيظهر وباقي الصفحة سليمة من غير أخطاء', async ({ page }) => {
  const linkBlock = { ...surveyBlock, id: '00000000-0000-4000-8000-000000000002', kind: 'link', sort_order: 20, title: 'تسوّق من المتجر', body: '', url: '/', icon: 'store', look: { style: 'mint', display: 'button' } };
  const { problems } = await setUp(page, { configStatus: 500, blocks: [surveyBlock, linkBlock] });
  await page.goto('/links');
  await expect(page.getByRole('link', { name: /تسوّق من المتجر/ })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  expect(problems.filter((p) => p.startsWith('pageerror'))).toEqual([]);
});

test('الضغط على الخلفية بيقفل النافذة لو مفيش حاجة اتكتبت، ولو اتكتب حاجة مبيقفلهاش بالغلط', async ({ page }) => {
  await setUp(page);
  await page.goto('/links');
  await button(page).click();
  await page.locator('.lp-modal__scrim').click({ position: { x: 5, y: 5 } });
  await expect(dialog(page)).toHaveCount(0);

  await button(page).click();
  await pick(page, 'فرع المعادي');
  await page.locator('.lp-modal__scrim').click({ position: { x: 5, y: 5 } });
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('radio', { name: 'فرع المعادي' })).toBeChecked();
});
