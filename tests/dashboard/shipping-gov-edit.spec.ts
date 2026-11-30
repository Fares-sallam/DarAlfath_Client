import { test, expect, type Page, type Route } from '../fixtures';
import { signInAsFakeOwner } from '../support/fakeOwner';

// «إدارة الشحن»: a pencil on each governorate's row edits ALL its weight tiers in one go (where each tier ends and its price).
// Hermetic: no real sign-in, every Supabase call is answered here, nothing real is read or written.

test.use({ storageState: { cookies: [], origins: [] } });

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const rate = (id: string, governorate: string, from: number, to: number | null, price: number, is_active = true) => ({
  id, shipping_company_id: 'co1', governorate, weight_from_kg: from, weight_to_kg: to, price, is_active,
});
const GOVERNORATES = ['القاهرة', 'الجيزة', 'أسوان', 'الأقصر'];
// every governorate has the three tiers the live data has: 0 to 10, 10.001 to 20, 20.001 to 30; الأقصر has its middle tier switched off
const RATES = GOVERNORATES.flatMap((g, i) => [
  rate(`a${i}`, g, 0, 10, 97 + i),
  rate(`b${i}`, g, 10.001, 20, 150 + i, g !== 'الأقصر'),
  rate(`c${i}`, g, 20.001, 30, 200 + i),
]);

async function setUp(page: Page) {
  const calls: { name: string; body: any }[] = [];
  const writes: string[] = [];
  await signInAsFakeOwner(page);
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const wantsObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url);
    if (rpc) {
      calls.push({ name: rpc[1], body: req.postDataJSON() });
      if (rpc[1] === 'replace_shipping_rate_tiers') {
        const b = req.postDataJSON() as { p_governorates: string[]; p_tiers: unknown[] };
        return json(route, { deleted: 3, inserted: b.p_governorates.length * b.p_tiers.length, governorates: b.p_governorates.length });
      }
      return json(route, []);
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') {
      writes.push(`${req.method()} ${url}`);
      return route.fulfill({ status: 201, body: '' });
    }
    if (url.includes('/shipping_companies')) {
      return json(route, [{ id: 'co1', company_name: 'البريد المصري', logo_url: null, country_id: null, is_active: true }]);
    }
    if (url.includes('/store_settings')) {
      const row = { id: 's', default_shipping_company_id: 'co1', default_shipping_cost: 5, updated_at: '2026-11-01T00:00:00Z' };
      return json(route, wantsObject ? row : [row]);
    }
    if (url.includes('/shipping_rates')) return json(route, RATES);
    return json(route, wantsObject ? { code: 'PGRST116', message: 'no rows' } : [], wantsObject ? 406 : 200);
  });
  await page.goto('/shipping');
  await expect(page.getByTestId('rates-by-governorate')).toBeVisible({ timeout: 20_000 });
  return { calls, writes };
}

const editBtn = (page: Page, gov: string) => page.getByTestId(`gov-edit-${gov}`);
const editor = (page: Page) => page.getByTestId('gov-editor');
const toInput = (page: Page, n: number) => editor(page).getByLabel(`الشريحة ${n}: إلى (كجم)`);
const priceInput = (page: Page, n: number) => editor(page).getByLabel(`الشريحة ${n}: السعر (ج.م)`);

test('كل محافظة ليها زرار تعديل على صفها من بره، والضغط عليه مبيفتحش الشرائح', async ({ page }) => {
  await setUp(page);
  for (const gov of ['القاهرة', 'الجيزة', 'أسوان']) await expect(editBtn(page, gov)).toBeVisible();
  await editBtn(page, 'القاهرة').click();
  await expect(editor(page)).toBeVisible();
  // the row itself did not open its tier list (only the editor is there)
  await expect(page.getByRole('button', { name: 'قفل أسعار القاهرة' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'فتح أسعار القاهرة' })).toBeVisible();
});

test('المحرّر بيفتح بالشرايح التلاتة كلها: البداية محسوبة، والنهاية والسعر متعبّيين', async ({ page }) => {
  await setUp(page);
  await editBtn(page, 'الجيزة').click();
  await expect(editor(page)).toContainText('تعديل كل شرائح الجيزة');
  await expect(editor(page).getByTestId('gov-edit-tier')).toHaveCount(3);
  await expect(editor(page).getByTestId('gov-edit-from')).toHaveText(['0', 'أكثر من 10', 'أكثر من 20']);
  await expect(toInput(page, 1)).toHaveValue('10');
  await expect(toInput(page, 2)).toHaveValue('20');
  await expect(toInput(page, 3)).toHaveValue('30');
  await expect(priceInput(page, 1)).toHaveValue('98');
  await expect(priceInput(page, 2)).toHaveValue('151');
  await expect(priceInput(page, 3)).toHaveValue('201');
  // nothing changed yet: nothing to save
  await expect(page.getByTestId('gov-edit-save')).toBeDisabled();
  await expect(editor(page)).toContainText('مفيش تغيير');
});

