import { useQuery } from '@tanstack/react-query';
import { useCountry } from '@/contexts/CountryContext';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { availabilityByBook, type Availability, type CopyRow } from '@/lib/cartSuggestions';

/** What can be bought of every book now (read once, only while it is needed: the cart page's suggestions). */
export function useBookAvailability(enabled: boolean) {
  const { selectedCountry } = useCountry();
  const countryCode = selectedCountry?.code || undefined;
  return useQuery({
    queryKey: ['book-availability-public', countryCode ?? 'all'],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Map<string, Availability>> => {
      if (!isSupabaseConfigured) return new Map();
      try {
        let query = supabase.from('product_variants_public').select('product_id, is_digital, is_available, available_stock, price');
        if (countryCode) query = query.eq('country_code', countryCode);
        const { data, error } = await query;
        if (error || !data) return new Map();
        return availabilityByBook(data as CopyRow[]);
      } catch {
        return new Map();
      }
    },
  });
}
