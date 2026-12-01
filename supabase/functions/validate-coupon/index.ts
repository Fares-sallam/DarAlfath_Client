import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { applyOffers, couponBlockedMessage, couponBlockNames, OffersError, type CartLine } from '../_shared/offers.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// The same app-only secret the order functions check. A request that carries it is the mobile app; every
// other caller (the website) is the web. A coupon can be for either, or both (coupons.channel).
const APP_KEY_SECRET = Deno.env.get('APP_DOWNLOAD_SECRET') ?? '';

/** Why a coupon of this channel can't be used by the caller's channel (null when it can). */
function channelError(couponChannel: string | null | undefined, caller: 'web' | 'app'): string | null {
  if (couponChannel === 'app' && caller !== 'app') return 'كود الخصم متاح داخل التطبيق فقط.';
  if (couponChannel === 'web' && caller !== 'web') return 'كود الخصم متاح على الموقع فقط.';
  return null;
}

const RL_WINDOW_MS = 5 * 60 * 1000;
const RL_MAX = 40;
const rlBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimited(req: Request): boolean {
  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  const b = rlBuckets.get(ip);
  if (rlBuckets.size > 2000) for (const [k, v] of rlBuckets) if (v.resetAt <= now) rlBuckets.delete(k);
  if (!b || b.resetAt <= now) { rlBuckets.set(ip, { count: 1, resetAt: now + RL_WINDOW_MS }); return false; }
  b.count += 1; return b.count > RL_MAX;
}

