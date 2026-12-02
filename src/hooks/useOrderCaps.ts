import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchOrderCaps } from '@/lib/orderChangeApi';
import type { OrderCaps } from '@/lib/orderChange';

export const ORDER_CAPS_KEY = 'order-caps';

/**
 * What the signed-in customer may do with each of his orders (edit now, ask first, locked, reach us to cancel), from the server.
 * It reads again when the staff answer a request or the order's status moves, so the buttons on the page are never stale.
 */
export function useOrderCaps(orderIds: string[]) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;
  const idsKey = [...orderIds].sort().join(',');

  useEffect(() => {
    if (!userId) return undefined;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: [ORDER_CAPS_KEY] });
    };
    const channel = supabase
      .channel(`order-changes-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_change_requests' }, refresh)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient, userId]);

  return useQuery<Record<string, OrderCaps>>({
    queryKey: [ORDER_CAPS_KEY, userId ?? 'guest', idsKey],
    enabled: Boolean(userId) && orderIds.length > 0,
    queryFn: () => fetchOrderCaps(orderIds),
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
}
