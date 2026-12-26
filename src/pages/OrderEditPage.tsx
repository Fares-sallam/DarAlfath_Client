import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ClipboardList, Loader2, Lock, Plus, Trash2 } from 'lucide-react';
import DeliveryFields from '@/components/DeliveryFields';
import QuantitySelector from '@/components/QuantitySelector';
import { OrnamentDivider } from '@/components/Ornament';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import { useCustomerOrders } from '@/hooks/useCustomerOrders';
import { ORDER_CAPS_KEY, useOrderCaps } from '@/hooks/useOrderCaps';
import { usePrivateSeo } from '@/hooks/useSeo';
import { formatMoney } from '@/hooks/useStorefront';
import { CHANGE_ERROR_TEXT, deliveryFromAddress, deliveryPatch, validateDelivery, type DeliveryField, type DeliveryForm } from '@/lib/orderChange';
import {
  booksChanged,
  buildDraft,
  mergeOrderLines,
  priceMove,
  quoteKey,
  readLiveVariant,
  requestLines,
  type LiveVariant,
  type OrderLine,
} from '@/lib/orderEdit';
import { applyOrderEdit, OrderEditError, quoteOrderEdit, type QuoteAnswer } from '@/lib/orderEditApi';
import { supabase } from '@/lib/supabase';
import { showToast } from '@/lib/toast';
import type { StorefrontOrder } from '@/lib/storefrontOrders';

/** Why an order cannot be edited right now, in the words the rest of the account uses. */
function whyNot(stage: string, onlineLocked: boolean): string {
  if (onlineLocked) return CHANGE_ERROR_TEXT.ONLINE_LOCKED;
  if (stage === 'approval') return CHANGE_ERROR_TEXT.NEEDS_APPROVAL;
  if (stage === 'locked') return CHANGE_ERROR_TEXT.SHIPPING_STARTED;
  return CHANGE_ERROR_TEXT.ORDER_CLOSED;
}

/**
 * The order opened again like a cart: its books (and what is in them) as editable lines, more books from the store, the delivery
 * details, and the new total from the server before anything is saved. The customer's real cart is not touched.
 */
