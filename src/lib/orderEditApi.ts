import { supabase } from '@/lib/supabase';
import { readQuote, type EditQuote } from '@/lib/orderEdit';

/** A refusal from edit-storefront-order: `message` is the Arabic sentence to show, `code` the short word, `quote` the fresh price when the server sends one. */
export class OrderEditError extends Error {
  code: string;
  quote: EditQuote | null;
  constructor(message: string, code: string, quote: EditQuote | null = null) {
    super(message);
    this.code = code;
    this.quote = quote;
  }
}

interface Args {
  orderId: string;
  items: { variant_id: string; quantity: number }[];
  /** only the delivery fields that changed */
  delivery?: Record<string, string>;
}

async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  const { data, error } = await supabase.functions.invoke('edit-storefront-order', {
    body,
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context) {
      try {
        const details = await context.clone().json();
        if (typeof details?.error === 'string' && details.error.trim()) {
          throw new OrderEditError(details.error, typeof details.code === 'string' ? details.code : 'FAILED', readQuote(details.quote));
        }
      } catch (inner) {
        if (inner instanceof OrderEditError) throw inner;
        // not JSON: fall back to the generic text below
      }
    }
    throw new OrderEditError('تعذر الاتصال بالخادم. حاول مرة أخرى بعد قليل.', 'NETWORK');
  }
  return (data ?? {}) as Record<string, unknown>;
}

export interface QuoteAnswer {
  quote: EditQuote;
  /** why the database would refuse the change right now (stock, status), nothing is saved either way */
  problem: { code: string; message: string } | null;
}

/** What the order would cost with these books and delivery details. Nothing is saved. */
export async function quoteOrderEdit(args: Args): Promise<QuoteAnswer> {
  const data = await call({ mode: 'quote', orderId: args.orderId, items: args.items, delivery: args.delivery ?? {} });
  const quote = readQuote(data.quote);
  if (!quote) throw new OrderEditError('تعذر حساب الإجمالي الآن. حاول مرة أخرى بعد قليل.', 'FAILED');
  const p = data.problem as { code?: unknown; message?: unknown } | null;
  return { quote, problem: p && typeof p.message === 'string' ? { code: String(p.code ?? 'REFUSED'), message: p.message } : null };
}

/** Saves the change, only if the total the customer was shown is still the total (else a PRICE_CHANGED error carries the new quote). */
export async function applyOrderEdit(args: Args & { expectedTotal: number; dropCoupon?: boolean }): Promise<{ changed: boolean; total_price: number }> {
  const data = await call({
    mode: 'apply',
    orderId: args.orderId,
    items: args.items,
    delivery: args.delivery ?? {},
    expectedTotal: args.expectedTotal,
    dropCoupon: args.dropCoupon === true,
  });
  const order = (data.order ?? {}) as Record<string, unknown>;
  return { changed: data.changed === true, total_price: Number(order.total_price) || 0 };
}
