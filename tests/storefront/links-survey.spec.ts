import { test, expect, type Page, type Route } from '../fixtures';

// «تقييم التجربة»: the survey button on the company links page opens the owner's questions in a floating window
// (no new page), the customer answers, and the owner's thank-you message follows. The two links tables, the survey
// tables and the submit function are answered here: nothing is read from or written to the database.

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
const linkBlock = {
  ...surveyBlock, id: '00000000-0000-4000-8000-000000000002', kind: 'link', sort_order: 20, title: 'تسوّق من المتجر', body: '', url: '/', icon: 'store',
  look: { style: 'mint', display: 'button' },
};

const SURVEY = { is_enabled: true, title: 'قيّم تجربتك مع دار الفتح', intro: 'دقيقة واحدة بس', submit_label: 'إرسال رأيي', thanks_title: 'شكرًا لك', thanks_body: 'رأيك وصلنا وسيكون محل اهتمامنا.' };

const question = (id: string, kind: string, patch: Record<string, unknown> = {}) => ({
  id, sort_order: 0, kind, label: 'سؤال', help: '', is_required: false, is_active: true, options: [], is_name: false, ...patch,
});
const QUESTIONS = [
  question('11111111-1111-4111-8111-111111111111', 'short_text', { sort_order: 0, label: 'اسمك', is_name: true }),
  question('22222222-2222-4222-8222-222222222222', 'single', { sort_order: 1, label: 'أي فرع زرت لنا؟', is_required: true, options: ['الفرع الرئيسي', 'فرع المعادي', 'فرع الإسكندرية'] }),
  question('33333333-3333-4333-8333-333333333333', 'rating', { sort_order: 2, label: 'كم تقييمك للاستقبال الخاص بنا في الفروع؟', is_required: true }),
  question('44444444-4444-4444-8444-444444444444', 'multi', { sort_order: 3, label: 'ما هي المشكلة التي تواجهها معنا؟', help: 'اختار كل اللي ينطبق', options: ['التأخير في التسليم', 'نقص الكتب', 'التعامل', 'أخرى'] }),
  question('55555555-5555-4555-8555-555555555555', 'long_text', { sort_order: 4, label: 'اقتراحاتك' }),
];

interface Setup { blocks?: unknown[]; survey?: Record<string, unknown>; questions?: unknown[]; answer?: (route: Route) => Promise<void> | void }

async function setUp(page: Page, opts: Setup = {}) {
  const sent: Record<string, unknown>[] = [];
  await page.addInitScript(() => { try { if (!localStorage.getItem('daralfath-theme')) localStorage.setItem('daralfath-theme', 'light'); } catch { /* private mode */ } });
  await page.route('**/rest/v1/links_page_settings*', (route) => json(route, SETTINGS));
  await page.route('**/rest/v1/links_page_blocks*', (route) => json(route, opts.blocks ?? [surveyBlock, linkBlock]));
  await page.route(/\/rest\/v1\/experience_survey\?/, (route) => json(route, { ...SURVEY, ...opts.survey }));
  await page.route(/\/rest\/v1\/experience_survey_questions/, (route) => json(route, opts.questions ?? QUESTIONS));
  await page.route('**/functions/v1/submit-experience-survey', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    sent.push(route.request().postDataJSON());
    return opts.answer ? opts.answer(route) : json(route, { ok: true });
  });
  return { sent };
}

const button = (page: Page) => page.getByTestId('survey-button');
const dialog = (page: Page) => page.getByRole('dialog');

