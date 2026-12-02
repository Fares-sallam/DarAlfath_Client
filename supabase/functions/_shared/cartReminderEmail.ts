// The abandoned-cart reminder email: one cart in, one email out (subject + html). Pure, no network: the edge functions
// send-cart-reminders (the cron job and the dashboard's preview / test send) build it here.

export interface ReminderItem {
  title: string;
  quantity: number;
  price: number;
  image: string | null;
}

export interface ReminderTexts {
  subject: string | null;
  headline: string | null;
  intro: string | null;
  button_label: string | null;
}

export const DEFAULT_TEXTS = {
  subject: 'سلتك مستنياك في دار الفتح',
  headline: 'سلتك مستنياك',
  intro: 'سبت كام كتاب في سلتك. لسه متاحين، ولما تحب تكمّل طلبك هتلاقيهم زي ما هم.',
  button_label: 'كمّل طلبك',
} as const;

const MAX_SHOWN = 5;

export function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

/** The cart rows as the browser saved them, made safe: only what the email shows, with limits, and a picture only if it is an https address. */
export function cleanItems(raw: unknown): ReminderItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ReminderItem[] = [];
  for (const r of raw.slice(0, 200)) {
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    const title = typeof o.title === 'string' ? o.title.trim().slice(0, 120) : '';
    if (!title) continue;
    const quantity = Math.min(99, Math.max(1, Math.round(Number(o.quantity) || 1)));
    const price = Number.isFinite(Number(o.price)) && Number(o.price) >= 0 ? Number(o.price) : 0;
    const image = typeof o.image === 'string' && /^https:\/\//.test(o.image) ? o.image.slice(0, 500) : null;
    out.push({ title, quantity, price, image });
  }
  return out;
}

const num = (n: number) => String(Math.round(n * 100) / 100);
export const money = (n: number, currency: string | null) => `${num(n)} ${currency && currency.trim() ? currency.trim() : 'ج.م'}`;

const pick = (value: string | null | undefined, fallback: string) => (value && value.trim() ? value.trim() : fallback);

// ── the house identity (see src/styles-brand.css): the lockup, the crescent frieze, DIN Next for headings and Bahij for text ──────────
export const BRAND = {
  navy: '#054180', teal: '#2aa3ab', green: '#067e70', mint: '#dae8e6',
  text: '#0e2542', muted: '#5b6b80', line: '#d8e5e3', page: '#f7fbfa',
} as const;
/** The shop's night theme (src/styles-enhancements.css, html.dark): teal, sea green and mint lead, as on the site at night. */
export const NIGHT = {
  page: '#00102a', card: '#001d41', line: '#054180', text: '#e6f3f1', muted: '#90a7c3',
  accent: '#2aa3ab', accentText: '#93dbe0', onAccent: '#00102a', cover: '#00254f',
} as const;
/** The families, with the fallbacks a mail program uses when it ignores web fonts (Gmail and Outlook do; Apple Mail and most phones don't). */
export const DISPLAY_FONT = "'DIN Next LT Arabic','Bahij TheSansArabic','Segoe UI',Tahoma,Arial,sans-serif";
export const TEXT_FONT = "'Bahij TheSansArabic','DIN Next LT Arabic','Segoe UI',Tahoma,Arial,sans-serif";
/**
 * PNG pictures made from the brand's SVG files (mail programs do not show SVG), kept in the website's public folder
 * (scripts/render-email-assets.mjs draws all four). Two looks live in one email and the mail program shows one of them:
 *  • LIGHT (the standard one): the lockup on the white card (email-logo.png) and the crescent frieze (email-frieze.png), both TRANSPARENT.
 *    The lockup has a thin white outline, invisible on white; a program that forces its own dark mode (Gmail's apps recolour backgrounds
 *    and words, never pictures) shows it as an outlined logo on the dark card, where a plain navy one would vanish and a white tile would
 *    show as a bright patch.
 *  • DARK (only for programs that obey the page): an OPAQUE navy header (email-header.png: the night lockup, mint + teal + green, over the
 *    frieze) and a navy closing band (email-band.png), shown in place of the light ones.
 */
export const EMAIL_LOGO_PATH = '/branding/email-logo.png';       // 1080 × 334, shown 270 wide
export const EMAIL_FRIEZE_PATH = '/patterns/email-frieze.png';   // 1200 × 60
export const EMAIL_HEADER_PATH = '/branding/email-header.png';   // 1200 × 340, shown 600 wide (dark look)
export const EMAIL_BAND_PATH = '/patterns/email-band.png';       // 1200 × 60 (dark look)
export const EMAIL_FONT_FILES = [
  { family: 'DIN Next LT Arabic', file: '/fonts/din-next-arabic-700.woff2', weight: '700' },
  { family: 'DIN Next LT Arabic', file: '/fonts/din-next-arabic-400.woff2', weight: '400' },
  { family: 'Bahij TheSansArabic', file: '/fonts/bahij-400.woff2', weight: '400' },
  { family: 'Bahij TheSansArabic', file: '/fonts/bahij-700.woff2', weight: '700' },
] as const;

