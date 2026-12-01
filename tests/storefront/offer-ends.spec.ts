import { test, expect, type Page, type Route } from '../fixtures';
import { endingSoon } from '../../src/lib/offers';

// «ينتهي غدًا» on a book's card: the offer that ends first, when it is within three days. Pure logic first, then the card on the books page
// (hermetic: the catalog and the live offers are answered here).

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour, 0, 0).toISOString();
const NOW = new Date(2026, 11, 10, 15, 0, 0);

test.describe('endingSoon', () => {
  test('اليوم، وغدًا (حتى لو بعد أقل من ٢٤ ساعة)، وبعد يومين، وبعد ٣ أيام', () => {
    expect(endingSoon([{ endsAt: at(10, 23) }], NOW)).toEqual({ text: 'ينتهي اليوم', urgent: true });
    expect(endingSoon([{ endsAt: at(11, 9) }], NOW)).toEqual({ text: 'ينتهي غدًا', urgent: true });
    expect(endingSoon([{ endsAt: at(12, 10) }], NOW)).toEqual({ text: 'ينتهي بعد يومين', urgent: false });
    expect(endingSoon([{ endsAt: at(13, 15) }], NOW)).toEqual({ text: 'ينتهي بعد 3 أيام', urgent: false });
  });

  test('أبعد من ٣ أيام، أو من غير موعد، أو انتهى، أو مفيش عروض = ولا كلمة', () => {
    expect(endingSoon([{ endsAt: at(14, 12) }], NOW)).toBeNull();
    expect(endingSoon([{ endsAt: null }], NOW)).toBeNull();
    expect(endingSoon([{ endsAt: at(10, 9) }], NOW)).toBeNull();
    expect(endingSoon([{ endsAt: 'nonsense' }], NOW)).toBeNull();
    expect(endingSoon([], NOW)).toBeNull();
    expect(endingSoon(undefined, NOW)).toBeNull();
  });

  test('لو للكتاب أكتر من عرض بياخد الأقرب انتهاءً، والمنتهي ما بيعدّش', () => {
    expect(endingSoon([{ endsAt: at(13, 12) }, { endsAt: at(11, 18) }, { endsAt: null }], NOW)?.text).toBe('ينتهي غدًا');
    expect(endingSoon([{ endsAt: at(9, 12) }, { endsAt: at(12, 20) }], NOW)?.text).toBe('ينتهي بعد يومين');
    expect(endingSoon([{ endsAt: at(12, 10) }], NOW, 1)).toBeNull();       // a shorter window
  });
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const BOOKS = ['b1', 'b2', 'b3'];
const live = (product_id: string, offer_id: string, ends_at: string | null, over: Record<string, unknown> = {}) => ({
  offer_id, name: `عرض ${offer_id}`, kind: 'percent', value: 20, buy_qty: null, get_qty: null, get_discount: null, same_product_only: true,
  include_digital: false, allow_coupon: true, channel: 'all', country_id: null, ends_at, product_id, ...over,
});

async function stub(page: Page, offers: unknown[]) {
  await page.route('**/rest/v1/discount_offers_live*', (route) => json(route, offers));
  await page.route('**/rest/v1/storefront_appearance*', (route) => json(route, [{ id: 1 }]));
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, BOOKS.map((product_id) => ({
    variant_id: `${product_id}-p`, product_id, variant_name: 'ورقي', variant_type: 'مادي', price: 100, old_price: 100, new_price: 100,
    is_digital: false, is_available: true, available_stock: 20, country_code: 'EG', currency_symbol: 'ج.م',
  }))));
  await page.route('**/rest/v1/products_public_catalog*', (route) => json(route, BOOKS.map((product_id, i) => ({
    product_id, title: `كتاب ${i + 1}`, author: 'مؤلف', category_slug: 'c', category_name: 'تصنيف', type: 'ورقي', country_code: 'EG',
    min_price: 100, max_price: 100, starting_price: 100, max_discount_pct: 0, old_price: 100, created_at: `2026-0${i + 1}-01T00:00:00Z`, images: [], currency_symbol: 'ج.م',
  }))));
}

const tomorrowNoon = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(12, 0, 0, 0); return d.toISOString(); };
const daysFromNow = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(12, 0, 0, 0); return d.toISOString(); };
const card = (page: Page, title: string) => page.locator('article.book-card').filter({ hasText: title });

test('الكارت: الكتاب اللي عرضه بينتهي بكرة عليه «ينتهي غدًا»، وبعيد أو من غير موعد ما عليهوش', async ({ page }) => {
  await stub(page, [live('b1', 'soon', tomorrowNoon()), live('b2', 'far', daysFromNow(10)), live('b3', 'open', null)]);
  await page.goto('/books');
  await expect(card(page, 'كتاب 1')).toBeVisible({ timeout: 20_000 });
  await expect(card(page, 'كتاب 1').getByTestId('card-ends')).toHaveText('ينتهي غدًا');
  await expect(card(page, 'كتاب 2').getByTestId('card-ends')).toHaveCount(0);
  await expect(card(page, 'كتاب 3').getByTestId('card-ends')).toHaveCount(0);
  await expect(card(page, 'كتاب 1').getByTestId('card-ends')).toHaveClass(/book-card__ends--urgent/);
});

test('الكارت: عرض ينتهي بعد ٣ أيام بيقول «بعد 3 أيام» من غير تمييز الاستعجال، وعرض منتهي ما بيظهرش', async ({ page }) => {
  await stub(page, [live('b1', 'three', daysFromNow(3)), live('b2', 'gone', new Date(Date.now() - 3_600_000).toISOString())]);
  await page.goto('/books');
  await expect(card(page, 'كتاب 1')).toBeVisible({ timeout: 20_000 });
  await expect(card(page, 'كتاب 1').getByTestId('card-ends')).toHaveText('ينتهي بعد 3 أيام');
  await expect(card(page, 'كتاب 1').getByTestId('card-ends')).not.toHaveClass(/--urgent/);
  await expect(card(page, 'كتاب 2').getByTestId('card-ends')).toHaveCount(0);
});

test('الكارت: بدون عروض مفيش سطر، والصفحة شغّالة', async ({ page }) => {
  await stub(page, []);
  await page.goto('/books');
  await expect(card(page, 'كتاب 1')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('card-ends')).toHaveCount(0);
});
