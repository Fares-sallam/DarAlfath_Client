import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clock, Gift, Percent, Tag } from 'lucide-react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useNow } from '@/hooks/useNow';
import {
  BANNER_DEFAULT_BUTTON, BANNER_DWELL_SECONDS, BANNER_TICKER_PX_PER_SECOND, OFFERS_PAGE, bannerColorVars, bannerLookOn, type BannerSpeed, type OffersBannerSettings,
} from '@/lib/homeBlocks';
import { countdown, offerAnchor, offerLine, type OfferCard } from '@/lib/offerBoard';

interface Props {
  title: string;
  subtitle: string;
  cards: OfferCard[];
  settings: OffersBannerSettings;
  /** the dashboard's preview with made-up offers (no real one is on yet) */
  sample?: boolean;
}

const KIND_ICON = { percent: Percent, amount: Tag, buy_get: Gift } as const;

/** Where a card's button (and a slim bar's item) goes: its own section of the offers page. */
const hrefOf = (card: OfferCard, sample: boolean) => (sample ? OFFERS_PAGE : `${OFFERS_PAGE}#${offerAnchor(card.id)}`);
const coverOf = (b: OfferCard['books'][number]) => b.cover_url || b.main_image_url || null;

/**
 * The strip of live offers on the home page, in the shape the owner chose in the dashboard: cards side by side, one big offer at a
 * time (the next slides in by itself), a slim bar that moves sideways, or a slim bar that changes one offer for the next.
 */
export default function OffersBanner({ title, subtitle, cards, settings: chosen, sample = false }: Props) {
  // the countdown moves on a page left open
  const now = useNow(20_000);
  // a phone (the same width the rest of the home page calls one) follows the owner's phone shape when there is one
  const onPhone = useMediaQuery('(max-width: 760px)');
  const look = bannerLookOn(chosen, onPhone);
  const settings = { ...chosen, ...look };
  const Layout = { cards: Cards, slider: Slider, ticker: Ticker, bar: Bar }[settings.layout];
  return (
    <div
      // the owner's own colours (light and dark mode) replace the preset; the variables carry both sets and the stylesheet picks by the page's mode
      className={`offers-banner ${settings.colors ? 'offers-banner--custom' : `offers-banner--${settings.tone}`} offers-banner--${settings.layout} offers-banner--size-${settings.size}`}
      style={settings.colors ? (bannerColorVars(settings.colors) as CSSProperties) : undefined}
      data-testid="offers-banner" data-tone={settings.tone} data-colors={settings.colors ? 'custom' : 'preset'} data-layout={settings.layout} data-size={settings.size} data-sample={sample ? 'true' : undefined}
    >
      <Layout title={title} subtitle={subtitle} cards={cards} settings={settings} sample={sample} now={now} />
    </div>
  );
}

type LayoutProps = Props & { now: Date };

