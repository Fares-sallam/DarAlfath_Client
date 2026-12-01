// deno test supabase/functions/_shared/cartReminderEmail.test.ts
import { buildReminderEmail, cleanItems, DEFAULT_TEXTS, money, SAMPLE_ITEMS, SAMPLE_SUBTOTAL } from './cartReminderEmail.ts';

function assert(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function assertEquals(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}\n  actual:   ${a}\n  expected: ${b}`);
}
const none = { subject: null, headline: null, intro: null, button_label: null };
const base = { customerName: 'سارة', items: SAMPLE_ITEMS, subtotal: SAMPLE_SUBTOTAL, currency: 'ج.م', texts: none, siteUrl: 'https://shop.example', unsubscribeUrl: 'https://shop.example/store/unsubscribe-cart?u=1&t=2' };

Deno.test('standard words when none are written; the cart, the total, the button and the unsubscribe link are there', () => {
  const { subject, html } = buildReminderEmail(base);
  assertEquals(subject, DEFAULT_TEXTS.subject);
  assert(html.includes(DEFAULT_TEXTS.headline) && html.includes(DEFAULT_TEXTS.intro) && html.includes(DEFAULT_TEXTS.button_label), 'default words');
  assert(html.includes('أهلاً سارة'), 'greets by name');
  assert(html.includes('قواعد النحو الميسّر') && html.includes('2 × 85 ج.م'), 'lists the books');
  assert(html.includes('290 ج.م'), 'total');
  assert(html.includes('href="https://shop.example/store/cart"'), 'button goes to the cart');
  assert(html.includes('unsubscribe-cart?u=1&amp;t=2'), 'unsubscribe link (escaped)');
});

Deno.test('the owner\'s words win, a blank one falls back, and the test mark is in the subject', () => {
  const { subject, html } = buildReminderEmail({ ...base, test: true, texts: { subject: 'كتبك مستنياك', headline: 'ما تفوّتش كتبك', intro: '   ', button_label: 'اطلب' } });
  assertEquals(subject, '[تجربة] كتبك مستنياك');
  assert(html.includes('ما تفوّتش كتبك') && html.includes('>اطلب<'), 'own words');
  assert(html.includes(DEFAULT_TEXTS.intro), 'blank intro falls back');
});

Deno.test('no name = no greeting; more than five books say how many more', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ title: `كتاب ${i + 1}`, quantity: 1, price: 10, image: null }));
  const { html } = buildReminderEmail({ ...base, customerName: '  ', items: many });
  assert(!html.includes('أهلاً'), 'no greeting');
  assert(html.includes('كتاب 5') && !html.includes('كتاب 6'), 'five shown');
  assert(html.includes('و3 كتب كمان'), 'three more');
});

Deno.test('words from a customer\'s browser can never add markup', () => {
  const items = cleanItems([{ title: '<img src=x onerror=alert(1)>', quantity: 1, price: 5, image: 'javascript:alert(1)' }]);
  assertEquals(items[0].image, null);
  const { html } = buildReminderEmail({ ...base, items, customerName: '<b>x</b>', texts: { ...none, headline: '<script>1</script>' } });
  assert(!html.includes('<script>') && !html.includes('<img src=x') && !html.includes('<b>x</b>'), 'escaped');
});

Deno.test('cleanItems: junk rows go, numbers are bounded, only https pictures stay', () => {
  const items = cleanItems([null, 5, { title: '' }, { title: 'أ', quantity: 500, price: -3, image: 'https://cdn.example/a.jpg' }, { title: 'ب', quantity: 'x', price: 'y' }]);
  assertEquals(items, [{ title: 'أ', quantity: 99, price: 0, image: 'https://cdn.example/a.jpg' }, { title: 'ب', quantity: 1, price: 0, image: null }]);
  assertEquals(cleanItems('nope'), []);
  assertEquals(money(12.5, null), '12.5 ج.م');
});

Deno.test('the house identity: the lockup and the frieze (PNG, from the shop), DIN Next and Bahij with web-font files, the brand colours', () => {
  const { html } = buildReminderEmail(base);
  assert(html.includes('src="https://shop.example/branding/email-logo.png"'), 'logo');
  assert(html.includes('alt="دار الفتح للنشر والتوزيع"'), 'logo alt');
  assert(html.split('https://shop.example/patterns/email-frieze.png').length === 3, 'a frieze above the words and one under them');
  for (const f of ['din-next-arabic-700', 'din-next-arabic-400', 'bahij-400', 'bahij-700']) assert(html.includes(`https://shop.example/fonts/${f}.woff2`), `font file ${f}`);
  assert(html.includes("'DIN Next LT Arabic'") && html.includes("'Bahij TheSansArabic'"), 'both families');
  // inline too: Gmail and Outlook drop web fonts and read the family from the element
  assert(html.includes("font-family:'Bahij TheSansArabic','DIN Next LT Arabic'"), 'text family inline');
  for (const c of ['#054180', '#2aa3ab', '#067e70', '#dae8e6']) assert(html.includes(c), `colour ${c}`);
  assert(html.includes('dir="rtl"') && html.includes('lang="ar"') && html.includes('name="color-scheme" content="light"'), 'rtl, arabic, light only');
  assert(!html.includes('.svg'), 'no SVG (mail programs do not show it)');
});

Deno.test('a shop address with a trailing slash does not double it in the picture and font links', () => {
  const { html } = buildReminderEmail({ ...base, siteUrl: 'https://shop.example/' });
  assert(!html.includes('shop.example//'), 'no double slash');
  assert(html.includes('https://shop.example/branding/email-logo.png') && html.includes('href="https://shop.example/store/cart"'), 'links');
});

Deno.test('built to survive a mail program\'s dark mode: no coloured band behind light words, and the headline is navy words on the white card', () => {
  const { html } = buildReminderEmail(base);
  // Gmail flips every colour in dark mode: light words on a navy band would turn into dark words on pale blue. Words in a colour on the
  // white card turn into light words on a dark card instead, which reads well.
  assert(!/background:#054180[^"]*">\s*<h1/.test(html), 'the headline is not on a navy band');
  assert(/<h1 [^>]*color:#054180/.test(html), 'the headline is navy');
  assert(html.includes('width="270"'), 'the logo tile is shown at 270 px');
});
