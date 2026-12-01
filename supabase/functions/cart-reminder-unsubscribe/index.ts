// ════════════════════════════════════════════════════════════════════════
//  cart-reminder-unsubscribe
//  ──────────────────────────────────────────────────────────────────────
//  Stops the abandoned-cart reminders for the customer a signed link names. The link is made by public.cart_reminder_token (only the
//  shop can sign it); public.cart_reminder_unsubscribe checks it and records the opt-out. POST only (a mail program's «unsubscribe»
//  button sends a POST; the website's confirm page sends one too), so a link scanner that merely opens the address changes nothing.
//  Answers JSON (the page is the website's: Supabase serves no HTML from a function).
// ════════════════════════════════════════════════════════════════════════
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// (own copy of the headers: the shared cors.ts here is the per-request version, and these two answer a browser page and a server)
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const url = new URL(req.url);
    let u = url.searchParams.get('u') ?? '';
    let t = url.searchParams.get('t') ?? '';
    if (!u || !t) {
      const body = (await req.json().catch(() => ({}))) as { u?: unknown; t?: unknown };
      u = typeof body.u === 'string' ? body.u : '';
      t = typeof body.t === 'string' ? body.t : '';
    }
    if (!UUID.test(u) || !/^[0-9a-f]{64}$/i.test(t)) return json({ ok: false, error: 'bad link' }, 400);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data, error } = await admin.rpc('cart_reminder_unsubscribe', { p_user: u.toLowerCase(), p_token: t.toLowerCase() });
    if (error) return json({ ok: false, error: 'failed' }, 500);
    return data === true ? json({ ok: true }) : json({ ok: false, error: 'bad link' }, 400);
  } catch (err) {
    console.error('[cart-reminder-unsubscribe]', err);
    return json({ ok: false, error: 'failed' }, 500);
  }
});
