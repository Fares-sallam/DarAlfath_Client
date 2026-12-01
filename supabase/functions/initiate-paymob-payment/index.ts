// ════════════════════════════════════════════════════════════════════════
//  initiate-paymob-payment
//  ──────────────────────────────────────────────────────────────────────
//  • Does NOT create an `orders` row. Instead, it saves the cart + customer
//    info in `pending_payments` (with reserved stock) and returns the
//    Paymob checkout URL.
//  • The real `orders` row is only created later by `paymob-webhook` /
//    `check-paymob-transaction` after Paymob confirms a successful payment.
//
//  Paymob integration: Intention API (secret key), NOT the legacy 3-step
//  classic flow. Verified live 2026-08-04 that this merchant account rejects
//  /api/auth/tokens outright ("incorrect credentials") while /v1/intention
//  accepts the secret key, so the classic path is gone, not misconfigured.
//
//  Security highlights (all unchanged from the classic implementation):
//    – Cart prices / shipping / total are RE-CALCULATED server-side from the
//      products table (the client cannot fake a discount).
//    – Stock is reserved atomically (FOR UPDATE inside the RPC).
//    – A unique merchant_order_id is generated server-side and sent to Paymob
//      as `special_reference`, so webhook callbacks correlate back to it.
//
//  App exemption (2026-08-04): the mobile app cannot render a Cloudflare
//  Turnstile challenge (no browser). A request carrying `x-app-key` equal to
//  APP_DOWNLOAD_SECRET — the same app-only secret already used by
//  create-digital-download-link — is trusted as the published app and skips
//  Turnstile. Any other caller (the website included) still goes through it.
//  Rate limiting and every price/payment verification below still apply
//  regardless of this exemption.
//
//  Guests (2026-10): a customer without an account can pay for paper books
//  here (name + mobile, email optional; see "Who is buying"). Digital books
//  still need an account: they are downloaded from it.
// ════════════════════════════════════════════════════════════════════════
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { reportIncident } from '../_shared/incident.ts';
import { applyOffers, couponBlockedMessage, couponBlockNames, OffersError } from '../_shared/offers.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PAYMOB_SECRET_KEY = Deno.env.get('PAYMOB_SECRET_KEY') ?? '';
const PAYMOB_PUBLIC_KEY = Deno.env.get('PAYMOB_PUBLIC_KEY') ?? '';
const PAYMOB_BASE_URL = 'https://accept.paymob.com';
// Where Paymob POSTs the transaction-processed callback, and where the buyer
// is sent back to after the checkout completes.
const WEBHOOK_URL = `${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/paymob-webhook`;
const REDIRECT_URL = Deno.env.get('PAYMOB_REDIRECT_URL') ?? '';
const TURNSTILE_SECRET_KEY = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
const REQUIRE_TURNSTILE = (Deno.env.get('REQUIRE_TURNSTILE') ?? '').toLowerCase() === 'true';
// Same app-only secret create-digital-download-link already checks. Lets the
// mobile app skip Turnstile (it has no browser to solve the challenge) while
// the website still goes through it.
const APP_KEY_SECRET = Deno.env.get('APP_DOWNLOAD_SECRET') ?? '';
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 8;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

// Intention API takes integration ids directly in `payment_methods`; the
// legacy per-method iframe ids are no longer used (unified checkout renders
// every enabled method from the single intention).
//
// The integration id for a given payment_methods row now lives in that row's
// own `config.integration_id` (set from the dashboard, no redeploy needed) —
// see the DB lookup below, which is the primary source. This env-var map is
// kept only as a fallback for older rows (card/fawry) that predate that
// column and haven't been migrated into the DB yet.
const INTEGRATION_IDS: Record<string, number> = {
  paymob_card:  Number(Deno.env.get('PAYMOB_CARD_INTEGRATION_ID')  ?? '0'),
  paymob_fawry: Number(Deno.env.get('PAYMOB_FAWRY_INTEGRATION_ID') ?? '0'),
};

function getClientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function getRateLimitError(req: Request): string | null {
  const now = Date.now();
  const key = `paymob:${getClientIp(req)}`;
  const current = rateBuckets.get(key);

  if (rateBuckets.size > 1000) {
    for (const [bucketKey, bucket] of rateBuckets) {
      if (bucket.resetAt <= now) rateBuckets.delete(bucketKey);
    }
  }

  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return null;
  }

  current.count += 1;
  if (current.count > RATE_LIMIT_MAX) {
    return 'تم إرسال طلبات دفع كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.';
  }
  return null;
}

async function verifyTurnstile(token: string | null | undefined, clientIp: string): Promise<boolean> {
  if (!REQUIRE_TURNSTILE) return true;
  if (!TURNSTILE_SECRET_KEY || !token) return false;

  try {
    const formData = new FormData();
    formData.set('secret', TURNSTILE_SECRET_KEY);
    formData.set('response', token);
    if (clientIp !== 'unknown') formData.set('remoteip', clientIp);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) return false;

    const result = (await res.json()) as { success?: boolean };
    return result.success === true;
  } catch (err) {
    console.warn('[paymob] Turnstile verification failed:', err);
    return false;
  }
}

