import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCountry } from '@/contexts/CountryContext';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { groupLiveOffers, type OfferGroup } from '@/lib/offerBoard';
import { offersByProduct, type LiveOfferRow, type ProductOffer } from '@/lib/offers';

/** The raw rows of the offers view: one per (offer, book) for every offer that is on now. Quiet when the offers are not set up (empty). */
function useLiveOfferRows(): LiveOfferRow[] {
  const { data } = useQuery({
    queryKey: ['live-offers'],
    queryFn: async (): Promise<LiveOfferRow[]> => {
      if (!isSupabaseConfigured) return [];
      const { data: rows, error } = await supabase.from('discount_offers_live').select('*');
      if (error || !rows) return [];
      return rows as LiveOfferRow[];
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data ?? [];
}

/**
 * The offers that are on right now for the website, per book («إدارة الكوبونات والخصم»). Used for the «اشتري 2 وخذ 1 مجانًا» label
 * on a card and the offer note on a book's page; the discounted PRICES themselves arrive inside the catalog's own prices.
 * Quiet when the offers are not set up yet (an empty answer), so a page never breaks over them.
 */
export function useLiveOffers(): Map<string, ProductOffer[]> {
  const { selectedCountry } = useCountry();
  const rows = useLiveOfferRows();
  return useMemo(() => offersByProduct(rows, selectedCountry?.id ?? null), [rows, selectedCountry?.id]);
}

/** The same offers, one entry per offer (what the home banner and the offers page draw), the ones ending soonest first. */
export function useOfferGroups(): OfferGroup[] {
  const { selectedCountry } = useCountry();
  const rows = useLiveOfferRows();
  return useMemo(() => groupLiveOffers(rows, selectedCountry?.id ?? null), [rows, selectedCountry?.id]);
}
