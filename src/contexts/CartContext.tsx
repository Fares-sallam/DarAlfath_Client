import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ProductItem, ProductVariantItem } from '@/types/store';
import { useCountry } from '@/contexts/CountryContext';
import { useFreeShippingOffer, useStoreSettings, type FreeShippingOffer } from '@/hooks/useStorefront';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { savedCartKey, savedCartOf } from '@/lib/savedCart';
import { NO_CART_OFFERS, parseCartOffers, type CartOffers } from '@/lib/offers';

export interface CartItem {
  key: string;
  product_id: string;
  variant_id: string;
  title: string;
  variant_name: string;
  variant_type: string;
  price: number;
  /** The price before the discount (shown struck through in the cart), when the book sells below it. */
  compare_at?: number | null;
  quantity: number;
  image?: string | null;
  is_digital: boolean;
  available_stock?: number | null;
  currency_symbol: string;
  /** Per-unit weight — feeds the real governorate+weight shipping quote
   *  (useShippingRate). null for a cart item added before this field
   *  existed; falls back to the same 0.3kg default the server itself
   *  uses for a variant with no recorded weight. */
  weight_kg?: number | null;
}

interface CartContextValue {
  items: CartItem[];
  count: number;
  /** What the customer pays for the books: the cart's prices less what a «buy N get M» offer takes off. */
  subtotal: number;
  /** The same books before the offers' free and discounted copies come off (equal to `subtotal` when no offer applies). */
  listSubtotal: number;
  /** What the offers take off (the free and discounted copies). */
  offerSavings: number;
  /** Everything the customer saves on this cart: books sold below their price, plus the offers' free and discounted copies. */
  totalSaved: number;
  /** The copies an offer made free or cheaper, per edition (variant id): how many, and the percentage off. */
  offerUnits: Record<string, { qty: number; percent: number }[]>;
  /** Names of the offers in this cart that do not allow a coupon code with them (empty: a coupon may be used). */
  couponBlockedBy: string[];
  /** The offers that did something for this cart, by name. */
  appliedOffers: { name: string; savings: number }[];
  shipping: number;
  total: number;
  currencySymbol: string;
  freeShippingThreshold: number;
  remainingForFreeShipping: number;
  /** The live free-shipping offer for the website (title, end date), for the cart's progress bar. */
  freeShippingOffer: FreeShippingOffer;
  /** True when the cart holds at least one paper book (only those are shipped). */
  hasPhysicalItems: boolean;
  /** Total physical weight of the cart in kg (digital items excluded,
   *  0.3kg default per item with no recorded weight) — feeds the real
   *  governorate+weight shipping quote (useShippingRate) on checkout. */
  cartWeightKg: number;
  addToCart: (product: ProductItem, variant: ProductVariantItem, quantity?: number) => void;
  /** The cart line for this edition, if it is in the cart. */
  itemForVariant: (variantId: string) => CartItem | undefined;
  updateQuantity: (key: string, quantity: number) => void;
  removeFromCart: (key: string) => void;
  clearCart: () => void;
  /** Titles dropped by the staleness reconciliation, for a one-time notice. */
  unavailableRemoved: string[];
  dismissUnavailableNotice: () => void;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

const STORAGE_KEY = 'daralfath_client_cart';
const DEFAULT_SHIPPING_FLAT_RATE = 45;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

function clampQuantity(quantity: number, isDigital: boolean, stock?: number | null) {
  if (isDigital) return 1;
  const safeQuantity = Math.max(1, Math.floor(Number(quantity) || 1));
  return stock == null ? safeQuantity : Math.min(safeQuantity, Math.max(1, stock));
}

const normalizeStoredItem = (value: unknown): CartItem | null => {
  if (!value || typeof value !== 'object') return null;

  const raw = value as Record<string, unknown>;
  const productId = isNonEmptyString(raw.product_id) ? raw.product_id : isNonEmptyString(raw.productId) ? raw.productId : null;
  const variantId = isNonEmptyString(raw.variant_id) ? raw.variant_id : isNonEmptyString(raw.variantId) ? raw.variantId : null;

  if (!productId || !variantId) return null;

  const price = Number(raw.price);
  if (!Number.isFinite(price) || price < 0) return null;

  const isDigital = Boolean(raw.is_digital);
  const stock = raw.available_stock == null ? null : Math.max(0, Math.floor(Number(raw.available_stock)));
  const quantity = clampQuantity(Number(raw.quantity), isDigital, stock);
  const currencySymbol = isNonEmptyString(raw.currency_symbol)
    ? raw.currency_symbol
    : isNonEmptyString(raw.currencySymbol)
      ? raw.currencySymbol
      : 'ج.م';

  return {
    key: isNonEmptyString(raw.key) ? raw.key : `${productId}:${variantId}:${currencySymbol}`,
    product_id: productId,
    variant_id: variantId,
    title: isNonEmptyString(raw.title) ? raw.title : 'منتج',
    variant_name: isNonEmptyString(raw.variant_name) ? raw.variant_name : isNonEmptyString(raw.format) ? raw.format : 'نسخة',
    variant_type: isNonEmptyString(raw.variant_type) ? raw.variant_type : isDigital ? 'رقمي' : 'ورقي',
    price,
    compare_at: raw.compare_at != null && Number.isFinite(Number(raw.compare_at)) && Number(raw.compare_at) > price ? Number(raw.compare_at) : null,
    quantity,
    image: typeof raw.image === 'string' ? raw.image : typeof raw.coverUrl === 'string' ? raw.coverUrl : null,
    is_digital: isDigital,
    available_stock: isDigital ? null : stock,
    currency_symbol: currencySymbol,
    weight_kg: raw.weight_kg != null && Number.isFinite(Number(raw.weight_kg)) ? Number(raw.weight_kg) : null,
  };
};

function loadCartFromStorage(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeStoredItem).filter(Boolean) as CartItem[];
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { selectedCountry } = useCountry();
  const { data: storeSettings } = useStoreSettings();

