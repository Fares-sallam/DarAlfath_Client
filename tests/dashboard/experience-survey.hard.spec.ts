import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «تقييم التجربة» في اللوحة، الحالات الصعبة: مئات الردود، جداول مش موجودة، أخطاء السيرفر، بيانات تالفة أو خبيثة،
// الحفظ اللي بيفشل، الحد الأقصى للأسئلة، والموبايل. كل حاجة هنا مردود عليها من نسخة صغيرة في الذاكرة، ومفيش حاجة بتوصل لقاعدة البيانات.

test.use({ storageState: { cookies: [], origins: [] } });

type Row = Record<string, any>;
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const Q_BRANCH = '22222222-2222-4222-8222-222222222222';
const Q_STARS = '33333333-3333-4333-8333-333333333333';
const Q_NAME = '11111111-1111-4111-8111-111111111111';

const question = (id: string, kind: string, patch: Row = {}): Row => ({
  id, sort_order: 0, kind, label: 'سؤال', help: '', is_required: false, is_active: true, options: [], is_name: false, ...patch,
});
const SURVEY = { is_enabled: true, title: 'قيّم تجربتك', intro: '', submit_label: 'إرسال', thanks_title: 'شكرًا لك', thanks_body: 'رأيك وصلنا وسيكون محل اهتمامنا.' };
const QUESTIONS = [
  question(Q_NAME, 'short_text', { sort_order: 0, label: 'اسمك', is_name: true }),
  question(Q_BRANCH, 'single', { sort_order: 1, label: 'أي فرع زرت لنا؟', is_required: true, options: ['الفرع الرئيسي', 'فرع المعادي'] }),
  question(Q_STARS, 'rating', { sort_order: 2, label: 'كم تقييمك للاستقبال؟', is_required: true }),
];
const answer = (q: string, kind: string, label: string, value: unknown, is_name = false): Row => ({ q, kind, label, value, ...(is_name ? { is_name: true } : {}) });
const stars = (n: number) => answer(Q_STARS, 'rating', 'كم تقييمك للاستقبال؟', n);

const makeResponses = (count: number, read = false): Row[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `resp-${String(i).padStart(4, '0')}`,
    created_at: new Date(Date.UTC(2027, 0, 1, 0, 0, 0) + (count - i) * 60_000).toISOString(),
    is_read: read,
    answers: [stars(1 + (i % 5))],
  }));

interface Opts {
  questions?: Row[]; responses?: Row[]; survey?: Row | null;
  /** answer every survey table with "relation does not exist" */
  missingTables?: 'PGRST205' | '42P01';
  /** answer the responses table with a server error */
  responsesFail?: boolean;
}

