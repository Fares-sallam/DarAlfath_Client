import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, BookOpenText, Library, Smartphone } from 'lucide-react';
import { tileColorCss, type TileSettings } from '@/lib/homeBlocks';

interface Props {
  title: string;
  subtitle: string;
  /** the page it opens on the website */
  href: string;
  tile: TileSettings;
}

const ICONS = { phone: Smartphone, book: BookOpen, reader: BookOpenText, library: Library } as const;

/**
 * The e-library tile of the home page: a title and a line, an icon (a ready one, the house mark or a picture the owner
 * uploaded), the colours, font, size, weight and alignment chosen in the dashboard, as a wide strip, a square or a slim bar.
 * The whole tile is one link to every e-book.
 */
export default function LibraryTile({ title, subtitle, href, tile }: Props) {
  const style = {
    '--tile-bg': tileColorCss(tile.bg, 'navy'),
    '--tile-fg': tileColorCss(tile.fg, 'white'),
    '--tile-border': tile.border ? tileColorCss(tile.border) : 'transparent',
  } as CSSProperties;
  const Icon = tile.icon in ICONS ? ICONS[tile.icon as keyof typeof ICONS] : null;
  const picture = tile.icon === 'image' && tile.iconImageUrl ? tile.iconImageUrl : tile.icon === 'logo' ? '/branding/logo-mark.svg' : null;
  const hasIcon = Boolean(Icon || picture);
  return (
    <Link
      to={href}
      className={[
        'library-tile', `library-tile--${tile.shape}`, `library-tile--size-${tile.size}`, `library-tile--align-${tile.align}`,
        `library-tile--font-${tile.font}`, `library-tile--weight-${tile.weight}`, `library-tile--icon-${tile.iconSide}`,
        tile.border ? 'library-tile--edged' : '',
      ].filter(Boolean).join(' ')}
      style={style}
      data-testid="library-tile"
      data-shape={tile.shape}
    >
      {hasIcon ? (
        <span className={`library-tile__icon${picture ? ' library-tile__icon--picture' : ''}`} aria-hidden="true">
          {picture ? <img src={picture} alt="" loading="lazy" decoding="async" /> : Icon ? <Icon strokeWidth={1.8} /> : null}
        </span>
      ) : null}
      <span className="library-tile__text">
        <strong className="library-tile__title">{title}</strong>
        {subtitle ? <span className="library-tile__subtitle">{subtitle}</span> : null}
      </span>
    </Link>
  );
}
