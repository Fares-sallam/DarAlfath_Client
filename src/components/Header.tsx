import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, Globe2, Heart, Menu, Moon, ShoppingBag, Sun, UserRound, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import Logo from '@/components/Logo';
import LiveSearch from '@/components/LiveSearch';
import CurrentLink from '@/components/CurrentLink';
import MobileMenu from '@/components/MobileMenu';
import SiteNav from '@/components/SiteNav';
import { pickScale } from '@/lib/fitNav';
import { linkIsCurrent } from '@/lib/navActive';
import { useCountry } from '@/contexts/CountryContext';
import { useWishlist } from '@/contexts/WishlistContext';
import { useCart } from '@/contexts/CartContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useAllCategoryNames, useHeaderNav, useProductExtraCategorySlugs, useProducts, useSeries } from '@/hooks/useStorefront';
import { useCatalogNodes, useProductNodeLinks, useWebMenuItems } from '@/hooks/useCatalogTree';
import { HEADER_NAV_FIXED, resolveHeaderNav, seriesIdOf } from '@/lib/headerNav';
import { buildMenuView } from '@/lib/menuView';
import type { StoreSettings } from '@/types/store';

const navItems = [
  { label: 'الرئيسية', to: '/' },
  { label: 'الكتب', to: '/books' },
  { label: 'سياستنا', to: '/policies' },
  { label: 'تواصل معنا', to: '/contact' },
];

// Pages the phone menu keeps reaching when the dashboard's menu map is what it shows (the map has its own home and contact
// entries, and the computer's top menu has no «الكتب»/«سياستنا»/«التصنيفات» row: these stay as a short list under it).
const quickLinks = [
  { label: 'الكتب', to: '/books' },
  { label: 'التصنيفات', to: '/categories' },
  { label: 'سياستنا', to: '/policies' },
];

