import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { applyOffers, couponBlockedMessage, couponBlockNames, OffersError } from '../_shared/offers.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const INTERNAL_FUNCTION_SECRET = Deno.env.get('INTERNAL_FUNCTION_SECRET') ?? '';
const TURNSTILE_SECRET_KEY = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
const REQUIRE_TURNSTILE = (Deno.env.get('REQUIRE_TURNSTILE') ?? '').toLowerCase() === 'true';
// Same app-only secret initiate-paymob-payment and create-digital-download-link
// already check. Lets the mobile app (no browser, can't solve Turnstile) skip
// the challenge; the website still goes through it.
const APP_KEY_SECRET = Deno.env.get('APP_DOWNLOAD_SECRET') ?? '';
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 12;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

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
  const key = `create-order:${getClientIp(req)}`;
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
    return 'تم إرسال طلبات كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.';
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
    console.warn('[create-order] Turnstile verification failed:', err);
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

  try {
    // Use service role key so the function bypasses RLS and can write to orders
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Durable per-address limits, before any other work (CGNAT: many customers share an address).
    const limitIp = getClientIp(req);
    if (limitIp !== 'unknown' && await durableLimitExceeded(supabase, [
      [`order:ip:${limitIp}:10m`, 20, 600],
      [`order:ip:${limitIp}:1d`, 100, 86400],
    ])) {
      return jsonError('تم إرسال طلبات كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.', 429);
    }

    const body = await req.json();
    const { customer, paymentMethod, paymentMethodId: clientPaymentMethodId, country, shipping, items, paymentType, couponCode, turnstileToken } = body;
    // Paymob/online payments must go through initiate-paymob-payment.

    // Trusted app callers (mobile) skip Turnstile — they cannot render the
    // widget. Everyone else (the website) still must pass it.
    const isTrustedApp = !!APP_KEY_SECRET && req.headers.get('x-app-key') === APP_KEY_SECRET;

    // ── Basic validation ──────────────────────────────────────────────────────
    if (!Array.isArray(items) || items.length === 0) {
      return jsonError('لا توجد منتجات في الطلب.');
    }
    if (items.length > 50) {
      return jsonError('عدد المنتجات في الطلب كبير جداً.');
    }

    const fullName = String(customer?.fullName ?? '').trim();
    let phone = String(customer?.phone ?? '').trim();
    const customerEmail = String(customer?.email ?? '').trim();
    if (!fullName || !phone) {
      return jsonError('بيانات العميل غير مكتملة.');
    }
    if (customerEmail && !EMAIL_RE.test(customerEmail)) {
      return jsonError('البريد الإلكتروني غير صالح.');
    }
    if (!isTrustedApp && !(await verifyTurnstile(turnstileToken, getClientIp(req)))) {
      return jsonError('تعذر التحقق الأمني. حدّث الصفحة وحاول مرة أخرى.', 403);
    }
    if (paymentType === 'online') {
      return jsonError('الدفع الإلكتروني يجب أن يبدأ عبر بوابة Paymob فقط.');
    }

    // ── Resolve the user: signed in, or a guest (see "Who is buying") ─────
    let userId: string | null = null;
    const authHeader = req.headers.get('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '');
      const { data: userData } = await supabase.auth.getUser(token);
      userId = userData?.user?.id ?? null;
    }
    if (userId && await durableLimitExceeded(supabase, [
      [`order:user:${userId}:10m`, 6, 600],
      [`order:user:${userId}:1d`, 20, 86400],
    ])) {
      return jsonError('تم إرسال طلبات كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.', 429);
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
      const phoneError = guestPhoneError(phone, country?.code);
      if (phoneError) return jsonError(phoneError);
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: openOrders } = await supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .is('user_id', null)
        .eq('shipping_address->>phone', phone)
        .gte('created_at', since)
        .not('status', 'in', '("ملغي","مرتجع")');
      if ((openOrders ?? 0) >= GUEST_OPEN_ORDERS_MAX) return jsonError(TOO_MANY_GUEST_ORDERS, 429);
    }

    // ── Upsert profile so admin sees the customer's real name/phone/email ────
    // Runs in the background — never blocks the order. Never touches the role or
    // the active flag: an admin placing an order stays an admin, and a disabled
    // account isn't switched back on by ordering.
    if (userId) {
      supabase
        .from('profiles')
        .upsert(
          {
            id:         userId,
            full_name:  fullName,
            ...(customerEmail ? { email: customerEmail } : {}),
            phone,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id', ignoreDuplicates: false },
        )
        .then(({ error }) => {
          if (error) console.warn('profiles upsert skipped:', error.message);
        });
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

    // ── Resolve payment_method_id ─────────────────────────────────────────────
    // If the client already sends the actual DB uuid (new flow), use it directly.
    // Otherwise fall back to fuzzy-matching by provider name (legacy fallback).
    let paymentMethodId: string | null = clientPaymentMethodId ?? null;
    if (!paymentMethodId) {
      const aliasMap: Record<string, string[]> = {
        cod:    ['cash on delivery', 'cod', 'cash', 'delivery'],
        bank:   ['bank', 'transfer', 'visa', 'mastercard'],
        wallet: ['vodafone', 'instapay', 'fawry', 'meeza', 'etisalat', 'mobinil', 'mobile'],
      };
      const aliases = aliasMap[paymentMethod as string] ?? aliasMap.cod;

      const { data: allMethods } = await supabase
        .from('payment_methods')
        .select('id, provider');

      const matched = (allMethods ?? []).find((m) => {
        const prov = (m.provider ?? '').toLowerCase().trim();
        return aliases.some((a) => prov === a || prov.includes(a));
      });
      paymentMethodId = matched?.id ?? null;
    }
    if (!paymentMethodId) {
      return jsonError('طريقة الدفع غير صالحة.');
    }

    const { data: paymentMethodRow, error: paymentMethodError } = await supabase
      .from('payment_methods')
      .select('id, provider, is_active, config')
      .eq('id', paymentMethodId)
      .maybeSingle();

    if (paymentMethodError || !paymentMethodRow || paymentMethodRow.is_active === false) {
      return jsonError('طريقة الدفع غير متاحة حالياً.');
    }

    const providerName = String(paymentMethodRow.provider ?? '').toLowerCase().trim();
    if (providerName.startsWith('paymob')) {
      return jsonError('طريقة Paymob يجب أن تتم من مسار الدفع الإلكتروني فقط.');
    }

    // ── إعادة جلب الأسعار الحقيقية من قاعدة البيانات (لا نثق بسعر العميل) ──
    // التحقق أن كل عنصر يحتوي على variant_id
    const itemsWithoutVariant = (items as { variant_id?: string }[]).filter(
      (i) => !i.variant_id
    );
    if (itemsWithoutVariant.length > 0) {
      return jsonError('كل المنتجات يجب أن تحتوي على variant_id.');
    }

    const variantIds = (items as { variant_id: string }[])
      .map((i) => i.variant_id);

    const { data: variantRows, error: vErr } = await supabase
      .from('product_variants')
      .select('*')
      .in('id', variantIds);

    if (vErr || !variantRows || variantRows.length === 0) {
      console.error('[create-order] variant fetch error:', vErr);
      return jsonError('فشل التحقق من أسعار المنتجات.');
    }

    const variantMap = new Map(variantRows.map((v: Record<string, unknown>) => [v.id, v]));

    // التحقق من أن جميع المنتجات موجودة في قاعدة البيانات
    const missingVariants = variantIds.filter((vid) => !variantMap.has(vid));
    if (missingVariants.length > 0) {
      return jsonError(`منتجات غير موجودة: ${missingVariants.join(', ')}`);
    }

    let verifiedItems: Array<{
      product_id: unknown; variant_id: unknown;
      quantity: number; price_per_item: number; is_digital: boolean;
    }> = [];

    for (const item of items as Record<string, unknown>[]) {
      const v = variantMap.get(item.variant_id as string) as Record<string, unknown>;
      const realPrice = channelPrice(v, isTrustedApp ? 'app' : 'web');
      if (!Number.isFinite(realPrice) || realPrice <= 0) {
        return jsonError('سعر منتج غير صالح');
      }
      const isDigital =
        v.variant_type === 'رقمي' ||
        v.variant_type === 'digital';
      // Digital items are always quantity 1 (no reason to buy multiple copies)
      const qty = isDigital ? 1 : Math.min(99, Math.max(1, Math.floor(Number(item.quantity) || 1)));
      verifiedItems.push({
        product_id:     v.product_id ?? item.product_id,
        variant_id:     item.variant_id,
        quantity:       qty,
        price_per_item: realPrice,
        is_digital:     isDigital,
      });
    }

    // ── الخصومات والعروض («إدارة الكوبونات والخصم») ──────────────────────────
    // The live offers (percentage, amount, «buy N get M free») are applied server side, from the database, to the prices
    // just read: what comes back is what is charged (a free copy is its own line with price 0). Everything below (the
    // free-shipping check, the coupon, the order itself) works on these lines.
    try {
      const priced = await applyOffers(
        supabase,
        verifiedItems.map((i) => ({
          product_id: String(i.product_id), variant_id: String(i.variant_id),
          quantity: i.quantity, price_per_item: i.price_per_item, is_digital: i.is_digital,
        })),
        isTrustedApp ? 'app' : 'web',
        country?.id ?? null,
      );
      verifiedItems = priced.lines;
      // an offer in this cart that does not allow a coupon code with it: refuse before anything is created, saying which offer.
      // A coupon for one book is stopped only on a book under such an offer; a coupon for the whole order while any is in the cart.
      const stoppedBy = couponCode && String(couponCode).trim() ? couponBlockNames(priced, couponKind) : [];
      if (stoppedBy.length > 0) return jsonError(couponBlockedMessage(stoppedBy));
    } catch (offersErr) {
      if (offersErr instanceof OffersError) {
        console.error('[create-order] offers failed:', offersErr.message);
        return jsonError('تعذر حساب العروض الآن. حاول مرة أخرى بعد قليل.');
      }
      throw offersErr;
    }

    // ── منع الكتب الرقمية عبر هذا المسار (COD/غير-Paymob) ─────────────────
    // هذه الدالة ترفض Paymob بالفعل (أعلاه)، فأي طلب يمر من هنا هو دفع عند
    // الاستلام أو ما شابه — لا معنى له لملف رقمي (لا يوجد تسليم فعلي يُحصَّل
    // عنده الثمن)، وقد يمنح وصولاً مجانيًا لو أكّد الأدمن الطلب لاحقًا كإجراء
    // روتيني. is_digital هنا محسوبة من variant_type في قاعدة البيانات، لا من
    // بيانات العميل، فلا يمكن تجاوز هذا الفحص بالتلاعب بالطلب.
    if (verifiedItems.some((i) => i.is_digital)) {
      return jsonError('الكتب الرقمية لا تتوفر بالدفع عند الاستلام. اختر وسيلة دفع إلكترونية متاحة.');
    }

    // ── حساب الشحن server-side (لا نثق بقيمة العميل) ─────────────────────
    const hasPhysicalItems = verifiedItems.some((i) => !i.is_digital);
    const verifiedSubtotal = verifiedItems.reduce(
      (sum, i) => sum + i.price_per_item * i.quantity, 0
    );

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

      // ── Weight + governorate rate lookup ──────────────────────────────
      // Falls back to the flat rate above whenever there's no default
      // shipping company configured, no governorate on the order, or no
      // shipping_rates row covers this exact (company, governorate, weight)
      // combination — this system only ever narrows the flat rate, it never
      // removes it as a safety net, so an incomplete rate table can't block
      // checkout.
      let calculatedRate = flatRate;
      const customerGovernorate = String(customer?.governorate ?? '').trim();
      if (defaultCompanyId && customerGovernorate) {
        const cartWeightKg = (items as Record<string, unknown>[]).reduce((sum, item) => {
          const v = variantMap.get(item.variant_id as string) as Record<string, unknown> | undefined;
          if (!v) return sum;
          const isDigital = v.variant_type === 'رقمي' || v.variant_type === 'digital';
          if (isDigital) return sum;
          const qty = Math.min(99, Math.max(1, Math.floor(Number(item.quantity) || 1)));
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
      const isEgypt = !country?.code || (country.code ?? '').toUpperCase() === 'EG';
      const qualifiesFreeShipping = isEgypt && freeThreshold > 0 && verifiedSubtotal >= freeThreshold;

      serverShipping = qualifiesFreeShipping ? 0 : calculatedRate;
    }

    // ── إنشاء الطلب + خصم المخزون فوراً لطرق الدفع غير Paymob ─────────────
    const rpcName = 'create_order_with_stock_deduction';

    console.log(`[create-order] paymentType=${paymentType} → rpc=${rpcName} serverShipping=${serverShipping}`);

    const rpcParams = {
      p_user_id: userId,
      p_country_id: country?.id ?? null,
      p_payment_method_id: paymentMethodId,
      p_shipping_cost: serverShipping,
      p_shipping_address: {
        name: fullName,
        email: customerEmail,
        phone,
        governorate: customer.governorate ?? '',
        city: customer.city,
        street: customer.address,
        country: country?.name ?? null,
        notes: customer.notes ?? '',
      },
      p_notes: customer.notes ?? '',
      p_items: verifiedItems,
    };

    const { data: rpcData, error: rpcError } = await supabase.rpc(rpcName, rpcParams);

    if (rpcError) {
      // Surface user-friendly Arabic messages from RAISE EXCEPTION in the RPC (stock etc.);
      // database details stay in the log.
      console.error('[create-order] rpc failed:', rpcError.code, rpcError.message);
      return jsonError(friendlyRpcError(rpcError, 'تعذر إنشاء الطلب. حاول مرة أخرى بعد قليل.'));
    }

    if (!rpcData?.id) {
      return jsonError('لم ترجع قاعدة البيانات رقم الطلب.');
    }

    // ── Apply coupon (post-creation UPDATE) ──────────────────────────────────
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
          const validTo = coupon.valid_to ? new Date(coupon.valid_to) : null;

          const subtotal = verifiedItems
            .reduce((sum: number, i) => sum + i.price_per_item * i.quantity, 0);

          let isValid = true;
          if (validFrom && now < validFrom) isValid = false;
          if (validTo && now > validTo) isValid = false;
          if (coupon.max_uses != null && coupon.used_count >= coupon.max_uses) isValid = false;
          if (coupon.min_order != null && coupon.min_order > 0 && subtotal < coupon.min_order) isValid = false;
          if (coupon.country_id && coupon.country_id !== (country?.id ?? null)) isValid = false;
          if (coupon.user_id && coupon.user_id !== userId) isValid = false;
          if (coupon.product_id && !verifiedItems.some((i) => i.product_id === coupon.product_id)) isValid = false;
          if (channelError(coupon.channel, isTrustedApp ? 'app' : 'web')) isValid = false;

          if (isValid) {
            let discountAmount = 0;
            let newShipping = serverShipping;

            switch (coupon.type) {
              case 'نسبة':
                discountAmount = Math.round(subtotal * coupon.value / 100 * 100) / 100;
                break;
              case 'مبلغ ثابت':
                discountAmount = Math.min(coupon.value, subtotal);
                break;
              case 'شحن مجاني':
                newShipping = 0;
                break;
              case 'خصم منتج': {
                const match = verifiedItems.find((i) => i.product_id === coupon.product_id);
                if (match) {
                  discountAmount = Math.min(coupon.value, match.price_per_item * match.quantity);
                }
                break;
              }
            }

            // ── Atomic: claim coupon via DB-side `used_count + 1` ──
            // Prevents lost updates from concurrent orders.
            // Returns false if coupon is exhausted (used_count >= max_uses).
            const { data: couponClaimed, error: claimError } = await supabase.rpc('claim_coupon', {
              p_coupon_id: coupon.id,
            });
            if (claimError) throw claimError;

            if (couponClaimed) {
              const newTotal = subtotal - discountAmount + newShipping;

              const { error: updateCouponError } = await supabase
                .from('orders')
                .update({
                  coupon_id: coupon.id,
                  discount_amount: discountAmount,
                  shipping_cost: newShipping,
                  total_price: newTotal,
                })
                .eq('id', rpcData.id);

              if (updateCouponError) {
                console.warn('[create-order] Coupon order update failed:', updateCouponError.message);
                try {
                  await supabase.rpc('release_coupon', { p_coupon_code: trimmedCode });
                } catch (releaseErr) {
                  console.warn('[create-order] release_coupon after update failure failed:', releaseErr);
                }
              } else {
                console.log(`[create-order] Coupon ${trimmedCode} applied: discount=${discountAmount} shipping=${newShipping} total=${newTotal}`);
              }
            } else {
              console.log(`[create-order] Coupon ${trimmedCode} exhausted (max_uses=${coupon.max_uses}) — discount NOT applied`);
            }
          }
        }
      } catch (couponErr) {
        console.warn('[create-order] Coupon application failed (non-fatal):', couponErr);
      }
    }

    // ── «رسوم تحصيل» (نسبة على وسيلة الدفع نفسها) ─────────────────────────────
    // Only from a client that says it showed the fee before confirming (the website, and app versions that
    // know it): nobody is charged an amount their screen didn't show. The database works out the amount from
    // the order's own lines, discount and shipping, and adds it to total_price (trigger on orders).
    const feePercent = Number((paymentMethodRow.config as { fee_percent?: unknown } | null)?.fee_percent) || 0;
    if (feePercent > 0 && body.codFeeShown === true) {
      const { error: feeError } = await supabase.from('orders').update({ cod_fee_percent: feePercent }).eq('id', rpcData.id);
      if (feeError) console.error('[create-order] collection fee not applied:', feeError.message);
    }

    // ── Fetch the full order (with joins) to return to the client ─────────────
    const { data: orderRow, error: fetchError } = await supabase
      .from('orders')
      .select(`
        id, user_id, country_id, status, total_price, shipping_cost,
        discount_amount, cod_fee, payment_status, tracking_number,
        shipping_address, notes, created_at, updated_at,
        countries(name, currency_symbol),
        payment_methods(method_name, provider),
        shipping_companies(company_name, logo_url),
        order_items(
          id, product_id, variant_id, quantity,
          price_per_item, discount_per_item, is_digital,
          products(id, title, author, cover_url, type),
          product_variants(id, variant_name)
        )
      `)
      .eq('id', rpcData.id)
      .single();

    if (fetchError || !orderRow) {
      // Order was created successfully — return minimal info even if join fails
      // Try to send email even in this degraded path
      try {
        await supabase.functions.invoke('send-order-email', {
          body: { orderId: rpcData.id },
          headers: INTERNAL_FUNCTION_SECRET
            ? { 'x-internal-function-secret': INTERNAL_FUNCTION_SECRET }
            : undefined,
        });
      } catch (e) {
        console.warn('[create-order] email dispatch failed (degraded path):', e);
      }
      return jsonOk({ order: rpcData });
    }

    // Fire-and-forget order confirmation email — never block the order on email failures
    try {
      await supabase.functions.invoke('send-order-email', {
        body: { orderId: rpcData.id },
        headers: INTERNAL_FUNCTION_SECRET
          ? { 'x-internal-function-secret': INTERNAL_FUNCTION_SECRET }
          : undefined,
      });
    } catch (e) {
      console.warn('[create-order] email dispatch failed:', e);
    }

    return jsonOk({ order: orderRow });
  } catch (err) {
    console.error('create-storefront-order error:', err);
    return jsonError('خطأ داخلي في الخادم. يرجى المحاولة مرة أخرى.', 500);
  }
});
