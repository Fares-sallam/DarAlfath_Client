import { useCallback, useEffect, useRef, useState, type AnchorHTMLAttributes, type CSSProperties, type MouseEvent } from 'react';
import { Check, ChevronLeft, Clock, Copy, Moon, Sun } from 'lucide-react';
import { LinkIcon } from './linkIcons';
import SurveyDialog from './SurveyDialog';
import { surveyReady, type AnswerValue, type SurveyConfig } from '@/lib/experienceSurvey';
import { BRAND_COLORS, patternFactor, readableOn, seedFrom, shade, stripTones, type StripArrangement, type Tone } from '@/lib/appearance';
import {
  TONEABLE_STYLES, classifyUrl, hasBrandColor, endsLabel, groupBlocks, isImageUrl, isLive, resolveLook, sortBlocks,
  type ColorStyle, type DividerLength, type DividerType, type LinksBlock, type LinksPageSettings,
} from '@/lib/linksPage';
import './linksPage.css';

/* The company links page, drawn from its settings and blocks. Used by the store (/links) and by the
   dashboard's live preview (إدارة الصفحة والروابط). It brings its own palette, fonts and spacing
   (linksPage.css, every class starts with lp-) so both draw it the same way.
   Kept identical in both repos. */

const SITE_NAME = 'دار الفتح للنشر والتوزيع';

export type LinksTheme = 'light' | 'dark';

/** What the survey button needs: the survey (null: not ready, so the button is not drawn) and how to send an answer. */
export interface SurveyBinding {
  config: SurveyConfig | null;
  /** Sends the answers; rejects with an Error whose message the customer reads. Absent in the dashboard preview. */
  onSubmit?: (answers: { q: string; value: AnswerValue }[], honeypot: string) => Promise<void>;
}

interface Ctx {
  theme: LinksTheme;
  /** The dashboard's preview: nothing navigates, nothing animates in. */
  preview: boolean;
  /** Moves inside the store without a page load. Absent: an ordinary link. */
  onNavigate?: (to: string) => void;
  /** Root prepended to legacy internal links saved before the store moved below /store. */
  internalBasePath?: string;
  survey?: SurveyBinding;
  /** Opens the survey window; the button that was pressed gets the focus back when it closes. */
  openSurvey: (opener: HTMLElement) => void;
}

function internalHref(href: string, base = ''): string {
  const cleanBase = base.replace(/\/$/, '');
  if (!cleanBase || href === cleanBase || href.startsWith(`${cleanBase}/`)) return href;
  return href === '/' ? cleanBase : `${cleanBase}${href}`;
}

/** The attributes of an <a> for a saved address, or null when it is not one the page will draw. */
function linkProps(url: string | null, newTab: boolean | null, ctx: Ctx): AnchorHTMLAttributes<HTMLAnchorElement> | null {
  const target = classifyUrl(url);
  if (!target) return null;
  const openable = target.kind === 'external' || target.kind === 'internal';
  const openNew = openable && (newTab ?? target.kind === 'external');
  const href = target.kind === 'internal' ? internalHref(target.href, ctx.internalBasePath) : target.href;
  const props: AnchorHTMLAttributes<HTMLAnchorElement> = { href };
  if (openNew) {
    props.target = '_blank';
    props.rel = 'noopener noreferrer';
  }
  props.onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (ctx.preview) {
      event.preventDefault();
      return;
    }
    const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (target.kind === 'internal' && !openNew && ctx.onNavigate && plain) {
      event.preventDefault();
      ctx.onNavigate(href);
    }
  };
  return props;
}

