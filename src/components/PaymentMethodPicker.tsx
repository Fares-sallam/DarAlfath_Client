import type { ReactNode } from 'react';
import { Check, CreditCard, HandCoins, Wallet } from 'lucide-react';
import { LinkIcon } from '@/components/links/linkIcons';
import type { PaymentMethodItem } from '@/hooks/useStorefront';
import { COLLECTION_FEE_NAME, feePercentLabel, feePercentOf } from '@/lib/codFee';

/** The picture and the one line that tell a customer what each way of paying means. */
function lookOf(provider: string): { icon: ReactNode; note: string } {
  const key = provider.toLowerCase().trim();
  const line = { size: 28, strokeWidth: 1.7 };
  if (key === 'cash on delivery') return { icon: <HandCoins {...line} />, note: 'ادفع نقدًا للمندوب عند استلام طلبك' };
  if (key === 'paymob_apple_pay') return { icon: <LinkIcon name="apple" size={26} className="pay-method__apple" />, note: 'ادفع بلمسة واحدة من جهازك' };
  if (key === 'paymob_wallet') return { icon: <Wallet {...line} />, note: 'فودافون كاش وغيرها من محافظ الموبايل' };
  return { icon: <CreditCard {...line} />, note: 'ادفع أونلاين ببطاقتك البنكية بأمان' };
}

/** The payment company's name means nothing to the customer, so a method name that carries it loses it. */
const shownName = (name: string) => name.replace(/\s*\(\s*paymob\s*\)/i, '').trim();

type Props = {
  methods: PaymentMethodItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export default function PaymentMethodPicker({ methods, selectedId, onSelect }: Props) {
  return (
    <div className="pay-methods" role="radiogroup" aria-label="طريقة الدفع">
      {methods.map((method) => {
        const { icon, note } = lookOf(method.provider);
        const checked = selectedId === method.id;
        return (
          <button
            key={method.id}
            type="button"
            role="radio"
            aria-checked={checked}
            className={checked ? 'pay-method active' : 'pay-method'}
            onClick={() => onSelect(method.id)}
          >
            <span className="pay-method__check" aria-hidden="true">
              <Check size={13} strokeWidth={3.5} />
            </span>
            <span className="pay-method__icon" aria-hidden="true">
              {icon}
            </span>
            <span className="pay-method__text">
              <b className="pay-method__name">{shownName(method.method_name)}</b>
              <small className="pay-method__note">{note}</small>
              {feePercentOf(method) > 0 ? (
                <small className="pay-method__fee">+ {COLLECTION_FEE_NAME} {feePercentLabel(feePercentOf(method))}</small>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
