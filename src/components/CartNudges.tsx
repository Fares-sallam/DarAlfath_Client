import { useMemo } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useLiveOffers } from '@/hooks/useOffers';
import { endsText } from '@/lib/offers';
import { buildNudges } from '@/lib/offerNudges';

/**
 * «فاضل نسخة وتاخد التالتة مجانًا»: for each buy-and-get offer that covers the cart, what one more step would bring, with a button
 * that takes it. Only the nudges the cart can really take (stock) are shown, at most two, the most valuable first.
 */
export default function CartNudges() {
  const { items, updateQuantity, currencySymbol } = useCart();
  const offers = useLiveOffers();
  const nudges = useMemo(() => buildNudges(items, offers, currencySymbol), [items, offers, currencySymbol]);
  if (nudges.length === 0) return null;

  return (
    <div className="cart-nudges" data-testid="cart-nudges">
      {nudges.map((n) => {
        const item = items.find((i) => i.key === n.itemKey);
        const ends = endsText(n.endsAt);
        return (
          <div className="cart-nudge" data-testid="cart-nudge" key={`${n.offerId}:${n.itemKey}`}>
            <span className="cart-nudge__icon" aria-hidden="true"><Sparkles size={18} /></span>
            <div className="cart-nudge__body">
              <p className="cart-nudge__text">{n.text}</p>
              <div
                className="cart-nudge__bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={n.of}
                aria-valuenow={n.have}
                aria-label={`${n.have} من ${n.of} نسخ للوصول للنسخة المخفّضة`}
              >
                <span style={{ width: `${Math.min(100, Math.round((n.have / n.of) * 100))}%` }} />
              </div>
              <p className="cart-nudge__meta">
                <b>{n.offerName}</b>
                {ends ? <span className="cart-nudge__ends" data-testid="cart-nudge-ends"> · {ends}</span> : null}
              </p>
            </div>
            {item ? (
              <button
                type="button"
                className="cart-nudge__add"
                data-testid="cart-nudge-add"
                onClick={() => updateQuantity(item.key, item.quantity + n.addQty)}
              >
                <Plus size={15} />
                {n.addQty === 1 ? 'أضف نسخة' : n.addQty === 2 ? 'أضف نسختين' : `أضف ${n.addQty} نسخ`}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
