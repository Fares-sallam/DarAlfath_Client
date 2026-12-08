import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «تقييمات العملاء ← تقييم التجربة»: the owner writes the survey (questions, choices, the thank-you message) with a live
// preview of the very window customers get, and reads what they answered. The survey tables are answered here from a
// small in-memory copy; every write is recorded and applied to that copy, nothing reaches the database.

test.use({ storageState: { cookies: [], origins: [] } });

interface Write { method: string; url: string; body: any }
type Row = Record<string, any>;

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const Q_NAME = '11111111-1111-4111-8111-111111111111';
const Q_BRANCH = '22222222-2222-4222-8222-222222222222';
const Q_STARS = '33333333-3333-4333-8333-333333333333';
const Q_ISSUES = '44444444-4444-4444-8444-444444444444';

const question = (id: string, kind: string, patch: Row = {}): Row => ({
  id, sort_order: 0, kind, label: 'سؤال', help: '', is_required: false, is_active: true, options: [], is_name: false, ...patch,
});

const SURVEY = { is_enabled: true, title: 'قيّم تجربتك', intro: '', submit_label: 'إرسال', thanks_title: 'شكرًا لك', thanks_body: 'رأيك وصلنا وسيكون محل اهتمامنا.' };
const QUESTIONS = [
  question(Q_NAME, 'short_text', { sort_order: 0, label: 'اسمك', is_name: true }),
  question(Q_BRANCH, 'single', { sort_order: 1, label: 'أي فرع زرت لنا؟', is_required: true, options: ['الفرع الرئيسي', 'فرع المعادي'] }),
  question(Q_STARS, 'rating', { sort_order: 2, label: 'كم تقييمك للاستقبال في الفروع؟', is_required: true }),
  question(Q_ISSUES, 'multi', { sort_order: 3, label: 'ما هي المشكلة التي تواجهها معنا؟', options: ['التأخير في التسليم', 'نقص الكتب', 'أخرى'] }),
];

const answer = (q: string, kind: string, label: string, value: unknown, is_name = false): Row => ({ q, kind, label, value, ...(is_name ? { is_name: true } : {}) });
const RESPONSES: Row[] = [
  { id: 'r1', created_at: '2027-01-12T10:00:00Z', is_read: false, answers: [
    answer(Q_NAME, 'short_text', 'اسمك', 'منى', true), answer(Q_BRANCH, 'single', 'أي فرع زرت لنا؟', 'فرع المعادي'),
    answer(Q_STARS, 'rating', 'كم تقييمك للاستقبال في الفروع؟', 4), answer(Q_ISSUES, 'multi', 'ما هي المشكلة التي تواجهها معنا؟', ['التأخير في التسليم', 'أخرى']),
  ] },
  { id: 'r2', created_at: '2027-01-11T10:00:00Z', is_read: false, answers: [
    answer(Q_BRANCH, 'single', 'أي فرع زرت لنا؟', 'الفرع الرئيسي'), answer(Q_STARS, 'rating', 'كم تقييمك للاستقبال في الفروع؟', 5),
  ] },
  { id: 'r3', created_at: '2027-01-10T10:00:00Z', is_read: true, answers: [
    answer(Q_BRANCH, 'single', 'أي فرع زرت لنا؟', 'فرع المعادي'), answer(Q_STARS, 'rating', 'كم تقييمك للاستقبال في الفروع؟', 3),
  ] },
];

