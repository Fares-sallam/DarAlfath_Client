// edit-storefront-order: a signed-in customer changes the BOOKS of an order he already placed («تعديل الطلب»), together with the
// delivery details if he wants. The same cart can be added to, reduced, or have books removed; the order keeps everything else.
//
// Two steps with one body: `mode: 'quote'` prices the new cart from the database (nothing is saved) and tells what the order would
// cost; `mode: 'apply'` saves it, only when the total the customer was shown (`expectedTotal`) is still the total.
//   • WHO MAY EDIT is decided by the database (order_edit_context / apply_order_edit, migration 20270105): status «جديد» by himself,
//     «قيد المراجعة» / «تم التأكيد» only with the staff's approval (one edit per approval, 24 hours), never once shipping starts,
//     never an order paid online, never an order with an e-book in it.
//   • PRICES are never taken from the browser: each edition is priced from product_variants for the channel (web, or app with the
//     x-app-key), the live offers are applied (rpc apply_offers) and the shipping is worked out exactly as create-storefront-order does.
//   • STOCK: the copies the order already holds count as free for it (so keeping or lowering a quantity never fails for stock),
//     and the reservation is rewritten in one transaction with the order lines.
//   • COUPON: a coupon the order holds stays while the new cart still meets its conditions; otherwise the customer is told first and
//     must agree (`dropCoupon: true`), and the coupon is released.
// verify_jwt is off (like create-storefront-order): the function reads the Bearer token itself and refuses without a user.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { applyOffers, couponBlockNames, lineSnapshot, OffersError } from '../_shared/offers.ts';
import {
  channelPrice,
  couponLoss,
  editTotals,
  mergeRequested,
  pickShipping,
  round2,
  type HeldCoupon,
  type PricedLine,
} from '../_shared/orderEditPricing.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const APP_KEY_SECRET = Deno.env.get('APP_DOWNLOAD_SECRET') ?? '';
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 60;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function tooManyRequests(req: Request): boolean {
  const now = Date.now();
  const key = `edit-order:${getClientIp(req)}`;
  if (rateBuckets.size > 1000) {
    for (const [k, bucket] of rateBuckets) if (bucket.resetAt <= now) rateBuckets.delete(k);
  }
  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT_MAX;
}

/** An error the customer is told about: `code` is the short word the apps map to their own text, `error` is an Arabic sentence. */
function fail(code: string, error: string, status = 400, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ error, code, ...extra }), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
function ok(data: unknown) {
  return new Response(JSON.stringify(data), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// The words for the short codes the SQL functions raise (the apps carry the same texts, src/lib/orderChange.ts).
const CODE_TEXT: Record<string, [string, number]> = {
  NOT_SIGNED_IN: ['سجّل الدخول الأول.', 401],
  ORDER_NOT_FOUND: ['مش لاقيين الطلب ده في حسابك.', 404],
  ONLINE_LOCKED: ['الطلب مدفوع أونلاين، تواصل معنا لأي تعديل.', 409],
  SHIPPING_STARTED: ['الطلب خرج للشحن ومينفعش يتعدّل.', 409],
  ORDER_CLOSED: ['الطلب منتهي ومينفعش يتعدّل.', 409],
  NEEDS_APPROVAL: ['التعديل محتاج موافقتنا الأول. ابعت طلب تعديل.', 409],
  ITEMS_LOCKED: ['الكتب في الطلب ده مينفعش تتعدّل. تواصل معنا.', 409],
  DIGITAL_ITEM: ['الكتب الإلكترونية مش بتتضاف على طلب موجود.', 400],
  ITEM_NOT_FOUND: ['في كتاب مش موجود دلوقتي. شيله من الطلب وجرّب تاني.', 400],
  BAD_ITEMS: ['الطلب بعد التعديل مش مظبوط. راجع الكتب والكميات.', 400],
  BAD_FIELD: ['بيانات التوصيل فيها حقل مش مسموح.', 400],
  BAD_PATCH: ['بيانات التوصيل مش مظبوطة.', 400],
  BAD_NAME: ['الاسم لازم يكون من حرفين لـ٨٠ حرف.', 400],
  BAD_PHONE: ['رقم الموبايل مش صحيح.', 400],
  BAD_GOVERNORATE: ['اختار المحافظة.', 400],
  BAD_CITY: ['اختار المدينة.', 400],
  BAD_STREET: ['اكتب العنوان بالتفصيل (٣ أحرف على الأقل).', 400],
  BAD_NOTES: ['الملاحظات طويلة (الحد ٥٠٠ حرف).', 400],
  RESERVATION_MISMATCH: ['حصلت مشكلة في حجز النسخ لهذا الطلب. تواصل معنا.', 409],
};

/** A failed database call as the response: our short codes get their sentence, our own Arabic texts (stock) pass through. */
function sqlFail(err: { code?: string; message?: string } | null | undefined, fallback: string) {
  const msg = err?.message ?? '';
  const known = Object.keys(CODE_TEXT).find((c) => msg.includes(c));
  if (known) return fail(known, CODE_TEXT[known][0], CODE_TEXT[known][1]);
  if (err?.code === 'P0001' && /[؀-ۿ]/.test(msg)) return fail('REFUSED', msg, 409);
  console.error('[edit-order] rpc failed:', err?.code, msg);
  return fail('FAILED', fallback, 500);
}

// ── Durable rate limit (rate_limit_hits), failing OPEN like create-storefront-order ──
// deno-lint-ignore no-explicit-any
async function durableLimitExceeded(admin: any, checks: Array<[string, number, number]>): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc('rate_limit_hits', {
      p_checks: checks.map(([bucket, max, windowSeconds]) => ({ bucket, max, window: windowSeconds })),
    });
    if (error) return false;
    return typeof data === 'string' && data.length > 0;
  } catch {
    return false;
  }
}