function jsonOk(data: unknown) {
  return new Response(JSON.stringify(data), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

type CouponRow = {
  id: string;
  code: string;
  type: string;
  value: number;
  min_order: number | null;
  max_uses: number | null;
  used_count: number;
  product_id: string | null;
  country_id: string | null;
  user_id: string | null;
  valid_from: string | null;
  valid_to: string | null;
  is_active: boolean;
  channel: string | null;
};

type ItemInput = { product_id: string; variant_id?: string; quantity: number; price?: number };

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
    return jsonOk({ valid: false, error: 'Method not allowed' });
  }
  if (rateLimited(req)) {
    return jsonOk({ valid: false, error: 'محاولات كثيرة. حاول بعد قليل.' });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Durable per-address limit (CGNAT: generous).
    const limitIp = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (limitIp !== 'unknown' && await durableLimitExceeded(supabase, [[`coupon:ip:${limitIp}:5m`, 60, 300]])) {
      return jsonOk({ valid: false, error: 'محاولات كثيرة. حاول بعد قليل.' });
    }

    // Resolve authenticated user (optional)
    let userId: string | null = null;
    const authHeader = req.headers.get('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '');
      const { data: userData } = await supabase.auth.getUser(token);
      userId = userData?.user?.id ?? null;
    }

    const body = await req.json();
    const {
      code,
      subtotal,
      shipping,
      countryId,
      items,
    } = body as {
      code: string;
      subtotal: number;
      shipping: number;
      countryId: string | null;
      items: ItemInput[];
    };

    if (!code?.trim()) {
      return jsonOk({ valid: false, error: 'أدخل كود الخصم.' });
    }

    const { data: coupon, error } = await supabase
      .from('coupons')
      .select('*')
      .eq('code', code.trim().toUpperCase())
      .eq('is_active', true)
      .maybeSingle();

    if (error || !coupon) {
      return jsonOk({ valid: false, error: 'كود الخصم غير صالح.' });
    }

    const c = coupon as CouponRow;
    const now = new Date();

    const caller: 'web' | 'app' = !!APP_KEY_SECRET && req.headers.get('x-app-key') === APP_KEY_SECRET ? 'app' : 'web';
    const wrongChannel = channelError(c.channel, caller);
    if (wrongChannel) return jsonOk({ valid: false, error: wrongChannel });

    // ── إعادة حساب المبالغ server-side من أسعار DB (لا نثق بالعميل) ──────────
    // نطابق منطق initiate-paymob-payment: سعر النسخة من product_variants
    // (sale_price ?? price)، والشحن من store_settings. سعر/subtotal العميل
    // يُستخدم فقط كـ fallback انتقالي لو العميل القديم لم يرسل variant_id.
    const itemList: ItemInput[] = Array.isArray(items) ? items : [];
    const variantIds = itemList.map((i) => i.variant_id).filter(Boolean) as string[];
    let serverSubtotal = 0;
    let hasPhysical = false;
    const lineByProduct = new Map<string, number>();
    if (variantIds.length) {
      const { data: variantRows } = await supabase
        .from('product_variants')
        .select('*')
        .in('id', variantIds);
      const vmap = new Map((variantRows ?? []).map((v) => [v.id, v]));
      const cartLines: CartLine[] = [];
      for (const it of itemList) {
        const v = vmap.get(it.variant_id as string);
        if (!v) continue;
        const realPrice = channelPrice(v as Record<string, unknown>, caller);
        if (!Number.isFinite(realPrice) || realPrice <= 0) continue;
        const isDigital = v.variant_type === 'رقمي' || v.variant_type === 'digital';
        if (!isDigital) hasPhysical = true;
        const qty = isDigital ? 1 : Math.min(99, Math.max(1, Math.floor(Number(it.quantity) || 1)));
        cartLines.push({ product_id: v.product_id, variant_id: v.id, quantity: qty, price_per_item: realPrice, is_digital: isDigital });
      }
      // The live offers («إدارة الكوبونات والخصم») come off first, exactly as the order functions do, so the coupon is
      // worked out on what the customer really pays.
      let priced: CartLine[] = cartLines;
      try {
        const result = await applyOffers(supabase, cartLines, caller, countryId ?? null);
        priced = result.lines;
        // (a coupon for one book is stopped only on a book under such an offer, any other coupon while one is in the cart)
        const stoppedBy = couponBlockNames(result, c);
        if (stoppedBy.length > 0) return jsonOk({ valid: false, error: couponBlockedMessage(stoppedBy) });
      } catch (offersErr) {
        if (!(offersErr instanceof OffersError)) throw offersErr;
        console.error('[validate-coupon] offers failed:', offersErr.message);
        return jsonOk({ valid: false, error: 'تعذر حساب العروض الآن. حاول مرة أخرى بعد قليل.' });
      }
      for (const l of priced) {
        serverSubtotal += l.price_per_item * l.quantity;
        lineByProduct.set(l.product_id, (lineByProduct.get(l.product_id) ?? 0) + l.price_per_item * l.quantity);
      }
    }
    const resolved = serverSubtotal > 0;
    const effSubtotal = resolved ? serverSubtotal : (Number(subtotal) || 0);

    // الشحن server-side (للعرض في كوبون الشحن المجاني)
    let effShipping = Number(shipping) || 0;
    if (resolved) {
      if (!hasPhysical) {
        effShipping = 0;
      } else {
        const { data: settings } = await supabase
          .from('store_settings')
          .select('default_shipping_cost, free_shipping_threshold')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const flatRate = Number(settings?.default_shipping_cost) || 45;
        const freeThreshold = await freeShippingThreshold(supabase, caller, Number(settings?.free_shipping_threshold) || 0);
        let isEgypt = true;
        if (countryId) {
          const { data: cty } = await supabase.from('countries').select('code').eq('id', countryId).maybeSingle();
          isEgypt = !cty?.code || cty.code === 'EG';
        }
        effShipping = (isEgypt && freeThreshold > 0 && effSubtotal >= freeThreshold) ? 0 : flatRate;
      }
    }

    const productIds = resolved
      ? [...lineByProduct.keys()]
      : itemList.map((i) => i.product_id);

    if (c.valid_from && now < new Date(c.valid_from)) {
      return jsonOk({ valid: false, error: 'كود الخصم لم يبدأ بعد.' });
    }
    if (c.valid_to && now > new Date(c.valid_to)) {
      return jsonOk({ valid: false, error: 'كود الخصم منتهي الصلاحية.' });
    }
    if (c.max_uses != null && c.used_count >= c.max_uses) {
      return jsonOk({ valid: false, error: 'كود الخصم وصل للحد الأقصى من الاستخدام.' });
    }
    if (c.min_order != null && c.min_order > 0 && effSubtotal < c.min_order) {
      return jsonOk({ valid: false, error: `الحد الأدنى للطلب ${c.min_order} للاستفادة من هذا الكود.` });
    }
    if (c.country_id && c.country_id !== countryId) {
      return jsonOk({ valid: false, error: 'كود الخصم غير متاح لبلدك.' });
    }
    if (c.user_id && c.user_id !== userId) {
      return jsonOk({ valid: false, error: 'كود الخصم مخصص لمستخدم آخر.' });
    }
    if (c.product_id && !productIds.includes(c.product_id)) {
      return jsonOk({ valid: false, error: 'كود الخصم خاص بمنتج غير موجود في سلتك.' });
    }

    let calculatedAmount = 0;
    let freeShipping = false;
    let description = '';

    switch (c.type) {
      case 'نسبة':
        calculatedAmount = Math.round(effSubtotal * c.value / 100 * 100) / 100;
        description = `خصم ${c.value}%`;
        break;
      case 'مبلغ ثابت':
        calculatedAmount = Math.min(c.value, effSubtotal);
        description = `خصم ${c.value}`;
        break;
      case 'شحن مجاني':
        freeShipping = true;
        calculatedAmount = effShipping;
        description = 'شحن مجاني';
        break;
      case 'خصم منتج': {
        let lineTotal = 0;
        if (resolved) {
          lineTotal = lineByProduct.get(c.product_id ?? '') ?? 0;
        } else {
          const match = itemList.find((i) => i.product_id === c.product_id);
          if (match) lineTotal = (Number(match.price) || 0) * match.quantity;
        }
        calculatedAmount = Math.min(c.value, lineTotal);
        description = 'خصم على المنتج';
        break;
      }
    }

    return jsonOk({
      valid: true,
      couponId: c.id,
      discount: {
        type: c.type,
        value: c.value,
        calculatedAmount,
        freeShipping,
        description,
      },
    });
  } catch (err) {
    console.error('[validate-coupon] Error:', err);
    return jsonOk({ valid: false, error: 'حدث خطأ أثناء التحقق من الكود.' });
  }
});