async function setUp(page: Page, opts: Opts = {}) {
  const state = {
    survey: opts.survey === undefined ? { ...SURVEY } : opts.survey,
    questions: [...(opts.questions ?? QUESTIONS)],
    responses: opts.responses ?? [],
  };
  const patches: { ids: string[]; url: string; body: Row }[] = [];
  const rpcs: Row[] = [];
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  await signInAsFakeOwner(page);

  const missing = (route: Route) => json(route, { code: opts.missingTables, message: 'relation "public.experience_survey" does not exist', details: null, hint: null }, 404);

  await page.route('**/rest/v1/rpc/experience_survey_save', (route) => {
    if (opts.missingTables) return json(route, { code: 'PGRST202', message: 'function not found' }, 404);
    const body = route.request().postDataJSON();
    rpcs.push(body);
    if (body.p_settings) state.survey = { ...(state.survey ?? {}), ...body.p_settings };
    state.questions = state.questions.filter((q) => !body.p_removed_ids.includes(q.id));
    for (const row of body.p_questions as Row[]) {
      const at = state.questions.findIndex((q) => q.id === row.id);
      if (at >= 0) state.questions[at] = { ...state.questions[at], ...row };
      else state.questions.push(row);
    }
    state.questions.sort((a, b) => a.sort_order - b.sort_order);
    return json(route, null);
  });
  await page.route(/\/rest\/v1\/experience_survey\?/, (route) => {
    if (opts.missingTables) return missing(route);
    if (state.survey === null) return json(route, []); // what the API answers when the one row is not there
    return json(route, state.survey);
  });
  await page.route(/\/rest\/v1\/experience_survey_questions/, (route) => (opts.missingTables ? missing(route) : json(route, state.questions)));
  await page.route(/\/rest\/v1\/experience_survey_responses/, (route) => {
    const req = route.request();
    if (opts.missingTables) return missing(route);
    if (opts.responsesFail) return json(route, { code: 'XX000', message: 'connection to server lost' }, 500);
    if (req.method() === 'HEAD') {
      const unread = state.responses.filter((r) => r && !r.is_read).length;
      return route.fulfill({ status: 200, headers: { 'content-range': `0-0/${unread}`, 'access-control-expose-headers': 'content-range' }, body: '' });
    }
    if (req.method() === 'GET') return json(route, [...state.responses].sort((a, b) => String(b?.created_at).localeCompare(String(a?.created_at))));
    if (req.method() === 'PATCH') {
      const ids = decodeURIComponent(req.url()).match(/id=in\.\(([^)]*)\)/)?.[1].split(',') ?? [];
      patches.push({ ids, url: req.url(), body: req.postDataJSON() });
      state.responses = state.responses.map((r) => (r && ids.includes(r.id) ? { ...r, ...req.postDataJSON() } : r));
    }
    return route.fulfill({ status: 204, body: '' });
  });
  await page.route('**/rest/v1/links_page_settings*', (route) => json(route, {
    is_enabled: true, title: '', tagline: '', show_logo: true, button_shape: 'rounded', background: 'pattern', footer_text: '', seo_title: '', seo_description: '', share_image_url: null,
  }));
  await page.route('**/rest/v1/links_page_blocks*', (route) => json(route, []));
  await page.route('**/rest/v1/product_reviews*', (route) => {
    if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '0-0/0', 'access-control-expose-headers': 'content-range' }, body: '' });
    return json(route, []);
  });
  return { state, patches, rpcs, problems };
}