test('تعديل الأسعار والحدود وحفظها: نداء واحد بسلّم المحافظة كله، والبدايات بتتحسب لوحدها', async ({ page }) => {
  const { calls, writes } = await setUp(page);
  await editBtn(page, 'القاهرة').click();
  await toInput(page, 1).fill('12');
  await priceInput(page, 1).fill('120');
  await priceInput(page, 2).fill('180');
  await toInput(page, 3).fill('');
  await priceInput(page, 3).fill('260');
  // the starts follow the ends, and the preview shows what will be stored
  await expect(editor(page).getByTestId('gov-edit-from')).toHaveText(['0', 'أكثر من 12', 'أكثر من 20']);
  await expect(page.getByTestId('gov-edit-preview')).toContainText('260 ج.م');
  await page.getByTestId('gov-edit-save').click();
  await expect(editor(page)).toHaveCount(0, { timeout: 10_000 });

  const rpcCalls = calls.filter((c) => c.name === 'replace_shipping_rate_tiers');
  expect(rpcCalls).toHaveLength(1);
  expect(rpcCalls[0].body).toEqual({
    p_company_id: 'co1',
    p_governorates: ['القاهرة'],
    p_mode: 'replace',
    p_tiers: [
      { from: 0, to: 12, price: 120 },
      { from: 12.001, to: 20, price: 180 },
      { from: 20.001, to: null, price: 260 },
    ],
  });
  expect(writes).toEqual([]); // no other write of any kind
});

test('حد غلط (أصغر من اللي قبله) بيطلع رسالة تحت الشريحة ومبيتبعتش حاجة', async ({ page }) => {
  const { calls } = await setUp(page);
  await editBtn(page, 'أسوان').click();
  await toInput(page, 2).fill('8'); // the first tier ends at 10
  await page.getByTestId('gov-edit-save').click();
  await expect(editor(page)).toContainText('لازم يكون أكبر من نهاية الشريحة اللي قبلها');
  await expect(editor(page)).toBeVisible();
  expect(calls.filter((c) => c.name === 'replace_shipping_rate_tiers')).toHaveLength(0);
});

test('آخر شريحة بحد (من غير «بدون حد») بتحذّر إن الأوزان الأثقل هتتحسب بالسعر الثابت', async ({ page }) => {
  await setUp(page);
  await editBtn(page, 'القاهرة').click();
  await expect(page.getByTestId('gov-edit-issues')).toContainText('مفيش سعر للأوزان فوق 30 كجم');
  await expect(page.getByTestId('gov-edit-issues')).toContainText('5 ج.م');
  await toInput(page, 3).fill('');
  await expect(page.getByTestId('gov-edit-issues')).toHaveCount(0);
});

test('محافظة فيها شريحة معطلة: زرار التعديل الشامل مقفول (التعديل شريحة شريحة من جوه)', async ({ page }) => {
  await setUp(page);
  await expect(editBtn(page, 'الأقصر')).toBeDisabled();
  await expect(editBtn(page, 'القاهرة')).toBeEnabled();
});

test('فتح تعديل محافظة تانية بيقفل الأولى، وتعديل شريحة لوحدها بيقفل المحرّر الشامل', async ({ page }) => {
  await setUp(page);
  await editBtn(page, 'القاهرة').click();
  await expect(editor(page)).toContainText('القاهرة');
  await editBtn(page, 'الجيزة').click();
  await expect(editor(page)).toHaveCount(1);
  await expect(editor(page)).toContainText('الجيزة');
  // the pencil again closes it
  await editBtn(page, 'الجيزة').click();
  await expect(editor(page)).toHaveCount(0);
  // the per-tier edit inside a governorate still works and takes over
  await editBtn(page, 'أسوان').click();
  await page.getByRole('button', { name: 'فتح أسعار أسوان' }).click();
  await page.getByTitle('تعديل', { exact: true }).first().click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.getByText('تعديل سعر أسوان')).toBeVisible();
});
