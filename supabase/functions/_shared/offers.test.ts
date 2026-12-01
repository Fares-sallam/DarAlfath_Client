// deno test supabase/functions/_shared/offers.test.ts
import { applyOffers, OffersError, type CartLine, type RpcClient } from './offers.ts';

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
