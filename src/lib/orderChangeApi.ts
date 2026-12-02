import { supabase } from '@/lib/supabase';
import { readCapsMap, type DeliveryForm, type OrderCaps } from '@/lib/orderChange';

/** A failed call as an Error whose message holds the server's short code (see `changeErrorText`). */
const fail = (error: { message?: string } | null): never => {
  throw new Error(error?.message || 'FAILED');
};

/** What the signed-in customer may do with his orders (all of them, or the ones asked for). */
export async function fetchOrderCaps(orderIds?: string[]): Promise<Record<string, OrderCaps>> {
  const { data, error } = await supabase.rpc('customer_order_actions', { p_order_ids: orderIds && orderIds.length ? orderIds : null });
  if (error) fail(error);
  return readCapsMap(data);
}

export interface ShippingQuote {
  shipping_cost: number;
  total_price: number;
}

/** What the order's shipping and total would be for a governorate (nothing is saved). */
export async function quoteShipping(orderId: string, governorate: string): Promise<ShippingQuote> {
  const { data, error } = await supabase.rpc('customer_order_shipping_quote', { p_order_id: orderId, p_governorate: governorate });
  if (error) fail(error);
  const d = (data ?? {}) as Record<string, unknown>;
  return { shipping_cost: Number(d.shipping_cost) || 0, total_price: Number(d.total_price) || 0 };
}

/** Saves the delivery details that changed (only those). The server says whether the shipping and the total moved. */
export async function editOrderDelivery(orderId: string, patch: Partial<DeliveryForm>): Promise<{ changed: boolean; shipping_cost?: number; total_price?: number }> {
  const { data, error } = await supabase.rpc('customer_edit_order', { p_order_id: orderId, p_patch: patch });
  if (error) fail(error);
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    changed: d.changed === true,
    shipping_cost: d.shipping_cost == null ? undefined : Number(d.shipping_cost),
    total_price: d.total_price == null ? undefined : Number(d.total_price),
  };
}

/** Asks the staff to let the customer change a confirmed order. */
export async function requestOrderChange(orderId: string, message: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_order_change', { p_order_id: orderId, p_message: message });
  if (error) fail(error);
  return String(data);
}

/** Takes back a request nobody answered yet. */
export async function withdrawOrderChange(requestId: string): Promise<void> {
  const { error } = await supabase.rpc('withdraw_order_change', { p_request_id: requestId });
  if (error) fail(error);
}