test('الزرار بيفتح نافذة عايمة فوق الصفحة من غير ما ينقل لصفحة تانية، والإغلاق بيرجّع الفوكس للزرار', async ({ page }) => {
  await setUp(page);
  await page.goto('/links');
  await expect(button(page)).toContainText('قيّم تجربتك');
  await expect(button(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(dialog(page)).toHaveCount(0);

  await button(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toHaveAccessibleName('قيّم تجربتك مع دار الفتح');
  await expect(dialog(page)).toContainText('دقيقة واحدة بس');
  expect(new URL(page.url()).pathname).toBe('/links');
  // the page behind does not scroll while the window is open
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden');

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
  await expect(button(page)).toBeFocused();

  // the close button does the same
  await button(page).click();
  await page.getByRole('button', { name: 'إغلاق النافذة' }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test('الأسئلة بتترسم زي ما اتكتبت، والمطلوب منها متعلّم والاختياري متعلّم', async ({ page }) => {
  await setUp(page);
  await page.goto('/links');
  await button(page).click();

  const q = (name: string) => dialog(page).locator('fieldset', { hasText: name });
  await expect(q('اسمك').locator('.lp-q__tag')).toHaveText('اختياري');
  await expect(q('أي فرع زرت لنا؟').locator('.lp-q__tag')).toHaveText('مطلوب');
  await expect(q('أي فرع زرت لنا؟').getByRole('radio')).toHaveCount(3);
  await expect(q('كم تقييمك').getByRole('radio')).toHaveCount(5);
  await expect(q('ما هي المشكلة').getByRole('checkbox')).toHaveCount(4);
  await expect(q('ما هي المشكلة')).toContainText('اختار كل اللي ينطبق');
  await expect(q('اقتراحاتك').getByRole('textbox')).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'إرسال رأيي' })).toBeVisible();
});

test('الإرسال من غير الأسئلة المطلوبة بيتمنع برسالة تحت كل سؤال، ومفيش حاجة بتتبعت', async ({ page }) => {
  const { sent } = await setUp(page);
  await page.goto('/links');
  await button(page).click();

  await dialog(page).getByRole('button', { name: 'إرسال رأيي' }).click();
  await expect(dialog(page).getByRole('alert')).toHaveCount(2);
  await expect(dialog(page).locator('fieldset', { hasText: 'أي فرع زرت لنا؟' })).toContainText('اختار إجابة');
  await expect(dialog(page).locator('fieldset', { hasText: 'كم تقييمك' })).toContainText('اختار تقييم من نجمة لـ 5');
  // the first question that needs an answer gets the focus
  await expect(dialog(page).getByRole('radio', { name: 'الفرع الرئيسي' })).toBeFocused();
  expect(sent).toHaveLength(0);

  // answering one clears only its own message
  await dialog(page).locator('label.lp-opt', { hasText: 'فرع المعادي' }).locator('input').check({ force: true });
  await expect(dialog(page).getByRole('alert')).toHaveCount(1);
});

test('الإجابات بتتبعت زي ما اتجاوبت (الاختياري اللي اتساب مش بيتبعت)، وبعدها رسالة الشكر بتاعت صاحب المتجر', async ({ page }) => {
  const { sent } = await setUp(page);
  await page.goto('/links');
  await button(page).click();

  await dialog(page).locator('label.lp-opt', { hasText: 'فرع المعادي' }).locator('input').check({ force: true });
  await dialog(page).getByRole('radio', { name: /^4 من 5/ }).check({ force: true });
  await dialog(page).locator('label.lp-opt', { hasText: 'التأخير في التسليم' }).locator('input').check({ force: true });
  await dialog(page).locator('label.lp-opt', { hasText: 'أخرى' }).locator('input').check({ force: true });
  await dialog(page).getByRole('button', { name: 'إرسال رأيي' }).click();

  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  await expect(page.getByTestId('survey-thanks')).toContainText('شكرًا لك');
  await expect(page.getByTestId('survey-thanks')).toContainText('رأيك وصلنا وسيكون محل اهتمامنا.');
  // no name and no suggestion were written, so they were not sent
  expect(sent).toEqual([{
    answers: [
      { q: '22222222-2222-4222-8222-222222222222', value: 'فرع المعادي' },
      { q: '33333333-3333-4333-8333-333333333333', value: 4 },
      { q: '44444444-4444-4444-8444-444444444444', value: ['التأخير في التسليم', 'أخرى'] },
    ],
    website: '',
  }]);

  await page.getByRole('button', { name: 'إغلاق', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test('الاسم اختياري: لو اتكتب بيتبعت، والحقل المخفي بتاع السكربتات فاضي دايمًا', async ({ page }) => {
  const { sent } = await setUp(page);
  await page.goto('/links');
  await button(page).click();
  await dialog(page).getByRole('textbox', { name: 'اسمك' }).fill('  منى  ');
  await dialog(page).locator('label.lp-opt', { hasText: 'الفرع الرئيسي' }).locator('input').check({ force: true });
  await dialog(page).getByRole('radio', { name: /^5 من 5/ }).check({ force: true });
  await dialog(page).getByRole('textbox', { name: 'اقتراحاتك' }).fill('شكرًا على الخدمة');
  await dialog(page).getByRole('button', { name: 'إرسال رأيي' }).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent[0].answers).toEqual([
    { q: '11111111-1111-4111-8111-111111111111', value: 'منى' },
    { q: '22222222-2222-4222-8222-222222222222', value: 'الفرع الرئيسي' },
    { q: '33333333-3333-4333-8333-333333333333', value: 5 },
    { q: '55555555-5555-4555-8555-555555555555', value: 'شكرًا على الخدمة' },
  ]);
  expect(sent[0].website).toBe('');
});

test('لو الإرسال فشل، الإجابات بتفضل ورسالة السيرفر بتظهر، وتقدر تبعت تاني', async ({ page }) => {
  let attempt = 0;
  const { sent } = await setUp(page, {
    answer: (route) => {
      attempt += 1;
      return attempt === 1 ? json(route, { error: 'بعتّ ردود كتير في وقت قصير. حاول تاني بعد شوية.' }, 429) : json(route, { ok: true });
    },
  });
  await page.goto('/links');
  await button(page).click();
  await dialog(page).locator('label.lp-opt', { hasText: 'فرع المعادي' }).locator('input').check({ force: true });
  await dialog(page).getByRole('radio', { name: /^3 من 5/ }).check({ force: true });
  await dialog(page).getByRole('button', { name: 'إرسال رأيي' }).click();

  await expect(dialog(page).getByRole('alert')).toHaveText('بعتّ ردود كتير في وقت قصير. حاول تاني بعد شوية.');
  await expect(dialog(page).getByRole('radio', { name: 'فرع المعادي' })).toBeChecked();
  await expect(page.getByTestId('survey-thanks')).toHaveCount(0);

  await dialog(page).getByRole('button', { name: 'إرسال رأيي' }).click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
  expect(sent).toHaveLength(2);
});

test('الزرار مش بيظهر لو الاستبيان مقفول أو من غير أسئلة شغّالة، وباقي الصفحة زي ما هي', async ({ page }) => {
  await setUp(page, { survey: { is_enabled: false } });
  await page.goto('/links');
  await expect(page.getByRole('link', { name: /تسوّق من المتجر/ })).toBeVisible();
  await expect(button(page)).toHaveCount(0);

  const other = await page.context().newPage();
  await setUp(other, { questions: [] });
  await other.goto('/links');
  await expect(other.getByRole('link', { name: /تسوّق من المتجر/ })).toBeVisible();
  await expect(button(other)).toHaveCount(0);
});

test('الوضع الليلي: النافذة بألوان الليلي، ومن الكيبورد التاب بيلف جواها بس', async ({ page }) => {
  await setUp(page);
  await page.addInitScript(() => { try { localStorage.setItem('daralfath-theme', 'dark'); } catch { /* private mode */ } });
  await page.goto('/links');
  await button(page).click();
  await expect(page.getByTestId('survey-dialog')).toHaveAttribute('data-lp-theme', 'dark');
  const panelBg = await page.locator('.lp-modal__panel').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(panelBg).toBe('rgb(0, 29, 65)'); // --lp-surface, night

  const inside = async () => dialog(page).evaluate((el) => el.contains(document.activeElement));
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    expect(await inside()).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await inside()).toBe(true);
});

test('على الموبايل: النافذة ورقة طالعة من تحت، والإرسال زرار ثابت تحت الأسئلة', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await setUp(page);
  await page.goto('/links');
  await button(page).click();
  const panel = page.locator('.lp-modal__panel');
  await expect(panel).toBeVisible();
  // it rises into place; once there it sits on the bottom edge, as wide as the screen and no taller than 92% of it
  await expect.poll(async () => { const b = (await panel.boundingBox())!; return Math.round(b.y + b.height); }).toBe(780);
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.x)).toBe(0);
  expect(Math.round(box.width)).toBe(390);
  expect(box.height).toBeLessThanOrEqual(780 * 0.92 + 1);
  await expect(dialog(page).getByRole('button', { name: 'إرسال رأيي' })).toBeInViewport();
  // nothing sideways
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
