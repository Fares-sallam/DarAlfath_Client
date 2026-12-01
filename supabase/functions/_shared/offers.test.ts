// deno test supabase/functions/_shared/offers.test.ts
import { applyOffers, couponBlockedMessage, couponBlockNames, OffersError, type CartLine, type RpcClient } from './offers.ts';

function assertEquals(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}\n  actual:   ${a}\n  expected: ${b}`);
}
async function assertRejects(fn: () => Promise<unknown>, cls: new (...a: never[]) => Error) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof cls) return;
    throw new Error(`threw the wrong error: ${e}`);
  }
  throw new Error('expected a rejection');
}

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const PA = '00000000-0000-4000-8000-0000000000a1';
const PB = '00000000-0000-4000-8000-0000000000b1';

const cart: CartLine[] = [
  { product_id: PA, variant_id: A, quantity: 3, price_per_item: 100, is_digital: false },
  { product_id: PB, variant_id: B, quantity: 1, price_per_item: 60, is_digital: true },
];

function client(result: { data?: unknown; error?: { message?: string; code?: string } | null }, seen?: unknown[]): RpcClient {
  return {
    rpc: (fn, args) => {
      seen?.push({ fn, args });
      return Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
    },
  };
}

Deno.test('sends the unit prices and the channel, and returns the charged lines', async () => {
  const seen: unknown[] = [];
  const out = await applyOffers(
    client({
      data: {
        lines: [
          { variant_id: A, product_id: PA, quantity: 2, price_per_item: 80, free: false },
          { variant_id: A, product_id: PA, quantity: 1, price_per_item: 0, free: true, list_price: 80 },
          { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60, free: false },
        ],
        subtotal: 220,
        savings: 80,
        applied: [{ offer_id: 'o1', name: 'عرض', kind: 'buy_get', savings: 80 }],
      },
    }, seen),
    cart,
    'app',
    'country-1',
  );
  assertEquals(seen, [{
    fn: 'apply_offers',
    args: {
      p_items: [
        { variant_id: A, quantity: 3, unit_price: 100 },
        { variant_id: B, quantity: 1, unit_price: 60 },
      ],
      p_channel: 'app',
      p_country: 'country-1',
    },
  }]);
  assertEquals(out.lines.map((l) => [l.variant_id, l.quantity, l.price_per_item, l.is_digital]), [
    [A, 2, 80, false], [A, 1, 0, false], [B, 1, 60, true],
  ]);
  assertEquals(out.subtotal, 220);
  assertEquals(out.savings, 140); // 360 before (3 x 100 + 60), 220 after
});

Deno.test('the lines keep only the five keys the order functions read', async () => {
  const out = await applyOffers(
    client({ data: { lines: [{ variant_id: A, product_id: PA, quantity: 3, price_per_item: 100, free: false, list_price: 1 }, { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60 }], applied: [] } }),
    cart, 'web', null,
  );
  assertEquals(Object.keys(out.lines[0]).sort(), ['is_digital', 'price_per_item', 'product_id', 'quantity', 'variant_id']);
});

Deno.test('with no apply_offers in the database the cart is charged as it came (deploy order does not matter)', async () => {
  for (const error of [
    { code: 'PGRST202', message: 'Could not find the function public.apply_offers(p_channel, p_country, p_items) in the schema cache' },
    { code: '42883', message: 'function apply_offers(jsonb, text, uuid) does not exist' },
  ]) {
    const out = await applyOffers(client({ error }), cart, 'web', null);
    assertEquals(out.lines, cart);
    assertEquals(out.subtotal, 360);
    assertEquals(out.savings, 0);
    assertEquals(out.applied, []);
  }
});

Deno.test('any other database error refuses the order instead of charging the wrong price', async () => {
  await assertRejects(() => applyOffers(client({ error: { code: '57014', message: 'canceling statement due to statement timeout' } }), cart, 'web', null), OffersError);
});

Deno.test('a result that drops or adds copies is refused', async () => {
  await assertRejects(
    () => applyOffers(client({ data: { lines: [{ variant_id: A, product_id: PA, quantity: 2, price_per_item: 100 }, { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60 }] } }), cart, 'web', null),
    OffersError,
  );
  await assertRejects(
    () => applyOffers(client({ data: { lines: [{ variant_id: 'zzz', product_id: PA, quantity: 3, price_per_item: 100 }, { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60 }] } }), cart, 'web', null),
    OffersError,
  );
  await assertRejects(
    () => applyOffers(client({ data: { lines: [{ variant_id: A, product_id: PA, quantity: 3, price_per_item: -5 }, { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60 }] } }), cart, 'web', null),
    OffersError,
  );
  await assertRejects(() => applyOffers(client({ data: { nothing: true } }), cart, 'web', null), OffersError);
});

Deno.test('an empty cart makes no call', async () => {
  const seen: unknown[] = [];
  const out = await applyOffers(client({}, seen), [], 'web', null);
  assertEquals(seen, []);
  assertEquals(out.subtotal, 0);
});

Deno.test('a discounted (not free) copy is charged at its discounted price and counted as a saving', async () => {
  const out = await applyOffers(
    client({
      data: {
        lines: [
          { variant_id: A, product_id: PA, quantity: 2, price_per_item: 100, free: false },
          { variant_id: A, product_id: PA, quantity: 1, price_per_item: 50, free: false, list_price: 100, discount_percent: 50 },
          { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60, free: false },
        ],
        applied: [],
      },
    }),
    cart, 'web', null,
  );
  assertEquals(out.subtotal, 310);
  assertEquals(out.savings, 50);
});

Deno.test('the offers that do not allow a coupon are reported, and an empty answer means a coupon may be used', async () => {
  const lines = [{ variant_id: A, product_id: PA, quantity: 3, price_per_item: 100 }, { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60 }];
  const blocked = await applyOffers(client({ data: { lines, coupon_blocked_by: ['الجمعة البيضاء', 'عرض تاني'] } }), cart, 'web', null);
  assertEquals(blocked.couponBlockedBy, ['الجمعة البيضاء', 'عرض تاني']);
  const open = await applyOffers(client({ data: { lines, coupon_blocked_by: [] } }), cart, 'web', null);
  assertEquals(open.couponBlockedBy, []);
  const older = await applyOffers(client({ data: { lines } }), cart, 'web', null);
  assertEquals(older.couponBlockedBy, []);
  const junk = await applyOffers(client({ data: { lines, coupon_blocked_by: ['ok', 5, null, ''] } }), cart, 'web', null);
  assertEquals(junk.couponBlockedBy, ['ok']);
  const missing = await applyOffers(client({ error: { code: 'PGRST202', message: 'Could not find the function' } }), cart, 'web', null);
  assertEquals(missing.couponBlockedBy, []);
});

Deno.test('the refusal names the offers', () => {
  assertEquals(couponBlockedMessage(['الجمعة البيضاء']), 'هذا الكود لا يُستخدم مع العرض «الجمعة البيضاء» الموجود في سلتك.');
  assertEquals(couponBlockedMessage(['أ', 'ب']), 'هذا الكود لا يُستخدم مع العروض «أ»، «ب» الموجود في سلتك.');
});

Deno.test('a coupon for one book is stopped only on that book; a coupon for the whole order is stopped while any offer book is in the cart', async () => {
  const lines = [{ variant_id: A, product_id: PA, quantity: 3, price_per_item: 100 }, { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60 }];
  const r = await applyOffers(
    client({ data: { lines, coupon_blocked_by: ['الجمعة'], coupon_blocked_products: { [PA]: ['الجمعة'] } } }),
    cart, 'web', null,
  );
  assertEquals(r.couponBlockedByProduct, { [PA]: ['الجمعة'] });
  // the whole order: every kind except the single-book one
  for (const type of ['نسبة', 'مبلغ ثابت', 'شحن مجاني']) assertEquals(couponBlockNames(r, { type, product_id: null }), ['الجمعة']);
  // a percentage coupon that only works when a certain book is in the cart is still a coupon on the whole order
  assertEquals(couponBlockNames(r, { type: 'نسبة', product_id: PB }), ['الجمعة']);
  // the single-book coupon: the book under the offer is stopped, the other book is free to use it
  assertEquals(couponBlockNames(r, { type: 'خصم منتج', product_id: PA }), ['الجمعة']);
  assertEquals(couponBlockNames(r, { type: 'خصم منتج', product_id: PB }), []);
  // no coupon (a code that does not exist) and no blocking offers: nothing to say
  assertEquals(couponBlockNames(r, null), []);
  const free = await applyOffers(client({ data: { lines } }), cart, 'web', null);
  assertEquals(couponBlockNames(free, { type: 'نسبة', product_id: null }), []);
  assertEquals(free.couponBlockedByProduct, {});
  const junk = await applyOffers(client({ data: { lines, coupon_blocked_products: { [PA]: ['ok', 3], [PB]: 'x' } } }), cart, 'web', null);
  assertEquals(junk.couponBlockedByProduct, { [PA]: ['ok'] });
});
