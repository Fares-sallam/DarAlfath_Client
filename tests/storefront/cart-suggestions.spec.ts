import { test, expect, type Page, type Route } from '../fixtures';
import { availabilityByBook, buildSuggestions, type Availability } from '../../src/lib/cartSuggestions';
import type { CartItem } from '../../src/contexts/CartContext';
import type { CatalogNode, ProductLink } from '../../src/lib/catalogTree';
import type { ProductItem } from '../../src/types/store';

// What the cart page suggests under the books in it: the books that close the free-shipping gap on their own, else books from the same
// series or category. Pure logic first, then the cart page (hermetic: the catalog, the copies, the tree and the free-shipping offer are answered here).

const book = (id: string, over: Partial<ProductItem> = {}): ProductItem => ({ id, product_id: id, title: `كتاب ${id}`, rating: null, ...over }) as ProductItem;
const line = (product_id: string): CartItem => ({ key: product_id, product_id, variant_id: `${product_id}-v`, title: product_id, variant_name: 'ورقي', variant_type: 'ورقي', price: 100, quantity: 1, is_digital: false, currency_symbol: 'ج.م' }) as CartItem;
const node = (id: string, type: CatalogNode['type'], parent_id: string | null = null) => ({ id, type, parent_id, name_ar: id }) as CatalogNode;
const link = (product_id: string, node_id: string): ProductLink => ({ product_id, node_id, is_primary: true, sort_order: 0 });
const paper = (price: number): Availability => ({ any: true, paper: true, paperPrice: price });
const ids = (r: ReturnType<typeof buildSuggestions>) => r?.books.map((b) => b.product_id);
const base = { cart: [line('c1')], nodes: [] as CatalogNode[], links: [] as ProductLink[], remaining: 0, hasPhysical: true };

test.describe('availabilityByBook', () => {
  test('نسخة ورقية متاحة بمخزون، ونسخة رقمية متاحة، والنافد أو غير المتاح ما بيتعدّش، وأرخص سعر ورقي', () => {
    const m = availabilityByBook([
      { product_id: 'a', is_digital: false, is_available: true, available_stock: 5, price: 120 },
      { product_id: 'a', is_digital: false, is_available: true, available_stock: 3, price: 90 },
      { product_id: 'a', is_digital: true, is_available: true, available_stock: null, price: 40 },
      { product_id: 'sold', is_digital: false, is_available: true, available_stock: 0, price: 50 },
      { product_id: 'off', is_digital: false, is_available: false, available_stock: 9, price: 50 },
      { product_id: 'ebook', is_digital: true, is_available: true, available_stock: null, price: 30 },
      { product_id: 'nolimit', is_digital: false, is_available: true, available_stock: null, price: '75' },
    ]);
    expect(m.get('a')).toEqual({ any: true, paper: true, paperPrice: 90 });
    expect(m.has('sold')).toBe(false);
    expect(m.has('off')).toBe(false);
    expect(m.get('ebook')).toEqual({ any: true, paper: false, paperPrice: null });
    expect(m.get('nolimit')).toEqual({ any: true, paper: true, paperPrice: 75 });
  });
});