async function setUp(page: Page, opts: { survey?: Row; questions?: Row[]; responses?: Row[]; links?: Row[] } = {}) {
  const state = {
    survey: { ...SURVEY, ...opts.survey },
    questions: [...(opts.questions ?? QUESTIONS)],
    responses: opts.responses ?? RESPONSES.map((r) => ({ ...r })),
    links: opts.links ?? [],
  };
  const writes: Write[] = [];
  const rpcs: Row[] = [];
  await signInAsFakeOwner(page);

  await page.route('**/rest/v1/rpc/experience_survey_save', (route) => {
    const body = route.request().postDataJSON();
    rpcs.push(body);
    if (body.p_settings) state.survey = { ...state.survey, ...body.p_settings };
    state.questions = state.questions.filter((q) => !body.p_removed_ids.includes(q.id));
    for (const row of body.p_questions as Row[]) {
      const at = state.questions.findIndex((q) => q.id === row.id);
      if (at >= 0) state.questions[at] = { ...state.questions[at], ...row };
      else state.questions.push(row);
    }
    state.questions.sort((a, b) => a.sort_order - b.sort_order);
    return json(route, null);
  });
  await page.route(/\/rest\/v1\/experience_survey\?/, (route) => json(route, state.survey));
  await page.route(/\/rest\/v1\/experience_survey_questions/, (route) => json(route, state.questions));
  await page.route(/\/rest\/v1\/experience_survey_responses/, (route) => {
    const req = route.request();
    if (req.method() === 'HEAD') {
      const unread = state.responses.filter((r) => !r.is_read).length;
      return route.fulfill({ status: 200, headers: { 'content-range': `0-0/${unread}`, 'access-control-expose-headers': 'content-range' }, body: '' });
    }
    if (req.method() === 'GET') return json(route, [...state.responses].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    writes.push({ method: req.method(), url: req.url(), body: req.method() === 'PATCH' ? req.postDataJSON() : null });
    if (req.method() === 'PATCH') {
      const ids = decodeURIComponent(req.url()).match(/id=in\.\(([^)]*)\)/)?.[1].split(',') ?? [];
      state.responses = state.responses.map((r) => (ids.includes(r.id) ? { ...r, ...req.postDataJSON() } : r));
    } else if (req.method() === 'DELETE') {
      const id = decodeURIComponent(req.url()).match(/id=eq\.([^&]*)/)?.[1];
      state.responses = state.responses.filter((r) => r.id !== id);
    }
    return route.fulfill({ status: 204, body: '' });
  });

  // the company links page the window opens over (and the editor of its button)
  await page.route('**/rest/v1/rpc/links_page_save', (route) => json(route, null));
  await page.route('**/rest/v1/links_page_settings*', (route) => json(route, {
    is_enabled: true, title: '', tagline: 'ننشر المعرفة الهادفة', show_logo: true, button_shape: 'rounded', background: 'pattern',
    footer_text: '', seo_title: '', seo_description: '', share_image_url: null,
  }));
  await page.route('**/rest/v1/links_page_blocks*', (route) => json(route, state.links));
  // the book comments tab
  await page.route('**/rest/v1/product_reviews*', (route) => {
    if (route.request().method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': '0-0/0', 'access-control-expose-headers': 'content-range' }, body: '' });
    return json(route, []);
  });
  return { state, writes, rpcs };
}

const setupUrl = '/reviews?tab=experience&view=setup';
const screen = (page: Page) => page.getByTestId('survey-preview-screen');
const previewDialog = (page: Page) => screen(page).getByRole('dialog');
const questionsList = (page: Page) => page.getByTestId('survey-question');

test('تقييمات العملاء: تابين (تعليقات الكتب | تقييم التجربة)، والعدد الجديد جنب التاب وفي القايمة الجانبية', async ({ page }) => {
  await setUp(page);
  await page.goto('/reviews');
  await expect(page.getByRole('heading', { name: 'تقييمات العملاء' })).toBeVisible();
  await expect(page.getByTestId('reviews-tab-books')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('reviews-tab-experience')).toContainText('2'); // two answers not opened yet
  // the menu's number: comments waiting (none) + survey answers not opened (2)
  await expect(page.getByTestId('pending-reviews-badge')).toHaveText('2');

  await page.getByTestId('reviews-tab-experience').click();
  await expect(page.getByTestId('reviews-tab-experience')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/tab=experience/);
  await expect(page.getByTestId('survey-responses')).toBeVisible();

  await page.getByTestId('reviews-tab-books').click();
  await expect(page).not.toHaveURL(/tab=experience/);
});

test('الردود: ملخص كل سؤال (متوسط النجوم وعدد كل اختيار)، والرد الجديد متعلّم، واسم العميل عنوان الرد', async ({ page }) => {
  await setUp(page);
  await page.goto('/reviews?tab=experience');

  await expect(page.getByTestId('survey-unread-count')).toHaveText('2');
  await expect(page.getByTestId('survey-total-count')).toHaveText('3');

  const stars = page.locator(`[data-testid="survey-summary"][data-q="${Q_STARS}"]`);
  await expect(stars.getByTestId('survey-mean')).toHaveText('4');
  await expect(stars).toContainText('3 من 3 جاوبوا');
  const branch = page.locator(`[data-testid="survey-summary"][data-q="${Q_BRANCH}"]`);
  await expect(branch.locator('li').first()).toContainText('فرع المعادي');
  await expect(branch.locator('li').first()).toContainText('2');

  const rows = page.getByTestId('survey-response');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('منى');
  await expect(rows.nth(0)).toContainText('فرع المعادي');
  await expect(rows.nth(0)).toContainText('التأخير في التسليم، أخرى');
  await expect(rows.nth(0)).toHaveAttribute('data-read', 'false');
  await expect(rows.nth(1)).toContainText('من غير اسم');
  await expect(rows.nth(2)).toHaveAttribute('data-read', 'true');
});

test('تعليم رد كمقروء وتعليم الكل بيبعتوا التحديث، والعدّاد بينزل، والحذف نهائي بعد تأكيد', async ({ page }) => {
  const { writes } = await setUp(page);
  await page.goto('/reviews?tab=experience');
  const rows = page.getByTestId('survey-response');

  await rows.nth(0).getByRole('button', { name: 'تعليم الرد كمقروء' }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ method: 'PATCH', body: { is_read: true } });
  expect(decodeURIComponent(writes[0].url)).toContain('id=in.(r1)');
  await expect(page.getByTestId('survey-unread-count')).toHaveText('1');

  await page.getByTestId('survey-mark-all-read').click();
  await expect.poll(() => writes.length).toBe(2);
  expect(decodeURIComponent(writes[1].url)).toContain('id=in.(r2)');
  await expect(page.getByTestId('survey-mark-all-read')).toHaveCount(0);

  page.once('dialog', (d) => d.accept());
  await rows.nth(2).getByRole('button', { name: 'حذف الرد' }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2].method).toBe('DELETE');
  await expect(rows).toHaveCount(2);
});