/** A button's colours when it has been given a lighter or darker tone of its house colour (null: as designed). */
function toneStyle(style: ColorStyle, tone: Tone, theme: LinksTheme): CSSProperties | null {
  if (tone === 0 || !TONEABLE_STYLES.includes(style)) return null;
  const base = style === 'primary'
    ? (theme === 'dark' ? BRAND_COLORS.green.hex : BRAND_COLORS.navy.hex)
    : BRAND_COLORS[style as keyof typeof BRAND_COLORS].hex;
  const bg = shade(base, tone);
  const fg = readableOn(bg);
  const onDark = fg === '#ffffff';
  return {
    '--c-bg': bg,
    '--c-fg': fg,
    '--c-hover': shade(bg, onDark ? -0.6 : 0.6),
    '--c-solid': bg,
    '--c-solid-fg': fg,
    '--c-chip': onDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(5, 65, 128, 0.12)',
  } as CSSProperties;
}

/* ── The house pattern, as it is drawn on the store's section dividers ───────────────────── */

const UNIT_PITCH = 56.7;

/** The four crescents of a unit, in the order the tones are given. */
const CRESCENTS = [
  'M 14.25 1.5 L 27.47 1.5 C 27.47 1.5 21.66 19.94 39.74 34.1 C 39.74 34.1 11.01 27.72 14.25 1.5 Z',
  'M 66.55 1.5 L 53.33 1.5 C 53.33 1.5 59.14 19.94 41.06 34.1 C 41.06 34.1 69.79 27.72 66.55 1.5 Z',
  'M 65.55 66.7 L 52.33 66.7 C 52.33 66.7 58.15 48.26 40.06 34.1 C 45.25 35.25 68.94 39.33 65.55 66.7 Z',
  'M 14.25 66.7 L 27.47 66.7 C 27.47 66.7 21.66 48.26 39.74 34.1 C 39.74 34.1 11.01 40.48 14.25 66.7 Z',
];

function PatternMark({ units, arrangement = 'uniform', seed = 1 }: { units: number; arrangement?: StripArrangement; seed?: number }) {
  const tones = stripTones(arrangement, units, seed);
  return (
    <svg className="lp-mark" viewBox={`10 0 ${61 + UNIT_PITCH * (units - 1)} 68`} aria-hidden="true" focusable="false" data-arrangement={arrangement}>
      {tones.map((unit, i) => (
        <g key={i} transform={`translate(${i * UNIT_PITCH} 0)`}>
          {CRESCENTS.map((d, c) => <path key={c} className={`lp-tone-${unit[c]}`} d={d} />)}
        </g>
      ))}
    </svg>
  );
}

/** Both drawings are in the page (the theme is an attribute, switched in CSS); the one that is hidden is only fetched if it is ever shown. */
function Lockup({ theme }: { theme: LinksTheme }) {
  return (
    <div className="lp-logo">
      <img className="lp-logo__img lp-logo__img--day" src="/branding/logo-horizontal.svg" alt={SITE_NAME} width={3214} height={850} loading={theme === 'light' ? 'eager' : 'lazy'} />
      <img className="lp-logo__img lp-logo__img--night" src="/branding/logo-horizontal-dark.svg" alt={SITE_NAME} width={3214} height={850} loading={theme === 'dark' ? 'eager' : 'lazy'} />
    </div>
  );
}

/* ── Pieces ───────────────────────────────────────────────────────────────────────────────── */

export function Divider({ type, length, arrangement = 'uniform', seed = 1 }: { type: DividerType; length: DividerLength; arrangement?: StripArrangement; seed?: number }) {
  const cls = `lp-divider lp-divider--${type} lp-len-${length}`;
  if (type === 'pattern' || type === 'ornament') {
    return (
      <div className={cls} role="separator">
        <span className="lp-divider__rule" />
        <PatternMark units={type === 'pattern' ? 3 : 1} arrangement={arrangement} seed={seed} />
        <span className="lp-divider__rule lp-divider__rule--end" />
      </div>
    );
  }
  return <div className={cls} role={type === 'space' ? undefined : 'separator'} aria-hidden={type === 'space' ? true : undefined} />;
}

