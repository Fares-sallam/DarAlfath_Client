import { test, expect } from '@playwright/test';
import { buildNudges, type NudgeItem, type NudgeOffer } from '../../src/lib/offerNudges';

// «فاضل نسخة وتاخد التالتة مجانًا»: what one more step in the cart would bring. Pure logic, no browser: the arithmetic of the groups
// (N copies at full price, then M with the discount, repeating) read against what the cart holds.

const offer = (over: Partial<NudgeOffer> = {}): NudgeOffer => ({
  id: 'o1', name: 'اشتري 2 وخد التالت', kind: 'buy_get', buyQty: 2, getQty: 1, getDiscount: 100, sameProductOnly: true, endsAt: null, ...over,
});
const item = (over: Partial<NudgeItem> = {}): NudgeItem => ({
  key: 'k1', product_id: 'p1', variant_id: 'v1', title: 'كتاب النحو', quantity: 1, price: 100, is_digital: false, available_stock: null, ...over,
});
const map = (offers: NudgeOffer[], products = ['p1']) => new Map(products.map((p) => [p, offers]));

test.describe('buildNudges', () => {
  test('اشتري 2 وخد التالتة مجانًا: بنسخة واحدة يقول اشتري نسخة كمان، وبنسختين يقول أضف الثالثة', () => {
    const one = buildNudges([item({ quantity: 1 })], map([offer()]));
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ addQty: 2, saving: 100, have: 1, of: 3, itemKey: 'k1' });
    expect(one[0].text).toBe('اشتري نسخة كمان من «كتاب النحو» وخد نسخة مجانًا — وفّر 100 ج.م');

    const two = buildNudges([item({ quantity: 2 })], map([offer()]));
    expect(two[0]).toMatchObject({ addQty: 1, saving: 100, have: 2, of: 3 });
    expect(two[0].text).toBe('أضف نسخة كمان من «كتاب النحو» وهتاخد النسخة الجاية مجانًا — وفّر 100 ج.م');
  });

  test('بتتكرر مع كل مجموعة: بـ3 نسخ بدأت مجموعة جديدة، وبـ5 فاضل نسخة', () => {
    expect(buildNudges([item({ quantity: 3 })], map([offer()]))[0]).toMatchObject({ addQty: 3, have: 0 });
    expect(buildNudges([item({ quantity: 4 })], map([offer()]))[0]).toMatchObject({ addQty: 2, have: 1 });
    expect(buildNudges([item({ quantity: 5 })], map([offer()]))[0]).toMatchObject({ addQty: 1, have: 2 });
  });

  test('أي عدد: اشتري 5 والسادسة بخصم 20٪', () => {
    const o = offer({ buyQty: 5, getQty: 1, getDiscount: 20 });
    const at5 = buildNudges([item({ quantity: 5 })], map([o]))[0];
    expect(at5).toMatchObject({ addQty: 1, saving: 20, of: 6 });
    expect(at5.text).toBe('أضف نسخة كمان من «كتاب النحو» وهتاخد النسخة الجاية بخصم 20٪ — وفّر 20 ج.م');
    const at3 = buildNudges([item({ quantity: 3 })], map([o]))[0];
    expect(at3).toMatchObject({ addQty: 3, saving: 20 });
    expect(at3.text).toBe('اشتري نسختين كمان من «كتاب النحو» وخد نسخة بخصم 20٪ — وفّر 20 ج.م');
  });

  test('أكتر من نسخة بخصم: اشتري 3 وخد 2 بنص السعر', () => {
    const o = offer({ buyQty: 3, getQty: 2, getDiscount: 50 });
    expect(buildNudges([item({ quantity: 3 })], map([o]))[0]).toMatchObject({ addQty: 2, saving: 100 });
    const at4 = buildNudges([item({ quantity: 4 })], map([o]))[0];
    expect(at4).toMatchObject({ addQty: 1, saving: 50 });
    expect(at4.text).toContain('بخصم 50٪');
  });

  test('الكتاب مفيهوش مخزون يكفي: مفيش حافز لحاجة مش هيقدر ياخدها', () => {
    expect(buildNudges([item({ quantity: 1, available_stock: 2 })], map([offer()]))).toEqual([]);
    expect(buildNudges([item({ quantity: 2, available_stock: 3 })], map([offer()]))).toHaveLength(1);
  });

  test('نفس الكتاب بطبعتين يتحسبوا مع بعض، وكتابين مختلفين كل واحد لوحده', () => {
    const sameBook = buildNudges(
      [item({ key: 'a', variant_id: 'va', quantity: 1, price: 120 }), item({ key: 'b', variant_id: 'vb', quantity: 1, price: 90 })],
      map([offer()]),
    );
    expect(sameBook).toHaveLength(1);
    // two copies of one book already: the extra copy goes to the cheaper edition
    expect(sameBook[0]).toMatchObject({ itemKey: 'b', addQty: 1, saving: 90, have: 2 });

    const twoBooks = buildNudges(
      [item({ key: 'a', product_id: 'p1', title: 'أ', quantity: 1 }), item({ key: 'b', product_id: 'p2', title: 'ب', quantity: 2, price: 50 })],
      map([offer()], ['p1', 'p2']),
    );
    expect(twoBooks.map((n) => n.itemKey)).toEqual(['a', 'b']); // the more valuable first
    expect(twoBooks.map((n) => n.addQty)).toEqual([2, 1]);
  });

  test('عرض بيخلط الكتب: كل الكتب المشمولة بتتعد مع بعض، والنسخة المخفّضة الأرخص', () => {
    const mixed = offer({ sameProductOnly: false });
    const n = buildNudges(
      [item({ key: 'a', product_id: 'p1', title: 'أ', quantity: 1, price: 100 }), item({ key: 'b', product_id: 'p2', title: 'ب', quantity: 1, price: 40 })],
      map([mixed], ['p1', 'p2']),
    );
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ itemKey: 'b', addQty: 1, saving: 40, have: 2 });
    expect(n[0].text).not.toContain('«');
  });

  test('الأكتر توفيرًا الأول، واتنين بس', () => {
    const items = ['p1', 'p2', 'p3'].map((p, i) => item({ key: `k${i}`, product_id: p, title: p, quantity: 2, price: (i + 1) * 10 }));
    const n = buildNudges(items, map([offer()], ['p1', 'p2', 'p3']));
    expect(n.map((x) => x.itemKey)).toEqual(['k2', 'k1']);
    expect(buildNudges(items, map([offer()], ['p1', 'p2', 'p3']), 'ج.م', 3)).toHaveLength(3);
  });

  test('اللي ملوش حافز: عرض نسبة أو مبلغ، كتاب إلكتروني، سلة فاضية، كتاب مفيش عليه عرض', () => {
    expect(buildNudges([item()], map([offer({ kind: 'percent', buyQty: null, getQty: null })]))).toEqual([]);
    expect(buildNudges([item({ is_digital: true })], map([offer()]))).toEqual([]);
    expect(buildNudges([item({ is_digital: true })], map([offer({ includeDigital: true })]))).toEqual([]); // bought once: nothing to add
    expect(buildNudges([], map([offer()]))).toEqual([]);
    expect(buildNudges([item({ product_id: 'other' })], map([offer()]))).toEqual([]);
    expect(buildNudges([item({ quantity: 0 })], map([offer()]))).toEqual([]);
  });
});
