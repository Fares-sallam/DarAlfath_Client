// ════════════════════════════════════════════════════════════════════════
//  send-order-email
//  ──────────────────────────────────────────────────────────────────────
//  Sends a confirmation email to the customer + a notification to the
//  admin (store@darolfath.com) for any new order.
//
//  Sends through Resend (https://resend.com) — requires the RESEND_API_KEY secret;
//  the sender is EMAIL_FROM (default: Dar Alfath <info@darolfath.com>).
//
//  Trigger: called from check-paymob-transaction (on payment success) and
//  from create-storefront-order (for COD).
// ════════════════════════════════════════════════════════════════════════
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildEmailHtml, type OrderData } from './template.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const RESEND_API_KEY     = Deno.env.get('RESEND_API_KEY')     ?? '';
const EMAIL_FROM         = Deno.env.get('EMAIL_FROM')         ?? 'Dar Alfath <info@darolfath.com>';
const ADMIN_EMAIL        = Deno.env.get('ADMIN_EMAIL')        ?? 'store@darolfath.com';
const SITE_URL           = (Deno.env.get('SITE_URL') ?? 'https://darolfath.com').replace(/\/$/, '');
const DASHBOARD_URL      = (Deno.env.get('DASHBOARD_URL') ?? 'https://dar-alfath-dashboard.vercel.app').replace(/\/$/, '');
const INTERNAL_FUNCTION_SECRET = Deno.env.get('INTERNAL_FUNCTION_SECRET') ?? '';

function jsonOk(data: unknown) {
  return new Response(JSON.stringify(data), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ── Resend send ──────────────────────────────────────────────────────
// Resend's HTTPS API (the darolfath.com domain is verified there). Throws on any
// non-2xx answer so the callers' try/catch keeps reporting per-recipient errors.
async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, html }),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = ((await res.json()) as { message?: string }).message ?? ''; } catch { /* not JSON */ }
    throw new Error(`Resend ${res.status}${detail ? `: ${detail}` : ''}`);
  }
}

// ── Main ─────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    // Fail CLOSED: reject if the internal secret is not configured, or wrong.
    const receivedSecret = req.headers.get('x-internal-function-secret') ?? '';
    if (!INTERNAL_FUNCTION_SECRET || receivedSecret !== INTERNAL_FUNCTION_SECRET) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!RESEND_API_KEY) {
      console.warn('[email] RESEND_API_KEY not set — skipping');
      return jsonOk({ skipped: true, reason: 'resend api key missing' });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { orderId } = (await req.json()) as { orderId: string };
    if (!orderId) {
      return jsonOk({ error: 'orderId مطلوب' });
    }

    // Fetch the full order with joins
    const { data: orderRow, error: fetchErr } = await supabase
      .from('orders')
      .select(`
        id, total_price, shipping_cost, discount_amount, cod_fee, payment_status,
        shipping_address, notes,
        countries(name, currency_symbol),
        payment_methods(method_name, provider),
        order_items(
          quantity, price_per_item,
          products(title),
          product_variants(variant_name)
        )
      `)
      .eq('id', orderId)
      .maybeSingle();

    if (fetchErr || !orderRow) {
      console.error('[email] order fetch error:', fetchErr);
      return jsonOk({ error: 'لم نجد الطلب' });
    }

    const ship = (orderRow.shipping_address ?? {}) as Record<string, string>;
    const shipFull = [ship.country, ship.governorate, ship.city, ship.street].filter(Boolean).join(' — ');

    const orderData: OrderData = {
      id: orderRow.id,
      total_price:     Number(orderRow.total_price) || 0,
      shipping_cost:   Number(orderRow.shipping_cost) || 0,
      discount_amount: Number(orderRow.discount_amount) || 0,
      cod_fee:         Number(orderRow.cod_fee) || 0,
      payment_status:  orderRow.payment_status ?? 'pending',
      payment_method_name: (orderRow.payment_methods as { method_name?: string } | null)?.method_name ?? 'غير محدد',
      customer_name:   ship.name  ?? 'عميل',
      customer_email:  ship.email ?? '',
      customer_phone:  ship.phone ?? '',
      shipping_address_full: shipFull,
      items: ((orderRow.order_items ?? []) as Array<{
        quantity: number;
        price_per_item: number;
        products: { title?: string } | null;
        product_variants: { variant_name?: string } | null;
      }>).map((i) => ({
        product_title:  i.products?.title ?? 'منتج',
        variant_name:   i.product_variants?.variant_name ?? '',
        quantity:       i.quantity,
        price_per_item: Number(i.price_per_item) || 0,
      })),
      currency: (orderRow.countries as { currency_symbol?: string } | null)?.currency_symbol ?? 'ج.م',
      is_paid:  orderRow.payment_status === 'مدفوع',
    };

    // Subjects stay ASCII-only (they were kept that way for the old SMTP
    // library); the Arabic copy lives in the HTML body.
    const subjectCustomer = orderData.is_paid
      ? `Dar Alfath - Order #${orderData.id} confirmed`
      : `Dar Alfath - Order #${orderData.id} received`;
    const subjectAdmin = `Dar Alfath - New order #${orderData.id}`;

    const results = { customer: false, admin: false, errors: [] as string[] };

    // Send to customer
    if (orderData.customer_email) {
      try {
        await sendEmail(
          orderData.customer_email,
          subjectCustomer,
          buildEmailHtml(orderData, 'customer', { siteUrl: SITE_URL, dashboardUrl: DASHBOARD_URL }),
        );
        results.customer = true;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error('[email] customer send failed:', msg);
        results.errors.push(`customer: ${msg}`);
      }
    }

    // Send to admin
    try {
      await sendEmail(
        ADMIN_EMAIL,
        subjectAdmin,
        buildEmailHtml(orderData, 'admin', { siteUrl: SITE_URL, dashboardUrl: DASHBOARD_URL }),
      );
      results.admin = true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[email] admin send failed:', msg);
      results.errors.push(`admin: ${msg}`);
    }

    return jsonOk(results);
  } catch (err) {
    console.error('[email] Unexpected:', err);
    return jsonOk({ error: err instanceof Error ? err.message : 'خطأ غير متوقع' });
  }
});