test('إعداد الاستبيان: المعاينة بتبيّن الأسئلة، وإضافة سؤال اختيار واحد بتظهر فيها قبل الحفظ، والحفظ بيبعت الأسئلة بترتيبها', async ({ page }) => {
  const { rpcs } = await setUp(page);
  await page.goto(setupUrl);

  await expect(questionsList(page)).toHaveCount(4);
  // the preview is the real window, over the links page
  await expect(previewDialog(page)).toBeVisible();
  await expect(previewDialog(page)).toContainText('أي فرع زرت لنا؟');

  await page.getByTestId('add-question-single').click();
  const added = questionsList(page).nth(4);
  await added.getByTestId('question-label').fill('إزاي عرفت عننا؟');
  const options = added.getByTestId('question-options').getByRole('textbox');
  await options.nth(0).fill('فيسبوك');
  await options.nth(1).fill('صديق');
  // pressing Enter in an option adds the next one
  await options.nth(1).press('Enter');
  await expect(added.getByTestId('question-options').getByRole('textbox')).toHaveCount(3);
  await added.getByTestId('question-options').getByRole('textbox').nth(2).fill('إعلان');

  // before saving, the window already shows it
  await expect(previewDialog(page)).toContainText('إزاي عرفت عننا؟');
  await expect(previewDialog(page).getByRole('radio', { name: 'إعلان' })).toBeVisible();

  await page.getByTestId('survey-save').click();
  await expect.poll(() => rpcs.length).toBe(1);
  const saved = rpcs[0];
  expect(saved.p_settings).toBeNull(); // only the questions changed
  expect(saved.p_removed_ids).toEqual([]);
  expect(saved.p_questions.map((q: Row) => q.sort_order)).toEqual([0, 1, 2, 3, 4]);
  expect(saved.p_questions[4]).toMatchObject({ kind: 'single', label: 'إزاي عرفت عننا؟', options: ['فيسبوك', 'صديق', 'إعلان'], is_required: false, is_active: true, is_name: false });
  await expect(page.getByTestId('survey-save-bar')).toHaveCount(0);
});

test('رسالة الشكر والعنوان بيتغيروا في المعاينة فورًا، والمعاينة تقدر تجاوب وتبعت من غير ما حاجة تتحفظ', async ({ page }) => {
  const { rpcs, writes } = await setUp(page);
  await page.goto(setupUrl);

  await page.getByTestId('survey-title').fill('رأيك يهمنا');
  await page.getByTestId('survey-thanks-title').fill('ألف شكر');
  await page.getByTestId('survey-thanks-body').fill('هنقرا كلامك بنفسنا');
  await expect(previewDialog(page)).toContainText('رأيك يهمنا');

  await previewDialog(page).locator('label.lp-opt', { hasText: 'فرع المعادي' }).locator('input').check({ force: true });
  await previewDialog(page).getByRole('radio', { name: /^5 من 5/ }).check({ force: true });
  await previewDialog(page).getByRole('button', { name: 'إرسال' }).click();
  await expect(screen(page).getByTestId('survey-thanks')).toContainText('ألف شكر');
  await expect(screen(page).getByTestId('survey-thanks')).toContainText('هنقرا كلامك بنفسنا');
  expect(rpcs).toHaveLength(0);
  expect(writes).toHaveLength(0);

  // start over, and the day/night switch of the preview
  await page.getByTestId('survey-preview-reset').click();
  await expect(previewDialog(page)).toContainText('أي فرع زرت لنا؟');
  await page.getByRole('radio', { name: 'ليلي' }).click();
  await expect(screen(page).getByTestId('survey-dialog')).toHaveAttribute('data-lp-theme', 'dark');
});