// ── The free-shipping offer for this channel (the same lookup create-storefront-order does) ──
// deno-lint-ignore no-explicit-any
async function freeShippingThreshold(admin: any, channel: 'web' | 'app', legacyThreshold: number): Promise<number> {
  try {
    const { data, error } = await admin.rpc('current_free_shipping', { p_channel: channel });
    if (error) return legacyThreshold;
    const row = Array.isArray(data) ? data[0] : data;
    return Number(row?.min_subtotal) || 0;
  } catch {
    return legacyThreshold;
  }
}

const DELIVERY_KEYS = ['name', 'phone', 'governorate', 'city', 'street', 'notes'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail('METHOD', 'Method not allowed', 405);
  if (tooManyRequests(req)) return fail('RATE_LIMIT', 'تم إرسال طلبات كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.', 429);

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const channel: 'web' | 'app' = !!APP_KEY_SECRET && req.headers.get('x-app-key') === APP_KEY_SECRET ? 'app' : 'web';

    // ── who is asking: a signed-in customer, nobody else ──
    const authHeader = req.headers.get('Authorization');
    let userId: string | null = null;
    if (authHeader?.startsWith('Bearer ')) {
      const { data: userData } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
      userId = userData?.user?.id ?? null;
    }
    if (!userId) return fail('NOT_SIGNED_IN', CODE_TEXT.NOT_SIGNED_IN[0], 401);

    const body = await req.json().catch(() => null);
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
    const mode = body?.mode === 'apply' ? 'apply' : 'quote';
    const requested = mergeRequested(body?.items);
    if (!orderId || !requested) return fail('BAD_ITEMS', CODE_TEXT.BAD_ITEMS[0], 400);

    const limits: Array<[string, number, number]> = mode === 'apply'
      ? [[`edit-order:apply:${userId}:10m`, 10, 600], [`edit-order:apply:${userId}:1d`, 40, 86400]]
      : [[`edit-order:quote:${userId}:10m`, 60, 600]];
    if (await durableLimitExceeded(supabase, limits)) {
      return fail('RATE_LIMIT', 'تم إرسال طلبات كثيرة خلال وقت قصير. حاول مرة أخرى بعد دقائق.', 429);
    }

    // The delivery details that changed (the database checks every field and refuses an unknown one).
    const patch: Record<string, string> = {};
    if (body?.delivery !== undefined && body.delivery !== null) {
      if (typeof body.delivery !== 'object' || Array.isArray(body.delivery)) return fail('BAD_PATCH', CODE_TEXT.BAD_PATCH[0], 400);
      for (const [k, v] of Object.entries(body.delivery as Record<string, unknown>)) {
        if (!DELIVERY_KEYS.includes(k) || typeof v !== 'string') return fail('BAD_FIELD', CODE_TEXT.BAD_FIELD[0], 400);
        patch[k] = v;
      }
    }

    // ── the order as it stands, and whether this customer may edit it now ──
    const { data: ctx, error: ctxError } = await supabase.rpc('order_edit_context', { p_order_id: orderId, p_user_id: userId });
    if (ctxError || !ctx) return sqlFail(ctxError, 'تعذر قراءة الطلب. حاول مرة أخرى بعد قليل.');
    const order = ctx.order as {
      country_id: string | null; country_code: string | null; shipping_address: Record<string, unknown>;
      shipping_cost: number | string; total_price: number | string; coupon_id: string | null;
      inventory_reserved: boolean; inventory_finalized: boolean;
    };
    if (ctx.denial) return fail(String(ctx.denial), CODE_TEXT[String(ctx.denial)]?.[0] ?? 'الطلب ده مينفعش يتعدّل دلوقتي.', 409);
    const heldLines = (ctx.lines ?? []) as { variant_id: string; quantity: number; total: number | string; is_digital: boolean }[];
    if (ctx.has_orphan_line || heldLines.some((l) => l.is_digital) || !order.inventory_reserved || order.inventory_finalized) {
      return fail('ITEMS_LOCKED', CODE_TEXT.ITEMS_LOCKED[0], 409);
    }

    // ── price the new cart from the database ──
    const ids = requested.map((r) => r.variant_id);
    const { data: variantRows, error: vErr } = await supabase.from('product_variants').select('*').in('id', ids);
    if (vErr || !variantRows) {
      console.error('[edit-order] variant fetch error:', vErr);
      return fail('FAILED', 'فشل التحقق من أسعار الكتب.', 500);
    }
    const variantMap = new Map<string, Record<string, unknown>>(variantRows.map((v: Record<string, unknown>) => [String(v.id), v]));
    if (ids.some((id) => !variantMap.has(id))) return fail('ITEM_NOT_FOUND', CODE_TEXT.ITEM_NOT_FOUND[0], 400);

    const base: PricedLine[] = [];
    let weightKg = 0;
    for (const r of requested) {
      const v = variantMap.get(r.variant_id)!;
      if (v.variant_type === 'رقمي' || v.variant_type === 'digital') return fail('DIGITAL_ITEM', CODE_TEXT.DIGITAL_ITEM[0], 400);
      const price = channelPrice(v, channel);
      if (!Number.isFinite(price) || price <= 0) return fail('BAD_ITEMS', 'سعر كتاب غير صالح. تواصل معنا.', 400);
      base.push({ product_id: String(v.product_id), variant_id: r.variant_id, quantity: r.quantity, price_per_item: price, is_digital: false });
      weightKg += (Number(v.weight_kg) || 0.3) * r.quantity;
    }

    let priced;
    try {
      priced = await applyOffers(supabase, base, channel, order.country_id);
    } catch (offersErr) {
      if (offersErr instanceof OffersError) {
        console.error('[edit-order] offers failed:', offersErr.message);
        return fail('FAILED', 'تعذر حساب العروض الآن. حاول مرة أخرى بعد قليل.', 500);
      }
      throw offersErr;
    }

    // ── the coupon the order holds: kept while the new cart still meets its conditions ──
    let coupon: HeldCoupon | null = null;
    if (order.coupon_id) {
      const { data: couponRow } = await supabase
        .from('coupons')
        .select('id, code, type, value, min_order, product_id, channel, country_id, user_id')
        .eq('id', order.coupon_id)
        .maybeSingle();
      coupon = (couponRow as HeldCoupon | null) ?? null;
    }
    const loss = coupon
      ? couponLoss(coupon, priced.lines, priced.subtotal, {
          channel,
          countryId: order.country_id,
          userId,
          blockedBy: couponBlockNames(priced, { type: coupon.type, product_id: coupon.product_id }),
        })
      : null;

    // ── shipping: the same rule as placing the order now ──
    const { data: settings } = await supabase
      .from('store_settings')
      .select('default_shipping_cost, free_shipping_threshold, default_shipping_company_id')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const flatRate = Number(settings?.default_shipping_cost) || 45;
    const freeThreshold = await freeShippingThreshold(supabase, channel, Number(settings?.free_shipping_threshold) || 0);
    const governorate = String(patch.governorate ?? order.shipping_address?.governorate ?? '').trim();
    const companyId = settings?.default_shipping_company_id as string | null | undefined;
    let rate = flatRate;
    if (companyId && governorate) {
      const { data: rateRow } = await supabase
        .from('shipping_rates')
        .select('price')
        .eq('shipping_company_id', companyId)
        .eq('governorate', governorate)
        .eq('is_active', true)
        .lte('weight_from_kg', weightKg)
        .or(`weight_to_kg.is.null,weight_to_kg.gte.${weightKg}`)
        .order('weight_from_kg', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (rateRow?.price != null) rate = Number(rateRow.price);
    }
    const isEgypt = !order.country_code || order.country_code.toUpperCase() === 'EG';
    const shipping = pickShipping({ hasPhysical: priced.lines.length > 0, isEgypt, freeThreshold, subtotal: priced.subtotal, rate });

    // «رسوم تحصيل»: an order keeps the percentage it was placed with
    const { data: feeRow, error: feeError } = await supabase.from('orders').select('cod_fee_percent').eq('id', orderId).maybeSingle();
    if (feeError) {
      console.error('[edit-order] collection fee read failed:', feeError.message);
      return fail('FAILED', 'تعذر قراءة الطلب. حاول مرة أخرى بعد قليل.', 500);
    }
    const totals = editTotals({ lines: priced.lines, shipping, coupon, loss, codFeePercent: Number(feeRow?.cod_fee_percent) || 0 });
    const couponId = totals.coupon?.kept ? totals.coupon.id : null;
    const writeArgs = {
      p_order_id: orderId,
      p_user_id: userId,
      // each line also carries what it cost before the offers and which offers lowered it (kept on a line the edit adds, so the
      // order page can name the offer); the quote the customer sees below stays as it was
      p_lines: priced.lines.map((l) => ({
        product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity, price_per_item: l.price_per_item,
        ...lineSnapshot(l),
      })),
      p_patch: patch,
      p_shipping: totals.shipping,
      p_discount: totals.discount,
      p_coupon_id: couponId,
    };

    // what each edition cost on the order, to show «was → now» next to a price that moved
    const previous: Record<string, { quantity: number; unit: number }> = {};
    for (const l of heldLines) {
      const qty = Number(l.quantity) || 0;
      if (qty > 0) previous[l.variant_id] = { quantity: qty, unit: round2((Number(l.total) || 0) / qty) };
    }
    const quote = {
      lines: priced.lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity, price_per_item: l.price_per_item })),
      previous,
      offers: priced.applied,
      offer_savings: priced.savings,
      subtotal: totals.subtotal,
      discount: totals.discount,
      shipping: totals.shipping,
      cod_fee: totals.cod_fee,
      total: totals.total,
      previous_total: Number(order.total_price) || 0,
      coupon: totals.coupon,
    };

    // ── a quote: check that the database would accept it (stock, status) without saving anything ──
    if (mode === 'quote') {
      const { error: dryError } = await supabase.rpc('apply_order_edit', { ...writeArgs, p_dry: true });
      if (!dryError) return ok({ quote, problem: null });
      const answer = await sqlFail(dryError, 'تعذر التحقق من الطلب الآن. حاول مرة أخرى بعد قليل.').json();
      return ok({ quote, problem: { code: answer.code, message: answer.error } });
    }

    // ── a save ──
    if (totals.coupon && !totals.coupon.kept && body?.dropCoupon !== true) {
      return fail('COUPON_LOST', totals.coupon.reason ?? 'كود الخصم مش هيتطبق بعد التعديل.', 409, { quote });
    }
    const expected = Number(body?.expectedTotal);
    if (!Number.isFinite(expected) || Math.abs(expected - totals.total) > 0.009) {
      return fail('PRICE_CHANGED', 'الأسعار أو الشحن اتغيروا من وقت ما شفت الإجمالي. راجع الإجمالي الجديد وأكّد تاني.', 409, { quote });
    }

    const { data: result, error: applyError } = await supabase.rpc('apply_order_edit', { ...writeArgs, p_dry: false });
    if (applyError) return sqlFail(applyError, 'تعذر حفظ التعديل. حاول مرة أخرى بعد قليل.');

    // the coupon that did not stay on the order goes back to its owner's uses
    if (coupon && totals.coupon && !totals.coupon.kept) {
      try {
        await supabase.rpc('release_coupon', { p_coupon_code: coupon.code });
      } catch (releaseErr) {
        console.warn('[edit-order] release_coupon failed:', releaseErr);
      }
    }

    return ok({
      ok: true,
      changed: result?.changed === true,
      order: {
        id: orderId,
        total_price: Number(result?.total_price ?? totals.total),
        shipping_cost: Number(result?.shipping_cost ?? totals.shipping),
        discount_amount: Number(result?.discount_amount ?? totals.discount),
      },
    });
  } catch (err) {
    console.error('edit-storefront-order error:', err);
    return fail('FAILED', 'خطأ داخلي في الخادم. يرجى المحاولة مرة أخرى.', 500);
  }
});
