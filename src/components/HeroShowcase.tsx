import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useHomeHeroSlides } from '@/hooks/useStorefront';
import { useTheme } from '@/contexts/ThemeContext';
import { desktopHeroImage, mobileHeroImage } from '@/lib/heroImage';

const AUTO_ADVANCE_MS = 5000;
const FADE_MS = 420;

/**
 * The homepage's entire hero: an admin-uploaded banner image (or a
 * rotation of a few), on its own — no frame, no logo, no title, no lede
 * text around it. What used to be a framed title panel with the banner
 * as one element inside it is gone; the banner itself is now the hero,
 * rendered directly by HomePage inside a plain .container.
 *
 * Each slide fills a reserved desktop or mobile ratio, with no card around it.
 * The whole uploaded graphic stays visible even if its ratio differs.
 * With more than one slide, it auto-advances every 5s with a cross-fade
 * (paused on hover), plus arrows and dots for manual control.
 *
 * Slides come from home_hero_slides (see useHomeHeroSlides), independently
 * of the catalog. While loading, the empty stage reserves the banner's size;
 * with no saved slides, it disappears after the query settles.
 */
export default function HeroShowcase() {
  const { data: slides = [], isLoading } = useHomeHeroSlides();
  const { isDark } = useTheme();
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const [paused, setPaused] = useState(false);
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>();
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressLinkClick = useRef(false);
  const clickTimer = useRef<ReturnType<typeof setTimeout>>();

  const count = slides.length;

  const goTo = (next: number) => {
    setVisible(false);
    clearTimeout(fadeTimer.current);
    fadeTimer.current = setTimeout(() => {
      setIndex(next);
      setVisible(true);
    }, FADE_MS);
  };

  useEffect(() => () => {
    clearTimeout(fadeTimer.current);
    clearTimeout(clickTimer.current);
  }, []);

  const handleTouchEnd = (event: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || count < 2) return;

    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;

    suppressLinkClick.current = true;
    clearTimeout(clickTimer.current);
    clickTimer.current = setTimeout(() => { suppressLinkClick.current = false; }, 500);
    goTo((index + (dx > 0 ? -1 : 1) + count) % count);
  };

  // Reset after a manual or automatic change so each slide gets its full interval.
  useEffect(() => {
    if (count < 2 || paused) return;
    const id = setTimeout(() => goTo((index + 1) % count), AUTO_ADVANCE_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, paused, index]);

  if (count === 0) {
    return isLoading ? (
      <div className="home-hero-panel" aria-hidden="true">
        <div className="home-hero-panel__stage">
          <div className="home-hero-panel__viewport" />
        </div>
      </div>
    ) : null;
  }

  const slide = slides[index];

  // Dark mode is a manual/localStorage toggle, not a media query, so the
  // theme pick has to happen here in JS rather than via a
  // prefers-color-scheme <source> — unlike the mobile/desktop pick below,
  // which stays CSS-driven since that one genuinely is viewport-based.
  // Both dark fields are optional: fall back to the light desktop image
  // when the admin hasn't uploaded a dark variant for this slide.
  const desktopOriginal = (isDark && slide.image_url_dark) || slide.image_url;
  const mobileOriginal =
    (isDark && (slide.image_url_mobile_dark || slide.image_url_dark)) ||
    slide.image_url_mobile ||
    null;
  const desktopSrc = desktopHeroImage(desktopOriginal);
  const mobileSrc = mobileOriginal ? mobileHeroImage(mobileOriginal) : null;

  // No `key` here on purpose: this must stay the same DOM node across
  // slide changes so the opacity transition below can animate smoothly
  // in *both* directions — fading the old src out, then the new one in —
  // instead of the incoming image just popping in on a freshly-mounted node.
  // <picture> is just a source-picking wrapper; the transition/animation
  // classes stay on the <img>, since that's the element they target.
  const img = (
    <picture>
      {mobileSrc && mobileSrc !== desktopSrc && (
        <source media="(max-width: 640px)" srcSet={mobileSrc} />
      )}
      <img
        className={`home-hero-panel__img${visible ? '' : ' home-hero-panel__img--fading'}`}
        src={desktopSrc}
        alt={slide.title ?? ''}
        loading="eager"
        fetchPriority="high"
      />
    </picture>
  );

  return (
    <div
      className="home-hero-panel"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches) setPaused(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') setPaused(false);
      }}
    >
      <div
        className="home-hero-panel__stage"
        onTouchStart={(event) => {
          touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
        }}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => { touchStart.current = null; }}
        onClickCapture={(event) => {
          if (suppressLinkClick.current && (event.target as Element).closest('a')) {
            event.preventDefault();
            event.stopPropagation();
            suppressLinkClick.current = false;
          }
        }}
      >
        {count > 1 && (
          <button
            type="button"
            className="home-hero-panel__nav home-hero-panel__nav--prev"
            onClick={() => goTo((index - 1 + count) % count)}
            aria-label="الصورة السابقة"
          >
            <ChevronRight size={18} />
          </button>
        )}

        {slide.link_url ? (
          <Link to={slide.link_url} className="home-hero-panel__viewport">
            {img}
          </Link>
        ) : (
          <div className="home-hero-panel__viewport">{img}</div>
        )}

        {count > 1 && (
          <button
            type="button"
            className="home-hero-panel__nav home-hero-panel__nav--next"
            onClick={() => goTo((index + 1) % count)}
            aria-label="الصورة التالية"
          >
            <ChevronLeft size={18} />
          </button>
        )}
      </div>

      {count > 1 && (
        <div className="home-hero-panel__dots" role="tablist" aria-label="صور الواجهة">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`الصورة ${i + 1}`}
              className={`home-hero-panel__dot${i === index ? ' home-hero-panel__dot--active' : ''}`}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