  const shippingFlatRate = Number(storeSettings?.default_shipping_cost) || DEFAULT_SHIPPING_FLAT_RATE;
  // The website's live offer (shipping_offers); 0 = no free shipping now. The server applies the same one.
  const freeShippingOffer = useFreeShippingOffer();
  const freeShippingThresholdValue = freeShippingOffer.threshold;

  // Lazy initializer: reads localStorage synchronously on first render
  // so cart is populated before any effect can overwrite it with []
  const [items, setItems] = useState<CartItem[]>(loadCartFromStorage);

  const [unavailableRemoved, setUnavailableRemoved] = useState<string[]>([]);

  // The free or discounted copies of a «buy N get M» offer, worked out by the database (the same function the order functions call), so
  // the totals shown here are the totals charged. A failed or missing answer simply means no offers; the server prices the order.
  const [cartOffers, setCartOffers] = useState<CartOffers>(NO_CART_OFFERS);
  const offerKey = useMemo(
    () => JSON.stringify(items.map((i) => [i.variant_id, i.quantity, i.price])) + (selectedCountry?.id ?? ''),
    [items, selectedCountry?.id],
  );
  useEffect(() => {
    if (items.length === 0) {
      setCartOffers(NO_CART_OFFERS);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const { data, error } = await supabase.rpc('apply_offers', {
          p_items: items.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity, unit_price: i.price })),
          p_channel: 'web',
          p_country: selectedCountry?.id ?? null,
        });
        if (cancelled) return;
        setCartOffers(error ? NO_CART_OFFERS : parseCartOffers(data));
      })();
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerKey]);

  // A signed-in customer's cart is also kept on their account, so the shop can remind them once by email if they leave books in it
  // (switched on in the dashboard; nothing is sent otherwise). The copy follows the cart a few seconds after it changes, is removed when
  // the cart empties during the visit (an order, or clearing it), and is not touched by a visit that starts with an empty cart (that may be
  // another device whose own cart is somewhere else). A failure is silent: the cart works the same without it.
  const { user } = useAuth();
  const hadItems = useRef(false);
  const savedKey = useMemo(() => `${user?.id ?? ''}|${savedCartKey(items)}`, [user?.id, items]);
  useEffect(() => {
    if (items.length > 0) hadItems.current = true;
    if (!user || !isSupabaseConfigured) return;
    if (items.length === 0 && !hadItems.current) return;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const row = savedCartOf(items, selectedCountry?.code ?? null);
          if (!row) await supabase.from('saved_carts').delete().eq('user_id', user.id);
          else await supabase.from('saved_carts').upsert({ user_id: user.id, ...row }, { onConflict: 'user_id' });
        } catch { /* the cart does not need its saved copy */ }
      })();
    }, 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  // A tab left open keeps its cart: look at the prices again when the customer comes back to it (offers start and end).
  const [priceTick, setPriceTick] = useState(0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setPriceTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  // Variant-id sets already reconciled, so this never loops on its own writes.
  const reconciledRef = useRef<string>('');

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  // The cart lives in localStorage and keeps whatever was in it when the item
  // was added. If a product is later deleted or deactivated, the stale row
  // survives here, the UI happily renders it, and checkout dies at the last
  // step with "لم نجد أي منتجات بهذه المعرّفات" — with no way for the customer
  // to tell which item is at fault. Reconcile against the public catalog and
  // drop what can no longer be bought, telling the customer what happened.
  useEffect(() => {
    const variantIds = items.map((item) => item.variant_id);
    if (variantIds.length === 0) return;

    const signature = [...variantIds].sort().join(',') + `|${priceTick}`;
    if (reconciledRef.current === signature) return;

    let cancelled = false;

    void (async () => {
      const { data, error } = await supabase
        .from('product_variants_public')
        .select('variant_id, price, old_price, country_id')
        .in('variant_id', variantIds);

      // Fail open: a network blip must never empty someone's cart.
      if (cancelled || error || !data) return;

      const liveIds = new Set(data.map((row) => row.variant_id as string));
      const missing = items.filter((item) => !liveIds.has(item.variant_id));

      // The price a book sells at now, and the price before its discount (a discount may have started or ended since it was added).
      const livePrice = new Map<string, number>();
      const liveWas = new Map<string, number | null>();
      for (const row of data as { variant_id: string; price: number | string | null; old_price?: number | string | null; country_id?: string | null }[]) {
        const price = Number(row.price);
        if (!Number.isFinite(price) || price <= 0) continue;
        if (!livePrice.has(row.variant_id) || (selectedCountry?.id && row.country_id === selectedCountry.id)) {
          livePrice.set(row.variant_id, price);
          const was = Number(row.old_price);
          liveWas.set(row.variant_id, Number.isFinite(was) && was > price ? was : null);
        }
      }

      reconciledRef.current = signature;
      const repriced = items.some(
        (item) => livePrice.has(item.variant_id) && (livePrice.get(item.variant_id) !== item.price || (liveWas.get(item.variant_id) ?? null) !== (item.compare_at ?? null)),
      );
      if (missing.length === 0 && !repriced) return;

      if (missing.length > 0) setUnavailableRemoved(missing.map((item) => item.title));
      setItems((prev) =>
        prev
          .filter((item) => liveIds.has(item.variant_id))
          .map((item) =>
            livePrice.has(item.variant_id)
              ? { ...item, price: livePrice.get(item.variant_id) as number, compare_at: liveWas.get(item.variant_id) ?? null }
              : item,
          ),
      );
    })();

    return () => { cancelled = true; };
  }, [items, priceTick]);

  const dismissUnavailableNotice = () => setUnavailableRemoved([]);

  const addToCart = (
    product: ProductItem,
    variant: ProductVariantItem,
    quantity = 1
  ) => {
    if (!variant.is_available) return;

    const currencySymbol = variant.currency_symbol || product.currency_symbol;
    const key = `${product.product_id}:${variant.variant_id}:${variant.country_code || product.country_code || currencySymbol}`;
    const requestedQuantity = clampQuantity(quantity, variant.is_digital, variant.available_stock);

    setItems((prev) => {
      const existing = prev.find((item) => item.key === key);

      if (existing) {
        return prev.map((item) =>
          item.key === key
            ? {
              ...item,
              title: product.title,
              variant_name: variant.variant_name,
              variant_type: variant.variant_type,
              price: variant.display_price,
              compare_at: variant.compare_at_price && variant.compare_at_price > variant.display_price ? variant.compare_at_price : null,
              image: product.cover_url,
              is_digital: variant.is_digital,
              available_stock: variant.available_stock,
              currency_symbol: currencySymbol,
              weight_kg: variant.weight_kg ?? null,
              quantity: clampQuantity(item.quantity + requestedQuantity, variant.is_digital, variant.available_stock),
            }
            : item
        );
      }

      return [
        {
          key,
          product_id: product.product_id,
          variant_id: variant.variant_id,
          title: product.title,
          variant_name: variant.variant_name,
          variant_type: variant.variant_type,
          price: variant.display_price,
          compare_at: variant.compare_at_price && variant.compare_at_price > variant.display_price ? variant.compare_at_price : null,
          quantity: requestedQuantity,
          image: product.cover_url,
          is_digital: variant.is_digital,
          available_stock: variant.available_stock,
          currency_symbol: currencySymbol,
          weight_kg: variant.weight_kg ?? null,
        },
        ...prev,
      ];
    });
  };

  const updateQuantity = (key: string, quantity: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? { ...item, quantity: clampQuantity(quantity, item.is_digital, item.available_stock) }
          : item
      )
    );
  };

  const removeFromCart = (key: string) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
  };

  const clearCart = () => setItems([]);

  const itemForVariant = (variantId: string) => items.find((item) => item.variant_id === variantId);

  const value = useMemo<CartContextValue>(() => {
    const listSubtotal = items.reduce(
      (acc, item) => acc + item.quantity * item.price,
      0
    );
    // never more than the books cost, whatever an out-of-date answer says
    const offerSavings = Math.min(listSubtotal, cartOffers.savings);
    const subtotal = listSubtotal - offerSavings;
    const belowPrice = items.reduce((acc, item) => acc + (item.compare_at && item.compare_at > item.price ? (item.compare_at - item.price) * item.quantity : 0), 0);
    const totalSaved = Math.round((belowPrice + offerSavings) * 100) / 100;
    const hasPhysicalItems = items.some((item) => !item.is_digital);
    const isEgypt = !selectedCountry || selectedCountry.code === 'EG';
    const freeShippingThreshold = isEgypt ? freeShippingThresholdValue : 0;
    const qualifiesForFreeShipping = isEgypt && freeShippingThresholdValue > 0 && subtotal >= freeShippingThresholdValue;
    const shipping = hasPhysicalItems && !qualifiesForFreeShipping ? shippingFlatRate : 0;
    const remainingForFreeShipping = isEgypt ? Math.max(0, freeShippingThresholdValue - subtotal) : 0;
    const total = subtotal + shipping;
    const currencySymbol = items[0]?.currency_symbol ?? 'ج.م';
    // Same per-item 0.3kg fallback the server uses (create-storefront-order /
    // initiate-paymob-payment) when a variant has no recorded weight — so
    // the real governorate-rate lookup (useShippingRate) queries the exact
    // weight the server will independently recompute and actually charge.
    const cartWeightKg = items.reduce(
      (acc, item) => (item.is_digital ? acc : acc + (item.weight_kg || 0.3) * item.quantity),
      0
    );

    return {
      items,
      count: items.reduce((acc, item) => acc + item.quantity, 0),
      subtotal,
      listSubtotal,
      offerSavings,
      totalSaved,
      offerUnits: cartOffers.offerUnits,
      couponBlockedBy: cartOffers.couponBlockedBy,
      appliedOffers: cartOffers.applied,
      shipping,
      total,
      currencySymbol,
      freeShippingThreshold,
      remainingForFreeShipping,
      freeShippingOffer,
      hasPhysicalItems,
      cartWeightKg,
      addToCart,
      itemForVariant,
      updateQuantity,
      removeFromCart,
      clearCart,
      unavailableRemoved,
      dismissUnavailableNotice,
    };
  }, [items, selectedCountry, shippingFlatRate, freeShippingThresholdValue, freeShippingOffer, unavailableRemoved, cartOffers]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return context;
}