test.describe('buildSuggestions', () => {
  const inCart = book('c1');

  test('ناقص على الشحن المجاني: الكتب الورقية اللي تكفي لوحدها، الأرخص أولًا، من غير اللي في السلة أو غير المتاح أو الرقمي بس', () => {
    const availability = new Map<string, Availability>([
      ['c1', paper(100)], ['cheap', paper(80)], ['g2', paper(150)], ['g1', paper(120)], ['digital', { any: true, paper: false, paperPrice: null }],
    ]);
    const products = [inCart, book('cheap'), book('g2'), book('g1'), book('out'), book('digital')];
    const r = buildSuggestions({ ...base, products, availability, remaining: 100 })!;
    expect(r.mode).toBe('gap');
    expect(r.remaining).toBe(100);
    expect(ids(r)).toEqual(['g1', 'g2']);
  });

  test('لو مفيش كتاب يكفي لوحده بيرجع لكتب من نفس السلسلة/التصنيف، ولو الشحن مجاني بالفعل أو مفيش ورقي مفيش «فاضل»', () => {
    const nodes = [node('s1', 'series'), node('k1', 'category', 's1')];
    const links = [link('c1', 'k1'), link('cheap', 'k1')];
    const availability = new Map<string, Availability>([['cheap', paper(80)], ['other', paper(90)]]);
    const common = { ...base, nodes, links, products: [inCart, book('cheap'), book('other')], availability };
    expect(ids(buildSuggestions({ ...common, remaining: 100 }))).toEqual(['cheap']);
    const rich = new Map(availability).set('big', paper(500));
    const withBig = { ...common, products: [...common.products, book('big')], availability: rich, links: [...links, link('big', 'k1')] };
    expect(buildSuggestions({ ...withBig, remaining: 100, hasPhysical: false })?.mode).toBe('related');
    expect(buildSuggestions({ ...withBig, remaining: 0 })?.mode).toBe('related');
    expect(buildSuggestions({ ...withBig, remaining: 100 })?.mode).toBe('gap');
  });

  test('المرتبطة: سلسلة + تصنيف قبل تصنيف بس، وغير المرتبط ما بيظهرش، والقسم الواسع ما بيعتبرش، ومفيش مرتبط = null', () => {
    const nodes = [node('s1', 'series'), node('k1', 'category', 's1'), node('k9', 'category'), node('sec', 'section')];
    const links = [link('c1', 'k1'), link('c1', 'k9'), link('c1', 'sec'), link('both', 'k1'), link('cat', 'k9'), link('wide', 'sec'), link('none', 'zzz')];
    const availability = new Map<string, Availability>(['both', 'cat', 'wide', 'none'].map((id) => [id, paper(50)]));
    const products = [inCart, book('cat'), book('both'), book('wide'), book('none')];
    expect(ids(buildSuggestions({ ...base, products, nodes, links, availability }))).toEqual(['both', 'cat']);
    expect(buildSuggestions({ ...base, products: [inCart, book('wide')], nodes, links, availability })).toBeNull();
    expect(buildSuggestions({ ...base, products, nodes: [], links: [], availability })).toBeNull();
  });

  test('سلة فاضلة = null، والحد الأقصى، والمكرر مرة واحدة، وبين المتساويين الأعلى تقييمًا، والغير متاح ما بيتقترحش', () => {
    const many = Array.from({ length: 12 }, (_, i) => book(`m${i}`));
    const availability = new Map<string, Availability>(many.map((b, i) => [b.product_id, paper(100 + i)]));
    expect(buildSuggestions({ ...base, cart: [], products: [inCart], availability, remaining: 50 })).toBeNull();
    expect(buildSuggestions({ ...base, products: [inCart, ...many], availability, remaining: 50, limit: 5 })!.books).toHaveLength(5);
    const dup = new Map<string, Availability>([['d', paper(120)]]);
    expect(ids(buildSuggestions({ ...base, products: [inCart, book('d'), book('d')], availability: dup, remaining: 50 }))).toEqual(['d']);
    const tie = new Map<string, Availability>([['low', paper(120)], ['high', paper(120)]]);
    expect(ids(buildSuggestions({ ...base, products: [inCart, book('low', { rating: 3 }), book('high', { rating: 5 })], availability: tie, remaining: 50 }))).toEqual(['high', 'low']);
    expect(buildSuggestions({ ...base, products: [inCart, book('gone')], availability: new Map(), remaining: 50 })).toBeNull();
  });
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

type Row = { id: string; price: number; digital?: boolean };
const nodeRow = (id: string, type: string, parent_id: string | null = null) => ({
  id, parent_id, type, name_ar: id, name_en: null, slug: id, description_ar: null, description_en: null, image_url: null, icon: null, color: null,
  is_active: true, featured: false, show_web: true, show_app: true, sort_web: 0, sort_app: 0, show_in_menu_web: false, show_in_bar_web: false, show_in_bar_app: false,
  hide_when_empty: false, books_sort_web: 'manual', books_sort_app: 'manual', starts_at: null, ends_at: null, seo_title: null, seo_description: null,
  intro_ar: null, intro_en: null, video_url: null, page_layout: 'auto', strips_limit: 12, show_as_strip: true, legacy_table: null, legacy_id: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
});
type Tree = { nodes: ReturnType<typeof nodeRow>[]; links: [string, string][] };
async function stub(page: Page, rows: Row[], freeFrom: number | null, tree: Tree = { nodes: [], links: [] }) {
  await page.route('**/rest/v1/catalog_nodes*', (route) => json(route, tree.nodes));
  await page.route('**/rest/v1/product_nodes*', (route) => json(route, tree.links.map(([product_id, node_id]) => ({ product_id, node_id, is_primary: true, sort_order: 0, pinned: false }))));
  await page.route('**/rest/v1/rpc/current_free_shipping', (route) => json(route, freeFrom ? [{ title: 'شحن مجاني', min_subtotal: freeFrom, ends_at: null }] : []));
  await page.route('**/rest/v1/discount_offers_live*', (route) => json(route, []));
  await page.route('**/rest/v1/storefront_appearance*', (route) => json(route, [{ id: 1 }]));
  await page.route('**/rest/v1/product_variants_public*', (route) => json(route, rows.map((r) => ({
    variant_id: `${r.id}-v`, product_id: r.id, variant_name: r.digital ? 'إلكتروني' : 'ورقي', variant_type: r.digital ? 'رقمي' : 'مادي', price: r.price, old_price: null,
    is_digital: !!r.digital, is_available: true, available_stock: r.digital ? null : 20, country_code: 'EG', currency_symbol: 'ج.م', country_id: null,
  }))));
  await page.route('**/rest/v1/products_public_catalog*', (route) => json(route, rows.map((r) => ({
    product_id: r.id, title: `كتاب ${r.id}`, author: 'مؤلف', category_slug: 'c', category_name: 'تصنيف',
    type: 'ورقي', country_code: 'EG', min_price: r.price, max_price: r.price, starting_price: r.price, max_discount_pct: 0, old_price: r.price,
    created_at: '2026-01-01T00:00:00Z', images: [], currency_symbol: 'ج.م',
  }))));
}
const cartWith = (page: Page, id: string, price: number) => page.addInitScript(([i, p]) => localStorage.setItem('daralfath_client_cart', JSON.stringify([{
  key: `${i}:${i}-v:ج.م`, product_id: i, variant_id: `${i}-v`, title: `كتاب ${i}`, variant_name: 'ورقي', variant_type: 'مادي', price: p, quantity: 1, is_digital: false, available_stock: 20, currency_symbol: 'ج.م',
}])), [id, price] as const);
const section = (page: Page) => page.getByTestId('cart-suggestions');

test('السلة: ناقص ١٠٠ على الشحن المجاني = الكتب اللي تكفي لوحدها بترتيب السعر، وفيها «فاضل ١٠٠»', async ({ page }) => {
  await stub(page, [
    { id: 'c1', price: 100 }, { id: 'g2', price: 150 }, { id: 'g1', price: 120 }, { id: 'small', price: 60 }, { id: 'ebook', price: 400, digital: true },
  ], 200);
  await cartWith(page, 'c1', 100);
  await page.goto('/cart');
  await expect(section(page)).toBeVisible({ timeout: 20_000 });
  await expect(section(page)).toHaveAttribute('data-mode', 'gap');
  await expect(page.getByTestId('cart-suggestions-gap')).toContainText(/١٠٠|100/);
  const titles = await section(page).getByTestId('cart-suggestion').locator('h3').allTextContents();
  expect(titles).toEqual(['كتاب g1', 'كتاب g2']);
});

test('السلة: الشحن مجاني بالفعل أو مفيش عرض شحن = «كتب مناسبة لسلتك» من نفس السلسلة/التصنيف بس', async ({ page }) => {
  await stub(page, [{ id: 'c1', price: 100 }, { id: 'same', price: 90 }, { id: 'cat', price: 70 }, { id: 'other', price: 60 }], null, {
    nodes: [nodeRow('s1', 'series'), nodeRow('k1', 'category', 's1'), nodeRow('k9', 'category'), nodeRow('s2', 'series')],
    links: [['c1', 'k1'], ['c1', 'k9'], ['same', 'k1'], ['cat', 'k9'], ['other', 's2']],
  });
  await cartWith(page, 'c1', 100);
  await page.goto('/cart');
  await expect(section(page)).toBeVisible({ timeout: 20_000 });
  await expect(section(page)).toHaveAttribute('data-mode', 'related');
  await expect(section(page)).toContainText('كتب مناسبة لسلتك');
  const titles = await section(page).getByTestId('cart-suggestion').locator('h3').allTextContents();
  expect(titles).toEqual(['كتاب same', 'كتاب cat']);
});

test('السلة: مفيش كتاب مناسب = مفيش قسم، وسلة فاضية = مفيش اقتراحات', async ({ page }) => {
  await stub(page, [{ id: 'c1', price: 100 }, { id: 'other', price: 60 }], null, {
    nodes: [nodeRow('s1', 'series'), nodeRow('s2', 'series')], links: [['c1', 's1'], ['other', 's2']],
  });
  await cartWith(page, 'c1', 100);
  await page.goto('/cart');
  await expect(page.locator('.cart-row').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await expect(section(page)).toHaveCount(0);

  const empty = await page.context().newPage();
  await stub(empty, [{ id: 'c1', price: 100 }], 200);
  await empty.addInitScript(() => localStorage.removeItem('daralfath_client_cart'));
  await empty.goto('/cart');
  await expect(empty.getByRole('heading', { name: /السلة/ }).first()).toBeVisible({ timeout: 20_000 });
  await empty.waitForTimeout(500);
  await expect(empty.getByTestId('cart-suggestions')).toHaveCount(0);
});
