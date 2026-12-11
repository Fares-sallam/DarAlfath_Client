// deno test supabase/functions/_shared/offerSnapshot.test.ts
// The order-time offer snapshot: what applyOffers lets through from apply_offers (price before offers + the offers that lowered
// it), and what it refuses to pass on. The database re-checks every number (_order_item_snapshot); this is the first gate and
// the one place a half-understood answer from an older or broken apply_offers must not turn into a wrong record on an order.
import { applyOffers, cleanLineOffers, lineSnapshot, type CartLine, type RpcClient } from './offers.ts';

// compared as JSON with the keys sorted: the order a record's keys come out in does not matter, their values do
const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, canon(x)]))
  : v;
function assertEquals(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(canon(actual));
  const b = JSON.stringify(canon(expected));
  if (a !== b) throw new Error(`${msg}\n  actual:   ${a}\n  expected: ${b}`);
}

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const PA = '00000000-0000-4000-8000-0000000000a1';
const PB = '00000000-0000-4000-8000-0000000000b1';
const O1 = '11111111-1111-4111-8111-111111111111';
const O2 = '22222222-2222-4222-8222-222222222222';

const cart: CartLine[] = [
  { product_id: PA, variant_id: A, quantity: 3, price_per_item: 100, is_digital: false },
  { product_id: PB, variant_id: B, quantity: 1, price_per_item: 60, is_digital: false },
];

function client(data: unknown): RpcClient {
  return { rpc: () => Promise.resolve({ data, error: null }) };
}

const pct = { offer_id: O1, name: 'خصم الخريف', kind: 'percent', value: 20, saved_per_item: 20 };
const free = { offer_id: O2, name: 'اشتري ٢ واحصل على ١', kind: 'buy_get', get_discount: 100, buy_qty: 2, get_qty: 1, saved_per_item: 80 };

Deno.test('cleanLineOffers keeps clean offers and rounds the saving to the piaster', () => {
  assertEquals(cleanLineOffers([pct]), [pct]);
  assertEquals(cleanLineOffers([]), []);
  assertEquals(cleanLineOffers([{ kind: 'amount', value: 15, saved_per_item: 14.999999 }]), [{ kind: 'amount', value: 15, saved_per_item: 15 }]);
  assertEquals(cleanLineOffers([pct, free]), [pct, free]);
  // a saving of zero is a real answer (an offer that was in force but did not lower this copy), not a missing one
  assertEquals(cleanLineOffers([{ kind: 'percent', saved_per_item: 0 }]), [{ kind: 'percent', saved_per_item: 0 }]);
});

Deno.test('cleanLineOffers refuses the whole list when any entry is not a clean offer', () => {
  const bad: unknown[] = [
    undefined, null, 'x', 7, {}, [[]],
    [null], ['x'], [[]], [{}],
    [{ kind: 'coupon', saved_per_item: 5 }],            // not an offer kind
    [{ kind: 'percent' }],                               // no saving
    [{ kind: 'percent', saved_per_item: '5' }],          // a string is not a number
    [{ kind: 'percent', saved_per_item: -1 }],
    [{ kind: 'percent', saved_per_item: NaN }],
    [{ kind: 'percent', saved_per_item: Infinity }],
    [{ kind: 'percent', saved_per_item: 1e12 }],
    [pct, { kind: 'bogus', saved_per_item: 1 }],         // one bad entry spoils the list
    [pct, pct, pct, pct, pct, pct],                      // more than five offers on one copy cannot be right
  ];
  for (const b of bad) assertEquals(cleanLineOffers(b), undefined, JSON.stringify(b));
});

Deno.test('cleanLineOffers drops fields it does not trust but keeps the offer', () => {
  const r = cleanLineOffers([{
    offer_id: 'not-a-uuid', name: '   ', kind: 'amount', value: '15', get_discount: NaN, buy_qty: Infinity, get_qty: 1e10,
    saved_per_item: 5, extra: 'x', __proto__: { polluted: true },
  }]);
  assertEquals(r, [{ kind: 'amount', saved_per_item: 5 }]);
  const long = cleanLineOffers([{ kind: 'percent', name: `  ${'ع'.repeat(500)}  `, saved_per_item: 1 }]);
  assertEquals(long?.[0].name?.length, 200);
  // names are stored as text only: markup is not interpreted here, and not stripped either (the page renders text)
  assertEquals(cleanLineOffers([{ kind: 'percent', name: '<b>x</b>', saved_per_item: 1 }]), [{ kind: 'percent', name: '<b>x</b>', saved_per_item: 1 }]);
  // upper-case uuids are fine
  assertEquals(cleanLineOffers([{ kind: 'percent', offer_id: O1.toUpperCase(), saved_per_item: 1 }])?.[0].offer_id, O1.toUpperCase());
});