function Head({ title, subtitle, settings }: Pick<LayoutProps, 'title' | 'subtitle' | 'settings'>) {
  return (
    <div className="offers-banner__head">
      <div className="offers-banner__titles">
        <h2>{title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {settings.showAllLink ? <Link to={OFFERS_PAGE} className="offers-banner__all" data-testid="offers-banner-all">كل العروض</Link> : null}
    </div>
  );
}

const SampleNote = () => (
  <p className="offers-banner__sample" data-testid="offers-banner-sample">دي عروض تجريبية للمعاينة بس، ما بتظهرش للعملاء. أول ما يكون عندك عرض شغّال هيظهر مكانها.</p>
);

/** The badge and the time left: the two things every shape shows for an offer. */
function Facts({ card, settings, now }: { card: OfferCard; settings: OffersBannerSettings; now: Date }) {
  const left = settings.countdown ? countdown(card.offer.endsAt, now) : null;
  const Icon = KIND_ICON[card.offer.kind];
  return (
    <>
      <span className="offers-card__badge"><Icon size={16} strokeWidth={2.2} aria-hidden="true" />{offerLine(card.offer)}</span>
      {left ? (
        <span className={`offers-card__time${left.urgent ? ' offers-card__time--urgent' : ''}`} data-testid="offers-card-time">
          <Clock size={13} strokeWidth={2.2} aria-hidden="true" />{left.text}
        </span>
      ) : null}
    </>
  );
}

function Covers({ card, max }: { card: OfferCard; max: number }) {
  const covers = card.books.slice(0, max);
  if (covers.length === 0) return null;
  return (
    <span className="offers-card__covers" aria-hidden="true">
      {covers.map((b) => { const src = coverOf(b); return src ? <img key={b.product_id} src={src} alt="" loading="lazy" decoding="async" /> : <span key={b.product_id} className="offers-card__cover-empty" />; })}
    </span>
  );
}

const countText = (card: OfferCard, sample: boolean) => (sample ? 'على كتب مختارة' : card.books.length === 1 ? 'على كتاب واحد' : `على ${card.books.length} كتاب`);

// ── cards ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function Cards({ title, subtitle, cards, settings, sample = false, now }: LayoutProps) {
  const button = settings.buttonLabel ?? BANNER_DEFAULT_BUTTON;
  return (
    <>
      <Head title={title} subtitle={subtitle} settings={settings} />
      {sample ? <SampleNote /> : null}
      <ul className="offers-banner__cards">
        {cards.map((card) => (
          <li key={card.id} className="offers-card" data-testid="offers-card" data-offer={card.id}>
            <div className="offers-card__top"><Facts card={card} settings={settings} now={now} /></div>
            <h3 className="offers-card__name">{card.name}</h3>
            <div className="offers-card__foot">
              <Covers card={card} max={3} />
              {settings.booksCount ? <span className="offers-card__count" data-testid="offers-card-count">{countText(card, sample)}</span> : null}
            </div>
            <Link to={hrefOf(card, sample)} className="offers-card__button" data-testid="offers-card-button">{button}</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

// ── rotation (the slider and the bar) ─────────────────────────────────────────────────────────────────────────────────────

/** Which offer is showing: it moves on by itself every few seconds, waits while the pointer or the keyboard is on it and never moves for a visitor who asked for less motion. */
function useRotation(count: number, speed: BannerSpeed) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const dwell = speed === 'off' || reduced ? null : BANNER_DWELL_SECONDS[speed];
  const at = count > 0 ? index % count : 0;
  useEffect(() => {
    if (dwell == null || count < 2 || paused) return;
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % count), dwell * 1000);
    return () => window.clearTimeout(id);
  }, [dwell, count, paused, at]);
  const go = useCallback((to: number) => setIndex(count > 0 ? ((to % count) + count) % count : 0), [count]);
  const hold = useMemo(() => ({
    onMouseEnter: () => setPaused(true), onMouseLeave: () => setPaused(false),
    onFocusCapture: () => setPaused(true), onBlurCapture: () => setPaused(false),
  }), []);
  return { at, go, hold, dwell, paused };
}

// ── slider: one big offer at a time ───────────────────────────────────────────────────────────────────────────────────────

function Slider({ title, subtitle, cards, settings, sample = false, now }: LayoutProps) {
  const button = settings.buttonLabel ?? BANNER_DEFAULT_BUTTON;
  const { at, go, hold, dwell, paused } = useRotation(cards.length, settings.speed);
  const many = cards.length > 1;
  return (
    <>
      <Head title={title} subtitle={subtitle} settings={settings} />
      {sample ? <SampleNote /> : null}
      <div className="offers-slider" {...hold} role="group" aria-roledescription="carousel" aria-label={title} data-testid="offers-slider">
        <ul className="offers-slider__track">
          {cards.map((card, i) => {
            const active = i === at;
            return (
              <li key={card.id} className="offers-slide" data-state={i === at ? 'active' : i < at ? 'past' : 'future'} data-active={active} aria-hidden={!active} data-testid="offers-slide" data-offer={card.id}>
                <div className="offers-slide__text">
                  <div className="offers-card__top"><Facts card={card} settings={settings} now={now} /></div>
                  <h3 className="offers-slide__name">{card.name}</h3>
                  {settings.booksCount ? <span className="offers-card__count">{countText(card, sample)}</span> : null}
                  <Link to={hrefOf(card, sample)} className="offers-card__button offers-slide__button" tabIndex={active ? 0 : -1} data-testid="offers-slide-button">{button}</Link>
                </div>
                <div className="offers-slide__art"><Covers card={card} max={3} /></div>
              </li>
            );
          })}
        </ul>
        {many ? (
          <div className="offers-slider__controls">
            <button type="button" className="offers-slider__arrow" onClick={() => go(at - 1)} aria-label="العرض اللي قبله" data-testid="offers-slider-prev"><ChevronRight size={20} aria-hidden="true" /></button>
            <div className="offers-slider__dots" role="tablist" aria-label="العروض">
              {cards.map((card, i) => (
                <button key={card.id} type="button" role="tab" aria-selected={i === at} className="offers-slider__dot" onClick={() => go(i)} aria-label={`العرض ${i + 1} من ${cards.length}`} data-testid="offers-slider-dot" />
              ))}
            </div>
            <button type="button" className="offers-slider__arrow" onClick={() => go(at + 1)} aria-label="العرض اللي بعده" data-testid="offers-slider-next"><ChevronLeft size={20} aria-hidden="true" /></button>
          </div>
        ) : null}
        {many && dwell != null ? (
          <span key={at} className="offers-slider__progress" style={{ animationDuration: `${dwell}s`, animationPlayState: paused ? 'paused' : 'running' }} aria-hidden="true" />
        ) : null}
      </div>
    </>
  );
}

// ── the slim bars ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The label at the start of a slim bar (the block's title) and the link to every offer at its end. */
function SlimFrame({ title, settings, sample, children }: { title: string; settings: OffersBannerSettings; sample: boolean; children: ReactNode }) {
  return (
    <>
      <div className="offers-slim">
        <strong className="offers-slim__label">{title}</strong>
        <div className="offers-slim__body">{children}</div>
        {settings.showAllLink ? <Link to={OFFERS_PAGE} className="offers-banner__all offers-slim__all" data-testid="offers-banner-all">كل العروض</Link> : null}
      </div>
      {sample ? <SampleNote /> : null}
    </>
  );
}

function SlimItem({ card, settings, sample, now, testId, tabIndex }: { card: OfferCard; settings: OffersBannerSettings; sample: boolean; now: Date; testId: string; tabIndex?: number }) {
  return (
    <Link to={hrefOf(card, sample)} className="offers-slim__item" data-testid={testId} data-offer={card.id} tabIndex={tabIndex}>
      <Facts card={card} settings={settings} now={now} />
      <span className="offers-slim__name">{card.name}</span>
    </Link>
  );
}

/** A bar that moves sideways all the time: the offers run along it and start again; it stops under the pointer. */
function Ticker({ title, cards, settings, sample = false, now }: LayoutProps) {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const moving = settings.speed !== 'off' && !reduced;
  const first = useRef<HTMLUListElement | null>(null);
  const view = useRef<HTMLDivElement | null>(null);
  // the offers repeat until one set is wider than the bar, and the time of a lap follows its width (so every width moves at the same speed)
  const [fit, setFit] = useState({ repeat: 1, seconds: 20 });
  useLayoutEffect(() => {
    if (!moving) return;
    const measure = () => {
      if (!first.current || !view.current || settings.speed === 'off') return;
      const one = first.current.scrollWidth / fit.repeat;
      if (!one) return;
      const repeat = Math.max(1, Math.ceil(view.current.clientWidth / one));
      const seconds = Math.max(8, (one * repeat) / BANNER_TICKER_PX_PER_SECOND[settings.speed]);
      setFit((f) => (f.repeat === repeat && Math.abs(f.seconds - seconds) < 0.5 ? f : { repeat, seconds }));
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (view.current) ro?.observe(view.current);
    return () => ro?.disconnect();
  }, [moving, settings.speed, cards, fit.repeat]);
  const set = (copy: number) => (
    <ul className="offers-ticker__set" ref={copy === 0 ? first : undefined} aria-hidden={copy > 0 || undefined} key={copy}>
      {Array.from({ length: moving ? fit.repeat : 1 }).flatMap((_, rep) => cards.map((card) => (
        <li key={`${rep}-${card.id}`}>
          <SlimItem card={card} settings={settings} sample={sample} now={now} testId={copy === 0 && rep === 0 ? 'offers-ticker-item' : 'offers-ticker-echo'} tabIndex={copy > 0 || rep > 0 ? -1 : undefined} />
        </li>
      )))}
    </ul>
  );
  return (
    <SlimFrame title={title} settings={settings} sample={sample}>
      <div className={`offers-ticker${moving ? ' offers-ticker--moving' : ''}`} ref={view} data-testid="offers-ticker" data-moving={moving}>
        <div className="offers-ticker__track" style={moving ? { animationDuration: `${fit.seconds}s` } : undefined}>
          {set(0)}
          {moving ? set(1) : null}
        </div>
      </div>
    </SlimFrame>
  );
}

/** A bar with one offer in it; after a few seconds the next takes its place. */
function Bar({ title, cards, settings, sample = false, now }: LayoutProps) {
  const { at, hold } = useRotation(cards.length, settings.speed);
  return (
    <SlimFrame title={title} settings={settings} sample={sample}>
      <div className="offers-bar" {...hold} data-testid="offers-bar" aria-live="off">
        {cards.map((card, i) => (
          <div key={card.id} className="offers-bar__slot" data-state={i === at ? 'active' : i < at ? 'past' : 'future'} data-active={i === at} aria-hidden={i !== at}>
            <SlimItem card={card} settings={settings} sample={sample} now={now} testId="offers-bar-item" tabIndex={i === at ? 0 : -1} />
          </div>
        ))}
      </div>
    </SlimFrame>
  );
}