function CouponChip({ code, preview }: { code: string; preview: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    if (!preview) {
      try {
        await navigator.clipboard.writeText(code);
      } catch {
        const box = document.createElement('textarea');
        box.value = code;
        box.style.position = 'fixed';
        box.style.opacity = '0';
        document.body.appendChild(box);
        box.select();
        try { document.execCommand('copy'); } catch { /* nothing more to try */ }
        box.remove();
      }
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="lp-coupon">
      <span className="lp-coupon__label">كود الخصم</span>
      <code className="lp-coupon__code">{code}</code>
      <button type="button" className="lp-coupon__btn" onClick={copy} aria-live="polite">
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        {copied ? 'تم النسخ' : 'نسخ'}
      </button>
    </div>
  );
}

function BlockView({ block, ctx }: { block: LinksBlock; ctx: Ctx }) {
  const look = resolveLook(block.kind, block.look);

  switch (block.kind) {
    case 'link': {
      const props = linkProps(block.url, look.newTab, ctx);
      if (!props) return null;
      const hasIcon = !!block.icon;
      const brand = look.iconColor === 'brand' && hasBrandColor(block.icon);
      return (
        <a {...props} className={`lp-btn lp-c-${look.style}${hasIcon ? '' : ' lp-btn--plain'}`} style={toneStyle(look.style, look.tone, ctx.theme) ?? undefined}>
          {hasIcon && <span className={`lp-btn__icon${brand ? ' lp-btn__icon--brand' : ''}`}><LinkIcon name={block.icon} size={22} brand={brand} /></span>}
          <span className="lp-btn__text">
            <span className="lp-btn__title">{block.title}</span>
            {block.body && <span className="lp-btn__sub">{block.body}</span>}
          </span>
          {block.badge && <span className="lp-badge">{block.badge}</span>}
          {hasIcon && <ChevronLeft className="lp-btn__arrow" size={18} aria-hidden="true" />}
          {props.target === '_blank' && <span className="lp-sr"> (يفتح في تبويب جديد)</span>}
        </a>
      );
    }

    case 'offer': {
      const props = linkProps(block.url, look.newTab, ctx);
      const tone = toneStyle(look.style, look.tone, ctx.theme);
      const brand = look.iconColor === 'brand' && hasBrandColor(block.icon);
      return (
        <article className={`lp-offer lp-c-${look.style}`} style={tone ?? undefined}>
          {isImageUrl(block.image_url) && <img className="lp-offer__img" src={block.image_url!} alt="" loading="lazy" decoding="async" />}
          <div className="lp-offer__body">
            {(block.badge || block.icon) && (
              <div className="lp-offer__top">
                {block.badge && <span className="lp-badge lp-badge--solid">{block.badge}</span>}
                {block.icon && <span className={`lp-offer__icon${brand ? ' lp-offer__icon--brand' : ''}`}><LinkIcon name={block.icon} size={20} brand={brand} /></span>}
              </div>
            )}
            <h2 className="lp-offer__title">{block.title}</h2>
            {block.body && <p className="lp-offer__text">{block.body}</p>}
            {block.coupon_code && <CouponChip code={block.coupon_code} preview={ctx.preview} />}
            {look.showEnd && block.ends_at && (
              <p className="lp-offer__ends"><Clock size={14} aria-hidden="true" />{endsLabel(block.ends_at)}</p>
            )}
            {props && (
              <a {...props} className={`lp-btn lp-btn--cta lp-c-${look.style} lp-btn--plain`} style={tone ?? undefined}>
                <span className="lp-btn__text"><span className="lp-btn__title">{block.cta_label || 'تفاصيل العرض'}</span></span>
                {props.target === '_blank' && <span className="lp-sr"> (يفتح في تبويب جديد)</span>}
              </a>
            )}
          </div>
        </article>
      );
    }

    case 'image': {
      if (!isImageUrl(block.image_url)) return null;
      const props = linkProps(block.url, look.newTab, ctx);
      const img = <img className="lp-image__img" src={block.image_url!} alt={block.title} loading="lazy" decoding="async" />;
      return (
        <figure className="lp-image">
          {props ? <a {...props} className="lp-image__link">{img}</a> : img}
          {look.showCaption && block.title && <figcaption>{block.title}</figcaption>}
        </figure>
      );
    }

    case 'heading':
      return block.title.trim() ? <h2 className={`lp-heading lp-align-${look.align} lp-size-${look.size}`}><span>{block.title}</span></h2> : null;

    case 'text':
      return block.body.trim() ? <p className={`lp-text lp-align-${look.align} lp-size-${look.size}`}>{block.body}</p> : null;

    case 'survey': {
      // On the page the button only appears when there is a survey to answer; the dashboard's preview always draws it.
      if (!ctx.preview && !surveyReady(ctx.survey?.config)) return null;
      const hasIcon = !!block.icon;
      const brand = look.iconColor === 'brand' && hasBrandColor(block.icon);
      return (
        <button
          type="button"
          className={`lp-btn lp-c-${look.style}${hasIcon ? '' : ' lp-btn--plain'}`}
          style={toneStyle(look.style, look.tone, ctx.theme) ?? undefined}
          aria-haspopup="dialog"
          data-testid="survey-button"
          onClick={(event) => {
            if (!ctx.preview) ctx.openSurvey(event.currentTarget);
          }}
        >
          {hasIcon && <span className={`lp-btn__icon${brand ? ' lp-btn__icon--brand' : ''}`}><LinkIcon name={block.icon} size={22} brand={brand} /></span>}
          <span className="lp-btn__text">
            <span className="lp-btn__title">{block.title}</span>
            {block.body && <span className="lp-btn__sub">{block.body}</span>}
          </span>
          {block.badge && <span className="lp-badge">{block.badge}</span>}
          {hasIcon && <ChevronLeft className="lp-btn__arrow" size={18} aria-hidden="true" />}
        </button>
      );
    }

    case 'divider':
      return <Divider type={look.dividerType} length={look.dividerLength} arrangement={look.stripArrangement} seed={seedFrom(block.id)} />;
  }
}

/* ── The page ─────────────────────────────────────────────────────────────────────────────── */

interface Props {
  settings: LinksPageSettings;
  blocks: LinksBlock[];
  theme: LinksTheme;
  /** Given, a small day/night switch is drawn in the corner. */
  onToggleTheme?: () => void;
  preview?: boolean;
  onNavigate?: (to: string) => void;
  internalBasePath?: string;
  /** The survey behind the «تقييم التجربة» button. Absent: that button is not drawn on the page. */
  survey?: SurveyBinding;
  now?: Date;
}

function rootClass(settings: LinksPageSettings, preview: boolean) {
  return [
    'lp-root',
    `lp-shape-${settings.button_shape}`,
    settings.background === 'pattern' && 'lp-bg-pattern',
    settings.background === 'pattern' && `lp-pos-${settings.pattern_position}`,
    preview && 'lp-root--preview',
  ].filter(Boolean).join(' ');
}

export default function LinksPageView({ settings, blocks, theme, onToggleTheme, preview = false, onNavigate, internalBasePath, survey, now }: Props) {
  const [surveyOpen, setSurveyOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const openSurvey = useCallback((el: HTMLElement) => {
    opener.current = el;
    setSurveyOpen(true);
  }, []);
  const closeSurvey = useCallback(() => {
    setSurveyOpen(false);
    // after the window has left, the button that opened it gets the focus back
    window.setTimeout(() => opener.current?.focus(), 0);
  }, []);
  const ctx: Ctx = { theme, preview, onNavigate, internalBasePath, survey, openSurvey };
  const items = groupBlocks(sortBlocks(blocks).filter((b) => isLive(b, now ?? new Date())));
  const hasTitle = settings.title.trim() !== '';

  return (
    <div
      className={rootClass(settings, preview)}
      style={{ '--lp-pattern-k': patternFactor(settings.pattern_strength) } as CSSProperties}
      data-lp-theme={theme}
      dir="rtl"
      lang="ar"
    >
      {settings.pattern_position !== 'bottom' && <div className="lp-wash" aria-hidden="true" />}
      {settings.pattern_position !== 'top' && <div className="lp-wash lp-wash--end" aria-hidden="true" />}
      {onToggleTheme && (
        <button type="button" className="lp-theme" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'التبديل إلى المظهر الفاتح' : 'التبديل إلى المظهر الليلي'}>
          {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
      )}

      <div className="lp-col">
        <header className="lp-header">
          {settings.show_logo && <Lockup theme={theme} />}
          <h1 className={hasTitle ? 'lp-title' : 'lp-sr'}>{hasTitle ? settings.title.trim() : SITE_NAME}</h1>
          {settings.tagline.trim() && <p className="lp-tagline">{settings.tagline.trim()}</p>}
        </header>

        <main className="lp-list">
          {items.length === 0 && <p className="lp-empty">مفيش روابط معروضة دلوقتي.</p>}
          {items.map((item, i) => (
            <div className="lp-item" style={{ '--i': Math.min(i, 12) } as CSSProperties} key={item.key}>
              {item.type === 'icons' ? (
                <div className="lp-icons">
                  {item.blocks.map((b) => {
                    const look = resolveLook('link', b.look);
                    const props = linkProps(b.url, look.newTab, ctx);
                    if (!props) return null;
                    const brand = look.iconColor === 'brand' && hasBrandColor(b.icon);
                    return (
                      <a {...props} key={b.id} className={`lp-iconbtn lp-c-${look.style}${brand ? ' lp-iconbtn--brand' : ''}`} style={brand ? undefined : toneStyle(look.style, look.tone, theme) ?? undefined} aria-label={b.title} title={b.title}>
                        <LinkIcon name={b.icon ?? 'link'} size={24} brand={brand} />
                      </a>
                    );
                  })}
                </div>
              ) : (
                <BlockView block={item.block} ctx={ctx} />
              )}
            </div>
          ))}
        </main>

        <footer className="lp-footer">
          <div className="lp-frieze" aria-hidden="true" />
          {settings.footer_text.trim() && <p>{settings.footer_text.trim()}</p>}
        </footer>
      </div>

      {surveyOpen && !preview && survey && surveyReady(survey.config) && survey.onSubmit && (
        <SurveyDialog
          config={survey.config}
          theme={theme}
          shape={`lp-shape-${settings.button_shape}`}
          onClose={closeSurvey}
          onSubmit={survey.onSubmit}
        />
      )}
    </div>
  );
}

/** What shows while the page's content is on its way: the header, then bars where the buttons will be. */
export function LinksPageSkeleton({ theme }: { theme: LinksTheme }) {
  return (
    <div className="lp-root lp-shape-rounded lp-bg-pattern" data-lp-theme={theme} dir="rtl" lang="ar" aria-busy="true">
      <div className="lp-wash" aria-hidden="true" />
      <div className="lp-col">
        <header className="lp-header"><Lockup theme={theme} /></header>
        <div className="lp-list" aria-hidden="true">
          <div className="lp-skel" /><div className="lp-skel" /><div className="lp-skel" />
        </div>
      </div>
    </div>
  );
}

/** The page switched off from the dashboard. */
export function LinksPageClosed({ theme, onNavigate }: { theme: LinksTheme; onNavigate?: (to: string) => void }) {
  return (
    <div className="lp-root lp-shape-rounded lp-bg-pattern" data-lp-theme={theme} dir="rtl" lang="ar">
      <div className="lp-wash" aria-hidden="true" />
      <div className="lp-col">
        <header className="lp-header">
          <Lockup theme={theme} />
          <h1 className="lp-title">الصفحة غير متاحة دلوقتي</h1>
          <p className="lp-tagline">بنحدّث الصفحة وهترجع قريب. تقدر تزور المتجر في الأثناء.</p>
        </header>
        <div className="lp-list">
          <a
            className="lp-btn lp-btn--plain lp-c-primary"
            href="/store"
            onClick={(e) => {
              if (onNavigate && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
                e.preventDefault();
                onNavigate('/store');
              }
            }}
          >
            <span className="lp-btn__text"><span className="lp-btn__title">زيارة المتجر</span></span>
          </a>
        </div>
      </div>
    </div>
  );
}
