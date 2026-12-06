import { Link, Navigate, useLocation } from 'react-router-dom';
import { PencilLine } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';

/** The page that edits an order's books. */
export const orderEditPath = (orderId: string) => `/account/orders/${encodeURIComponent(orderId)}/edit`;

/**
 * Shown on every page of the store while the customer is editing an order's books: the cart he sees is that order's draft, so he must
 * not mistake it for a new purchase. Takes him back to the edit page, or lets him give the edit up (his real cart comes back).
 */
export default function OrderEditBanner() {
  const { editing, count, finishOrderEdit } = useCart();
  const { pathname } = useLocation();
  if (!editing || pathname === orderEditPath(editing.orderId)) return null;
  return (
    <div className="oe-banner" role="status" data-testid="order-edit-banner">
      <PencilLine size={18} aria-hidden="true" />
      <p>
        بتعدّل الطلب <b>{editing.orderId}</b>. الكتب اللي بتضيفها بتتحط عليه ({count} كتاب دلوقتي)، مش في سلتك العادية.
      </p>
      <div className="oe-banner__actions">
        <Link to={orderEditPath(editing.orderId)} className="primary-button" data-testid="order-edit-banner-continue">كمّل التعديل</Link>
        <button type="button" className="ghost-button" onClick={finishOrderEdit} data-testid="order-edit-banner-cancel">إلغاء التعديل</button>
      </div>
    </div>
  );
}

/** The cart and checkout belong to a new purchase: while an order is being edited they send the customer to the edit page instead. */
export function LeaveForOrderEdit({ children }: { children: React.ReactNode }) {
  const { editing } = useCart();
  return editing ? <Navigate to={orderEditPath(editing.orderId)} replace /> : <>{children}</>;
}
