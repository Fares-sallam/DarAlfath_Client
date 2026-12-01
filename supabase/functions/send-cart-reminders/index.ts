// ════════════════════════════════════════════════════════════════════════
//  send-cart-reminders
//  ──────────────────────────────────────────────────────────────────────
//  The abandoned-cart reminder email («سلتك مستنياك»).
//
//  Two callers, two ways in:
//   • the cron job (public.cart_reminder_kick, every 15 minutes while the dashboard's switch is on): header x-cart-secret, checked by
//     public.cart_reminder_secret_ok. It claims the carts that are due (public.cart_reminder_claim marks them in the same step, so
//     no cart can be mailed twice), mails each one through Resend and records «sent» or «error: …» on the cart.
//   • the dashboard (an admin's own session, checked with public.is_admin()): { action: 'preview', texts } returns the email as html
//     for the unsaved texts; { action: 'test', to, texts } mails the made-up cart to ONE address the admin typed. Neither reads
//     or changes any customer's cart.
//
//  Nothing is mailed unless public.cart_reminder_settings.enabled is true (the claim returns nothing while it is off).
// ════════════════════════════════════════════════════════════════════════
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  buildReminderEmail, cleanItems, SAMPLE_ITEMS, SAMPLE_SUBTOTAL, type ReminderTexts,
} from '../_shared/cartReminderEmail.ts';

// (own copy of the headers: the shared cors.ts here is the per-request version, and these two answer a browser page and a server)
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'Dar Alfath <info@darolfath.com>';
const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://darolfath.com').replace(/\/$/, '');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const textsOf = (raw: unknown): ReminderTexts => {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return { subject: str(r.subject, 120), headline: str(r.headline, 100), intro: str(r.intro, 400), button_label: str(r.button_label, 40) };
};

/**
 * The example cart of the dashboard's preview and test send: two real books of the shop with their covers and prices, so the owner sees
 * how a cover looks in the email (the made-up ones if the catalogue can't be read or has too few books with a picture).
 */
// deno-lint-ignore no-explicit-any
async function exampleCart(admin: any): Promise<{ items: ReturnType<typeof cleanItems>; subtotal: number; currency: string }> {
  try {
    const { data } = await admin
      .from('products_public_catalog')
      .select('title, cover_url, main_image_url, starting_price, currency_symbol')
      .eq('country_code', 'EG')
      .limit(40);
    const rows = ((data ?? []) as { title: string; cover_url: string | null; main_image_url: string | null; starting_price: number | string | null; currency_symbol: string | null }[])
      .filter((r) => (r.cover_url || r.main_image_url) && Number(r.starting_price) > 0)
      .slice(0, 2);
    const items = cleanItems(rows.map((r, i) => ({ title: r.title, quantity: i === 0 ? 1 : 2, price: Number(r.starting_price), image: r.cover_url || r.main_image_url })));
    if (items.length === 2 && items.every((i) => i.image)) {
      return { items, subtotal: items.reduce((sum, i) => sum + i.price * i.quantity, 0), currency: rows[0].currency_symbol || 'ج.م' };
    }
  } catch { /* the made-up cart below */ }
  return { items: SAMPLE_ITEMS, subtotal: SAMPLE_SUBTOTAL, currency: 'ج.م' };
}

async function sendEmail(to: string, subject: string, html: string, unsubscribeUrl: string | null) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: EMAIL_FROM, to: [to], subject, html,
      ...(unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
    }),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = ((await res.json()) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
    throw new Error(`Resend ${res.status}${detail ? `: ${detail}` : ''}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  try {
    // ── the cron job ─────────────────────────────────────────────────────────────────────────────────────────────────────
    const cronSecret = req.headers.get('x-cart-secret');
    if (cronSecret) {
      const { data: ok } = await admin.rpc('cart_reminder_secret_ok', { p_secret: cronSecret });
      if (ok !== true) return json({ error: 'Unauthorized' }, 401);
      if (!RESEND_API_KEY) return json({ skipped: true, reason: 'resend api key missing' });

      const { data: settings } = await admin.from('cart_reminder_settings').select('*').eq('id', 1).maybeSingle();
      if (!settings?.enabled) return json({ skipped: true, reason: 'switched off' });
      const texts = textsOf(settings);

      const { data: due, error: claimErr } = await admin.rpc('cart_reminder_claim', { p_limit: 20 });
      if (claimErr) return json({ error: claimErr.message }, 500);

      let sent = 0, failed = 0;
      for (const row of (due ?? []) as { user_id: string; email: string; customer_name: string; items: unknown; subtotal: number; currency: string | null }[]) {
        try {
          const { data: token } = await admin.rpc('cart_reminder_token', { p_user: row.user_id });
          const q = `u=${encodeURIComponent(row.user_id)}&t=${encodeURIComponent(String(token))}`;
          const { subject, html } = buildReminderEmail({
            customerName: row.customer_name ?? '', items: cleanItems(row.items), subtotal: Number(row.subtotal) || 0, currency: row.currency,
            texts, siteUrl: SITE_URL, unsubscribeUrl: `${SITE_URL}/store/unsubscribe-cart?${q}`,
          });
          await sendEmail(row.email, subject, html, `${SUPABASE_URL}/functions/v1/cart-reminder-unsubscribe?${q}`);
          await admin.rpc('cart_reminder_done', { p_user: row.user_id, p_status: 'sent' });
          sent++;
        } catch (e) {
          failed++;
          await admin.rpc('cart_reminder_done', { p_user: row.user_id, p_status: `error: ${e instanceof Error ? e.message : String(e)}` });
        }
      }
      return json({ sent, failed });
    }

    // ── the dashboard (an admin's own session) ───────────────────────────────────────────────────────────────────────────
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);
    const asCaller = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: isAdmin } = await asCaller.rpc('is_admin');
    if (isAdmin !== true) return json({ error: 'Forbidden' }, 403);

    const body = (await req.json().catch(() => ({}))) as { action?: string; texts?: unknown; to?: unknown };
    const { data: saved } = await admin.from('cart_reminder_settings').select('subject, headline, intro, button_label').eq('id', 1).maybeSingle();
    // the texts being edited (blank ones fall back to the standard words, like the real email does)
    const texts = body.texts !== undefined ? textsOf(body.texts) : textsOf(saved);
    const example = await exampleCart(admin);
    const { subject, html } = buildReminderEmail({
      customerName: 'اسم العميل', items: example.items, subtotal: example.subtotal, currency: example.currency, texts,
      siteUrl: SITE_URL, unsubscribeUrl: `${SITE_URL}/store`, test: body.action === 'test',
    });

    if (body.action === 'preview') return json({ subject, html });
    if (body.action === 'test') {
      const to = typeof body.to === 'string' ? body.to.trim() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to) || to.length > 200) return json({ error: 'اكتب إيميل صحيح للتجربة' }, 400);
      if (!RESEND_API_KEY) return json({ error: 'مفتاح الإرسال (Resend) مش مضاف على السيرفر' }, 500);
      await sendEmail(to, subject, html, null);
      return json({ sent: true });
    }
    return json({ error: 'unknown action' }, 400);
  } catch (err) {
    console.error('[send-cart-reminders]', err);
    return json({ error: err instanceof Error ? err.message : 'خطأ غير متوقع' }, 500);
  }
});
