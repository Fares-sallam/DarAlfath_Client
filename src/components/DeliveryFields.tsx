import { useMemo, type ReactNode } from 'react';
import { EGYPT_GOVERNORATES, EGYPT_REGIONS } from '@/data/egyptRegions';
import { DELIVERY_LABELS, type DeliveryField, type DeliveryForm } from '@/lib/orderChange';

/**
 * The delivery fields of an order being edited (name, phone, governorate, city, street, notes), shared by the quick edit window under
 * an order and the page that edits its books. Changing the governorate clears the city, as at checkout.
 */
export default function DeliveryFields({
  form,
  errors,
  onChange,
}: {
  form: DeliveryForm;
  errors: Partial<Record<DeliveryField, string>>;
  onChange: (next: DeliveryForm) => void;
}) {
  const cities = useMemo(() => {
    const list = EGYPT_REGIONS[form.governorate] ?? [];
    // a city the order already has but the list does not know stays pickable
    return form.city && !list.includes(form.city) ? [form.city, ...list] : list;
  }, [form.governorate, form.city]);

  const set = (key: DeliveryField, value: string) => onChange({ ...form, [key]: value, ...(key === 'governorate' ? { city: '' } : {}) });

  const field = (key: DeliveryField, input: ReactNode) => (
    <label className={`checkout-field${errors[key] ? ' checkout-field--error' : ''}`}>
      <span>{DELIVERY_LABELS[key]}{key === 'notes' ? ' (اختياري)' : ' *'}</span>
      {input}
      {errors[key] && <small className="oc-field-error" role="alert">{errors[key]}</small>}
    </label>
  );

  return (
    <>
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
    </>
  );
}
