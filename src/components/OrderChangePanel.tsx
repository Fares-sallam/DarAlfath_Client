import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, Lock, Pencil, Undo2, X } from 'lucide-react';
import { EGYPT_GOVERNORATES, EGYPT_REGIONS } from '@/data/egyptRegions';
import { formatMoney, useStoreSettings } from '@/hooks/useStorefront';
import { ORDER_CAPS_KEY } from '@/hooks/useOrderCaps';
import {
  CANCEL_CONTACT_LABEL,
  DELIVERY_LABELS,
  cancelMessage,
  changeErrorText,
  deliveryFromAddress,
  deliveryPatch,
  requestNotice,
  validateDelivery,
  whatsappLink,
  type DeliveryField,
  type OrderCaps,
} from '@/lib/orderChange';
import { editOrderDelivery, quoteShipping, requestOrderChange, withdrawOrderChange, type ShippingQuote } from '@/lib/orderChangeApi';
import { showToast } from '@/lib/toast';
import type { StorefrontOrder } from '@/lib/storefrontOrders';
import SupportIcon from '@/components/SupportIcon';

/** A modal form: Escape and the backdrop close it, the page behind does not scroll, focus goes to its first field and back. */
function Dialog({ title, testId, onClose, children }: { title: string; testId: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      opener?.focus?.();
    };
  }, []);
  // drawn on the page itself, not inside the order's card: a card that moves or blurs would carry a fixed layer with it
  return createPortal(
    <div className="oc-overlay" role="dialog" aria-modal="true" aria-label={title} data-testid={testId} onClick={() => closeRef.current()}>
      <div className="oc-dialog" ref={box} onClick={(e) => e.stopPropagation()}>
        <header className="oc-dialog__head">
          <h3>{title}</h3>
          <button type="button" className="oc-close" aria-label="إغلاق" onClick={() => closeRef.current()}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function EditDialog({ order, currency, onClose, onSaved }: { order: StorefrontOrder; currency: string; onClose: () => void; onSaved: (result: { shipping_cost?: number; total_price?: number }) => void }) {
  const start = useMemo(() => deliveryFromAddress(order.shipping_address as Record<string, unknown> | null, order.notes), [order]);
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<Partial<Record<DeliveryField, string>>>({});
  const [quote, setQuote] = useState<ShippingQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const cities = useMemo(() => {
    const list = EGYPT_REGIONS[form.governorate] ?? [];
    // a city the order already has but the list does not know stays pickable
    return form.city && !list.includes(form.city) ? [form.city, ...list] : list;
  }, [form.governorate, form.city]);

  // the governorate decides the shipping: show what the new one would cost before anything is saved
  useEffect(() => {
    if (!form.governorate || form.governorate === start.governorate) {
      setQuote(null);
      return undefined;
    }
    let alive = true;
    quoteShipping(order.id, form.governorate)
      .then((q) => { if (alive) setQuote(q); })
      .catch(() => { if (alive) setQuote(null); });
    return () => { alive = false; };
  }, [form.governorate, start.governorate, order.id]);

  const set = (key: DeliveryField, value: string) =>
    setForm((f) => ({ ...f, [key]: value, ...(key === 'governorate' ? { city: '' } : {}) }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateDelivery(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const patch = deliveryPatch(start, form);
    if (Object.keys(patch).length === 0) {
      showToast('مفيش تغيير يتحفظ');
      onClose();
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      const result = await editOrderDelivery(order.id, patch);
      onSaved(result);
    } catch (err) {
      setProblem(changeErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  const field = (key: DeliveryField, input: ReactNode) => (
    <label className={`checkout-field${errors[key] ? ' checkout-field--error' : ''}`}>
      <span>{DELIVERY_LABELS[key]}{key === 'notes' ? ' (اختياري)' : ' *'}</span>
      {input}
      {errors[key] && <small className="oc-field-error" role="alert">{errors[key]}</small>}
    </label>
  );

  return (
    <Dialog title={`تعديل الطلب ${order.id}`} testId="order-edit-dialog" onClose={onClose}>
      <form className="oc-form" onSubmit={submit} noValidate>
        <div className="oc-grid">
          {field('name', <input data-testid="oc-name" value={form.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" />)}
          {field('phone', <input data-testid="oc-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" inputMode="tel" dir="ltr" />)}
          {field('governorate',
            <select data-testid="oc-governorate" value={form.governorate} onChange={(e) => set('governorate', e.target.value)}>
              <option value="">اختر المحافظة</option>
              {EGYPT_GOVERNORATES.map((g) => <option key={g} value={g}>{g}</option>)}
              {form.governorate && !EGYPT_GOVERNORATES.includes(form.governorate) && <option value={form.governorate}>{form.governorate}</option>}
            </select>)}
          {field('city',
            <select data-testid="oc-city" value={form.city} onChange={(e) => set('city', e.target.value)} disabled={!form.governorate}>
              <option value="">{form.governorate ? 'اختر المدينة' : 'اختر المحافظة أولًا'}</option>
              {cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>)}
        </div>
        {field('street', <input data-testid="oc-street" value={form.street} onChange={(e) => set('street', e.target.value)} placeholder="الشارع، رقم المبنى، الدور، علامة مميزة" autoComplete="street-address" />)}
        {field('notes', <textarea data-testid="oc-notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="أي تفاصيل تساعد المندوب" />)}

        {quote && (
          <p className="oc-quote" data-testid="oc-quote">
            الشحن إلى {form.governorate}: <b>{formatMoney(quote.shipping_cost, currency)}</b> — الإجمالي بعد التعديل: <b>{formatMoney(quote.total_price, currency)}</b>
          </p>
        )}
        {problem && <p className="oc-error" role="alert" data-testid="oc-problem">{problem}</p>}

        <div className="oc-dialog__actions">
          <button type="submit" className="primary-button" disabled={busy} data-testid="oc-save">
            {busy ? <Loader2 size={16} className="oc-spin" /> : null} حفظ التعديل
          </button>
          <button type="button" className="ghost-button" onClick={onClose} disabled={busy}>إلغاء</button>
        </div>
      </form>
    </Dialog>
  );
}

function RequestDialog({ order, onClose, onSent }: { order: StorefrontOrder; onClose: () => void; onSent: () => void }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = message.trim();
    if (text.length < 3) {
      setProblem(changeErrorText('BAD_MESSAGE'));
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await requestOrderChange(order.id, text);
      onSent();
    } catch (err) {
      setProblem(changeErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={`طلب تعديل الطلب ${order.id}`} testId="order-request-dialog" onClose={onClose}>
      <form className="oc-form" onSubmit={submit} noValidate>
        <p className="oc-hint">الطلب اتأكد، فالتعديل محتاج موافقتنا. اكتب إيه اللي عايز تغيّره، ولما نوافق هتقدر تعدّله بنفسك على نفس الطلب.</p>
        <label className="checkout-field">
          <span>إيه اللي عايز تغيّره؟ *</span>
          <textarea
            data-testid="oc-message"
            value={message}
            maxLength={500}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="مثلًا: تغيير العنوان أو رقم الموبايل أو الاسم..."
          />
          <small className="oc-counter">{message.length}/500</small>
        </label>
        {problem && <p className="oc-error" role="alert" data-testid="oc-problem">{problem}</p>}
        <div className="oc-dialog__actions">
          <button type="submit" className="primary-button" disabled={busy} data-testid="oc-send">
            {busy ? <Loader2 size={16} className="oc-spin" /> : null} إرسال الطلب
          </button>
          <button type="button" className="ghost-button" onClick={onClose} disabled={busy}>إلغاء</button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Under an order: what the customer may do with it. «تعديل الطلب» when it is his to edit (جديد, or the staff approved), «طلب تعديل» when
 * it needs their approval first, a locked button once shipping starts, and «للإلغاء تواصل معنا» (WhatsApp) until then. An order
 * paid online says to contact us. The server decides every button (`caps`); this only draws them.
 */
export default function OrderChangePanel({ order, caps, currency }: { order: StorefrontOrder; caps: OrderCaps | undefined; currency: string }) {
  const { data: settings } = useStoreSettings();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<'edit' | 'request' | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  if (!caps || caps.stage === 'closed') return null;

  const notice = requestNotice(caps.request);
  const waLink = whatsappLink(settings?.whatsapp_url, settings?.store_phone, cancelMessage(order.id));
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: [ORDER_CAPS_KEY] });
    void queryClient.invalidateQueries({ queryKey: ['customer-orders'] });
  };
  const pending = caps.request?.status === 'pending';

  const withdraw = async () => {
    if (!caps.request) return;
    setWithdrawing(true);
    try {
      await withdrawOrderChange(caps.request.id);
      showToast('تم سحب طلب التعديل');
      refresh();
    } catch (err) {
      showToast(changeErrorText(err));
    } finally {
      setWithdrawing(false);
    }
  };

  const locked = caps.stage === 'locked';
  const showEdit = caps.can_edit_now;
  const showRequest = !showEdit && caps.can_request;

  return (
    <div className="oc" data-testid="order-change">
      {notice && (
        <div className={`oc-notice oc-notice--${notice.tone}`} data-testid="order-change-notice" data-status={caps.request?.status}>
          <b>{notice.title}</b>
          <span>{notice.detail}</span>
        </div>
      )}

      <div className="oc-actions">
        {showEdit && (
          <button type="button" className="ghost-button oc-btn" onClick={() => setDialog('edit')} data-testid="order-edit-btn">
            <Pencil size={15} /> تعديل الطلب
          </button>
        )}
        {showRequest && (
          <button type="button" className="ghost-button oc-btn" onClick={() => setDialog('request')} data-testid="order-request-btn">
            <Pencil size={15} /> طلب تعديل
          </button>
        )}
        {pending && (
          <button type="button" className="ghost-button oc-btn" onClick={() => void withdraw()} disabled={withdrawing} data-testid="order-withdraw-btn">
            <Undo2 size={15} /> سحب طلب التعديل
          </button>
        )}
        {locked && (
          <button type="button" className="ghost-button oc-btn" disabled title="الطلب خرج للشحن" data-testid="order-edit-locked">
            <Lock size={15} /> تعديل الطلب
          </button>
        )}
        {caps.cancel_by_contact && (
          waLink ? (
            <a className="ghost-button oc-btn oc-btn--cancel" href={waLink} target="_blank" rel="noopener noreferrer" data-testid="order-cancel-contact">
              <SupportIcon size={22} /> <span>{CANCEL_CONTACT_LABEL}</span>
            </a>
          ) : (
            <Link className="ghost-button oc-btn oc-btn--cancel" to="/contact" data-testid="order-cancel-contact">
              <SupportIcon size={22} /> <span>{CANCEL_CONTACT_LABEL}</span>
            </Link>
          )
        )}
      </div>

      {locked && <p className="oc-note" data-testid="order-locked-note">الطلب خرج للشحن، فالتعديل مقفول.</p>}
      {caps.online_locked && !locked && <p className="oc-note" data-testid="order-online-note">الطلب مدفوع أونلاين: للتعديل أو الإلغاء تواصل معنا.</p>}
      {!caps.online_locked && caps.stage === 'approval' && !showEdit && !showRequest && !pending && !notice && (
        <p className="oc-note">وصلت للحد الأقصى من طلبات التعديل لهذا الطلب. تواصل معنا.</p>
      )}

      {dialog === 'edit' && (
        <EditDialog
          order={order}
          currency={currency}
          onClose={() => setDialog(null)}
          onSaved={(result) => {
            setDialog(null);
            showToast(
              result.total_price !== undefined && result.total_price !== order.total_price
                ? `تم تعديل الطلب. الإجمالي الجديد ${formatMoney(result.total_price, currency)}`
                : 'تم تعديل الطلب',
            );
            refresh();
          }}
        />
      )}
      {dialog === 'request' && (
        <RequestDialog
          order={order}
          onClose={() => setDialog(null)}
          onSent={() => {
            setDialog(null);
            showToast('اتبعت طلب التعديل، هنرد عليك قريبًا');
            refresh();
          }}
        />
      )}
    </div>
  );
}
