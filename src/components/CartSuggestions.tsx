import { useMemo } from 'react';
import ProductCard from '@/components/ProductCard';
import ScrollRail from '@/components/ScrollRail';
import { useCart } from '@/contexts/CartContext';
import { useBookAvailability } from '@/hooks/useBookAvailability';
import { useWebTree } from '@/hooks/useCatalogTree';
import { formatMoney } from '@/hooks/useStorefront';
import { buildSuggestions } from '@/lib/cartSuggestions';

/**
 * Under the books in the cart: when the cart is a little short of free shipping, the books that close the gap on their own;
 * otherwise books from the same series or category. Each is an ordinary card (with its own «أضف للسلة»).
 */
export default function CartSuggestions() {
  const { items, remainingForFreeShipping, hasPhysicalItems, currencySymbol } = useCart();
  const { products, nodes, links } = useWebTree();
  const { data: availability } = useBookAvailability(items.length > 0);
  const suggestions = useMemo(
    () => (availability ? buildSuggestions({ cart: items, products, nodes, links, availability, remaining: remainingForFreeShipping, hasPhysical: hasPhysicalItems }) : null),
    [items, products, nodes, links, availability, remainingForFreeShipping, hasPhysicalItems],
  );
  if (!suggestions) return null;
  const gap = suggestions.mode === 'gap';
  const title = gap ? 'زوّد كتاب وخد الشحن مجانًا' : 'كتب مناسبة لسلتك';
  return (
    <section className="cart-suggest" data-testid="cart-suggestions" data-mode={suggestions.mode} aria-label={title}>
      <div className="cart-suggest__head">
        <h2>{title}</h2>
        {gap ? <p data-testid="cart-suggestions-gap">فاضل <b>{formatMoney(suggestions.remaining, currencySymbol)}</b> وشحن طلبك يبقى مجانًا. أي كتاب من دول يكفي لوحده.</p> : <p>من نفس السلسلة أو التصنيف اللي اخترت منه.</p>}
      </div>
      <ScrollRail ariaLabel={title} className="shelf-rail">
        {suggestions.books.map((product, i) => (
          <div className="shelf-rail__item" key={product.product_id} data-testid="cart-suggestion">
            <ProductCard product={product} compact index={i} />
          </div>
        ))}
      </ScrollRail>
    </section>
  );
}
