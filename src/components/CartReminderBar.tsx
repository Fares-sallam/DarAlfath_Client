import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, X } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useCartReminderOnSite } from '@/hooks/useCartReminder';
import { isPreviewMode } from '@/lib/homePreview';

const DISMISS_KEY = 'daralfath_cart_reminder_dismissed';
const read = () => { try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } };

/**
 * «سلتك مستنياك»: a slim strip at the top of the home page for a visitor who comes back with books still in their cart. It names how
 * many and their value, opens the cart, and goes away for the rest of the visit when closed. Switched on or off in the dashboard
 * (إدارة الكوبونات والخصم ← تذكير السلة); never drawn on the dashboard's preview.
 */
export default function CartReminderBar() {
  const { items, count, subtotal, currencySymbol, editing } = useCart();
  const on = useCartReminderOnSite();
  const [dismissed, setDismissed] = useState(read);
  if (!on || dismissed || editing || items.length === 0 || isPreviewMode()) return null;
  const close = () => { try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* the strip just comes back next page */ } setDismissed(true); };
  const value = `${Math.round(subtotal * 100) / 100} ${currencySymbol}`;
  return (
    <div className="cart-reminder" role="status" data-testid="cart-reminder">
      <ShoppingBag size={20} strokeWidth={2} aria-hidden="true" className="cart-reminder__icon" />
      <p className="cart-reminder__text">
        <strong>سلتك مستنياك</strong>
        <span data-testid="cart-reminder-summary">{count === 1 ? ' كتاب واحد' : ` ${count} كتب`} بقيمة {value}</span>
      </p>
      <Link to="/cart" className="cart-reminder__button" data-testid="cart-reminder-open">كمّل طلبك</Link>
      <button type="button" className="cart-reminder__close" onClick={close} aria-label="إخفاء التذكير" data-testid="cart-reminder-close"><X size={16} aria-hidden="true" /></button>
    </div>
  );
}