/**
 * The dark look, by class. Two kinds of mail program show a dark mode:
 *  • those that obey the page (Apple Mail, iPhone Mail, Outlook for Mac, Thunderbird …) read `prefers-color-scheme`; Outlook.com / the
 *    Outlook apps read the [data-ogsc] (words) and [data-ogsb] (backgrounds) marks instead. They get the shop's night colours AND swap the
 *    light header / frieze / footer (class lt) for the navy ones (class dk): `.dk` is hidden inline, so everywhere else it stays hidden;
 *  • Gmail's apps ignore the page and recolour it themselves, so they show the light look, built to survive that (see EMAIL_LOGO_PATH).
 */
const NIGHT_RULES: [selector: string, declarations: string][] = [
  ['.lt', 'display:none;max-height:0;overflow:hidden'],
  ['.dk', 'display:block;max-height:none;overflow:visible'],
  ['.bg-page', `background-color:${NIGHT.page}`],
  ['.bg-card', `background-color:${NIGHT.card};border-color:${NIGHT.line}`],
  ['.bd', `border-color:${NIGHT.line}`],
  ['.ln', `background-color:${NIGHT.line}`],
  ['.cover', `background-color:${NIGHT.cover}`],
  ['.t-text', `color:${NIGHT.text}`],
  ['.t-head', `color:${NIGHT.text}`],
  ['.t-muted', `color:${NIGHT.muted}`],
  ['.t-total', `color:${NIGHT.accentText}`],
  ['.t-link', `color:${NIGHT.accentText}`],
  ['.btn', `background-color:${NIGHT.accent};color:${NIGHT.onAccent}`],
];
/** What `.dk` pieces carry inline: hidden everywhere (Outlook for Windows too) until a dark-mode rule shows them. */
const HIDDEN = 'display:none;max-height:0;overflow:hidden;mso-hide:all';
const FOOTER_TEXT = 'وصلتك الرسالة دي لأنك سبت كتب في سلتك على دار الفتح.';
const UNSUBSCRIBE_TEXT = 'إيقاف تذكيرات السلة';
const important = (decls: string) => decls.split(';').filter(Boolean).map((d) => `${d}!important`).join(';');
const isWords = (decl: string) => decl.startsWith('color:');
export function nightCss(): string {
  const media = NIGHT_RULES.map(([sel, d]) => `${sel}{${important(d)}}`).join('');
  const outlook = NIGHT_RULES.flatMap(([sel, d]) => {
    const parts = d.split(';').filter(Boolean);
    const words = parts.filter(isWords).join(';');
    const back = parts.filter((x) => !isWords(x)).join(';');
    return [words && `[data-ogsc] ${sel}{${important(words)}}`, back && `[data-ogsb] ${sel}{${important(back)}}`].filter(Boolean) as string[];
  }).join('');
  return `@media (prefers-color-scheme:dark){${media}}${outlook}`;
}

export interface BuildInput {
  customerName: string;
  items: ReminderItem[];
  subtotal: number;
  currency: string | null;
  texts: ReminderTexts;
  /** the shop, e.g. https://darolfath.com (the pictures and the fonts are read from here) */
  siteUrl: string;
  /** the page the unsubscribe button opens */
  unsubscribeUrl: string;
  /** a «تجربة» mark in the subject (the dashboard's test send) */
  test?: boolean;
}

export function buildReminderEmail(input: BuildInput): { subject: string; html: string } {
  const t = input.texts;
  const headline = pick(t.headline, DEFAULT_TEXTS.headline);
  const intro = pick(t.intro, DEFAULT_TEXTS.intro);
  const button = pick(t.button_label, DEFAULT_TEXTS.button_label);
  const subject = `${input.test ? '[تجربة] ' : ''}${pick(t.subject, DEFAULT_TEXTS.subject)}`;
  const name = input.customerName.trim();
  const site = input.siteUrl.replace(/\/$/, '');
  const shown = input.items.slice(0, MAX_SHOWN);
  const more = input.items.length - shown.length;
  const D = `font-family:${DISPLAY_FONT}`;
  const T = `font-family:${TEXT_FONT}`;
  const fonts = EMAIL_FONT_FILES.map((f) => `@font-face{font-family:'${f.family}';src:url('${site}${f.file}') format('woff2');font-weight:${f.weight};font-style:normal}`).join('');
  const rows = shown.map((i) => `
      <tr>
        <td style="padding:12px 0;width:60px;vertical-align:top">${i.image ? `<img class="cover" src="${escapeHtml(i.image)}" width="52" height="74" alt="" style="display:block;border-radius:6px;object-fit:cover;background:${BRAND.mint}">` : `<div class="cover" style="width:52px;height:74px;border-radius:6px;background:${BRAND.mint}"></div>`}</td>
        <td class="t-text" style="padding:12px 14px;vertical-align:middle;font-size:15px;line-height:1.7;color:${BRAND.text};${T}"><strong style="${D};font-weight:700">${escapeHtml(i.title)}</strong><br><span class="t-muted" style="color:${BRAND.muted}">${i.quantity} × ${escapeHtml(money(i.price, input.currency))}</span></td>
      </tr>`).join(`<tr><td colspan="2" class="ln" style="height:1px;background:${BRAND.line};font-size:0;line-height:0">&nbsp;</td></tr>`);
  const html = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(headline)}</title>
