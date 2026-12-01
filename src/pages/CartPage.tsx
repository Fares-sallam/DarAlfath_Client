import { ArrowLeft, ShoppingBag, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import QuantitySelector from '@/components/QuantitySelector';
import { useCart } from '@/contexts/CartContext';
import { formatMoney } from '@/hooks/useStorefront';
import { usePrivateSeo } from '@/hooks/useSeo';
import { OrnamentDivider } from '@/components/Ornament';
import FreeShippingBar from '@/components/FreeShippingBar';
import CartNudges from '@/components/CartNudges';
import CartSuggestions from '@/components/CartSuggestions';
import { useLiveOffers } from '@/hooks/useOffers';
import { endsText, offerUnitsText } from '@/lib/offers';

export default function CartPage() {
  usePrivateSeo('سلة المشتريات', '/cart');
  const navigate = useNavigate();
  const {
    items,
    count,
    listSubtotal,
    offerSavings,
    totalSaved,
    appliedOffers,
    offerUnits,
    shipping,
    total,
    currencySymbol,
    updateQuantity,
    removeFromCart,
    clearCart,
    unavailableRemoved,
  } = useCart();
  const liveOffers = useLiveOffers();

  return (
    <div className="page-sections page-sections--cart">
      <section className="cart-head">
        <div className="cart-head__row">
          <div>
            <p className="cart-head__eyebrow">السلة</p>
            <h1>سلة المشتريات</h1>
            <p className="cart-head__lede">راجع الكتب المختارة قبل الانتقال إلى إتمام الطلب.</p>
          </div>

          {items.length > 0 ? (
            <button type="button" className="ghost-button" onClick={clearCart}>
              مسح السلة
            </button>
          ) : null}
        </div>
        <OrnamentDivider />
      </section>

      {unavailableRemoved.length > 0 ? (
        <div className="auth-alert auth-alert--warning" style={{ fontSize: '0.9rem' }}>
          لم تعد هذه المنتجات متاحة وتمت إزالتها من سلتك: {unavailableRemoved.join('، ')}
        </div>
      ) : null}

      {items.length ? (
        <>
        <div className="cart-layout-v2">
          <div className="cart-rows">
            {items.map((item, i) => (
              <article
                key={item.key}
                className="cart-row"
                style={{ '--i': i } as React.CSSProperties}
              >
                <div className="cart-row__cover">
                  {item.image ? (
                    <img src={item.image} alt={item.title} loading="lazy" />
                  ) : (
                    <img src="/branding/dar-alfath-logo-2026.jpg" alt="دار الفتح" />
                  )}
                </div>

                <div className="cart-row__content">
                  <h3>{item.title}</h3>
                  <p>{item.variant_name}</p>
                  <span className="cart-row__type">{item.variant_type}</span>
                  {offerUnits[item.variant_id] ? (
                    <span className="cart-row__free" data-testid="cart-row-free">
                      {offerUnitsText(offerUnits[item.variant_id])} (عرض)
                    </span>
                  ) : null}
                  {(() => {
                    const ends = (liveOffers.get(item.product_id) ?? []).map((o) => ({ o, t: endsText(o.endsAt) })).find((x) => x.t);
                    return ends ? (
                      <span className="cart-row__ends" data-testid="cart-row-ends">{ends.o.name}: {ends.t}</span>
                    ) : null;
                  })()}
                </div>

                <div className="cart-row__controls">
                  {item.is_digital ? (
                    <span className="availability-chip">رقمي × 1</span>
                  ) : (
                    <QuantitySelector
                      value={item.quantity}
                      onChange={(value) => updateQuantity(item.key, value)}
                      max={item.available_stock}
                    />
                  )}

                  <strong className="cart-row__price">
                    {item.compare_at && item.compare_at > item.price ? (
                      <del className="cart-row__was" data-testid="cart-row-was">{formatMoney(item.compare_at * item.quantity, item.currency_symbol)}</del>
                    ) : null}
                    {formatMoney(item.price * item.quantity, item.currency_symbol)}
                  </strong>

                  <button
                    type="button"
                    onClick={() => removeFromCart(item.key)}
                    className="cart-row__remove"
                    aria-label="حذف من السلة"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </article>
            ))}
            <CartNudges />
            <CartSuggestions />
          </div>

          <aside className="cart-summary">
            <p className="cart-summary__eyebrow">ملخص الطلب</p>

            {totalSaved > 0 ? (
              <p className="cart-summary__saved" data-testid="cart-total-saved">
                وفّرت <b>{formatMoney(totalSaved, currencySymbol)}</b> في طلبك
              </p>
            ) : null}

            <div className="cart-summary__row">
              <span>عدد العناصر</span>
              <b>{count}</b>
            </div>

            <div className="cart-summary__row">
              <span>الإجمالي الفرعي</span>
              <b>{formatMoney(listSubtotal, currencySymbol)}</b>
            </div>

            {offerSavings > 0 ? (
              <div className="cart-summary__row cart-summary__row--offer" data-testid="cart-offer-savings">
                <span>{appliedOffers.length ? appliedOffers.map((a) => a.name).join('، ') : 'عرض'}</span>
                <b>- {formatMoney(offerSavings, currencySymbol)}</b>
              </div>
            ) : null}

            <div className="cart-summary__row">
              <span>الشحن</span>
              <b>{formatMoney(shipping, currencySymbol)}</b>
            </div>

            <div className="cart-summary__row cart-summary__row--total">
              <span>الإجمالي النهائي</span>
              <b>{formatMoney(total, currencySymbol)}</b>
            </div>

            <button
              type="button"
              className="primary-button primary-button--full"
              onClick={() => navigate('/checkout')}
            >
              متابعة الدفع
              <ArrowLeft size={16} />
            </button>

            <Link to="/books" className="ghost-button ghost-button--full">
              متابعة التسوق
            </Link>
          </aside>
        </div>
        <FreeShippingBar />
        </>
      ) : (
        <div className="cart-empty">
          <div className="cart-empty__icon">
            <ShoppingBag size={26} />
          </div>
          <h3>السلة فارغة</h3>
          <p>ابدأ بإضافة بعض الكتب ثم عد إلى هنا لإتمام الطلب.</p>
          <Link to="/books" className="primary-button">
            تسوّق الآن
          </Link>
        </div>
      )}
    </div>
  );
}
