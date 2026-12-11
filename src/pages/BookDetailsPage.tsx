import { Heart, ShoppingBag, Sparkles, BookOpenText, X, Star, Tag, Layers, ChevronLeft, ChevronRight, Share2, QrCode, Smartphone } from 'lucide-react';
import AppDownloadLink from '@/components/AppDownloadLink';
import { Link, useParams } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ProductCard from '@/components/ProductCard';
import ProductReviews from '@/components/ProductReviews';
import TrustIcon from '@/components/TrustIcon';
import QuantitySelector from '@/components/QuantitySelector';
import {
  catalogPriceParts,
  formatMoney,
  useBundleContents,
  useProductDetails,
  useProductMetadata,
  useProductCategories,
  useProductImageGallery,
  useProductSeoVariants,
  useProductVariants,
  useRelatedProducts,
} from '@/hooks/useStorefront';
import { useHomeLayoutRows } from '@/hooks/useCatalogTree';
import { useDisplaySettings } from '@/hooks/useDisplaySettings';
import { useStockVisibility } from '@/hooks/useStockVisibility';
import { useLiveOffers } from '@/hooks/useOffers';
import { endsText, offerHeadline } from '@/lib/offers';
import { editionAvailability, lastCopiesNote } from '@/lib/stockVisibility';
import { isLowStock } from '@/lib/displaySettings';
import { physicalStock } from '@/lib/bookStock';
import { BOOK_RELATED_KEY, pageStripOf } from '@/lib/homeBlocks';
import { useWishlist } from '@/contexts/WishlistContext';
import { useCart } from '@/contexts/CartContext';
import { flyToCart } from '@/lib/flyToCart';
import { editionsLabel } from '@/lib/editions';
import { galleryFor } from '@/lib/productGallery';
import { bookShareUrl, shareBook } from '@/lib/share';
import BookQrDialog from '@/components/BookQrDialog';
import BookCover from '@/components/BookCover';
import ScrollRail from '@/components/ScrollRail';
import { siteOrigin, useSeo } from '@/hooks/useSeo';
import { DEFAULT_DESCRIPTION, bookSeo, physicalOfferFromVariants, titleFor } from '@/lib/seo';
import type { ProductVariantItem } from '@/types/store';

type DetailsTab = 'about' | 'specs' | 'reviews';

/* ────────────────────────────────────────────────────────────
   3D Book tilt — tracks mouse position over the gallery area
   and applies a CSS perspective rotation for a tactile feel.
   ──────────────────────────────────────────────────────────── */
function useBookTilt(ref: React.RefObject<HTMLElement | null>) {
  const [style, setStyle] = useState<React.CSSProperties>({});
  const rafId = useRef(0);

  const onMove = useCallback((e: MouseEvent) => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(rafId.current);
    rafId.current = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;  // 0…1
      const y = (e.clientY - rect.top) / rect.height;
      const rotateY = (x - 0.5) * -14;   // max ±7°
      const rotateX = (y - 0.5) * 10;    // max ±5°
      setStyle({
        transform: `perspective(900px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.02,1.02,1.02)`,
      });
    });
  }, [ref]);

  const onLeave = useCallback(() => {
    cancelAnimationFrame(rafId.current);
    setStyle({ transform: 'perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1,1,1)' });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.addEventListener('mousemove', onMove);
    el.addEventListener('mouseleave', onLeave);
    return () => {
      el.removeEventListener('mousemove', onMove);
      el.removeEventListener('mouseleave', onLeave);
      cancelAnimationFrame(rafId.current);
    };
  }, [ref, onMove, onLeave]);

  return style;
}

/* ────────────────────────────────────────────────────────────
   Page component
   ──────────────────────────────────────────────────────────── */
