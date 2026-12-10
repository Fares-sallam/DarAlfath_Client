import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import Header from '@/components/Header';
import AnnouncementBar from '@/components/AnnouncementBar';
import CategoryBar from '@/components/CategoryBar';
import Footer from '@/components/Footer';
import OrderEditBanner from '@/components/OrderEditBanner';
import AppearanceStyle from '@/components/AppearanceStyle';
import DisplayStyle from '@/components/DisplayStyle';
import DisplayPreviewBridge from '@/components/DisplayPreviewBridge';
import { useStoreSettings } from '@/hooks/useStorefront';

/** How often the page is checked for requests still on their way. */
const POLL_MS = 100;
/** The footer is released at the latest after this many checks (2.5 s) even if a request hangs. */
const MAX_POLLS = 25;
/** The footer is released after this many checks in a row with nothing loading (300 ms): one request often starts the next one (a book, then its copies). */
const QUIET_POLLS = 3;

/**
 * False while the page is still loading its first data. On a phone the footer is tall and, before the page's content arrives, sits
 * right in the first screen: when the content then fills in it is pushed far down in one go, which the browser counts as a huge
 * layout shift (measured 0.9 on a book page; Search Console reports every mobile URL as "poor" for it). So until the first
 * requests are done the footer keeps its place but is not painted (`visibility: hidden`), and nothing visible moves.
 *
 * The requests are polled, not subscribed to (`useIsFetching`): a subscription re-renders this whole layout (header, bars,
 * footer) on every request start and end, 44 times while the home page loads, which re-notified every query on the page (about
 * 7,000 timers in the first 3 s instead of 26). Polling re-renders it once, when the footer is released.
 */
function useFooterReady(): boolean {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let polls = 0;
    let quiet = 0;
    const timer = window.setInterval(() => {
      polls += 1;
      quiet = client.isFetching() === 0 ? quiet + 1 : 0;
      if (quiet >= QUIET_POLLS || polls >= MAX_POLLS) {
        window.clearInterval(timer);
        setReady(true);
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [client]);
  return ready;
}

export default function StoreLayout() {
  const { data: settings } = useStoreSettings();
  const footerReady = useFooterReady();
  const safeSettings = settings ?? {
    store_name: 'دار الفتح للنشر والتوزيع',
    store_description: 'متجر عربي هادئ وفاخر لعرض وبيع الكتب الورقية والرقمية.',
    store_email: '',
    store_phone: '',
    store_address: '',
  };

  return (
    <div className={footerReady ? 'app-shell' : 'app-shell app-shell--booting'}>
      <AppearanceStyle />
      <DisplayStyle />
      <DisplayPreviewBridge />
      <Header settings={safeSettings} />
      <AnnouncementBar />
      <CategoryBar />
      <OrderEditBanner />
      <main className="container page-shell"><Outlet /></main>
      <Footer settings={safeSettings} />
    </div>
  );
}