const setupUrl = '/reviews?tab=experience&view=setup';
const questionsList = (page: Page) => page.getByTestId('survey-question');
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('تعليم 250 رد كمقروء: بيتبعت على دفعات (100 كحد أقصى) وكل رابط قصير، وكلهم بيتعلّموا والعدّاد بيصفّر', async ({ page }) => {
  const { patches, problems } = await setUp(page, { responses: makeResponses(250) });
  await page.goto('/reviews?tab=experience');
  await expect(page.getByTestId('survey-unread-count')).toHaveText('250');

  await page.getByTestId('survey-mark-all-read').click();
  await expect(page.getByTestId('survey-unread-count')).toHaveText('0');
  expect(patches).toHaveLength(3);
  expect(patches.map((p) => p.ids.length)).toEqual([100, 100, 50]);
  for (const p of patches) {
    expect(p.url.length, 'the address stays well inside the usual 8 KB request-line limit').toBeLessThan(2500);
    expect(p.body).toEqual({ is_read: true });
  }
  expect(new Set(patches.flatMap((p) => p.ids)).size).toBe(250);
  await expect(page.getByTestId('survey-mark-all-read')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('1000 رد: فيه تنبيه إن المعروض أحدث 1000 بس والعدّاد بعلامة +، و999 من غير تنبيه', async ({ page }) => {
  await setUp(page, { responses: makeResponses(1000, true) });
  await page.goto('/reviews?tab=experience');
  await expect(page.getByTestId('survey-capped-note')).toContainText('أحدث 1000 رد');
  await expect(page.getByTestId('survey-total-count')).toHaveText('1000+');
  await expect(page.getByTestId('survey-response')).toHaveCount(30); // pages of 30

  const other = await page.context().newPage();
  await setUp(other, { responses: makeResponses(999, true) });
  await other.goto('/reviews?tab=experience');
  await expect(other.getByTestId('survey-total-count')).toHaveText('999');
  await expect(other.getByTestId('survey-capped-note')).toHaveCount(0);
});

for (const code of ['PGRST205', '42P01'] as const) {
  test(`الجداول لسه مش موجودة (${code}): الإعداد بيقول لازم الترحيل، والردود فاضية، والعدّاد صفر، ومفيش حاجة بتقع`, async ({ page }) => {
    const { problems } = await setUp(page, { missingTables: code });
    await page.goto(setupUrl);
    await expect(page.getByRole('alert').filter({ hasText: 'تعذّر تحميل الاستبيان' })).toContainText('لازم تطبيق ترحيل «تقييم التجربة»');

    await page.goto('/reviews?tab=experience');
    await expect(page.getByTestId('survey-no-responses')).toBeVisible();
    await expect(page.getByTestId('reviews-tab-experience')).not.toContainText(/\d/);
    await expect(page.getByTestId('pending-reviews-badge')).toHaveCount(0);

    // the books comments tab and the rest of the dashboard are untouched
    await page.getByTestId('reviews-tab-books').click();
    await expect(page.getByRole('heading', { name: 'تقييمات العملاء' })).toBeVisible();
    expect(problems.filter((p) => p.startsWith('pageerror'))).toEqual([]);
  });
}

test('صفحة الروابط قبل الترحيل: عنصر «استبيان» بيقول إن الترحيل لازم، من غير ما الصفحة تقع، وباقي العناصر شغّالة', async ({ page }) => {
  const { problems } = await setUp(page, { missingTables: 'PGRST205' });
  await page.goto('/links-page');
  await page.getByTestId('add-survey').click();
  await expect(page.getByTestId('survey-status')).toContainText('لازم تطبيق ترحيل «تقييم التجربة»');
  await expect(page.getByTestId('links-block').first()).toHaveAttribute('data-kind', 'survey');
  await expect(page.getByTestId('add-survey')).toBeVisible();
  expect(problems.filter((p) => p.startsWith('pageerror'))).toEqual([]);
});

test('خطأ سيرفر في الردود: رسالة واضحة في مكانها بس، والتاب التاني شغّال', async ({ page }) => {
  test.setTimeout(60_000);
  await setUp(page, { responsesFail: true, responses: makeResponses(3) });
  await page.goto('/reviews?tab=experience');
  await expect(page.getByRole('alert').filter({ hasText: 'تعذّر تحميل الردود' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('pending-reviews-badge')).toHaveCount(0); // the counter fails quietly to zero
  await page.getByTestId('reviews-tab-books').click();
  await expect(page.getByRole('heading', { name: 'تقييمات العملاء' })).toBeVisible();
});

test('نص خبيث أو غريب في الإجابات (HTML، سكربت، اتجاه معكوس، سطر طويل من غير مسافات، إيموجي) بيتعرض كنص وبس من غير ما الصفحة تتكسر', async ({ page }) => {
  const long = 'ع'.repeat(3000);
  const { problems } = await setUp(page, {
    responses: [
      { id: 'x1', created_at: '2027-01-12T10:00:00Z', is_read: false, answers: [
        answer(Q_NAME, 'short_text', 'اسمك', '<img src=x onerror="window.__xss=1">', true),
        answer(Q_BRANCH, 'single', 'أي فرع <b>زرت</b>؟', '<script>window.__xss=2</script>'),
        answer('t1', 'long_text', 'اقتراحاتك', `${long}\n\n😀😀😀 ‮evil‬`),
        answer('t2', 'short_text', 'ملاحظة', 'javascript:alert(1) " \' ` ${7*7} {{7*7}}'),
      ] },
    ],
  });
  await page.goto('/reviews?tab=experience');
  const row = page.getByTestId('survey-response').first();
  await expect(row).toContainText('<img src=x onerror="window.__xss=1">');
  await expect(row).toContainText('<script>window.__xss=2</script>');
  await expect(row).toContainText('😀😀😀');
  await expect(row).toContainText('${7*7} {{7*7}}');
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(await page.locator('[data-testid="survey-responses"] img, [data-testid="survey-responses"] script').count()).toBe(0);
  expect(await noOverflow(page), 'a 3000-letter word must wrap, not widen the page').toBe(true);
  expect(problems).toEqual([]);
});

test('سؤال اتغيّر نوعه بعد ما جت عليه ردود: ملخصين منفصلين (اختيار ونجوم) من غير ما يتلخبطوا ومن غير تحذيرات', async ({ page }) => {
  const { problems } = await setUp(page, {
    responses: [
      { id: 'a', created_at: '2027-01-12T10:00:00Z', is_read: true, answers: [answer(Q_BRANCH, 'rating', 'أي فرع؟', 5)] },
      { id: 'b', created_at: '2027-01-11T10:00:00Z', is_read: true, answers: [answer(Q_BRANCH, 'rating', 'أي فرع؟', 3)] },
      { id: 'c', created_at: '2027-01-10T10:00:00Z', is_read: true, answers: [answer(Q_BRANCH, 'single', 'أي فرع؟', 'فرع المعادي')] },
      { id: 'd', created_at: '2027-01-09T10:00:00Z', is_read: true, answers: [answer(Q_BRANCH, 'single', 'أي فرع؟', 'فرع المعادي')] },
    ],
  });
  await page.goto('/reviews?tab=experience');
  const cards = page.locator(`[data-testid="survey-summary"][data-q="${Q_BRANCH}"]`);
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ has: page.getByTestId('survey-mean') })).toContainText('2 من 4 جاوبوا');
  await expect(cards.filter({ has: page.getByTestId('survey-mean') }).getByTestId('survey-mean')).toHaveText('4');
  await expect(cards.filter({ hasNot: page.getByTestId('survey-mean') })).toContainText('فرع المعادي');
  await expect(cards.filter({ hasNot: page.getByTestId('survey-mean') })).toContainText('2 من 4 جاوبوا');
  expect(problems).toEqual([]);
});

test('بيانات تالفة في الردود (إجابات مش مصفوفة، نجوم برا 1-5، عناصر null): بتتخطى وباقي الردود والملخص سليمين', async ({ page }) => {
  const { problems } = await setUp(page, {
    responses: [
      { id: 'good', created_at: '2027-01-12T10:00:00Z', is_read: false, answers: [stars(4)] },
      { id: 'bad1', created_at: '2027-01-11T10:00:00Z', is_read: false, answers: 'oops' },
      { id: 'bad2', created_at: '2027-01-10T10:00:00Z', is_read: false, answers: [null, 5, 'x', { q: 1 }, { q: Q_STARS, kind: 'rating', label: 'ر', value: 99 }, { q: Q_STARS, kind: 'rating', label: 'ر', value: 2.5 }, { q: Q_STARS, kind: 'multi', label: 'ر', value: [1, 2] }] },
      { id: 'good2', created_at: '2027-01-09T10:00:00Z', is_read: true, answers: [stars(2)] },
      null,
    ] as Row[],
  });
  await page.goto('/reviews?tab=experience');
  const card = page.locator(`[data-testid="survey-summary"][data-q="${Q_STARS}"]`);
  await expect(card.getByTestId('survey-mean')).toHaveText('3'); // (4 + 2) / 2: nothing from the damaged rows
  await expect(page.getByTestId('survey-response').first()).toContainText('4 من 5');
  expect(problems).toEqual([]);
});

test('الحفظ بيفشل من السيرفر: رسالة الخطأ بتظهر، التعديلات بتفضل وشريط الحفظ كمان، وإعادة المحاولة بتنجح', async ({ page }) => {
  const { rpcs } = await setUp(page, { responses: [] });
  let calls = 0;
  await page.route('**/rest/v1/rpc/experience_survey_save', (route) => {
    calls += 1;
    if (calls === 1) return json(route, { code: '23514', message: 'new row violates check constraint' }, 400);
    return route.fallback();
  });
  await page.goto(setupUrl);
  await page.getByTestId('add-question-rating').click();
  await questionsList(page).nth(3).getByTestId('question-label').fill('سؤال جديد');

  await page.getByTestId('survey-save').click();
  await expect(page.getByText('تعذّر الحفظ: new row violates check constraint')).toBeVisible();
  await expect(page.getByTestId('survey-save-bar')).toBeVisible();
  await expect(questionsList(page)).toHaveCount(4);
  await expect(questionsList(page).nth(3).getByTestId('question-label')).toHaveValue('سؤال جديد');
  expect(rpcs).toHaveLength(0);

  await page.getByTestId('survey-save').click();
  await expect.poll(() => rpcs.length).toBe(1);
  expect(rpcs[0].p_questions).toHaveLength(4);
  await expect(page.getByTestId('survey-save-bar')).toHaveCount(0);
});

test('الحد الأقصى 40 سؤال: أزرار الإضافة بتقفل وبتقول ليه، وحذف سؤال بيفتحها تاني، والحفظ بيبعت 40 بالظبط', async ({ page }) => {
  const forty = Array.from({ length: 40 }, (_, i) => question(`aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, 'rating', { sort_order: i, label: `سؤال ${i + 1}` }));
  const { rpcs } = await setUp(page, { questions: forty });
  await page.goto(setupUrl);
  await expect(questionsList(page)).toHaveCount(40);
  await expect(page.getByTestId('survey-full-note')).toContainText('40 سؤال');
  for (const kind of ['single', 'multi', 'rating', 'short_text', 'long_text']) await expect(page.getByTestId(`add-question-${kind}`)).toBeDisabled();
  await expect(page.getByTestId('add-question-name')).toBeDisabled();
  await page.getByTestId('add-question-rating').click({ force: true });
  await expect(questionsList(page)).toHaveCount(40); // a forced click still cannot go past the limit

  page.once('dialog', (d) => d.accept());
  await questionsList(page).last().getByRole('button', { name: 'حذف السؤال 40' }).click();
  await expect(page.getByTestId('survey-full-note')).toHaveCount(0);
  await expect(page.getByTestId('add-question-rating')).toBeEnabled();
  await page.getByTestId('add-question-rating').click();
  await questionsList(page).last().getByTestId('question-label').fill('الأربعين الجديد');
  await page.getByTestId('survey-save').click();
  await expect.poll(() => rpcs.length).toBe(1);
  expect(rpcs[0].p_questions).toHaveLength(40);
  expect(rpcs[0].p_removed_ids).toEqual(['aaaaaaaa-aaaa-4aaa-8aaa-000000000039']);
});

test('نص سؤال أطول من 200 حرف بيتقص عند الحد، والمعاينة بتتحمّله من غير ما تتكسر', async ({ page }) => {
  await setUp(page);
  await page.goto(setupUrl);
  await page.getByTestId('add-question-short_text').click();
  const added = questionsList(page).nth(3);
  await added.getByTestId('question-label').fill('ك'.repeat(260));
  expect((await added.getByTestId('question-label').inputValue()).length).toBe(200);
  expect(await noOverflow(page)).toBe(true);
});

test('الصف الأساسي للإعدادات مش موجود (قاعدة جديدة): الصفحة بتفتح بالقيم الافتراضية بدل ما تقع', async ({ page }) => {
  const { problems } = await setUp(page, { survey: null });
  await page.goto(setupUrl);
  await expect(page.getByTestId('survey-title')).toHaveValue('قيّم تجربتك');
  await expect(questionsList(page)).toHaveCount(3);
  expect(problems).toEqual([]);
});

test('الموبايل (375px): صفحة الإعداد وصفحة الردود من غير سكرول أفقي', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setUp(page, { responses: makeResponses(40) });
  await page.goto(setupUrl);
  await expect(questionsList(page)).toHaveCount(3);
  expect(await noOverflow(page)).toBe(true);
  await page.goto('/reviews?tab=experience');
  await expect(page.getByTestId('survey-responses')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});
