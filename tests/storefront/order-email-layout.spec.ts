import { test, expect } from '../fixtures';
import { buildEmailHtml, type OrderData } from '../../supabase/functions/send-order-email/template';

// The order emails (customer copy and admin copy). Phone mail apps (Gmail's above all) ignore flexbox, so every «label on one side, amount
// on the other» row has to be a table row: checked on a phone-width page with no flexbox in the HTML. Pure: nothing is sent or read.

const URLS = { siteUrl: 'https://darolfath.com', dashboardUrl: 'https://dar-alfath-dashboard.vercel.app' };
const order = (over: Partial<OrderData> = {}): OrderData => ({
  id: 'ORD-20261130-sample1', total_price: 1915, shipping_cost: 165, discount_amount: 0, payment_status: 'pending',
  payment_method_name: 'الدفع عند الاستلام (Cash on Delivery)', customer_name: 'عميل تجريبي', customer_email: 'customer@example.com',
  customer_phone: '01000000000', shipping_address_full: 'مصر — المنوفية — تلا — شارع الاختبار 1',
  items: [
    { product_title: 'فتح الرحمن في تعليم كلمات القرآن إصدار 2026', variant_name: 'مقاس 24*17', quantity: 50, price_per_item: 35 },
    { product_title: 'كتاب بنسخة واحدة', variant_name: 'غلاف عادي', quantity: 1, price_per_item: 100 },
  ],
  currency: 'ج.م', is_paid: false, ...over,
});

const CASES = [
  ['المسؤول، الدفع عند الاستلام', 'admin', order()],
  ['العميل، مدفوع وبخصم', 'customer', order({ is_paid: true, discount_amount: 100, payment_status: 'مدفوع' })],
  ['المسؤول، شحن مجاني', 'admin', order({ shipping_cost: 0 })],
] as const;

for (const [name, audience, data] of CASES) {
  test(`إيميل ${name}: مفيش flexbox، والصفوف جنب بعض على عرض موبايل`, async ({ page }) => {
    const html = buildEmailHtml(data, audience, URLS);
    expect(html).not.toContain('display:flex');
    await page.setViewportSize({ width: 375, height: 800 });
    await page.setContent(html);

    // the order number box: number on the right, payment badge on the left, on the same line
    const box = page.locator('table').first();
    const [num, badge] = await Promise.all([box.locator('td').nth(0).boundingBox(), box.locator('td').nth(1).boundingBox()]);
    expect(Math.abs(num!.y - badge!.y)).toBeLessThan(2);
    expect(num!.x).toBeGreaterThan(badge!.x);

    // every totals row: label (right) and amount (left) on the same line
    const rows = page.locator('table').last().locator('tr');
    const count = await rows.count();
    expect(count).toBe(data.discount_amount > 0 ? 4 : 3);
    for (let i = 0; i < count; i++) {
      const [label, amount] = await Promise.all([rows.nth(i).locator('td').nth(0).boundingBox(), rows.nth(i).locator('td').nth(1).boundingBox()]);
      expect(Math.abs(label!.y - amount!.y), `row ${i}`).toBeLessThan(2);
      expect(label!.x, `row ${i}`).toBeGreaterThan(amount!.x);
    }
    await expect(rows.last()).toContainText('الإجمالي النهائي');
    await expect(rows.last()).toContainText(data.total_price.toLocaleString('ar-EG'));
    // nothing wider than the phone
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(1);
  });
}

test('نص الإيميل ما اتغيرش: الأصناف والكمية وبيانات العميل وزر اللوحة للمسؤول، وزر «عرض طلباتي» للعميل', async ({ page }) => {
  const admin = buildEmailHtml(order(), 'admin', URLS);
  await page.setContent(admin);
  await expect(page.getByText('طلب جديد من العميل').first()).toBeVisible();
  await expect(page.getByText('بيانات العميل')).toBeVisible();
  await expect(page.getByRole('link', { name: 'فتح الطلب في لوحة التحكم' })).toHaveAttribute('href', 'https://dar-alfath-dashboard.vercel.app/orders');
  await expect(page.locator('table:has(thead) tbody tr').first().locator('td').nth(1)).toHaveText('50');
  const customer = buildEmailHtml(order({ is_paid: true }), 'customer', URLS);
  await page.setContent(customer);
  await expect(page.getByText('بيانات العميل')).toHaveCount(0);
  await expect(page.getByText('✓ تم الدفع')).toBeVisible();
  await expect(page.getByRole('link', { name: 'عرض طلباتي' })).toHaveAttribute('href', 'https://darolfath.com/store/account/orders');
});
