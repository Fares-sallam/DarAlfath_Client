// deno test supabase/functions/_shared/orderEditPricing.test.ts
import {
  channelPrice,
  couponEffect,
  couponLoss,
  editTotals, collectionFee,
  mergeRequested,
  pickShipping,
  type HeldCoupon,
  type PricedLine,
} from './orderEditPricing.ts';

function assertEquals(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}\n  actual:   ${a}\n  expected: ${b}`);
}

const P1 = 'p1';
const P2 = 'p2';
const lines: PricedLine[] = [
  { product_id: P1, variant_id: 'v1', quantity: 2, price_per_item: 100, is_digital: false },
  { product_id: P2, variant_id: 'v2', quantity: 1, price_per_item: 50, is_digital: false },
];
const base: HeldCoupon = { id: 'c1', code: 'SAVE', type: 'نسبة', value: 10, min_order: null, product_id: null };
const ctx = { channel: 'web' as const, countryId: null, userId: 'u1', blockedBy: [] as string[] };

Deno.test('channelPrice: the sale price on its channel, the price before the discount elsewhere', () => {
  assertEquals(channelPrice({ sale_price: 80, base_price: 100, sale_channel: 'all' }, 'web'), 80);
  assertEquals(channelPrice({ sale_price: 80, base_price: 100, sale_channel: 'app' }, 'web'), 100);
  assertEquals(channelPrice({ sale_price: 80, base_price: 100, sale_channel: 'app' }, 'app'), 80);
  assertEquals(channelPrice({ price: 70 }, 'web'), 70);
});

Deno.test('couponEffect: percentage, fixed amount, free shipping, one book', () => {
  assertEquals(couponEffect({ type: 'نسبة', value: 10, product_id: null }, lines, 250), { discount: 25, freeShipping: false });
  assertEquals(couponEffect({ type: 'مبلغ ثابت', value: 30, product_id: null }, lines, 250), { discount: 30, freeShipping: false });
  assertEquals(couponEffect({ type: 'مبلغ ثابت', value: 300, product_id: null }, lines, 250), { discount: 250, freeShipping: false }, 'never more than the books cost');
  assertEquals(couponEffect({ type: 'شحن مجاني', value: 0, product_id: null }, lines, 250), { discount: 0, freeShipping: true });
  assertEquals(couponEffect({ type: 'خصم منتج', value: 40, product_id: P1 }, lines, 250), { discount: 40, freeShipping: false });
  assertEquals(couponEffect({ type: 'خصم منتج', value: 500, product_id: P1 }, lines, 250), { discount: 200, freeShipping: false }, 'never more than that book');
  assertEquals(couponEffect({ type: 'خصم منتج', value: 40, product_id: 'gone' }, lines, 250), { discount: 0, freeShipping: false });
});

Deno.test('couponLoss: kept while the cart still meets the conditions, with a reason when not', () => {
  assertEquals(couponLoss(base, lines, 250, ctx), null);
  assertEquals(couponLoss({ ...base, min_order: 200 }, lines, 250, ctx), null);
  assertEquals(couponLoss({ ...base, min_order: 300 }, lines, 250, ctx), 'الكود «SAVE» محتاج طلب بقيمة 300 على الأقل.');
  assertEquals(couponLoss({ ...base, type: 'خصم منتج', product_id: 'gone' }, lines, 250, ctx), 'الكود «SAVE» خاص بكتاب مش موجود في الطلب بعد التعديل.');
  assertEquals(couponLoss({ ...base, user_id: 'someone-else' }, lines, 250, ctx), 'الكود «SAVE» مش متاح لحسابك.');
  assertEquals(couponLoss({ ...base, channel: 'app' }, lines, 250, ctx), 'الكود «SAVE» متاح على التطبيق فقط.');
  assertEquals(couponLoss({ ...base, channel: 'all' }, lines, 250, ctx), null);
  assertEquals(couponLoss({ ...base, country_id: 'eg' }, lines, 250, { ...ctx, countryId: 'eg' }), null);
  assertEquals(couponLoss({ ...base, country_id: 'eg' }, lines, 250, { ...ctx, countryId: 'sa' }), 'الكود «SAVE» مش متاح لبلد الطلب.');
  assertEquals(couponLoss(base, lines, 250, { ...ctx, blockedBy: ['اشتري 2 والتالت هدية'] }), 'الكود «SAVE» لا يُستخدم مع العرض «اشتري 2 والتالت هدية» الموجود في الطلب بعد التعديل.');
});

Deno.test('pickShipping: nothing for e-books, free past the offer in Egypt only, else the rate', () => {
  assertEquals(pickShipping({ hasPhysical: false, isEgypt: true, freeThreshold: 100, subtotal: 50, rate: 45 }), 0);
  assertEquals(pickShipping({ hasPhysical: true, isEgypt: true, freeThreshold: 200, subtotal: 250, rate: 45 }), 0);
  assertEquals(pickShipping({ hasPhysical: true, isEgypt: true, freeThreshold: 200, subtotal: 199.99, rate: 45 }), 45);
  assertEquals(pickShipping({ hasPhysical: true, isEgypt: false, freeThreshold: 200, subtotal: 250, rate: 90 }), 90);
  assertEquals(pickShipping({ hasPhysical: true, isEgypt: true, freeThreshold: 0, subtotal: 5000, rate: 45 }), 45, 'no offer, no free shipping');
});

Deno.test('editTotals: books − coupon + shipping', () => {
  assertEquals(editTotals({ lines, shipping: 45, coupon: null, loss: null }), { subtotal: 250, discount: 0, shipping: 45, cod_fee: 0, total: 295, coupon: null });
  assertEquals(editTotals({ lines, shipping: 45, coupon: base, loss: null }), {
    subtotal: 250, discount: 25, shipping: 45, cod_fee: 0, total: 270, coupon: { id: 'c1', code: 'SAVE', kept: true, reason: null },
  });
  assertEquals(editTotals({ lines, shipping: 45, coupon: { ...base, type: 'شحن مجاني' }, loss: null }).total, 250, 'a kept free-shipping coupon removes the shipping');
});

Deno.test('editTotals: the collection fee of a cash order is on the total after the coupon, shipping included', () => {
  const t = editTotals({ lines, shipping: 45, coupon: base, loss: null, codFeePercent: 1 });
  assertEquals([t.cod_fee, t.total], [2.7, 272.7]);
  // to the piaster, like the database: 314.5 at 1% is 3.15, not 3.14
  assertEquals(collectionFee(314.5, 1), 3.15);
  assertEquals(collectionFee(0, 1), 0);
});

Deno.test('editTotals: a coupon that would be lost is left out and says why', () => {
  const t = editTotals({ lines, shipping: 45, coupon: base, loss: 'سبب' });
  assertEquals([t.discount, t.total, t.coupon], [0, 295, { id: 'c1', code: 'SAVE', kept: false, reason: 'سبب' }]);
});

Deno.test('a free copy (price 0) costs nothing and does not break the totals', () => {
  const withFree: PricedLine[] = [...lines, { product_id: P1, variant_id: 'v1', quantity: 1, price_per_item: 0, is_digital: false }];
  assertEquals(editTotals({ lines: withFree, shipping: 45, coupon: null, loss: null }).total, 295);
});

Deno.test('mergeRequested: one entry per edition, 1..99, anything odd is refused', () => {
  assertEquals(mergeRequested([{ variant_id: 'a', quantity: 2 }, { variant_id: 'b', quantity: 1 }, { variant_id: 'a', quantity: 3 }]), [
    { variant_id: 'a', quantity: 5 },
    { variant_id: 'b', quantity: 1 },
  ]);
  assertEquals(mergeRequested([{ variant_id: 'a', quantity: 80 }, { variant_id: 'a', quantity: 80 }]), [{ variant_id: 'a', quantity: 99 }]);
  assertEquals(mergeRequested([{ variant_id: 'a', quantity: 2.9 }]), [{ variant_id: 'a', quantity: 2 }]);
  assertEquals(mergeRequested([]), null);
  assertEquals(mergeRequested('x'), null);
  assertEquals(mergeRequested([{ variant_id: 'a', quantity: 0 }]), null);
  assertEquals(mergeRequested([{ variant_id: '', quantity: 1 }]), null);
  assertEquals(mergeRequested([null]), null);
  assertEquals(mergeRequested(Array.from({ length: 61 }, (_, i) => ({ variant_id: `v${i}`, quantity: 1 }))), null);
});
