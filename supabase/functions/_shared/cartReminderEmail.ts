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

export interface BuildInput {
  customerName: string;
  items: ReminderItem[];
  subtotal: number;
  currency: string | null;
  texts: ReminderTexts;
  /** the shop, e.g. https://darolfath.com */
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
  const shown = input.items.slice(0, MAX_SHOWN);
  const more = input.items.length - shown.length;
  const rows = shown.map((i) => `
      <tr>
        <td style="padding:10px 0;width:56px">${i.image ? `<img src="${escapeHtml(i.image)}" width="48" height="68" alt="" style="display:block;border-radius:6px;object-fit:cover;background:#e2e8f0">` : '<div style="width:48px;height:68px;border-radius:6px;background:#e2e8f0"></div>'}</td>
        <td style="padding:10px 12px;font-size:14px;line-height:1.7;color:#0f172a"><strong>${escapeHtml(i.title)}</strong><br><span style="color:#64748b">${i.quantity} × ${escapeHtml(money(i.price, input.currency))}</span></td>
      </tr>`).join('');
  const html = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(headline)}</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:'Cairo','Segoe UI',Tahoma,sans-serif;color:#0f172a">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#054180;color:#ffffff;padding:26px 24px;border-radius:16px 16px 0 0;text-align:center">
    <h1 style="margin:0 0 6px;font-size:22px">دار الفتح للنشر والتوزيع</h1>
    <p style="margin:0;opacity:.92;font-size:17px">${escapeHtml(headline)}</p>
  </div>
  <div style="background:#ffffff;padding:26px 24px;border:1px solid #e2e8f0">
    <p style="margin:0 0 16px;line-height:1.9;color:#334155;font-size:15px">${name ? `أهلاً ${escapeHtml(name)},<br>` : ''}${escapeHtml(intro)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0">${rows}
    </table>
    ${more > 0 ? `<p style="margin:10px 0 0;color:#64748b;font-size:13px">و${more} ${more === 1 ? 'كتاب' : 'كتب'} كمان في السلة</p>` : ''}
    <p style="margin:16px 0 0;font-size:15px;color:#0f172a">إجمالي السلة: <strong>${escapeHtml(money(input.subtotal, input.currency))}</strong></p>
    <div style="text-align:center;margin-top:24px">
      <a href="${escapeHtml(input.siteUrl)}/store/cart" style="display:inline-block;background:#054180;color:#ffffff;padding:13px 32px;border-radius:12px;text-decoration:none;font-weight:700">${escapeHtml(button)}</a>
    </div>
  </div>
  <div style="text-align:center;padding:18px;color:#64748b;font-size:12px;line-height:1.8;background:#ffffff;border-radius:0 0 16px 16px;border:1px solid #e2e8f0;border-top:none">
    <p style="margin:0">وصلتك الرسالة دي لأنك سبت كتب في سلتك على دار الفتح.</p>
    <p style="margin:6px 0 0"><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#64748b">إيقاف تذكيرات السلة</a></p>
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