<style>:root{color-scheme:light dark;supported-color-schemes:light dark}${fonts}${nightCss()}</style>
</head>
<body class="bg-page" style="margin:0;padding:0;background:${BRAND.page};${T};color:${BRAND.text}">
<div class="bg-page" style="background:${BRAND.page}">
<div style="max-width:600px;margin:0 auto;padding:24px 16px">
  <div class="bg-card" style="background:#ffffff;border:1px solid ${BRAND.line};border-radius:20px;overflow:hidden">
    <div class="lt" style="text-align:center">
      <img src="${escapeHtml(site)}${EMAIL_LOGO_PATH}" width="270" alt="دار الفتح للنشر والتوزيع" style="display:inline-block;width:270px;max-width:80%;height:auto;border:0">
    </div>
    <img class="lt" src="${escapeHtml(site)}${EMAIL_FRIEZE_PATH}" width="600" alt="" style="display:block;width:100%;height:auto;border:0">
    <img class="dk" src="${escapeHtml(site)}${EMAIL_HEADER_PATH}" width="600" height="170" alt="دار الفتح للنشر والتوزيع" style="${HIDDEN};width:100%;max-width:600px;height:auto;border:0;background:${BRAND.navy};color:#ffffff;font-size:22px;font-weight:700;line-height:170px;text-align:center;${D}">
    <div style="padding:30px 24px 4px;text-align:center">
      <h1 class="t-head" style="margin:0;font-size:28px;line-height:1.4;font-weight:700;color:${BRAND.navy};${D}">${escapeHtml(headline)}</h1>
      <div style="width:72px;height:4px;margin:14px auto 0;background:${BRAND.teal};border-radius:2px;font-size:0;line-height:0">&nbsp;</div>
    </div>
    <div style="padding:28px 24px 30px">
      <p class="t-text" style="margin:0 0 20px;font-size:16px;line-height:2;color:${BRAND.text};${T}">${name ? `أهلاً ${escapeHtml(name)},<br>` : ''}${escapeHtml(intro)}</p>
      <table role="presentation" class="bd" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid ${BRAND.line};border-bottom:1px solid ${BRAND.line}">${rows}
      </table>
      ${more > 0 ? `<p class="t-muted" style="margin:12px 0 0;color:${BRAND.muted};font-size:13px;${T}">و${more} ${more === 1 ? 'كتاب' : 'كتب'} كمان في السلة</p>` : ''}
      <p class="t-text" style="margin:18px 0 0;font-size:16px;color:${BRAND.text};${T}">إجمالي السلة: <strong class="t-total" style="font-size:20px;color:${BRAND.green};${D};font-weight:700">${escapeHtml(money(input.subtotal, input.currency))}</strong></p>
      <div style="text-align:center;margin-top:28px">
        <a class="btn" href="${escapeHtml(site)}/store/cart" style="display:inline-block;background:${BRAND.navy};color:#ffffff;padding:14px 38px;border-radius:12px;text-decoration:none;font-size:16px;font-weight:700;${D}">${escapeHtml(button)}</a>
      </div>
    </div>
    <img class="lt" src="${escapeHtml(site)}${EMAIL_FRIEZE_PATH}" width="600" alt="" style="display:block;width:100%;height:auto;border:0">
    <div class="lt" style="text-align:center;padding:18px 24px 22px;background:${BRAND.mint};color:${BRAND.muted};font-size:12.5px;line-height:1.9;${T}">
      <p style="margin:0">${FOOTER_TEXT}</p>
      <p style="margin:6px 0 0"><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:${BRAND.navy};text-decoration:underline">${UNSUBSCRIBE_TEXT}</a></p>
    </div>
    <img class="dk" src="${escapeHtml(site)}${EMAIL_BAND_PATH}" width="600" height="30" alt="" style="${HIDDEN};width:100%;height:auto;border:0;background:${BRAND.navy}">
  </div>
  <div class="dk t-muted" style="${HIDDEN};text-align:center;padding:18px 24px 0;color:${BRAND.muted};font-size:12.5px;line-height:1.9;${T}">
    <p style="margin:0">${FOOTER_TEXT}</p>
    <p style="margin:6px 0 0"><a class="t-link" href="${escapeHtml(input.unsubscribeUrl)}" style="color:${BRAND.navy};text-decoration:underline">${UNSUBSCRIBE_TEXT}</a></p>
  </div>
</div>
</div>
</body>
</html>`;
  return { subject, html };
}

/** A made-up cart for the dashboard's preview and test send. */
export const SAMPLE_ITEMS: ReminderItem[] = [
  { title: 'كتاب تجريبي: قواعد النحو الميسّر', quantity: 1, price: 120, image: null },
  { title: 'كتاب تجريبي: الإملاء للصغار', quantity: 2, price: 85, image: null },
];
export const SAMPLE_SUBTOTAL = 290;