export default function BookDetailsPage() {
  const { productId } = useParams();
  const { data: product, isLoading } = useProductDetails(productId);
  const { data: metadata } = useProductMetadata(product?.product_id);
  const { data: variants = [], isLoading: variantsLoading } = useProductVariants(
    product?.product_id ?? productId
  );
  // Structured data reads the home market's copies, not the visitor's country (same as the server's HTML).
  const { data: seoVariants, isLoading: seoVariantsLoading } = useProductSeoVariants(
    product?.product_id ?? productId
  );
  // «كتب قد تعجبك»: shown, titled and counted as the dashboard says («الصفحة الرئيسية ← أشرطة الصفحات التانية»)
  const { data: layoutRows = [] } = useHomeLayoutRows();
  const liveOffers = useLiveOffers();
  const relatedStrip = pageStripOf(layoutRows, BOOK_RELATED_KEY);
  const relatedLimit = Math.min(Math.max(relatedStrip?.limit ?? 4, 1), 12);
  // what the owner chose to show on a book's page («تفاصيل العرض»)
  const display = useDisplaySettings();
  const showStockCount = useStockVisibility().web;
  const pageShow = display.page.show;
  const { data: related = [] } = useRelatedProducts(
    product?.category_slug,
    product?.product_id,
    relatedLimit,
  );
  // Every category the book is in (its own plus the extra ones it is also tagged into).
  const categories = useProductCategories(product);
  // Title, description, preview image and structured data for this book.
  // Nothing is written until the copies and prices have loaded, and the offer comes from the
  // home market's copies: a crawler that runs the page (from any country) would otherwise read
  // an offer-less Product here and drop the offer the server had sent
  // (Search Console: «يجب تحديد offers أو review أو aggregateRating»).
  useSeo(
    product
      ? seoVariantsLoading
        ? null
        : bookSeo(
          {
            id: product.id,
            title: product.title,
            author: product.author,
            description: product.description,
            coverUrl: product.cover_url,
            isbn: product.isbn,
            categoryName: product.category_name,
            categorySlug: product.category_slug,
            minPrice: product.min_price,
            maxPrice: product.max_price,
            currency: product.currency,
            inStock: seoVariants && seoVariants.length > 0 ? seoVariants.some((v) => v.is_available) : null,
            hasEbook: seoVariants && seoVariants.length > 0 ? seoVariants.some((v) => v.is_digital && v.is_available) : null,
            physicalOffer: seoVariants ? physicalOfferFromVariants(seoVariants, 'EG', product.currency) : null,
          },
          siteOrigin(),
        )
      : isLoading
        ? null
        : { title: titleFor('الكتاب غير موجود'), description: DEFAULT_DESCRIPTION, path: '/store/books', noindex: true },
  );
  const { data: galleryRows = [] } = useProductImageGallery(
    product?.product_id ?? productId
  );
  const isBundle = Boolean(product?.is_bundle);
  const { data: bundleContents = [], isLoading: bundleContentsLoading } = useBundleContents(
    product?.product_id,
    isBundle
  );

  const { isInWishlist, toggleWishlist } = useWishlist();
  const { addToCart } = useCart();

  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<DetailsTab>('about');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [addedToCart, setAddedToCart] = useState(false);

  const bookRef = useRef<HTMLDivElement>(null);
  const tiltStyle = useBookTilt(bookRef);

  // The chosen edition's own pictures when it has some; otherwise what the book has: the cover first,
  // then every picture (the cover may sit in the gallery too — it's shown once). Choosing another edition
  // changes the pictures, and the list keeps its identity while its content stays the same, so moving
  // between two editions that share the book's pictures doesn't send the viewer back to the first one.
  const pictures = product ? galleryFor(product.cover_url, galleryRows, product.images ?? [], selectedVariantId || null) : [];
  const picturesKey = pictures.join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const displayedImages = useMemo(() => pictures, [picturesKey]);

  const selectedVariant = useMemo<ProductVariantItem | null>(() => {
    return variants.find((item) => item.variant_id === selectedVariantId) ?? null;
  }, [variants, selectedVariantId]);

  useEffect(() => {
    setSelectedImage(displayedImages[0] ?? null);
    setLightboxImage(null);
  }, [displayedImages, product?.product_id]);

  useEffect(() => { setQuantity(1); }, [selectedVariantId]);

  // A bundle always has a copy selected (the first in stock, else the
  // first), so its books and price show straight away; so does a book sold
  // in one edition only, since there's nothing to choose. Selected even when
  // out of stock, so the button reads "غير متوفر" rather than
  // "اختر طبعة أولًا".
  useEffect(() => {
    if ((isBundle || variants.length === 1) && !selectedVariantId && variants.length > 0) {
      setSelectedVariantId((variants.find((v) => v.is_available) ?? variants[0]).variant_id);
    }
  }, [isBundle, selectedVariantId, variants]);

  // Each bundle copy has its own books.
  const shownBundleContents = useMemo(
    () => bundleContents.filter((item) => item.bundle_variant_id === selectedVariantId),
    [bundleContents, selectedVariantId]
  );

  // Lightbox keyboard: Escape closes, arrows walk the gallery. RTL keeps the
  // physical key meaning (Left = next in reading order) so it matches the
  // on-screen arrow placement.
  useEffect(() => {
    if (!lightboxImage) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setLightboxImage(null); return; }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const idx = displayedImages.indexOf(lightboxImage);
      if (idx === -1 || displayedImages.length < 2) return;
      const step = e.key === 'ArrowLeft' ? 1 : -1;
      const next = (idx + step + displayedImages.length) % displayedImages.length;
      setLightboxImage(displayedImages[next]);
      setSelectedImage(displayedImages[next]);
    };
    window.addEventListener('keydown', onKeyDown);
    // the page behind must not scroll while the overlay owns the viewport
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [lightboxImage, displayedImages]);

  const updateQuantity = (value: number) => {
    if (!selectedVariant || selectedVariant.is_digital) { setQuantity(1); return; }
    const max = selectedVariant.available_stock ?? value;
    setQuantity(Math.max(1, Math.min(Math.floor(value || 1), max)));
  };

  const handleAddToCart = () => {
    if (!selectedVariant) return;
    addToCart(product!, selectedVariant, selectedVariant.is_digital ? 1 : quantity);
    flyToCart(bookRef.current);
    setAddedToCart(true);
    setTimeout(() => setAddedToCart(false), 1800);
  };

  if (isLoading) return <div className="bk3-loading"><div className="bk3-loading__book" /><div className="bk3-loading__lines"><span /><span /><span /></div></div>;

  if (!product) {
    return (
      <div className="page-card bk-not-found">
        <h1>الكتاب غير موجود</h1>
        <p>قد يكون هذا الكتاب غير متاح في الدولة الحالية أو تم حذفه من العرض.</p>
        <Link to="/books" className="primary-button">العودة للكتب</Link>
      </div>
    );
  }

  const wished = isInWishlist(product.id);
  // "عدة خيارات" for a book in several editions, nothing for a book in one.
  const manyEditions = editionsLabel(variants.length || product.variant_count);
  const categoryLabel = product.category_name || product.category?.name || 'غير محدد';
  const canAddToCart = Boolean(selectedVariant?.is_available);
  const listPrice = catalogPriceParts(product);
  const mainImage = selectedImage || product.cover_url || null;
  const descriptionText = product.description ||
    display.page.description ||
    'هذا الإصدار مصمم بعناية ليمنح القارئ تجربة قراءة مريحة، مع عرض واضح ونسخ متعددة تناسب الاستخدامات المختلفة.';
  // «باقي X نسخ فقط»: the copy chosen, or all the paper copies together before one is chosen
  const stockLeft = selectedVariant
    ? (selectedVariant.is_digital || !selectedVariant.is_available ? null : selectedVariant.available_stock ?? null)
    : physicalStock(variants);
  const showStockHint = pageShow.stockHint.web && isLowStock(stockLeft, display.card.lowStockAt);

  return (
    <div className="bk3-page">

      {/* ── Breadcrumb ─── */}
      <nav className="bk3-crumbs" style={{ '--i': 0 } as React.CSSProperties}>
        <Link to="/">الرئيسية</Link>
        <span className="bk3-crumbs__sep" />
        <Link to="/books">الكتب</Link>
        {product.category_slug && (
          <>
            <span className="bk3-crumbs__sep" />
            <Link to={`/books?category=${product.category_slug}`}>{categoryLabel}</Link>
          </>
        )}
        <span className="bk3-crumbs__sep" />
        <strong>{product.title}</strong>
      </nav>

      {/* ── Hero section: 3D Book + Info ─── */}
      <section className="bk3-hero">

        {/* 3D Book */}
        <div className="bk3-book-wrap" style={{ '--i': 1 } as React.CSSProperties}>
          <div className="bk3-book-scene" ref={bookRef}>
            {/* Ambient glow */}
            <div className="bk3-glow" />

            <button
              type="button"
              className="bk3-book"
              style={tiltStyle}
              onClick={() => mainImage && setLightboxImage(mainImage)}
              disabled={!mainImage}
            >
              {/* Spine */}
              <div className="bk3-book__spine" />
              {/* Cover */}
              <div className="bk3-book__cover">
                {mainImage ? (
                  <img src={mainImage} alt={product.title} />
                ) : (
                  <BookCover title={product.title} author={product.author} />
                )}
              </div>
              {/* Pages edge */}
              <div className="bk3-book__pages" />
            </button>

            {/* Floating particles */}
            <div className="bk3-particles" aria-hidden="true">
              <span /><span /><span /><span /><span /><span />
            </div>
          </div>

          {/* Thumbnails — scrolls rather than truncating: books carry many
              images, and the old `.slice(0, 5)` silently hid the rest. */}
          {displayedImages.length > 1 && (
            <ScrollRail ariaLabel={`صور ${product.title}`} className="bk3-thumbs-rail">
              {displayedImages.map((img, i) => (
                <button
                  key={img}
                  type="button"
                  className={`bk3-thumb ${img === mainImage ? 'bk3-thumb--on' : ''}`}
                  onClick={() => setSelectedImage(img)}
                  aria-label={`عرض الصورة ${i + 1} من ${displayedImages.length}`}
                  aria-current={img === mainImage}
                >
                  <img src={img} alt="" loading="lazy" />
                </button>
              ))}
            </ScrollRail>
          )}
        </div>

        {/* Info panel */}
        <div className="bk3-info">

          {/* Category + wishlist */}
          <div className="bk3-info__top" style={{ '--i': 2 } as React.CSSProperties}>
            <div className="bk3-cats" data-testid="book-categories">
              {(categories.length > 0 ? categories : [{ id: product.category_slug ?? '', name: categoryLabel, slug: product.category_slug ?? '' }]).map((category) => (
                <Link key={category.id || 'none'} to={`/books?category=${category.slug}`} className="bk3-cat">
                  <Tag size={11} />
                  {category.name}
                </Link>
              ))}
            </div>
            <div className="bk3-info__acts">
              <button
                type="button"
                className={`bk3-heart ${wished ? 'bk3-heart--on' : ''}`}
                onClick={() => toggleWishlist(product.id)}
                aria-label={wished ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
              >
                <Heart size={16} fill={wished ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                className="bk3-heart bk3-share"
                onClick={() => void shareBook({ id: product.id, title: product.title })}
                aria-label={`مشاركة رابط ${product.title}`}
              >
                <Share2 size={16} />
              </button>
              <button
                type="button"
                className="bk3-heart bk3-share"
                onClick={() => setQrOpen(true)}
                aria-label={`عرض رمز QR لكتاب ${product.title}`}
                aria-haspopup="dialog"
                data-testid="book-qr-button"
              >
                <QrCode size={16} />
              </button>
            </div>
          </div>

          {/* Title */}
          <h1 className="bk3-title" style={{ '--i': 3 } as React.CSSProperties}>
            {product.title}
          </h1>

          {/* Author */}
          <p className="bk3-author" style={{ '--i': 4 } as React.CSSProperties}>
            <BookOpenText size={14} />
            {product.author}
          </p>

          {/* Rating — real average from product_reviews, not a fabricated
              number. No reviews yet is a real, expected state: shown as
              a plain prompt instead of a fake star row. */}
          <button
            type="button"
            className="bk3-rating"
            style={{ '--i': 5 } as React.CSSProperties}
            onClick={() => setActiveTab('reviews')}
          >
            {product.rating != null ? (
              <>
                <div className="bk3-stars">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Star key={i} size={13} fill={i <= Math.round(product.rating!) ? 'currentColor' : 'none'} />
                  ))}
                </div>
                <span className="bk3-rating__val">{product.rating}</span>
                <span className="bk3-rating__lbl">
                  ({product.reviews_count.toLocaleString('ar-EG')} {product.reviews_count === 1 ? 'تعليق' : product.reviews_count === 2 ? 'تعليقان' : product.reviews_count <= 10 ? 'تعليقات' : 'تعليقًا'})
                </span>
              </>
            ) : (
              <span className="bk3-rating__lbl">{isBundle ? 'كن أول من يعلّق على هذه المجموعة' : 'كن أول من يعلّق على هذا الكتاب'}</span>
            )}
          </button>

          {/* Price */}
          <div className="bk3-price" style={{ '--i': 6 } as React.CSSProperties}>
            {selectedVariant ? (
              <>
                {selectedVariant.compare_at_price ? (
                  <del className="price-was">{formatMoney(selectedVariant.compare_at_price, selectedVariant.currency_symbol)}</del>
                ) : null}
                <strong key={selectedVariantId}>
                  {formatMoney(selectedVariant.display_price, selectedVariant.currency_symbol)}
                </strong>
              </>
            ) : (
              <>
                {listPrice.prefix ? <small className="bk3-price__from">{listPrice.prefix}</small> : null}
                {listPrice.was ? <del className="price-was">{listPrice.was}</del> : null}
                <strong key="range">{listPrice.now}</strong>
              </>
            )}
          </div>

          {/* The offers on now that cover this book («إدارة الكوبونات والخصم»): the price above already has the percentage / amount in it. */}
          {(liveOffers.get(product.product_id) ?? []).length > 0 ? (
            <ul className="bk3-offers" data-testid="book-offers" style={{ '--i': 6 } as React.CSSProperties}>
              {(liveOffers.get(product.product_id) ?? []).map((o) => (
                <li key={o.id} data-testid="book-offer">
                  <b>{o.name}</b>
                  <span>{offerHeadline(o, selectedVariant?.currency_symbol ?? product.currency_symbol ?? 'ج.م')}</span>
                  {endsText(o.endsAt) ? <small>{endsText(o.endsAt)}</small> : null}
                  {!o.allowCoupon ? <small data-testid="book-offer-no-coupon">لا يُجمع مع كود خصم</small> : null}
                  {o.kind === 'buy_get' && o.buyQty && o.getQty && selectedVariant && !selectedVariant.is_digital && selectedVariant.is_available
                    && (selectedVariant.available_stock == null || selectedVariant.available_stock >= o.buyQty + o.getQty) ? (
                    <button
                      type="button"
                      className="bk3-offers__add"
                      data-testid="book-offer-add"
                      onClick={() => {
                        addToCart(product!, selectedVariant, o.buyQty! + o.getQty!);
                        flyToCart(bookRef.current);
                      }}
                    >
                      أضف {o.buyQty + o.getQty} نسخ{' '}
                      {o.getDiscount >= 100 ? 'وخد الأخيرة مجانًا' : `وخد ${o.getQty === 1 ? 'واحدة' : `${o.getQty}`} بخصم ${o.getDiscount}٪`}
                      {' '}(وفّر {Math.round(o.getQty * selectedVariant.display_price * Math.min(100, o.getDiscount)) / 100} {selectedVariant.currency_symbol})
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {showStockHint ? (
            <p className="bk3-stock-hint" data-testid="book-stock-hint" style={{ '--i': 6 } as React.CSSProperties}>
              {lastCopiesNote(Number(stockLeft), showStockCount)}
            </p>
          ) : null}

          {/* A bundle's struck-through price is its books bought one by one
              (kept in sync by the database), so the difference is a real saving. */}
          {isBundle &&
            selectedVariant?.compare_at_price &&
            selectedVariant.compare_at_price > selectedVariant.display_price && (
              <p className="bk3-save" style={{ '--i': 6 } as React.CSSProperties}>
                وفّر {formatMoney(selectedVariant.compare_at_price - selectedVariant.display_price, selectedVariant.currency_symbol)}
                {' '}({Math.round((1 - selectedVariant.display_price / selectedVariant.compare_at_price) * 100)}٪) عن شراء الكتب منفردة
              </p>
            )}

          {/* Description */}
          <p className="bk3-desc" style={{ '--i': 7 } as React.CSSProperties}>{descriptionText}</p>

          {/* ── Variant selector (a bundle with one copy skips it: that copy
              is pre-selected and its books below say what it is) ─── */}
          {(!isBundle || variants.length > 1) && (
          <div className="bk3-variants" style={{ '--i': 8 } as React.CSSProperties}>
            <div className="bk3-variants__hd">
              <Layers size={14} />
              <span>اختر الطبعة</span>
              {variantsLoading ? <small>...</small> : manyEditions ? <small>{manyEditions}</small> : null}
            </div>
            <div className="bk3-variants__grid">
              {variants.map((v) => (
                <button
                  key={v.variant_id}
                  type="button"
                  className={`bk3-var ${v.variant_id === selectedVariant?.variant_id ? 'bk3-var--on' : ''}`}
                  onClick={() => setSelectedVariantId(v.variant_id)}
                  disabled={!v.is_available}
                >
                  <span className="bk3-var__name">{v.variant_name}</span>
                  <b className="bk3-var__price">{formatMoney(v.display_price, v.currency_symbol)}</b>
                  <small className="bk3-var__avail">
                    {editionAvailability(v, showStockCount)}
                  </small>
                </button>
              ))}
              {!variantsLoading && variants.length === 0 && (
                <p className="bk3-variants__empty">لا توجد طبعات متاحة حاليًا.</p>
              )}
            </div>
          </div>
          )}

          {/* ── Bundle contents: the books in the selected copy ─── */}
          {isBundle && (
            <div className="bk3-bundle" style={{ '--i': 8 } as React.CSSProperties}>
              <div className="bk3-variants__hd">
                <Layers size={14} />
                <span>{variants.length > 1 && selectedVariant ? `محتويات ${selectedVariant.variant_name}` : 'محتويات المجموعة'}</span>
                <small>
                  {bundleContentsLoading
                    ? '...'
                    : shownBundleContents.length === 2
                      ? 'كتابين'
                      : `${shownBundleContents.length.toLocaleString('ar-EG')} ${shownBundleContents.length >= 3 && shownBundleContents.length <= 10 ? 'كتب' : 'كتاب'}`}
                </small>
              </div>
              <ul className="bk3-bundle__list">
                {shownBundleContents.map((item) => {
                  const body = (
                    <>
                      <span className="bk3-bundle__cover">
                        {item.cover_url ? <img src={item.cover_url} alt="" loading="lazy" /> : <BookOpenText size={16} />}
                      </span>
                      <span className="bk3-bundle__text">
                        <b>{item.title}</b>
                        {item.variant_name && <small>{item.variant_name}</small>}
                      </span>
                      {item.quantity > 1 && <span className="bk3-bundle__qty">× {item.quantity}</span>}
                    </>
                  );
                  return (
                    <li key={item.variant_id}>
                      {item.is_active ? (
                        <Link to={`/book/${item.product_id}`} className="bk3-bundle__item">{body}</Link>
                      ) : (
                        <div className="bk3-bundle__item">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* ── Buybox ─── */}
          <div className="bk3-buy" style={{ '--i': 9 } as React.CSSProperties}>
            {/* A bundle is pre-selected even when out of stock (see above),
                so only offer a quantity when there's something to buy. */}
            {selectedVariant && !selectedVariant.is_digital && selectedVariant.is_available && (
              <div className="bk3-buy__qty">
                <QuantitySelector value={quantity} onChange={updateQuantity} max={selectedVariant.available_stock} />
              </div>
            )}
            {selectedVariant?.is_digital && (
              <span className="bk3-chip bk3-chip--digital">
                <Sparkles size={13} /> نسخة رقمية
              </span>
            )}
            {/* A digital book is never downloaded from the website: it is read inside the app, signed in with the buying account */}
            {selectedVariant?.is_digital && (
              <p className="bk3-digital-note" data-testid="book-digital-note">
                <Smartphone size={15} aria-hidden="true" />
                <span className="digital-note__text">
                  النسخة الرقمية تُقرأ داخل تطبيق دار الفتح فقط، وبنفس حسابك الذي اشتريت به. لا يوجد تحميل من الموقع. ويمكنك تحميل التطبيق من هنا لقراءة كتابك.
                  <AppDownloadLink />
                </span>
              </p>
            )}
            {!selectedVariant && (
              <span className="bk3-chip bk3-chip--muted">اختر طبعة لتحديد الكمية</span>
            )}

            <button
              type="button"
              className={`bk3-cart-btn ${addedToCart ? 'bk3-cart-btn--done' : ''}`}
              data-ab-btn="add_to_cart"
              disabled={!canAddToCart}
              onClick={handleAddToCart}
            >
              <ShoppingBag size={17} />
              <span>
                {addedToCart
                  ? 'تمت الإضافة ✓'
                  : !selectedVariant
                    ? 'اختر طبعة أولًا'
                    : canAddToCart
                      ? 'أضف إلى السلة'
                      : 'غير متوفر'}
              </span>
            </button>

            <button
              type="button"
              className={`bk3-wish-btn ${wished ? 'bk3-wish-btn--on' : ''}`}
              onClick={() => toggleWishlist(product.id)}
            >
              <Heart size={15} fill={wished ? 'currentColor' : 'none'} />
              {wished ? 'محفوظ في المفضلة' : 'أضف للمفضلة'}
            </button>
          </div>

          {/* Trust: the badges are written in the dashboard (تفاصيل العرض); the editions note stays with them */}
          {pageShow.trust.web && (display.page.trust.length > 0 || manyEditions) ? (
            <div className="bk3-trust" style={{ '--i': 10 } as React.CSSProperties} data-testid="book-trust">
              {display.page.trust.map((item, i) => (
                <div key={`${item.icon}-${i}`} className="bk3-trust__i"><TrustIcon name={item.icon} /><span>{item.text}</span></div>
              ))}
              {manyEditions ? <div className="bk3-trust__i"><BookOpenText size={14} /><span>{manyEditions}</span></div> : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* ── Tabs ─── */}
      <section className="bk3-details" style={{ '--i': 11 } as React.CSSProperties}>
        <div className="bk3-tab-nav">
          {(['about', 'specs', 'reviews'] as DetailsTab[]).map((tab) => (
            <button
              key={tab}
              type="button"
              className={`bk3-tab ${activeTab === tab ? 'bk3-tab--on' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === 'about' ? (isBundle ? 'نبذة عن المجموعة' : 'نبذة عن الكتاب') : tab === 'specs' ? 'المواصفات' : 'التعليقات'}
              {tab === 'reviews' && product.reviews_count > 0 && ` (${product.reviews_count})`}
            </button>
          ))}
        </div>

        <div className="bk3-tab-body">
          {activeTab === 'about' && (
            <div className="bk3-about"><p>{descriptionText}</p></div>
          )}
          {activeTab === 'specs' && (
            <dl className="bk3-specs">
              <div className="bk3-specs__r"><dt>المؤلف</dt><dd>{product.author}</dd></div>
              {pageShow.publisher.web && <div className="bk3-specs__r" data-spec="publisher"><dt>الناشر</dt><dd>{metadata?.publisher?.trim() || '—'}</dd></div>}
              {pageShow.pages.web && <div className="bk3-specs__r" data-spec="pages"><dt>عدد الصفحات</dt><dd>{metadata?.page_count != null ? `${metadata.page_count} صفحة` : '—'}</dd></div>}
              {pageShow.year.web && <div className="bk3-specs__r" data-spec="year"><dt>سنة النشر</dt><dd>{metadata?.publication_year ?? '—'}</dd></div>}
              {pageShow.category.web && (
                <div className="bk3-specs__r" data-spec="category">
                  <dt>{categories.length > 1 ? 'التصنيفات' : 'التصنيف'}</dt>
                  <dd>{categories.length > 0 ? categories.map((c) => c.name).join('، ') : categoryLabel}</dd>
                </div>
              )}
              {pageShow.type.web && <div className="bk3-specs__r" data-spec="type"><dt>نوع المنتج</dt><dd>{isBundle ? 'مجموعة كتب' : product.type || 'كتاب'}</dd></div>}
              {isBundle ? (
                <div className="bk3-specs__r">
                  <dt>عدد الكتب</dt>
                  <dd>{shownBundleContents.reduce((sum, item) => sum + item.quantity, 0) || '—'}</dd>
                </div>
              ) : manyEditions && pageShow.editions.web ? (
                <div className="bk3-specs__r" data-spec="editions"><dt>الطبعات</dt><dd>{manyEditions}</dd></div>
              ) : null}
              {selectedVariant && pageShow.editions.web && (
                <div className="bk3-specs__r">
                  <dt>الطبعة المختارة</dt>
                  <dd>{selectedVariant.variant_name}</dd>
                </div>
              )}
              {pageShow.weight.web && (() => {
                // Weight drives the real shipping cost (governorate + weight
                // rate table), so this needs to be visible even before the
                // customer has clicked a specific copy — not gated behind
                // "الطبعة المختارة" above, which only ever shows post-pick.
                if (selectedVariant && !selectedVariant.is_digital && selectedVariant.weight_kg != null) {
                  return (
                    <div className="bk3-specs__r" data-spec="weight">
                      <dt>الوزن</dt>
                      <dd>{selectedVariant.weight_kg} كجم</dd>
                    </div>
                  );
                }
                const physicalWeights = variants
                  .filter((v) => !v.is_digital && v.weight_kg != null)
                  .map((v) => v.weight_kg as number);
                if (physicalWeights.length === 0) return null;
                const min = Math.min(...physicalWeights);
                const max = Math.max(...physicalWeights);
                const label = min === max ? `${min} كجم` : `${min}–${max} كجم حسب الطبعة`;
                return (
                  <div className="bk3-specs__r" data-spec="weight">
                    <dt>الوزن</dt>
                    <dd>{label}</dd>
                  </div>
                );
              })()}
            </dl>
          )}
          {activeTab === 'reviews' && <ProductReviews productId={product.product_id} />}
        </div>
      </section>

      {/* ── Related ─── */}
      {related.length > 0 && relatedStrip?.visible !== false && (
        <section className="bk3-related" style={{ '--i': 12 } as React.CSSProperties} data-testid="book-related">
          <h2 className="bk3-related__hd">{relatedStrip?.title ?? 'كتب قد تعجبك'}</h2>
          <div className="bk3-related__grid">
            {related.slice(0, relatedLimit).map((item) => (
              <ProductCard key={item.product_id} product={item} />
            ))}
          </div>
        </section>
      )}

      {qrOpen && (
        <BookQrDialog url={bookShareUrl(product.id)} title={product.title} onClose={() => setQrOpen(false)} />
      )}

      {/* ── Lightbox — a gallery, not a single frame: the open image can be
             panned when it overflows, and stepped through when the book has
             more than one image. ─── */}
      {lightboxImage && (() => {
        const idx = displayedImages.indexOf(lightboxImage);
        const many = displayedImages.length > 1;
        const step = (dir: 1 | -1) => {
          if (idx === -1) return;
          const next = (idx + dir + displayedImages.length) % displayedImages.length;
          setLightboxImage(displayedImages[next]);
          setSelectedImage(displayedImages[next]);
        };
        return (
          <div
            className="bk3-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={`صورة ${product.title}`}
            onClick={() => setLightboxImage(null)}
          >
            <button
              type="button"
              className="bk3-lightbox__close"
              onClick={() => setLightboxImage(null)}
              aria-label="إغلاق"
            >
              <X size={22} />
            </button>

            {many && (
              <>
                <button
                  type="button"
                  className="bk3-lightbox__nav bk3-lightbox__nav--prev"
                  onClick={(e) => { e.stopPropagation(); step(-1); }}
                  aria-label="الصورة السابقة"
                >
                  <ChevronRight size={26} />
                </button>
                <button
                  type="button"
                  className="bk3-lightbox__nav bk3-lightbox__nav--next"
                  onClick={(e) => { e.stopPropagation(); step(1); }}
                  aria-label="الصورة التالية"
                >
                  <ChevronLeft size={26} />
                </button>
              </>
            )}

            {/* own scroll container so a tall image can be read top to bottom
                instead of being squeezed to fit */}
            <div className="bk3-lightbox__stage" onClick={(e) => e.stopPropagation()}>
              <img src={lightboxImage} alt={product.title} />
            </div>

            {many && (
              <p className="bk3-lightbox__count" aria-live="polite">
                {idx + 1} / {displayedImages.length}
              </p>
            )}
          </div>
        );
      })()}
    </div>
  );
}
