import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePrivateSeo } from '@/hooks/useSeo';

type State = 'ask' | 'working' | 'done' | 'bad';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page an email's «إيقاف تذكيرات السلة» link opens: one button that stops the reminders for the customer the signed link names. */
export default function CartReminderUnsubscribePage() {
  usePrivateSeo('إيقاف تذكيرات السلة', '/unsubscribe-cart');
  const [params] = useSearchParams();
  const u = params.get('u') ?? '';
  const t = params.get('t') ?? '';
  const linkOk = UUID.test(u) && /^[0-9a-f]{64}$/i.test(t);
  const [state, setState] = useState<State>(linkOk ? 'ask' : 'bad');

  const stop = async () => {
    setState('working');
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/cart-reminder-unsubscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ u, t }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean };
      setState(res.ok && body.ok === true ? 'done' : 'bad');
    } catch {
      setState('bad');
    }
  };

  return (
    <div className="page-card" data-testid="unsubscribe-page" data-state={state}>
      <h1>تذكيرات السلة</h1>
      {state === 'ask' || state === 'working' ? (
        <>
          <p>مش هنبعتلك تاني رسائل «سلتك مستنياك». تأكيد؟</p>
          <button type="button" className="primary-button" onClick={stop} disabled={state === 'working'} data-testid="unsubscribe-confirm">
            {state === 'working' ? 'ثواني…' : 'أوقف التذكيرات'}
          </button>
        </>
      ) : null}
      {state === 'done' ? <p data-testid="unsubscribe-done">تمام، وقفنا تذكيرات السلة. لسه هتوصلك رسائل طلباتك زي ما هي.</p> : null}
      {state === 'bad' ? <p data-testid="unsubscribe-bad">الرابط ده مش صالح أو انتهى. لو عايز توقف التذكيرات كلّمنا وهنوقفها لك.</p> : null}
      <Link to="/books" className="ghost-button">رجوع للكتب</Link>
    </div>
  );
}