Deno.test('lineSnapshot is both fields or neither', () => {
  assertEquals(lineSnapshot({ orig_price: 100, offers: [pct] }), { orig_price: 100, offers: [pct] });
  assertEquals(lineSnapshot({ orig_price: 100, offers: [] }), { orig_price: 100, offers: [] });
  assertEquals(lineSnapshot({ orig_price: 0, offers: [] }), { orig_price: 0, offers: [] });
  assertEquals(lineSnapshot({ orig_price: 100 }), {});
  assertEquals(lineSnapshot({ offers: [pct] }), {});
  assertEquals(lineSnapshot({ orig_price: -1, offers: [] }), {});
  assertEquals(lineSnapshot({ orig_price: '100', offers: [] }), {});
  assertEquals(lineSnapshot({ orig_price: NaN, offers: [] }), {});
  assertEquals(lineSnapshot({ orig_price: 100, offers: 'x' }), {});
  assertEquals(lineSnapshot({ orig_price: 100, offers: [{ kind: 'x', saved_per_item: 1 }] }), {});
  assertEquals(lineSnapshot({}), {});
  assertEquals(lineSnapshot({ orig_price: 99.999, offers: [] }), { orig_price: 100, offers: [] });
});

Deno.test('applyOffers carries the snapshot of every line, paid and free', async () => {
  const out = await applyOffers(
    client({
      lines: [
        { variant_id: A, product_id: PA, quantity: 2, price_per_item: 80, free: false, orig_price: 100, offers: [pct] },
        { variant_id: A, product_id: PA, quantity: 1, price_per_item: 0, free: true, list_price: 80, discount_percent: 100, orig_price: 100, offers: [pct, free] },
        { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60, free: false, orig_price: 60, offers: [] },
      ],
      subtotal: 220, savings: 80, applied: [],
    }),
    cart, 'web', null,
  );
  assertEquals(out.lines, [
    { product_id: PA, variant_id: A, quantity: 2, price_per_item: 80, is_digital: false, orig_price: 100, offers: [pct] },
    { product_id: PA, variant_id: A, quantity: 1, price_per_item: 0, is_digital: false, orig_price: 100, offers: [pct, free] },
    { product_id: PB, variant_id: B, quantity: 1, price_per_item: 60, is_digital: false, orig_price: 60, offers: [] },
  ]);
});

Deno.test('an apply_offers that sends no snapshot gives the same lines as before (no new keys at all)', async () => {
  const out = await applyOffers(
    client({ lines: [
      { variant_id: A, product_id: PA, quantity: 3, price_per_item: 100, free: false },
      { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60, free: false },
    ] }),
    cart, 'web', null,
  );
  assertEquals(out.lines, [
    { product_id: PA, variant_id: A, quantity: 3, price_per_item: 100, is_digital: false },
    { product_id: PB, variant_id: B, quantity: 1, price_per_item: 60, is_digital: false },
  ]);
  for (const l of out.lines) assertEquals(Object.keys(l).sort(), ['is_digital', 'price_per_item', 'product_id', 'quantity', 'variant_id']);
});

Deno.test('a bad snapshot on one line drops only that line\'s snapshot, never the cart', async () => {
  const out = await applyOffers(
    client({ lines: [
      { variant_id: A, product_id: PA, quantity: 3, price_per_item: 100, orig_price: 100, offers: [{ kind: 'weird', saved_per_item: 1 }] },
      { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60, orig_price: 60, offers: [] },
    ] }),
    cart, 'web', null,
  );
  assertEquals(out.lines[0], { product_id: PA, variant_id: A, quantity: 3, price_per_item: 100, is_digital: false });
  assertEquals(out.lines[1], { product_id: PB, variant_id: B, quantity: 1, price_per_item: 60, is_digital: false, orig_price: 60, offers: [] });
  assertEquals(out.subtotal, 360);
});

Deno.test('the snapshot never changes what is charged: prices, quantities and subtotal come from price_per_item alone', async () => {
  // a lying snapshot (orig_price far from the charged price) is carried as sent for the database to judge; the charge is untouched
  const out = await applyOffers(
    client({ lines: [
      { variant_id: A, product_id: PA, quantity: 3, price_per_item: 100, orig_price: 1, offers: [] },
      { variant_id: B, product_id: PB, quantity: 1, price_per_item: 60, orig_price: 9999, offers: [pct] },
    ] }),
    cart, 'web', null,
  );
  assertEquals(out.lines.map((l) => [l.price_per_item, l.quantity]), [[100, 3], [60, 1]]);
  assertEquals(out.subtotal, 360);
  assertEquals(out.savings, 0);
});

Deno.test('with no apply_offers in the database (older setup) the cart goes through unchanged, with no snapshot', async () => {
  const missing: RpcClient = { rpc: () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) };
  const out = await applyOffers(missing, cart, 'web', null);
  assertEquals(out.lines, cart);
  for (const l of out.lines) assertEquals('orig_price' in l, false);
});
