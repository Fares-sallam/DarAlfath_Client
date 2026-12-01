import { Link } from 'react-router-dom';
import { Clock, Gift, Percent, Tag } from 'lucide-react';
import { useNow } from '@/hooks/useNow';
import { BANNER_DEFAULT_BUTTON, OFFERS_PAGE, type OffersBannerSettings } from '@/lib/homeBlocks';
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

/** The strip of live offers on the home page: one card per offer (what it does, how long is left, a few covers, a button). */
export default function OffersBanner({ title, subtitle, cards, settings, sample = false }: Props) {
  // the countdown moves on a page left open
  const now = useNow(20_000);
  const button = settings.buttonLabel ?? BANNER_DEFAULT_BUTTON;
  return (
    <div className={`offers-banner offers-banner--${settings.tone}`} data-testid="offers-banner" data-tone={settings.tone} data-sample={sample ? 'true' : undefined}>
      <div className="offers-banner__head">
        <div className="offers-banner__titles">
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {settings.showAllLink ? (
          <Link to={OFFERS_PAGE} className="offers-banner__all" data-testid="offers-banner-all">كل العروض</Link>
        ) : null}
      </div>
      {sample ? <p className="offers-banner__sample" data-testid="offers-banner-sample">دي عروض تجريبية للمعاينة بس، ما بتظهرش للعملاء. أول ما يكون عندك عرض شغّال هيظهر مكانها.</p> : null}
      <ul className="offers-banner__cards">
        {cards.map((card) => {
          const left = settings.countdown ? countdown(card.offer.endsAt, now) : null;
          const Icon = KIND_ICON[card.offer.kind];
          const covers = card.books.slice(0, 3);
          return (
            <li key={card.id} className="offers-card" data-testid="offers-card" data-offer={card.id}>
              <div className="offers-card__top">
                <span className="offers-card__badge"><Icon size={16} strokeWidth={2.2} aria-hidden="true" />{offerLine(card.offer)}</span>
                {left ? (
                  <span className={`offers-card__time${left.urgent ? ' offers-card__time--urgent' : ''}`} data-testid="offers-card-time">
                    <Clock size={13} strokeWidth={2.2} aria-hidden="true" />{left.text}
                  </span>
                ) : null}
              </div>
              <h3 className="offers-card__name">{card.name}</h3>
              <div className="offers-card__foot">
                {covers.length > 0 ? (
                  <span className="offers-card__covers" aria-hidden="true">
                    {covers.map((b) => (b.cover_url || b.main_image_url
                      ? <img key={b.product_id} src={(b.cover_url || b.main_image_url) as string} alt="" loading="lazy" decoding="async" />
                      : <span key={b.product_id} className="offers-card__cover-empty" />))}
                  </span>
                ) : null}
                {settings.booksCount ? (
                  <span className="offers-card__count" data-testid="offers-card-count">
                    {sample ? 'على كتب مختارة' : card.books.length === 1 ? 'على كتاب واحد' : `على ${card.books.length} كتاب`}
                  </span>
                ) : null}
              </div>
              <Link to={sample ? OFFERS_PAGE : `${OFFERS_PAGE}#${offerAnchor(card.id)}`} className="offers-card__button" data-testid="offers-card-button">{button}</Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
