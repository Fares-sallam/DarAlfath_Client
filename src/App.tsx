import { Suspense, type ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import ScrollToTop from '@/components/ScrollToTop';
import StoreLayout from '@/components/StoreLayout';
import HomePage from '@/pages/HomePage';
import BooksPage from '@/pages/BooksPage';
import BookDetailsPage from '@/pages/BookDetailsPage';
import { LeaveForOrderEdit } from '@/components/OrderEditBanner';
import NotFoundPage from '@/pages/NotFoundPage';
import LinksPage from '@/pages/LinksPage';
import PageErrorBoundary from '@/components/PageErrorBoundary';
import { lazyPage, whenIdleAfterLoad } from '@/lib/lazyPage';

// The pages a visitor lands on (home, the book list, a book) are in the first download. Every other page is fetched when it is
// first visited: the cart, checkout and account code alone is about a third of the app, and most visits never reach it.
const Categories = lazyPage(() => import('@/pages/CategoriesPage'));
const Departments = lazyPage(() => import('@/pages/DepartmentsPage'));
const MenuGroup = lazyPage(() => import('@/pages/MenuGroupPage'));
const Offers = lazyPage(() => import('@/pages/OffersPage'));
const CartReminderUnsubscribe = lazyPage(() => import('@/pages/CartReminderUnsubscribePage'));
const Wishlist = lazyPage(() => import('@/pages/WishlistPage'));
const Cart = lazyPage(() => import('@/pages/CartPage'));
const Checkout = lazyPage(() => import('@/pages/CheckoutPage'));
const PaymentResult = lazyPage(() => import('@/pages/PaymentResultPage'));
const Account = lazyPage(() => import('@/pages/AccountPage'));
const Orders = lazyPage(() => import('@/pages/OrdersPage'));
const OrderEdit = lazyPage(() => import('@/pages/OrderEditPage'));
const Downloads = lazyPage(() => import('@/pages/DownloadsPage'));
const Policies = lazyPage(() => import('@/pages/PoliciesPage'));
const Contact = lazyPage(() => import('@/pages/ContactPage'));

/** While a page's code arrives it holds the room a page needs, so the footer is not pulled up into the first screen and pushed down again. */
function PageFallback() {
  return <div className="page-fallback" aria-busy="true" />;
}

const later = ({ Page }: { Page: React.ComponentType }, wrap?: (node: ReactNode) => ReactNode): ReactNode => {
  const node = <PageErrorBoundary><Suspense fallback={<PageFallback />}><Page /></Suspense></PageErrorBoundary>;
  return wrap ? wrap(node) : node;
};

let preloaded = false;
/** After the page has settled, the pages on the way to a purchase are fetched in the background so opening them is instant. */
export function preloadPurchasePages() {
  if (preloaded) return;
  preloaded = true;
  whenIdleAfterLoad(() => { void Promise.all([Cart.preload(), Checkout.preload(), Wishlist.preload()]).catch(() => undefined); });
}

export default function App({ mode }: { mode: 'store' | 'links' }) {
  if (mode === 'links') {
    return (
      <>
        <ScrollToTop />
        <Routes>
          <Route path="/" element={<LinksPage />} />
          <Route path="/links" element={<LinksPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </>
    );
  }

  return (
    <>
      <ScrollToTop />
      <Routes>
      <Route path="/" element={<StoreLayout />}>
        <Route index element={<HomePage />} />
        <Route path="books" element={<BooksPage />} />
        <Route path="group/:itemId" element={later(MenuGroup)} />
        <Route path="offers" element={later(Offers)} />
        <Route path="unsubscribe-cart" element={later(CartReminderUnsubscribe)} />
        <Route path="categories" element={later(Categories)} />
        <Route path="departments" element={later(Departments)} />
        <Route path="book/:productId" element={<BookDetailsPage />} />
        <Route path="wishlist" element={later(Wishlist)} />
        <Route path="cart" element={later(Cart, (n) => <LeaveForOrderEdit>{n}</LeaveForOrderEdit>)} />
        <Route path="checkout" element={later(Checkout, (n) => <LeaveForOrderEdit>{n}</LeaveForOrderEdit>)} />
        <Route path="payment/result" element={later(PaymentResult)} />
        <Route path="account" element={later(Account)} />
        <Route path="account/orders" element={later(Orders)} />
        <Route path="account/orders/:orderId/edit" element={later(OrderEdit)} />
        <Route path="account/downloads" element={later(Downloads)} />
        <Route path="policies" element={later(Policies)} />
        <Route path="contact" element={later(Contact)} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
