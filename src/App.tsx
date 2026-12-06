import { Route, Routes } from 'react-router-dom';
import ScrollToTop from '@/components/ScrollToTop';
import StoreLayout from '@/components/StoreLayout';
import HomePage from '@/pages/HomePage';
import BooksPage from '@/pages/BooksPage';
import CategoriesPage from '@/pages/CategoriesPage';
import DepartmentsPage from '@/pages/DepartmentsPage';
import BookDetailsPage from '@/pages/BookDetailsPage';
import WishlistPage from '@/pages/WishlistPage';
import CartPage from '@/pages/CartPage';
import CheckoutPage from '@/pages/CheckoutPage';
import AccountPage from '@/pages/AccountPage';
import OrdersPage from '@/pages/OrdersPage';
import OrderEditPage from '@/pages/OrderEditPage';
import { LeaveForOrderEdit } from '@/components/OrderEditBanner';
import DownloadsPage from '@/pages/DownloadsPage';
import PoliciesPage from '@/pages/PoliciesPage';
import ContactPage from '@/pages/ContactPage';
import MenuGroupPage from '@/pages/MenuGroupPage';
import OffersPage from '@/pages/OffersPage';
import CartReminderUnsubscribePage from '@/pages/CartReminderUnsubscribePage';
import NotFoundPage from '@/pages/NotFoundPage';
import PaymentResultPage from '@/pages/PaymentResultPage';
import LinksPage from '@/pages/LinksPage';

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
        <Route path="group/:itemId" element={<MenuGroupPage />} />
        <Route path="offers" element={<OffersPage />} />
        <Route path="unsubscribe-cart" element={<CartReminderUnsubscribePage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="departments" element={<DepartmentsPage />} />
        <Route path="book/:productId" element={<BookDetailsPage />} />
        <Route path="wishlist" element={<WishlistPage />} />
        <Route path="cart" element={<LeaveForOrderEdit><CartPage /></LeaveForOrderEdit>} />
        <Route path="checkout" element={<LeaveForOrderEdit><CheckoutPage /></LeaveForOrderEdit>} />
        <Route path="payment/result" element={<PaymentResultPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="account/orders" element={<OrdersPage />} />
        <Route path="account/orders/:orderId/edit" element={<OrderEditPage />} />
        <Route path="account/downloads" element={<DownloadsPage />} />
        <Route path="policies" element={<PoliciesPage />} />
        <Route path="contact" element={<ContactPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
