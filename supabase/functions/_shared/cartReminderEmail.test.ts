// deno test supabase/functions/_shared/cartReminderEmail.test.ts
import { buildReminderEmail, cleanItems, DEFAULT_TEXTS, money, NIGHT, nightCss, SAMPLE_ITEMS, SAMPLE_SUBTOTAL } from './cartReminderEmail.ts';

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

Deno.test('the house identity: the lockup and the frieze (light look), the navy header and band (dark look), DIN Next and Bahij with web-font files, the brand colours', () => {
  const { html } = buildReminderEmail(base);
  assert(html.includes('src="https://shop.example/branding/email-logo.png"'), 'logo');
  assert(html.includes('alt="دار الفتح للنشر والتوزيع"'), 'logo alt');
  assert(html.split('https://shop.example/patterns/email-frieze.png').length === 3, 'a frieze above the words and one under them');
  assert(html.includes('src="https://shop.example/branding/email-header.png"') && html.includes('src="https://shop.example/patterns/email-band.png"'), 'the dark look\'s header and band');
  for (const f of ['din-next-arabic-700', 'din-next-arabic-400', 'bahij-400', 'bahij-700']) assert(html.includes(`https://shop.example/fonts/${f}.woff2`), `font file ${f}`);
  assert(html.includes("'DIN Next LT Arabic'") && html.includes("'Bahij TheSansArabic'"), 'both families');
  // inline too: Gmail and Outlook drop web fonts and read the family from the element
  assert(html.includes("font-family:'Bahij TheSansArabic','DIN Next LT Arabic'"), 'text family inline');
  for (const c of ['#054180', '#2aa3ab', '#067e70', '#dae8e6']) assert(html.includes(c), `colour ${c}`);
  assert(html.includes('dir="rtl"') && html.includes('lang="ar"'), 'rtl, arabic');
  assert(html.includes('name="color-scheme" content="light dark"') && html.includes('name="supported-color-schemes" content="light dark"'), 'says it has a dark version');
  assert(!html.includes('.svg'), 'no SVG (mail programs do not show it)');
});

Deno.test('a shop address with a trailing slash does not double it in the picture and font links', () => {
  const { html } = buildReminderEmail({ ...base, siteUrl: 'https://shop.example/' });
  assert(!html.includes('shop.example//'), 'no double slash');
  assert(html.includes('https://shop.example/branding/email-logo.png') && html.includes('href="https://shop.example/store/cart"'), 'links');
});

Deno.test('light look: the white card with the lockup, the frieze, the navy headline and the mint footer (what the owner chose for light mode)', () => {
  const { html } = buildReminderEmail(base);
  assert(/<div class="lt" style="text-align:center">\s*<img src="[^"]*email-logo\.png" width="270"/.test(html), 'the lockup, shown 270 wide, on the card');
  assert(/<h1 [^>]*color:#054180/.test(html), 'the headline is navy words on the card');
  assert(!/background:#054180[^"]*">\s*<h1/.test(html), 'the headline is not on a navy band made of CSS (Gmail would flip it to pale blue)');
  assert(/<div class="lt" style="[^"]*background:#dae8e6/.test(html), 'the mint footer inside the card');
  // everything of the light look is shown by default; nothing of it carries display:none
  for (const tag of html.match(/<[a-z]+ class="lt"[^>]*>/g) ?? []) assert(!tag.includes('display:none'), `light piece is visible: ${tag.slice(0, 60)}`);
});

Deno.test('dark look, kind 1 (Gmail recolours the page itself and ignores the page\'s dark rules): the light look must survive it, so its pictures are transparent and nothing sits on a CSS colour band', () => {
  const { html } = buildReminderEmail(base);
  // Gmail flips every background and word colour and never touches a picture. A white tile around the logo (the first version) showed as a
  // bright patch on the dark card; so the lockup and the frieze are transparent pictures (the lockup with a thin white outline) and the
  // light look has no navy block of its own. The files themselves are checked in tests/storefront/email-brand.spec.ts.
  assert(!/class="lt"[^>]*background:#054180/.test(html), 'no navy block in the light look');
  assert(!/border-radius:14px/.test(html), 'no rounded tile around the lockup');
});

Deno.test('dark look, kind 2 (Apple Mail, iPhone Mail, Outlook …): the navy header and band and the shop\'s night colours replace the light pieces; Outlook.com gets its own marks', () => {
  const { html } = buildReminderEmail(base);
  const css = nightCss();
  assert(css.startsWith('@media (prefers-color-scheme:dark){'), 'a dark media block');
  // swap: light pieces go, dark pieces (hidden inline everywhere else) come
  assert(css.includes('.lt{display:none!important;max-height:0!important;overflow:hidden!important}'), 'light pieces hidden');
  assert(css.includes('.dk{display:block!important;max-height:none!important;overflow:visible!important}'), 'dark pieces shown');
  assert(css.includes('[data-ogsb] .lt{') && css.includes('[data-ogsb] .dk{'), 'the swap in Outlook.com too');
  const dk = html.match(/<[a-z]+ class="dk[^"]*"[^>]*>/g) ?? [];
  assert(dk.length === 3, 'header picture, closing band, footer under the card');
  for (const tag of dk) assert(tag.includes('display:none') && tag.includes('mso-hide:all'), `dark piece is hidden by default: ${tag.slice(0, 60)}`);
  // the card, the page, the words, the button: exactly the colours of the shop at night (html.dark in src/styles-enhancements.css)
  assert(css.includes(`.bg-page{background-color:${NIGHT.page}!important}`), 'page');
  assert(css.includes(`.bg-card{background-color:${NIGHT.card}!important;border-color:${NIGHT.line}!important}`), 'card');
  assert(css.includes(`.t-text{color:${NIGHT.text}!important}`) && css.includes(`.t-muted{color:${NIGHT.muted}!important}`), 'words');
  assert(css.includes(`.btn{background-color:${NIGHT.accent}!important;color:${NIGHT.onAccent}!important}`), 'button: teal with navy words, as the shop at night');
  assert(css.includes(`[data-ogsc] .t-text{color:${NIGHT.text}!important}`) && css.includes(`[data-ogsb] .bg-card{background-color:${NIGHT.card}!important;border-color:${NIGHT.line}!important}`), 'Outlook.com marks');
  assert(html.includes(css), 'the rules are inside the email');
  // every class the night rules talk about is on an element of the email
  for (const cls of ['lt', 'dk', 'bg-page', 'bg-card', 'bd', 'ln', 'cover', 't-text', 't-head', 't-muted', 't-total', 't-link', 'btn']) {
    assert(new RegExp(`class="[^"]*\\b${cls}\\b`).test(html), `class ${cls} is used`);
  }
  // every element that writes the body colour carries t-text (body itself is the +1)
  assert((html.match(/color:#0e2542/g) ?? []).length === (html.match(/class="t-text"/g) ?? []).length + 1, 'every body-colour element carries t-text');
  // the unsubscribe link is in both footers
  assert(html.split('unsubscribe-cart?u=1&amp;t=2').length === 3, 'one unsubscribe link in each footer');
});
