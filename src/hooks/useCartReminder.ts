import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

/** Whether the «سلتك مستنياك» strip is switched on in the dashboard (an unreadable answer counts as off). */
export function useCartReminderOnSite(): boolean {
  const { data } = useQuery({
    queryKey: ['cart-reminder-on-site'],
    queryFn: async (): Promise<boolean> => {
      if (!isSupabaseConfigured) return false;
      const { data: on, error } = await supabase.rpc('cart_reminder_on_site');
      return !error && on === true;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data === true;
}