export default function Header({ settings }: { settings: StoreSettings }) {
  const location = useLocation();
  const { countries, selectedCountry, setSelectedCountryById } = useCountry();
  const { count: wishlistCount } = useWishlist();
  const { count: cartCount } = useCart();
  const { user } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { data: products = [], isLoading: loadingProducts } = useProducts();
  const { data: extraCategorySlugs } = useProductExtraCategorySlugs();
  const { data: allSeries = [] } = useSeries();
  const { data: allCategoryNames } = useAllCategoryNames();
  const { data: savedHeaderNav } = useHeaderNav();
  const { data: menuItems = [], isLoading: loadingMenu } = useWebMenuItems();
  const { data: catalogNodes = [], isLoading: loadingNodes } = useCatalogNodes();
  const { data: nodeLinks = [], isLoading: loadingLinks } = useProductNodeLinks();
  const [query, setQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  // The menu the dashboard lays out in «خريطة العرض» (menus inside menus, groups, links). Until it has loaded, the
  // three fixed links are all there is (as before); if it can't be read or is empty, the older series menus are drawn.
  const treeLoading = loadingMenu || loadingNodes || loadingLinks || loadingProducts;
  const treeMenu = useMemo(
    () => (treeLoading ? [] : buildMenuView(menuItems, catalogNodes, nodeLinks, products)),
    [treeLoading, menuItems, catalogNodes, nodeLinks, products],
  );

  // Close mobile menu on route change
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  // Opening the phone menu reads the dashboard's menu map again, so what was changed there is what shows (the computer's menu
  // re-reads it on its own schedule; a phone is often opened after a long time in the background).
  const queryClient = useQueryClient();
  useEffect(() => {
    if (mobileOpen) void queryClient.invalidateQueries({ queryKey: ['menu-items-web'] });
  }, [mobileOpen, queryClient]);

  // The paths the map already links to at its top level, so the short list below it doesn't repeat them
  const mapPaths = useMemo(() => new Set(treeMenu.filter((e) => e.to && !e.external).map((e) => e.to as string)), [treeMenu]);

  // Lock body scroll while drawer is open
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  const currentCountryLabel = useMemo(
    () => `${selectedCountry?.name ?? 'مصر'} — ${selectedCountry?.currency_symbol ?? 'ج.م'}`,
    [selectedCountry]
  );

  // Top nav = the real book_series rows (سلسلة الفتح الرباني، قصص وموسوعات...),
  // each expanding to the categories its own member products fall under (primary
  // category or any additional one — same multi-category matching used
  // everywhere else). Mirrors a reference layout the user pointed at: series
  // as the top level, categories nested under each, books nested under those
  // (the existing .nav-dropdown__submenu flyout, unchanged). A series with no
  // categorized products yet just doesn't render — nothing to show under it.
  const seriesMenu = useMemo(() => {
    return allSeries
      .map((series) => {
        const memberIds = new Set(series.product_ids ?? []);
        const memberProducts = products.filter((p) => memberIds.has(p.product_id));

        const catMap = new Map<string, { slug: string; name: string; products: typeof products }>();
        for (const product of memberProducts) {
          const slugs = new Set<string>();
          if (product.category_slug) slugs.add(product.category_slug);
          const extra = extraCategorySlugs?.get(product.product_id);
          if (extra) for (const slug of extra) slugs.add(slug);

          for (const slug of slugs) {
            if (!catMap.has(slug)) {
              // A product's own category_name only describes its PRIMARY
              // category — for a slug reached via its additional categories,
              // resolve the display name from the real categories table
              // (allCategoryNames), not the primary-derived `categories`
              // list below, which never sees a category that's only ever
              // used as someone's ADDITIONAL category.
              const name = (product.category_slug === slug
                ? product.category_name
                : allCategoryNames?.get(slug)) ?? slug;
              catMap.set(slug, { slug, name, products: [] });
            }
            catMap.get(slug)!.products.push(product);
          }
        }

        const categoryList = Array.from(catMap.values())
          .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
          .map((c) => ({
            slug: c.slug,
            name: c.name,
            count: c.products.length,
            preview: c.products.slice(0, 5),
          }));

        return { id: series.id, name: series.name, categories: categoryList };
      })
      .filter((series) => series.categories.length > 0);
  }, [allSeries, products, extraCategorySlugs, allCategoryNames]);

  // The bar's order and which items show come from the dashboard (إدارة الإعلانات والأشرطة →
  // شريط القائمة). A series still needs books with categories to appear (see above).
  type SeriesMenuItem = (typeof seriesMenu)[number];
  type BarItem =
    | { kind: 'link'; key: string; label: string; to: string }
    | { kind: 'series'; key: string; series: SeriesMenuItem };
  const barItems = useMemo((): BarItem[] => {
    const byId = new Map(seriesMenu.map((s) => [s.id, s]));
    const items: BarItem[] = [];
    for (const entry of resolveHeaderNav(savedHeaderNav, allSeries.map((s) => s.id))) {
      if (!entry.visible) continue;
      const sid = seriesIdOf(entry.key);
      if (sid) {
        const series = byId.get(sid);
        if (series) items.push({ kind: 'series', key: entry.key, series });
        continue;
      }
      const fixed = HEADER_NAV_FIXED[entry.key as keyof typeof HEADER_NAV_FIXED];
      if (fixed) items.push({ kind: 'link', key: entry.key, ...fixed });
    }
    return items;
  }, [savedHeaderNav, allSeries, seriesMenu]);

  // A category's book list opens beside its menu, to the left of it. For the
  // last series in the row there isn't room (the list ends up past the edge
  // of the screen, even while hidden, and the page scrolls sideways), so
  // those lists open on the right instead. Measured, because it depends on
  // how many series there are and how wide the screen is.
  const navRef = useRef<HTMLDivElement>(null);
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  // Menus too long to hang to the left of their entry (the entry is near the left end of the row) hang to the right of it instead.
  const [menuFlipped, setMenuFlipped] = useState<ReadonlySet<string>>(new Set());

  // The row stays on one line however many entries there are: type, padding and gaps shrink together until it fits
  // (see fitNav.ts). Declared before the measuring below so the flyouts are placed against the final sizes.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const fit = () => {
      pickScale(
        (scale) => nav.style.setProperty('--nav-scale', String(scale)),
        // only the entries themselves count: the menus hanging from them are hidden and may reach past the row without being in the way
        () => {
          const row = nav.getBoundingClientRect();
          return [...nav.children].every((child) => {
            const box = child.getBoundingClientRect();
            return box.left >= row.left - 1 && box.right <= row.right + 1;
          });
        },
      );
    };
    fit();
    window.addEventListener('resize', fit);
    // Web fonts change the row's widths once they arrive.
    void document.fonts?.ready.then(fit);
    return () => window.removeEventListener('resize', fit);
  }, [barItems, treeMenu, treeLoading]);
  useLayoutEffect(() => {
    const FLYOUT = 270 + 8; // .nav-dropdown__submenu width + gap
    const measure = () => {
      const next = new Set<string>();
      const nextMenu = new Set<string>();
      const rowLeft = navRef.current?.getBoundingClientRect().left ?? 0;
      navRef.current?.querySelectorAll<HTMLElement>('.nav-dropdown[data-series]').forEach((dropdown) => {
        const menu = dropdown.querySelector<HTMLElement>('.nav-dropdown__menu');
        if (!menu) return;
        // the menu hangs from the entry's right edge toward the left; when that reaches past the row, it hangs from the left edge instead
        // (worked out from the entry, not from where the menu is now, so the answer does not depend on the last one)
        const entry = dropdown.getBoundingClientRect();
        const hangsRight = entry.right - menu.offsetWidth < rowLeft - 1;
        if (hangsRight) nextMenu.add(dropdown.dataset.series!);
        const left = hangsRight ? entry.left : entry.right - menu.offsetWidth;
        const right = left + menu.offsetWidth;
        // every flyout that opens one after another from this menu needs room on the same side
        const need = FLYOUT * Math.max(1, Number(dropdown.dataset.flyouts ?? 1));
        const rightRoom = document.documentElement.clientWidth - right;
        if (left < need && rightRoom > left) next.add(dropdown.dataset.series!);
      });
      setFlipped((prev) => (prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next));
      setMenuFlipped((prev) => (prev.size === nextMenu.size && [...nextMenu].every((id) => prev.has(id)) ? prev : nextMenu));
    };
    measure();
    window.addEventListener('resize', measure);
    // Web fonts change the row's widths once they arrive.
    void document.fonts?.ready.then(measure);
    return () => window.removeEventListener('resize', measure);
  }, [barItems, treeMenu]);

  return (
    <header className="site-header">
      <div className="container site-header__main">
        <Logo disableLink={false} />

        <LiveSearch value={query} onChange={setQuery} placeholder="ابحث عن كتاب، مؤلف، أو تصنيف..." />

        <div className="site-header__actions">
          <div className="country-switcher desktop-only">
            <Globe2 size={16} />
            <select value={selectedCountry?.id ?? ''} onChange={(event) => setSelectedCountryById(event.target.value)} aria-label="اختر الدولة">
              {countries.map((country) => <option key={country.id} value={country.id}>{country.name} — {country.currency_symbol}</option>)}
            </select>
            <span className="country-switcher__label">{currentCountryLabel}</span>
          </div>

          <Link to="/wishlist" className="header-chip desktop-only">
            <Heart size={17} /><span>المفضلة</span>{wishlistCount ? <b>{wishlistCount}</b> : null}
          </Link>

          <Link to="/cart" className="header-chip">
            <ShoppingBag size={17} /><span className="desktop-only">السلة</span>{cartCount ? <b>{cartCount}</b> : null}
          </Link>

          <Link to="/account" className="header-chip header-chip--filled desktop-only">
            <UserRound size={17} /><span>{user ? 'حسابي' : 'دخول'}</span>
          </Link>

          <button
            onClick={toggleTheme}
            className="theme-toggle-btn desktop-only"
            aria-label={isDark ? 'تفعيل الوضع المضيء' : 'تفعيل الوضع الداكن'}
            title={isDark ? 'الوضع المضيء' : 'الوضع الداكن'}
          >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {/* Hamburger — mobile only */}
          <button
            className="hamburger-btn"
            onClick={() => setMobileOpen(true)}
            aria-label="فتح القائمة"
          >
            <Menu size={22} />
          </button>
        </div>
      </div>

      {/* Desktop nav — الرئيسية/الكتب as plain links, then one
          dropdown per series (سلسلة الفتح الرباني، قصص وموسوعات...), each
          expanding to its own categories → books, then تواصل معنا. كل التصنيفات
          lives in the strip below (CategoryBar), after كل الكتب. سياستنا
          stays out of this row (still reachable from the footer and the
          mobile drawer) — with up to 5 series dropdowns sharing the
          row, flex-wrap on .site-header__nav is the safety net if it ever
          doesn't fit on one line (see that rule's own comment). */}
      <div className="container site-header__nav" ref={navRef}>
        {treeLoading
          ? (['home', 'books', 'contact'] as const).map((key) => (
              <CurrentLink key={key} to={HEADER_NAV_FIXED[key].to}>{HEADER_NAV_FIXED[key].label}</CurrentLink>
            ))
          : null}
        {!treeLoading && treeMenu.length > 0 ? <SiteNav entries={treeMenu} flipped={flipped} menuFlipped={menuFlipped} /> : null}
        {treeLoading || treeMenu.length > 0 ? null : barItems.map((item) => {
          if (item.kind === 'link') {
            const here = linkIsCurrent(item.to, location.pathname, location.search);
            return <Link key={item.key} to={item.to} className={here ? 'active' : undefined} aria-current={here ? 'page' : undefined}>{item.label}</Link>;
          }
          const { series } = item;
          return (
          <div
            className={`nav-dropdown${flipped.has(series.id) ? ' nav-dropdown--flip' : ''}`}
            key={series.id}
            data-series={series.id}
          >
            <Link
              to={`/books?series=${series.id}`}
              className={`nav-dropdown__trigger${linkIsCurrent(`/books?series=${series.id}`, location.pathname, location.search) ? ' active' : ''}`}
              aria-current={linkIsCurrent(`/books?series=${series.id}`, location.pathname, location.search) ? 'page' : undefined}
            >
              <span>{series.name}</span>
              <ChevronDown size={16} />
            </Link>

            <div
              className={`nav-dropdown__menu${series.categories.length > 8 ? ' nav-dropdown__menu--dense' : ''}`}
              aria-label={`قائمة ${series.name}`}
            >
              <Link to={`/books?series=${series.id}`} className="nav-dropdown__all">
                عرض كل كتب {series.name}
              </Link>

              {series.categories.map((category) => (
                <div className="nav-dropdown__item" key={category.slug}>
                  <Link
                    to={`/books?series=${series.id}&category=${category.slug}`}
                    className="nav-dropdown__row"
                  >
                    <ChevronLeft size={14} />
                    <span>{category.name}</span>
                    <small>{category.count} كتب</small>
                  </Link>

                  <div className="nav-dropdown__submenu">
                    {category.preview.map((product) => (
                      <Link to={`/book/${product.product_id}`} key={product.product_id}>
                        {product.title}
                      </Link>
                    ))}
                    <Link
                      to={`/books?series=${series.id}&category=${category.slug}`}
                      className="nav-dropdown__view"
                    >
                      عرض التصنيف كاملًا
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
          );
        })}
      </div>

      {/* ── Mobile drawer overlay ──
          Rendered on <body>: the header has a backdrop-filter, which makes it the containing block of
          anything `position: fixed` inside it, so the overlay used to be cut to the header's own 62px
          and only the top strip of the menu showed. */}
      {createPortal(
      <div
        className={`mobile-nav-overlay${mobileOpen ? ' mobile-nav-overlay--open' : ''}`}
        onClick={() => setMobileOpen(false)}
      >
        <nav
          className={`mobile-nav-drawer${mobileOpen ? ' mobile-nav-drawer--open' : ''}${isDark ? ' mobile-nav-drawer--dark' : ''}`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Drawer header */}
          <div className="mobile-nav-drawer__top">
            <Logo disableLink={false} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={toggleTheme}
                className="mobile-nav-drawer__theme-btn"
                aria-label={isDark ? 'الوضع المضيء' : 'الوضع الداكن'}
              >
                {isDark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <button
                className="mobile-nav-drawer__close"
                onClick={() => setMobileOpen(false)}
                aria-label="إغلاق القائمة"
              >
                <X size={22} />
              </button>
            </div>
          </div>

          {/* Search */}
          <LiveSearch
            variant="drawer"
            value={query}
            onChange={setQuery}
            placeholder="ابحث عن كتاب أو مؤلف..."
            onNavigate={() => setMobileOpen(false)}
          />

          {/* Country switcher */}
          <div className="mobile-nav-drawer__country">
            <Globe2 size={15} />
            <select
              value={selectedCountry?.id ?? ''}
              onChange={(e) => setSelectedCountryById(e.target.value)}
              aria-label="اختر الدولة"
            >
              {countries.map((c) => (
                <option key={c.id} value={c.id}>{c.name} — {c.currency_symbol}</option>
              ))}
            </select>
          </div>

          {/* Nav links: the dashboard's «خريطة العرض» (the same entries as the computer's top menu) once it has loaded;
              the fixed links before that, or when there is no map */}
          {!treeLoading && treeMenu.length > 0 ? (
            <>
              <div className="mobile-nav-drawer__links mobile-menu" data-testid="mobile-menu">
                <MobileMenu entries={treeMenu} onNavigate={() => setMobileOpen(false)} />
              </div>
              {quickLinks.some((item) => !mapPaths.has(item.to)) ? (
                <div className="mobile-nav-drawer__links mobile-nav-drawer__links--quick" data-testid="mobile-menu-quick">
                  {quickLinks.filter((item) => !mapPaths.has(item.to)).map((item) => (
                    <CurrentLink key={item.to} to={item.to} onClick={() => setMobileOpen(false)}>
                      {item.label}
                    </CurrentLink>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="mobile-nav-drawer__links" data-testid="mobile-menu-fixed">
              {navItems.map((item) => (
                <CurrentLink key={item.label} to={item.to}>
                  {item.label}
                </CurrentLink>
              ))}
              <CurrentLink to="/categories">
                التصنيفات
              </CurrentLink>
            </div>
          )}

          {/* Action chips */}
          <div className="mobile-nav-drawer__actions">
            <Link to="/wishlist" className="mobile-nav-chip">
              <Heart size={18} />
              <span>المفضلة</span>
              {wishlistCount ? <b>{wishlistCount}</b> : null}
            </Link>
            <Link to="/cart" className="mobile-nav-chip">
              <ShoppingBag size={18} />
              <span>السلة</span>
              {cartCount ? <b>{cartCount}</b> : null}
            </Link>
            <Link to="/account" className="mobile-nav-chip mobile-nav-chip--filled">
              <UserRound size={18} />
              <span>{user ? 'حسابي' : 'دخول'}</span>
            </Link>
          </div>
        </nav>
      </div>,
      document.body,
      )}
    </header>
  );
}