// ── Coupons per channel ──────────────────────────────────────────────────
// A coupon is for the website, for the app, or for both (coupons.channel: web / app / all). The caller
// is the app when it sends the x-app-key (isTrustedApp), the website otherwise.
function channelError(couponChannel: string | null | undefined, caller: 'web' | 'app'): string | null {
  if (couponChannel === 'app' && caller !== 'app') return 'كود الخصم متاح داخل التطبيق فقط.';
  if (couponChannel === 'web' && caller !== 'web') return 'كود الخصم متاح على الموقع فقط.';
  return null;
}

// ── Who is buying ────────────────────────────────────────────────────────
// A customer can buy without an account (2026-10, reversing 2026-08-20): a
// name and a mobile number, an email if they want the order emails. A guest's
// number is checked (an Egyptian mobile for Egypt) and stored in one form, so
// it can be counted: a number with too many open orders today gets no more
// (fake orders would otherwise hold stock). Digital books still need an
// account — they are downloaded from it.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EGYPT_MOBILE_RE = /^01[0125]\d{8}$/;
const GUEST_OPEN_ORDERS_MAX = 3;

function normalizePhone(raw: unknown): string {
  let p = String(raw ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\s\-().]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (/^20\d{10}$/.test(p)) p = '0' + p.slice(2);
  return p;
}

function guestPhoneError(phone: string, countryCode: string | null | undefined): string | null {
  const egypt = !countryCode || countryCode.toUpperCase() === 'EG';
  if (egypt ? EGYPT_MOBILE_RE.test(phone) : /^\+?\d{7,15}$/.test(phone)) return null;
  return egypt ? 'رقم الموبايل غير صحيح: اكتبه 11 رقمًا يبدأ بـ 01.' : 'رقم الهاتف غير صحيح.';
}
const TOO_MANY_GUEST_ORDERS = 'يوجد عدد كبير من الطلبات المفتوحة على رقم الهاتف هذا اليوم. تواصل معنا إذا كنت تحتاج طلبًا جديدًا.';
// Paymob wants an email on the bill: a guest who gave none is billed to the store's.
const PAYMOB_FALLBACK_EMAIL = Deno.env.get('PAYMOB_FALLBACK_EMAIL') ?? 'info@daralfath.com';