test('السؤال الناقص بيمنع الحفظ ويوصّل صاحبه للسؤال، وحذف سؤال بيتبعت في removed', async ({ page }) => {
  const { rpcs } = await setUp(page);
  await page.goto(setupUrl);

  await page.getByTestId('add-question-multi').click();
  await expect(page.getByTestId('survey-save-bar')).toContainText('سؤال محتاج تكملة');
  await expect(page.getByTestId('survey-save')).toBeDisabled();
  const added = questionsList(page).nth(4);
  await expect(added).toContainText('اكتب نص السؤال');
  await expect(added).toContainText('فيه اختيار فاضي');

  await added.getByTestId('question-label').fill('إيه اللي عجبك؟');
  const options = added.getByTestId('question-options').getByRole('textbox');
  await options.nth(0).fill('الأسعار');
  await options.nth(1).fill('الاستقبال');
  await expect(page.getByTestId('survey-save')).toBeEnabled();

  // delete the optional first question («اسمك»)
  page.once('dialog', (d) => d.accept());
  await questionsList(page).first().getByRole('button', { name: 'حذف السؤال 1' }).click();
  await page.getByTestId('survey-save').click();
  await expect.poll(() => rpcs.length).toBe(1);
  expect(rpcs[0].p_removed_ids).toEqual([Q_NAME]);
  expect(rpcs[0].p_questions.map((q: Row) => q.id)).not.toContain(Q_NAME);
});

test('سؤال الاسم واحد بس: تفعيله على سؤال بيشيله من التاني', async ({ page }) => {
  const { rpcs } = await setUp(page);
  await page.goto(setupUrl);

  // «اسمك» holds the name, so the shortcut is off
  await expect(page.getByTestId('add-question-name')).toBeDisabled();

  await page.getByTestId('add-question-short_text').click();
  const added = questionsList(page).nth(4);
  await added.getByTestId('question-label').fill('رقم موبايلك');
  await added.getByTitle('ده سؤال اسم العميل').click();
  await expect(added.getByRole('checkbox', { name: 'ده سؤال اسم العميل' })).toBeChecked();
  await questionsList(page).first().getByRole('button', { name: 'فتح التعديل' }).click();
  await expect(questionsList(page).first().getByRole('checkbox', { name: 'ده سؤال اسم العميل' })).not.toBeChecked();

  await page.getByTestId('survey-save').click();
  await expect.poll(() => rpcs.length).toBe(1);
  const names = rpcs[0].p_questions.filter((q: Row) => q.is_name).map((q: Row) => q.label);
  expect(names).toEqual(['رقم موبايلك']);
});

test('صفحة الروابط: إضافة عنصر «استبيان» بيظهر زرار في المعاينة، وحالة الاستبيان ورابط تعديل الأسئلة', async ({ page }) => {
  await setUp(page);
  await page.goto('/links-page');
  await page.getByTestId('add-survey').click();

  const card = page.getByTestId('links-block').first();
  await expect(card).toHaveAttribute('data-kind', 'survey');
  await expect(page.getByTestId('links-preview').getByTestId('survey-button')).toContainText('قيّم تجربتك');
  await expect(page.getByTestId('survey-status')).toContainText('الاستبيان جاهز وفيه 4 سؤال شغّال');
  await expect(page.getByTestId('survey-status').getByRole('link')).toHaveAttribute('href', '/reviews?tab=experience&view=setup');

  // a new name shows in the preview
  await card.getByRole('group', { name: 'اسم الزرار', exact: true }).getByRole('textbox').fill('رأيك يهمنا');
  await expect(page.getByTestId('links-preview').getByTestId('survey-button')).toContainText('رأيك يهمنا');
});

test('استبيان مقفول أو من غير أسئلة: صفحة الروابط بتقول إن الزرار مش هيظهر', async ({ page }) => {
  await setUp(page, { survey: { is_enabled: false } });
  await page.goto('/links-page');
  await page.getByTestId('add-survey').click();
  await expect(page.getByTestId('survey-status')).toContainText('الاستبيان مقفول من إعداداته');
});
