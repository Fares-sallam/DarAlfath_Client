import { useEffect, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Clock, Gift, Percent, Tag } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import { usePrivateSeo } from '@/hooks/useSeo';
import { useNow } from '@/hooks/useNow';
import { useOfferGroups } from '@/hooks/useOffers';
import { useProducts } from '@/hooks/useStorefront';
import { OFFERS_PAGE } from '@/lib/homeBlocks';
import { countdown, offerAnchor, offerLine, withBooks } from '@/lib/offerBoard';

const KIND_ICON = { percent: Percent, amount: Tag, buy_get: Gift } as const;

/**
 * Every offer that is on, one section each: what it does, how long is left, whether a coupon works with it, and the books it
 * covers as ordinary cards. The home page's offers strip links here (to the offer's own section).
 */
export default function OffersPage() {
  const { data: products = [], isLoading } = useProducts();
  const groups = useOfferGroups();
  const now = useNow(20_000);
  const { hash } = useLocation();
  usePrivateSeo('العروض', OFFERS_PAGE);

  const cards = useMemo(() => {
    const byProduct = new Map<string, (typeof products)[number]>();
    for (const product of products) if (!byProduct.has(product.product_id)) byProduct.set(product.product_id, product);
    return withBooks(groups, byProduct).filter((c) => !c.offer.endsAt || Date.parse(c.offer.endsAt) > now.getTime());
  }, [groups, products, now]);

  // a link to one offer lands on its section (the page is built after the books arrive, so the browser can't do it alone)
  const target = hash.startsWith('#') ? hash.slice(1) : '';
  useEffect(() => {
    if (!target || cards.length === 0) return;
    document.getElementById(target)?.scrollIntoView({ block: 'start' });
  }, [target, cards.length]);

  return (
    <div className="page-sections offers-page" data-testid="offers-page">
      <header className="offers-page__hero">
        <h1>العروض</h1>
        <p>كل الخصومات الشغّالة دلوقتي في مكان واحد. العرض بيتطبّق لوحده في السلة، ومفيش كود تكتبه.</p>
      </header>
      {isLoading ? (
        <p aria-busy="true">جاري التحميل…</p>
      ) : cards.length === 0 ? (
        <div className="offers-empty" data-testid="offers-empty">
          <p>مفيش عروض شغّالة دلوقتي. تابعنا، بنضيف عروض جديدة باستمرار.</p>
          <Link to="/books" className="primary-button">تصفّح كل الكتب</Link>
        </div>
      ) : (
        cards.map((card) => {
          const left = countdown(card.offer.endsAt, now);
          const Icon = KIND_ICON[card.offer.kind];
          return (
            <section key={card.id} id={offerAnchor(card.id)} className="offers-group" data-testid="offers-group" data-offer={card.id}>
              <div className="offers-group__head">
                <span className="offers-group__badge"><Icon size={16} strokeWidth={2.2} aria-hidden="true" />{offerLine(card.offer)}</span>
                <h2 className="offers-group__name">{card.name}</h2>
                {left ? (
                  <span className={`offers-group__time${left.urgent ? ' offers-group__time--urgent' : ''}`} data-testid="offers-group-time">
                    <Clock size={14} strokeWidth={2.2} aria-hidden="true" />{left.text}
                  </span>
                ) : null}
              </div>
              {card.offer.kind === 'buy_get' && card.offer.sameProductOnly ? <p className="offers-group__note">العرض على نسخ نفس الكتاب.</p> : null}
              {!card.offer.allowCoupon ? <p className="offers-group__note" data-testid="offers-group-no-coupon">كود الخصم مش بيشتغل مع الكتب دي.</p> : null}
              <div className="shelf-grid" data-testid="offers-group-books">
                {card.books.map((product, i) => (
                  <div className="shelf-grid__item" key={product.product_id}>
                    <ProductCard product={product} index={i} />
                  </div>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