function Workspace({ order, lines, currency }: { order: StorefrontOrder; lines: OrderLine[]; currency: string }) {
  const cart = useCart();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const start = useMemo(() => deliveryFromAddress(order.shipping_address as Record<string, unknown> | null, order.notes), [order]);
  const [form, setForm] = useState<DeliveryForm>(() => ({ ...start, ...(cart.editing?.delivery ?? {}) }));
  const [errors, setErrors] = useState<Partial<Record<DeliveryField, string>>>({});
  const items = cart.items;

  const patch = useMemo(() => deliveryPatch(start, form), [start, form]);
  const formErrors = useMemo(() => validateDelivery(form), [form]);
  const formOk = Object.keys(formErrors).length === 0;
  const patchKey = JSON.stringify(patch);

  // the form is kept with the draft, so going to the store for another book and coming back finds it as it was
  useEffect(() => {
    const timer = setTimeout(() => cart.setEditDelivery(Object.keys(patch).length ? patch : null), 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patchKey]);

  // the server prices the new cart (prices, offers, shipping, coupon, stock) whenever the books or the governorate change
  // the answer is kept with the key it was asked for: it may only be confirmed while it is the answer for the books on screen
  const [answered, setAnswered] = useState<{ key: string; data: QuoteAnswer } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteProblem, setQuoteProblem] = useState('');
  const key = quoteKey(items, formOk ? patch : {});
  useEffect(() => {
    if (items.length === 0) {
      setAnswered(null);
      setQuoteProblem('');
      setQuoting(false);
      return undefined;
    }
    let alive = true;
    setQuoting(true);
    const timer = setTimeout(() => {
      quoteOrderEdit({ orderId: order.id, items: requestLines(items), delivery: formOk ? patch : {} })
        .then((a) => { if (alive) { setAnswered({ key, data: a }); setQuoteProblem(''); } })
        .catch((e) => {
          if (!alive) return;
          setAnswered(null);
          setQuoteProblem(e instanceof OrderEditError ? e.message : 'تعذر حساب الإجمالي الآن. حاول مرة أخرى بعد قليل.');
        })
        .finally(() => { if (alive) setQuoting(false); });
    }, 450);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, order.id]);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [agreeDrop, setAgreeDrop] = useState(false);
  const quote = answered?.data.quote ?? null;
  const problem = answered?.data.problem?.message || quoteProblem;
  const changed = booksChanged(lines, items) || Object.keys(patch).length > 0;
  const couponLost = Boolean(quote?.coupon && !quote.coupon.kept);
  // what is on screen is the price of THESE books (not of the ones before the last click, which the server has not answered yet)
  const fresh = answered?.key === key && !quoting;
  const canConfirm = !busy && fresh && Boolean(quote) && !problem && items.length > 0 && changed && (!couponLost || agreeDrop);

  const leave = () => {
    cart.finishOrderEdit();
    navigate('/account/orders');
  };

  const confirm = async () => {
    if (!formOk) {
      setErrors(formErrors);
      document.querySelector<HTMLElement>('.oe-delivery')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!quote) return;
    setErrors({});
    setBusy(true);
    setMessage('');
    try {
      const result = await applyOrderEdit({
        orderId: order.id,
        items: requestLines(items),
        delivery: patch,
        expectedTotal: quote.total,
        dropCoupon: couponLost && agreeDrop,
      });
      showToast(result.changed ? `تم تعديل الطلب. الإجمالي الجديد ${formatMoney(result.total_price, currency)}` : 'تم تعديل الطلب');
      cart.finishOrderEdit();
      void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
      void queryClient.invalidateQueries({ queryKey: [ORDER_CAPS_KEY] });
      navigate('/account/orders');
    } catch (e) {
      if (e instanceof OrderEditError) {
        setMessage(e.message);
        if (e.quote) setAnswered({ key, data: { quote: e.quote, problem: null } });
      } else {
        setMessage('تعذر حفظ التعديل. حاول مرة أخرى بعد قليل.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="oe" data-testid="order-edit-page">
      <div className="oe-books">
        <div className="oe-books__head">
          <h2>كتب الطلب</h2>
          <Link to="/books" className="ghost-button oc-btn" data-testid="oe-add-books">
            <Plus size={15} /> أضف كتبًا من المتجر
          </Link>
        </div>

        {items.length === 0 ? (
          <div className="oe-empty" data-testid="oe-empty">
            <p>مفيش كتب في الطلب دلوقتي. أضف كتبًا من المتجر، أو ارجع واترك الطلب زي ما هو.</p>
            <p className="oc-note">لو عايز تلغي الطلب كله، استخدم «للإلغاء تواصل معنا» تحت الطلب.</p>
          </div>
        ) : (
          <div className="cart-rows">
            {items.map((item, i) => {
              const move = quote ? priceMove(quote, item.variant_id) : null;
              return (
                <article key={item.key} className="cart-row" style={{ '--i': i } as React.CSSProperties} data-testid="oe-line">
                  <div className="cart-row__cover">
                    <img src={item.image || '/branding/dar-alfath-logo-2026.jpg'} alt={item.title} loading="lazy" />
                  </div>
                  <div className="cart-row__content">
                    <h3>{item.title}</h3>
                    <p>{item.variant_name}</p>
                    {move ? (
                      <span className="oe-moved" data-testid="oe-price-moved">
                        السعر اتغير: <del>{formatMoney(move.was, item.currency_symbol)}</del> {formatMoney(move.now, item.currency_symbol)} للنسخة
                      </span>
                    ) : null}
                  </div>
                  <div className="cart-row__controls">
                    <QuantitySelector value={item.quantity} onChange={(value) => cart.updateQuantity(item.key, value)} max={item.available_stock} />
                    <strong className="cart-row__price">{formatMoney(item.price * item.quantity, item.currency_symbol)}</strong>
                    <button type="button" onClick={() => cart.removeFromCart(item.key)} className="cart-row__remove" aria-label="شيل الكتاب من الطلب" data-testid="oe-remove">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <section className="oe-delivery" aria-label="بيانات التوصيل">
        <h2>بيانات التوصيل</h2>
        <p className="oc-hint">زي ما كانت في الطلب. غيّر اللي عايزه بس.</p>
        <div className="oc-form">
          <DeliveryFields form={form} errors={errors} onChange={setForm} />
        </div>
      </section>

      <aside className="cart-summary oe-summary" data-testid="oe-summary" aria-live="polite">
        <p className="cart-summary__eyebrow">الطلب بعد التعديل</p>
        {quoting || (items.length > 0 && !fresh && !problem) ? (
          <p className="oc-note" data-testid="oe-quoting"><Loader2 size={14} className="oc-spin" /> بنحسب الإجمالي...</p>
        ) : null}
        {quote ? (
          <>
            <div className="cart-summary__row"><span>الكتب</span><b>{formatMoney(quote.subtotal, currency)}</b></div>
            {quote.offer_savings > 0 ? (
              <div className="cart-summary__row cart-summary__row--offer" data-testid="oe-offers">
                <span>{quote.offers.length ? quote.offers.map((o) => o.name).join('، ') : 'عرض'}</span>
                <b>وفّرت {formatMoney(quote.offer_savings, currency)}</b>
              </div>
            ) : null}
            {quote.coupon && quote.coupon.kept && quote.discount > 0 ? (
              <div className="cart-summary__row" data-testid="oe-coupon"><span>كود الخصم {quote.coupon.code}</span><b>- {formatMoney(quote.discount, currency)}</b></div>
            ) : null}
            <div className="cart-summary__row"><span>الشحن</span><b>{quote.shipping === 0 ? 'مجاني' : formatMoney(quote.shipping, currency)}</b></div>
            {Number(quote.cod_fee) > 0 ? (
              <div className="cart-summary__row" data-testid="oe-cod-fee"><span>رسوم تحصيل</span><b>{formatMoney(Number(quote.cod_fee), currency)}</b></div>
            ) : null}
            <div className="cart-summary__row cart-summary__row--total" data-testid="oe-total">
              <span>الإجمالي بعد التعديل</span>
              <b>{formatMoney(quote.total, currency)}</b>
            </div>
            <div className="cart-summary__row oe-was">
              <span>الإجمالي دلوقتي</span>
              <b data-testid="oe-previous-total">{formatMoney(quote.previous_total, currency)}</b>
            </div>
          </>
        ) : null}

        {couponLost && quote?.coupon ? (
          <div className="oc-notice oc-notice--wait" data-testid="oe-coupon-lost">
            <b>كود الخصم {quote.coupon.code} مش هيفضل على الطلب</b>
            <span>{quote.coupon.reason}</span>
            <label className="oe-agree">
              <input type="checkbox" checked={agreeDrop} onChange={(e) => setAgreeDrop(e.target.checked)} data-testid="oe-agree-drop" />
              موافق نكمّل من غير الكود
            </label>
          </div>
        ) : null}

        {problem ? <p className="oc-error" role="alert" data-testid="oe-problem">{problem}</p> : null}
        {message ? <p className="oc-error" role="alert" data-testid="oe-error">{message}</p> : null}
        {!problem && !changed && items.length > 0 ? <p className="oc-note" data-testid="oe-nochange">لسه معدّلتش حاجة في الطلب.</p> : null}

        <div className="oc-dialog__actions oe-actions">
          <button type="button" className="primary-button" disabled={!canConfirm} onClick={() => void confirm()} data-testid="oe-confirm">
            {busy ? <Loader2 size={16} className="oc-spin" /> : null} تأكيد التعديل
          </button>
          <button type="button" className="ghost-button" onClick={leave} disabled={busy} data-testid="oe-cancel">
            إلغاء التعديل
          </button>
        </div>
      </aside>
    </div>
  );
}

export default function OrderEditPage() {
  const { orderId = '' } = useParams();
  usePrivateSeo('تعديل الطلب', `/account/orders/${orderId}/edit`);
  const { user } = useAuth();
  const cart = useCart();
  const { data: orders = [], isLoading: ordersLoading } = useCustomerOrders();
  const order = orders.find((o) => o.id === orderId);
  const { data: caps, isLoading: capsLoading } = useOrderCaps(orderId ? [orderId] : []);
  const cap = caps?.[orderId];
  const lines = useMemo(() => (order ? mergeOrderLines(order.order_items) : null), [order]);
  const currency = order?.countries?.currency_symbol || 'ج.م';

  const mine = cart.editing?.orderId === orderId;
  const other = cart.editing && !mine ? cart.editing.orderId : null;
  const [starting, setStarting] = useState(false);
  const startedRef = useRef(false);
  // another order's page reuses this component: it starts its own draft
  useEffect(() => {
    startedRef.current = false;
  }, [orderId]);

  // opening the order as a draft: what is in it, at today's prices and with today's stock (the order's own copies count as free)
  useEffect(() => {
    if (!order || !lines || !cap?.can_edit_now || mine || other || startedRef.current) return;
    startedRef.current = true;
    setStarting(true);
    void (async () => {
      const live = new Map<string, LiveVariant>();
      try {
        const { data } = await supabase
          .from('product_variants_public')
          .select('variant_id, price, old_price, available_stock, weight_kg, currency_symbol, country_code, country_id')
          .in('variant_id', lines.map((l) => l.variant_id));
        for (const row of (data ?? []) as Record<string, unknown>[]) {
          const read = readLiveVariant(row);
          // the order's own country wins when the edition is sold in several
          if (read && (!live.has(read.variant_id) || row.country_id === order.country_id)) live.set(read.variant_id, read);
        }
      } catch { /* the draft then keeps what the order paid; the server prices it anyway */ }
      const { items, own } = buildDraft(lines, live, currency);
      cart.startOrderEdit(orderId, items, own, null);
      setStarting(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, lines, cap?.can_edit_now, mine, other]);

  let body: React.ReactNode;
  if (!user) {
    body = (
      <div className="empty-state">
        <ClipboardList size={28} />
        <h3>سجّل الدخول لتعديل طلبك</h3>
        <Link to="/account" className="primary-button">تسجيل الدخول</Link>
      </div>
    );
  } else if (ordersLoading || capsLoading) {
    body = <section className="page-card page-card--loading" />;
  } else if (!order) {
    body = (
      <div className="empty-state" data-testid="oe-missing">
        <ClipboardList size={28} />
        <h3>{CHANGE_ERROR_TEXT.ORDER_NOT_FOUND}</h3>
        <Link to="/account/orders" className="primary-button">طلباتي</Link>
      </div>
    );
  } else if (!cap?.can_edit_now) {
    body = (
      <div className="empty-state" data-testid="oe-closed">
        <Lock size={28} />
        <h3>{whyNot(cap?.stage ?? 'closed', Boolean(cap?.online_locked))}</h3>
        <div className="oc-actions">
          <Link to="/account/orders" className="primary-button">طلباتي</Link>
          {mine ? <button type="button" className="ghost-button" onClick={cart.finishOrderEdit}>إغلاق التعديل المفتوح</button> : null}
        </div>
      </div>
    );
  } else if (!lines) {
    body = (
      <div className="empty-state" data-testid="oe-books-locked">
        <Lock size={28} />
        <h3>كتب الطلب ده مينفعش تتعدّل من الموقع</h3>
        <p>الطلب فيه كتاب إلكتروني أو بند قديم. تقدر تعدّل بيانات التوصيل بس من صفحة طلباتك، أو تتواصل معنا.</p>
        <Link to="/account/orders" className="primary-button">طلباتي</Link>
      </div>
    );
  } else if (other) {
    body = (
      <div className="empty-state" data-testid="oe-other-open">
        <ClipboardList size={28} />
        <h3>عندك تعديل مفتوح لطلب تاني ({other})</h3>
        <p>اقفل التعديل ده الأول عشان تبدأ تعديل الطلب {orderId}.</p>
        <div className="oc-actions">
          <Link to={`/account/orders/${encodeURIComponent(other)}/edit`} className="primary-button">كمّل تعديل {other}</Link>
          <button type="button" className="ghost-button" onClick={cart.finishOrderEdit} data-testid="oe-switch">اترك {other} وابدأ هذا</button>
        </div>
      </div>
    );
  } else if (!mine || starting) {
    body = <p className="oc-note" data-testid="oe-starting"><Loader2 size={14} className="oc-spin" /> بنفتح الطلب للتعديل...</p>;
  } else if (lines) {
    body = <Workspace order={order} lines={lines} currency={currency} />;
  }

  return (
    <div className="page-sections">
      <section className="page-card">
        <div className="page-card__head">
          <div>
            <span className="page-kicker">تعديل الطلب</span>
            <h1>الطلب {orderId}</h1>
            <p>الطلب اتفتح تاني زي السلة: ضيف كتب، شيل كتب، أو غيّر الكميات، وبعدين أكّد. بياناتك وعنوانك زي ما هي إلا لو غيّرتها.</p>
          </div>
          <Link to="/account/orders" className="ghost-button oc-btn">
            <ArrowRight size={15} /> طلباتي
          </Link>
        </div>
        <OrnamentDivider />
        {body}
      </section>
    </div>
  );
}