function jsonError(message: string, status = 400) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
function jsonOk(data: unknown) {
  return new Response(JSON.stringify(data), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Generate an order id like ORD-YYYYMMDD-<32 hex> (matches the existing pattern).
// The random suffix uses the FULL UUID (128 bits) — not a 6-char slice — so the
// id is unguessable. This prevents enumeration of merchant_order_id, which is the
// lookup key used by the public check-paymob-transaction endpoint.
function generateMerchantOrderId(): string {
  const d = new Date();
  const ymd =
    d.getUTCFullYear().toString() +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    String(d.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomUUID().replace(/-/g, '');
  return `ORD-${ymd}-${rand}`;
}

// ── Durable rate limit (shared by every instance, survives restarts) ──────────
// The in-memory limit above only sees one instance at a time, so a flood spread over a few
// instances walks past it. This one counts in the database (rate_limit_hits, migration
// 20261110_security_hardening) and fails OPEN: if that call breaks, the request goes on
// rather than the shop going down with it. Each check is [bucket, max hits, window seconds].
// deno-lint-ignore no-explicit-any
async function durableLimitExceeded(admin: any, checks: Array<[string, number, number]>): Promise<boolean> {
  if (checks.length === 0) return false;
  try {
    const { data, error } = await admin.rpc('rate_limit_hits', {
      p_checks: checks.map(([bucket, max, windowSeconds]) => ({ bucket, max, window: windowSeconds })),
    });
    if (error) {
      console.warn('[rate-limit] rpc failed:', error.message);
      return false;
    }
    return typeof data === 'string' && data.length > 0;
  } catch (err) {
    console.warn('[rate-limit] check failed:', err);
    return false;
  }
}

/** Our own RAISE EXCEPTION texts (stock, validation) are Arabic and written for customers; anything else stays in the log. */
function friendlyRpcError(err: { code?: string; message?: string } | null | undefined, fallback: string): string {
  const msg = err?.message ?? '';
  if (err?.code === 'P0001' && /[\u0600-\u06FF]/.test(msg)) return msg;
  return fallback;
}

// ── Free-shipping offer for this channel (shipping_offers, migration 20261112) ──
// The live offer with the lowest minimum for 'web' or 'app'; 0 when none is live. Until the
// migration is applied (no such function yet) the old store-wide threshold still applies.
// deno-lint-ignore no-explicit-any
async function freeShippingThreshold(admin: any, channel: 'web' | 'app', legacyThreshold: number): Promise<number> {
  try {
    const { data, error } = await admin.rpc('current_free_shipping', { p_channel: channel });
    if (error) {
      console.warn('[free-shipping] offer lookup failed, using the old threshold:', error.message);
      return legacyThreshold;
    }
    const row = Array.isArray(data) ? data[0] : data;
    return Number(row?.min_subtotal) || 0;
  } catch (err) {
    console.warn('[free-shipping] offer lookup failed, using the old threshold:', err);
    return legacyThreshold;
  }
}

// ── The price this channel charges for an edition (product_variants.sale_channel, migration
// 20261112_sale_channel) ── A discount can be for the website, the app or both; on a channel it is
// not for, the edition sells at its price before the discount (or the selling price if higher).
// No sale_channel (before the migration) = the discount applies everywhere, as before.
function channelPrice(v: Record<string, unknown>, channel: 'web' | 'app'): number {
  const sale = Number(v.sale_price ?? v.price);
  const base = v.base_price != null ? Number(v.base_price) : null;
  const ch = v.sale_channel;
  const applies = !ch || ch === 'all' || ch === channel;
  return applies || base == null || !Number.isFinite(base) ? sale : Math.max(base, sale);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonError('Method not allowed', 405);
  }
  const rateLimitError = getRateLimitError(req);
  if (rateLimitError) {
    return jsonError(rateLimitError, 429);
  }

  // Track coupon claim at handler scope so the catch block can release it
  let _claimedCouponCode: string | null = null;
  let pendingMerchantOrderId: string | null = null;
  let providerIntentionStarted = false;

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Durable per-address limits, before any other work (CGNAT: many customers share an address).
    const limitIp = getClientIp(req);
    if (limitIp !== 'unknown' && await durableLimitExceeded(supabase, [
      [`pay:ip:${limitIp}:10m`, 30, 600],
      [`pay:ip:${limitIp}:1d`, 150, 86400],
    ])) {
      return jsonError('تم إرسال طلبات دفع كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.', 429);
    }

    const body = await req.json();
    const {
      provider,
      customer,
      country,
      paymentMethodId,
      shipping,
      items,
      couponCode,
      turnstileToken,
    } = body as {
      provider: string;
      customer: Record<string, string>;
      country: { id?: string; code?: string; name?: string } | null;
      paymentMethodId: string | null;
      shipping: number;
      items: Array<{
        product_id: string;
        variant_id: string;
        quantity: number;
        price?: number;          // client-suggested — NOT trusted
        is_digital?: boolean;
      }>;
      couponCode?: string | null;
      turnstileToken?: string | null;
    };

    // Trusted app callers (mobile) skip Turnstile — they cannot render the
    // widget. Everyone else (the website) still must pass it.
    const isTrustedApp = !!APP_KEY_SECRET && req.headers.get('x-app-key') === APP_KEY_SECRET;
    if (!PAYMOB_SECRET_KEY || !PAYMOB_PUBLIC_KEY) {
      return jsonError('مفاتيح Paymob غير مضبوطة', 500);
    }

    const normalizedProvider = String(provider ?? '').toLowerCase().trim();
    if (!normalizedProvider || !normalizedProvider.startsWith('paymob')) {
      return jsonError(`بيانات Paymob غير مضبوطة للطريقة: ${provider}`, 500);
    }
    if (!Array.isArray(items) || items.length === 0) {
      return jsonError('السلة فارغة');
    }
    if (items.length > 50) {
      return jsonError('عدد المنتجات في الطلب كبير جداً.');
    }
    const fullName = String(customer?.fullName ?? '').trim();
    let phone = String(customer?.phone ?? '').trim();
    const customerEmail = String(customer?.email ?? '').trim();
    if (!fullName || !phone) {
      return jsonError('بيانات العميل غير مكتملة');
    }
    if (customerEmail && !EMAIL_RE.test(customerEmail)) {
      return jsonError('البريد الإلكتروني غير صالح');
    }
    if (!isTrustedApp && !(await verifyTurnstile(turnstileToken, getClientIp(req)))) {
      return jsonError('تعذر التحقق الأمني. حدّث الصفحة وحاول مرة أخرى.', 403);
    }

    // Paymob works with EGP only — reject non-Egyptian countries
    const countryCode = (country?.code ?? '').toUpperCase();
    if (countryCode && countryCode !== 'EG') {
      return jsonError('الدفع الإلكتروني عبر Paymob متاح لمصر فقط حاليًا.');
    }

    // ── Validate the chosen payment method: exists, active, and a Paymob
    //    provider (so a non-Paymob / inactive method can't be forced here).
    //    Also resolves the actual Paymob integration id to charge against —
    //    from this row's own config.integration_id first (dashboard-managed,
    //    no redeploy needed), falling back to the legacy env-var map above
    //    only for rows that haven't been migrated into the DB yet. ──────────
    if (!paymentMethodId) {
      return jsonError('طريقة الدفع مطلوبة.', 400);
    }
    let integrationId = 0;
    {
      const { data: pm, error: pmError } = await supabase
        .from('payment_methods')
        .select('provider, is_active, config')
        .eq('id', paymentMethodId)
        .maybeSingle();
      if (pmError) {
        console.error('[paymob] payment method lookup error:', pmError);
        await reportIncident(supabase, {
          source: 'initiate-paymob-payment',
          severity: 'error',
          code: 'payment-method-read-failed',
          summary: 'تعذر قراءة إعداد وسيلة الدفع قبل بدء عملية Paymob.',
          context: { provider: normalizedProvider, databaseMessage: pmError.message },
          fingerprintParts: [normalizedProvider],
        });
        return jsonError('تعذر التحقق من طريقة الدفع.', 500);
      }
      const pmProvider = String(pm?.provider ?? '').toLowerCase().trim();
      if (!pm || pm.is_active === false || pmProvider !== normalizedProvider || !pmProvider.startsWith('paymob')) {
        return jsonError('طريقة الدفع غير صالحة أو غير متاحة.', 400);
      }
      const configId = Number((pm.config as Record<string, unknown> | null)?.integration_id ?? 0);
      integrationId = configId > 0 ? configId : (INTEGRATION_IDS[normalizedProvider] ?? 0);
      if (!integrationId) {
        console.error('[paymob] no integration id configured for provider:', normalizedProvider);
        await reportIncident(supabase, {
          source: 'initiate-paymob-payment',
          severity: 'critical',
          code: 'integration-id-missing',
          summary: 'وسيلة دفع Paymob مفعلة دون Integration ID صالح.',
          context: { provider: normalizedProvider, paymentMethodId },
          fingerprintParts: [normalizedProvider],
        });
        return jsonError(`بيانات Paymob غير مضبوطة للطريقة: ${provider}`, 500);
      }
    }

    // ── Auth user: signed in, or a guest (see "Who is buying") ──────────
    let userId: string | null = null;
    const authHeader = req.headers.get('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '');
      const { data: userData } = await supabase.auth.getUser(token);
      userId = userData?.user?.id ?? null;
    }
    if (userId && await durableLimitExceeded(supabase, [
      [`pay:user:${userId}:10m`, 8, 600],
      [`pay:user:${userId}:1d`, 30, 86400],
    ])) {
      return jsonError('تم إرسال طلبات دفع كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.', 429);
    }
    // The app sells to signed-in accounts only, with an email (the user's decision, 2026-10-15): only
    // the website takes guests. The app is told apart by its x-app-key.
    if (isTrustedApp && !userId) {
      return jsonError('يجب تسجيل الدخول بالبريد الإلكتروني لإتمام الشراء من التطبيق.', 401);
    }
    if (isTrustedApp && !customerEmail) {
      return jsonError('البريد الإلكتروني مطلوب لإتمام الشراء من التطبيق.');
    }
    if (!userId) {
      phone = normalizePhone(phone);
      const phoneError = guestPhoneError(phone, countryCode);
      if (phoneError) return jsonError(phoneError);
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [{ count: openOrders }, { count: openPayments }] = await Promise.all([
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .is('user_id', null)
          .eq('shipping_address->>phone', phone)
          .gte('created_at', since)
          .not('status', 'in', '("ملغي","مرتجع")'),
        supabase
          .from('pending_payments')
          .select('id', { count: 'exact', head: true })
          .is('user_id', null)
          .eq('shipping_address->>phone', phone)
          .eq('status', 'pending')
          .gte('created_at', since),
      ]);
      if ((openOrders ?? 0) + (openPayments ?? 0) >= GUEST_OPEN_ORDERS_MAX) return jsonError(TOO_MANY_GUEST_ORDERS, 429);
    }

    // ── A coupon that isn't for this channel stops the request here, before anything is created or
    //    reserved: the customer was shown a discount the server won't give, and should hear why. ──
    // (it also remembers what kind of coupon it is: the offers in the cart may stop it, see below)
    let couponKind: { type?: string | null; product_id?: string | null } | null = null;
    if (couponCode) {
      const { data: couponRow } = await supabase
        .from('coupons')
        .select('channel, type, product_id')
        .eq('code', String(couponCode).trim().toUpperCase())
        .eq('is_active', true)
        .maybeSingle();
      const wrongChannel = channelError(couponRow?.channel, isTrustedApp ? 'app' : 'web');
      if (wrongChannel) return jsonError(wrongChannel);
      couponKind = couponRow ? { type: couponRow.type, product_id: couponRow.product_id } : null;
    }

    // ── Re-fetch real prices from DB (don't trust client-supplied price) ───
    // `is_digital` is NOT a column — it's derived from variant_type elsewhere.
    // So we read price columns from DB and derive is_digital from variant_type.
    const variantIds = items.map((i) => i.variant_id).filter(Boolean);
    const { data: variantRows, error: vErr } = await supabase
      .from('product_variants')
      .select('*')
      .in('id', variantIds);

    if (vErr) {
      console.error('[paymob] variant fetch error:', vErr);
      await reportIncident(supabase, {
        source: 'initiate-paymob-payment',
        severity: 'error',
        code: 'product-validation-read-failed',
        summary: 'تعذر التحقق من أسعار ومنتجات السلة قبل الدفع.',
        context: { databaseMessage: vErr.message, itemCount: items.length },
      });
      return jsonError('تعذر التحقق من المنتجات. حاول مرة أخرى بعد قليل.');
    }
    if (!variantRows || variantRows.length === 0) {
      return jsonError('لم نجد أي منتجات بهذه المعرّفات');
    }

    const variantMap = new Map(variantRows.map((v) => [v.id, v]));
    let normalizedItems: Array<Record<string, unknown>> = [];
    let subtotal = 0;

    for (const it of items) {
      const v = variantMap.get(it.variant_id);
      if (!v) {
        return jsonError(`منتج غير موجود: ${it.variant_id}`);
      }
      const realPrice = channelPrice(v as Record<string, unknown>, isTrustedApp ? 'app' : 'web');
      if (!Number.isFinite(realPrice) || realPrice <= 0) {
        return jsonError('سعر منتج غير صالح');
      }
      // Derive is_digital from variant_type only (never trust client flag)
      const isDigital =
        v.variant_type === 'رقمي' ||
        v.variant_type === 'digital';
      // Digital items are always quantity 1 (no reason to buy multiple copies)
      const qty = isDigital ? 1 : Math.min(99, Math.max(1, Math.floor(Number(it.quantity) || 1)));
      subtotal += realPrice * qty;
      // Use the field name expected by the existing create_order_with_stock_deduction RPC
      normalizedItems.push({
        product_id:     v.product_id,
        variant_id:     v.id,
        quantity:       qty,
        price_per_item: realPrice,
        is_digital:     isDigital,
      });
    }

    // ── الخصومات والعروض («إدارة الكوبونات والخصم») ──────────────────────────
    // The live offers (percentage, amount, «buy N get M free») are applied here, from the database, to the prices just
    // read; the lines that come back are what is charged and what the order is created from (a free copy is its own line
    // with price 0). The amount sent to Paymob, the pending payment and the order it becomes all use them.
    try {
      const priced = await applyOffers(
        supabase,
        normalizedItems.map((i) => ({
          product_id: String(i.product_id), variant_id: String(i.variant_id),
          quantity: Number(i.quantity), price_per_item: Number(i.price_per_item), is_digital: i.is_digital === true,
        })),
        isTrustedApp ? 'app' : 'web',
        (country?.id as string | undefined) ?? null,
      );
      normalizedItems = priced.lines.map((l) => ({ ...l }));
      subtotal = priced.subtotal;
      // an offer in this cart that does not allow a coupon code with it: refuse before anything is created, saying which offer.
      // A coupon for one book is stopped only on a book under such an offer; a coupon for the whole order while any is in the cart.
      const stoppedBy = couponCode && String(couponCode).trim() ? couponBlockNames(priced, couponKind) : [];
      if (stoppedBy.length > 0) return jsonError(couponBlockedMessage(stoppedBy));
    } catch (offersErr) {
      if (offersErr instanceof OffersError) {
        console.error('[paymob] offers failed:', offersErr.message);
        return jsonError('تعذر حساب العروض الآن. حاول مرة أخرى بعد قليل.');
      }
      throw offersErr;
    }

    // A guest can't buy a digital book: it is downloaded from the account.
    if (!userId && normalizedItems.some((i) => i.is_digital)) {
      return jsonError('الكتب الرقمية تحتاج تسجيل الدخول: تُحمَّل من حسابك بعد الشراء.', 401);
    }
    // Native-store policy: mobile-app digital content must use Apple/Google
    // billing. This endpoint is shared with the website, where Paymob remains
    // a valid digital-payment route, so scope the rejection to app callers.
    if (isTrustedApp && normalizedItems.some((i) => i.is_digital)) {
      return jsonError(
        'الكتب الرقمية داخل التطبيق يجب شراؤها عبر App Store أو Google Play.',
        400,
      );
    }

    // ── حساب الشحن server-side (لا نثق بقيمة العميل) ─────────────
    const hasPhysicalItems = normalizedItems.some((i) => !i.is_digital);
    let serverShipping = 0;
    if (hasPhysicalItems) {
      const { data: settings } = await supabase
        .from('store_settings')
        .select('default_shipping_cost, free_shipping_threshold, default_shipping_company_id')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const flatRate = Number(settings?.default_shipping_cost) || 45;
      const freeThreshold = await freeShippingThreshold(
        supabase,
        isTrustedApp ? 'app' : 'web',
        Number(settings?.free_shipping_threshold) || 0,
      );
      const defaultCompanyId = settings?.default_shipping_company_id as string | null | undefined;

      // ── Weight + governorate rate lookup — same fallback contract as
      //    create-storefront-order: missing company/governorate/rate just
      //    means the flat rate above applies, never blocks checkout. ──────
      let calculatedRate = flatRate;
      const customerGovernorate = String(customer?.governorate ?? '').trim();
      if (defaultCompanyId && customerGovernorate) {
        const cartWeightKg = items.reduce((sum, it) => {
          const v = variantMap.get(it.variant_id);
          if (!v) return sum;
          const isDigital = v.variant_type === 'رقمي' || v.variant_type === 'digital';
          if (isDigital) return sum;
          const qty = Math.min(99, Math.max(1, Math.floor(Number(it.quantity) || 1)));
          return sum + (Number(v.weight_kg) || 0.3) * qty;
        }, 0);

        const { data: rateRow } = await supabase
          .from('shipping_rates')
          .select('price')
          .eq('shipping_company_id', defaultCompanyId)
          .eq('governorate', customerGovernorate)
          .eq('is_active', true)
          .lte('weight_from_kg', cartWeightKg)
          .or(`weight_to_kg.is.null,weight_to_kg.gte.${cartWeightKg}`)
          .order('weight_from_kg', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (rateRow?.price != null) {
          calculatedRate = Number(rateRow.price);
        }
      }

      // Free shipping threshold only applies to Egypt (matches frontend logic)
      const isEgypt = !countryCode || countryCode === 'EG';
      const qualifiesFreeShipping = isEgypt && freeThreshold > 0 && subtotal >= freeThreshold;

      serverShipping = qualifiesFreeShipping ? 0 : calculatedRate;
    }

    // ── تطبيق الكوبون على المبلغ قبل إرساله لـ Paymob ─────────────
    let discountAmount = 0;
    let finalShipping = serverShipping;

    if (couponCode) {
      try {
        const trimmedCode = String(couponCode).trim().toUpperCase();
        const { data: coupon } = await supabase
          .from('coupons')
          .select('*')
          .eq('code', trimmedCode)
          .eq('is_active', true)
          .maybeSingle();

        if (coupon) {
          const now = new Date();
          const validFrom = coupon.valid_from ? new Date(coupon.valid_from) : null;
          const validTo   = coupon.valid_to   ? new Date(coupon.valid_to)   : null;

          let isValid = true;
          if (validFrom && now < validFrom) isValid = false;
          if (validTo && now > validTo) isValid = false;
          if (coupon.max_uses != null && coupon.used_count >= coupon.max_uses) isValid = false;
          if (coupon.min_order != null && coupon.min_order > 0 && subtotal < coupon.min_order) isValid = false;
          if (coupon.country_id && coupon.country_id !== (country?.id ?? null)) isValid = false;
          if (coupon.user_id && coupon.user_id !== userId) isValid = false;
          if (coupon.product_id && !normalizedItems.some((i) => i.product_id === coupon.product_id)) isValid = false;
          if (channelError(coupon.channel, isTrustedApp ? 'app' : 'web')) isValid = false;

          if (isValid) {
            switch (coupon.type) {
              case 'نسبة':
                discountAmount = Math.round(subtotal * coupon.value / 100 * 100) / 100;
                break;
              case 'مبلغ ثابت':
                discountAmount = Math.min(coupon.value, subtotal);
                break;
              case 'شحن مجاني':
                finalShipping = 0;
                break;
              case 'خصم منتج': {
                const match = normalizedItems.find((i) => i.product_id === coupon.product_id);
                if (match) {
                  discountAmount = Math.min(
                    coupon.value,
                    Number(match.price_per_item) * Number(match.quantity),
                  );
                }
                break;
              }
            }
            // Claim the coupon atomically (DB-side used_count + 1).
            // If exhausted, discard the discount so the customer pays full price.
            const { data: claimed } = await supabase.rpc('claim_coupon', {
              p_coupon_id: coupon.id,
            });
            if (!claimed) {
              console.log(`[paymob] Coupon ${trimmedCode} exhausted — discount reverted`);
              discountAmount = 0;
              finalShipping = serverShipping;
            } else {
              _claimedCouponCode = trimmedCode;   // track for catch-block cleanup
              console.log(`[paymob] Coupon ${trimmedCode} claimed: discount=${discountAmount} shipping=${finalShipping}`);
            }
          }
        }
      } catch (couponErr) {
        console.warn('[paymob] Coupon check failed (non-fatal):', couponErr);
      }
    }

    const totalCents = Math.round((subtotal - discountAmount + finalShipping) * 100);

    // Helper: release the coupon if we claimed it but payment setup fails
    async function releaseCouponIfNeeded() {
      if (_claimedCouponCode) {
        try {
          const { error } = await supabase.rpc('release_coupon', { p_coupon_code: _claimedCouponCode });
          if (error) throw error;
          console.log(`[paymob] Coupon ${_claimedCouponCode} released after failure`);
          _claimedCouponCode = null;
        } catch (e) {
          console.warn('[paymob] release_coupon failed:', e);
        }
      }
    }

    // ── Generate merchant order id ──────────────────────────────────
    const merchantOrderId = generateMerchantOrderId();

    // Per-payment client secret: return plaintext to the buyer; store only its
    // SHA-256 hash. The buyer must echo it back to read/cancel the payment.
    const clientSecret = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    const clientSecretHash = Array.from(new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clientSecret)),
    )).map((b) => b.toString(16).padStart(2, '0')).join('');

    // ── Create pending payment + reserve stock (atomic) ─────────────
    const { error: rpcError } = await supabase.rpc('create_pending_payment', {
      p_merchant_order_id: merchantOrderId,
      p_user_id:           userId,
      p_country_id:        country?.id ?? null,
      p_payment_method_id: paymentMethodId,
      p_amount_cents:      totalCents,
      p_shipping_cost:     finalShipping,
      p_shipping_address: {
        name:        fullName,
        email:       customerEmail,
        phone,
        governorate: customer.governorate ?? '',
        city:        customer.city ?? '',
        street:      customer.address ?? '',
        country:     country?.name ?? null,
        notes:       customer.notes ?? '',
      },
      p_notes:       customer.notes ?? '',
      p_items:       normalizedItems,
      p_coupon_code: _claimedCouponCode,
    });

    if (rpcError) {
      console.error('[paymob] create_pending_payment error:', rpcError);
      await reportIncident(supabase, {
        source: 'initiate-paymob-payment',
        severity: 'critical',
        code: 'stock-reservation-failed',
        summary: 'تعذر إنشاء عملية الدفع أو حجز المخزون قبل تحويل العميل إلى Paymob.',
        context: {
          provider: normalizedProvider,
          databaseCode: rpcError.code,
          databaseMessage: rpcError.message,
          itemCount: normalizedItems.length,
        },
        fingerprintParts: [normalizedProvider, rpcError.code],
      });
      await releaseCouponIfNeeded();
      return jsonError(friendlyRpcError(rpcError, 'تعذر حجز المنتجات. حاول مرة أخرى بعد قليل.'));
    }
    pendingMerchantOrderId = merchantOrderId;

    const failAndCleanup = async (reason: string, message: string) => {
      const { data: cancelled, error: cancelError } = await supabase.rpc('cancel_pending_payment', {
        p_merchant_order_id: merchantOrderId,
        p_reason: reason,
      });
      if (cancelError || !cancelled?.success) {
        console.error('[paymob] unable to cancel pending payment:', merchantOrderId, cancelError ?? cancelled);
        return jsonError('تعذر بدء الدفع. تواصل معنا قبل المحاولة مرة أخرى.', 500);
      }
      if (!cancelled.already) await releaseCouponIfNeeded();
      return jsonError(message);
    };

    // Mark that we are about to contact Paymob before the network call. A
    // timeout must not free stock after Paymob might have created an intention.
    const { data: secretSaved, error: secretError } = await supabase
      .from('pending_payments')
      .update({
        client_secret_hash: clientSecretHash,
        paymob_intention_started_at: new Date().toISOString(),
      })
      .eq('merchant_order_id', merchantOrderId)
      .select('id')
      .single();
    if (secretError || !secretSaved) {
      console.error('[paymob] unable to store payment secret:', secretError);
      return await failAndCleanup('Failed to store payment secret', 'تعذر بدء الدفع. حاول مرة أخرى.');
    }

    // ── Paymob Intention API (single call) ──────────────────────────
    // `special_reference` carries OUR merchantOrderId so the webhook and the
    // status poll can both correlate the callback back to this pending row.
    const nameParts = fullName.split(/\s+/);
    const firstName = nameParts[0] || 'NA';
    const lastName  = nameParts.slice(1).join(' ') || 'NA';

    console.log('[paymob] creating intention for', merchantOrderId);
    providerIntentionStarted = true;
    const intentionRes = await fetch(`${PAYMOB_BASE_URL}/v1/intention/`, {
      method: 'POST',
      headers: {
        'Authorization': `Token ${PAYMOB_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount:           totalCents,
        currency:         'EGP',
        payment_methods:  [integrationId],
        special_reference: merchantOrderId,
        notification_url: WEBHOOK_URL,
        ...(REDIRECT_URL ? { redirection_url: REDIRECT_URL } : {}),
        billing_data: {
          apartment:    'NA',
          email:        customerEmail || PAYMOB_FALLBACK_EMAIL,
          floor:        'NA',
          first_name:   firstName,
          street:       customer.address || 'NA',
          building:     'NA',
          phone_number: phone || 'NA',
          postal_code:  'NA',
          city:         customer.city || 'NA',
          country:      country?.code ?? 'EG',
          last_name:    lastName,
          state:        customer.governorate || 'NA',
        },
      }),
    });

    if (!intentionRes.ok) {
      const t = await intentionRes.text();
      console.error('[paymob] intention failed:', intentionRes.status, t.substring(0, 400));
      await reportIncident(supabase, {
        source: 'initiate-paymob-payment',
        severity: 'critical',
        code: 'paymob-intention-failed',
        summary: 'رفضت Paymob إنشاء جلسة دفع جديدة.',
        context: { provider: normalizedProvider, httpStatus: intentionRes.status },
        fingerprintParts: [normalizedProvider, intentionRes.status],
      });
      // A gateway/server error does not prove Paymob rejected the intention.
      // Keep the hold until a provider check or an operator resolves it.
      if (intentionRes.status >= 500 || intentionRes.status === 429) {
        return jsonError('حالة بدء الدفع غير مؤكدة. تواصل معنا قبل إعادة المحاولة.', 500);
      }
      return await failAndCleanup('Paymob rejected intention', 'تعذر بدء عملية الدفع. حاول مرة أخرى بعد قليل.');
    }

    const intention = await intentionRes.json() as {
      client_secret?: string;
      id?: string;
      intention_order_id?: number;
    };

    if (!intention.client_secret) {
      console.error('[paymob] intention returned no client_secret:', JSON.stringify(intention).substring(0, 300));
      await reportIncident(supabase, {
        source: 'initiate-paymob-payment',
        severity: 'critical',
        code: 'paymob-client-secret-missing',
        summary: 'أنشأت Paymob جلسة دفع دون Client Secret قابل للاستخدام.',
        context: { provider: normalizedProvider, hasIntentionId: Boolean(intention.id) },
        fingerprintParts: [normalizedProvider],
      });
      return jsonError('تعذر تأكيد بدء الدفع. تواصل معنا قبل إعادة المحاولة.', 500);
    }

    // intention_order_id is what arrives as `obj.order.id` in the webhook, so
    // storing it here keeps complete_pending_payment's order-match check intact.
    const { data: intentionSaved, error: intentionSaveError } = await supabase
      .from('pending_payments')
      .update({
        paymob_order_id:      intention.intention_order_id != null
          ? String(intention.intention_order_id)
          : null,
        paymob_client_secret: intention.client_secret,
      })
      .eq('merchant_order_id', merchantOrderId)
      .select('id')
      .single();
    if (intentionSaveError || !intentionSaved) {
      console.error('[paymob] intention created but could not be stored:', merchantOrderId, intentionSaveError);
      return jsonError('تعذر تأكيد بدء الدفع. تواصل معنا قبل إعادة المحاولة.', 500);
    }

    const paymentUrl =
      `${PAYMOB_BASE_URL}/unifiedcheckout/?publicKey=${encodeURIComponent(PAYMOB_PUBLIC_KEY)}` +
      `&clientSecret=${encodeURIComponent(intention.client_secret)}`;

    return jsonOk({
      paymentUrl,
      merchantOrderId,
      clientSecret,
      paymobOrderId: intention.intention_order_id ?? null,
      amountCents: totalCents,
    });
  } catch (err) {
    console.error('[paymob] Unexpected error:', err);
    const monitoringClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    await reportIncident(monitoringClient, {
      source: 'initiate-paymob-payment',
      severity: 'critical',
      code: 'unexpected-error',
      summary: 'حدث خطأ غير متوقع أثناء بدء عملية دفع Paymob.',
      context: { message: err instanceof Error ? err.message : String(err) },
    });
    // A network failure after contacting Paymob has an unknown outcome. Keep
    // the stock hold and coupon until the provider is reconciled.
    if (pendingMerchantOrderId && providerIntentionStarted) {
      return jsonError('حالة بدء الدفع غير مؤكدة. تواصل معنا قبل إعادة المحاولة.', 500);
    }
    if (_claimedCouponCode || pendingMerchantOrderId) {
      try {
        const sb = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
        );
        if (pendingMerchantOrderId) {
          const { data: cancelled, error: cancelError } = await sb.rpc('cancel_pending_payment', {
            p_merchant_order_id: pendingMerchantOrderId,
            p_reason: 'Payment initiation failed before contacting Paymob',
          });
          if (cancelError || !cancelled?.success) throw cancelError ?? new Error('Cancellation refused');
          if (cancelled.already) _claimedCouponCode = null;
        }
        if (_claimedCouponCode) {
          const { error: releaseError } = await sb.rpc('release_coupon', { p_coupon_code: _claimedCouponCode });
          if (releaseError) throw releaseError;
        }
      } catch (e) {
        console.warn('[paymob] cleanup after unexpected error failed:', e);
      }
    }
    return jsonError('حدث خطأ غير متوقع. حاول مرة أخرى بعد قليل.', 500);
  }
});
