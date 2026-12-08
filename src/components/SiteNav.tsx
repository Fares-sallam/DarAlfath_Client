import { ChevronDown, ChevronLeft } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { flyoutDepth, viewAllLabel, type MenuView } from '@/lib/menuView';
import { entryIsCurrent, entryIsPage } from '@/lib/navActive';

/** One row of a menu: a link, an outside link, or (for a group) a heading that only opens what is inside it. */
function Row({ item }: { item: MenuView }) {
  const inside = (
    <>
      <ChevronLeft size={14} />
      <span>{item.label}</span>
      {item.count > 0 ? <small>{item.count} كتب</small> : <small />}
    </>
  );
  if (!item.to) return <span className="nav-dropdown__row nav-dropdown__row--group" tabIndex={0}>{inside}</span>;
  if (item.external) return <a className="nav-dropdown__row" href={item.to} target="_blank" rel="noopener noreferrer">{inside}</a>;
  return <Link className="nav-dropdown__row" to={item.to}>{inside}</Link>;
}

/** The rows of one menu; a row with something inside opens it beside itself, as far down as the menu goes. */
function FlyoutList({ items }: { items: MenuView[] }) {
  return (
    <>
      {items.map((item) => (
        <div className="nav-flyout__item" key={item.key} data-menu-item={item.label}>
          <Row item={item} />
          {item.children.length > 0 ? (
            <div className="nav-flyout__panel" aria-label={`قائمة ${item.label}`}>
              {item.to && item.kind === 'node' ? (
                <Link to={item.to} className="nav-dropdown__all">{viewAllLabel(item)}</Link>
              ) : item.kind === 'group' && item.groupTo ? (
                <Link to={item.groupTo} className="nav-dropdown__all" data-testid="group-all">{viewAllLabel(item)}</Link>
              ) : null}
              <FlyoutList items={item.children} />
            </div>
          ) : item.preview.length > 0 && item.to ? (
            <div className="nav-dropdown__submenu">
              {item.preview.map((product) => (
                <Link to={`/book/${product.product_id}`} key={product.product_id}>{product.title}</Link>
              ))}
              <Link to={item.to} className="nav-dropdown__view">{viewAllLabel(item)}</Link>
            </div>
          ) : null}
        </div>
      ))}
    </>
  );
}

/**
 * The top menu's entries, as the dashboard's «خريطة العرض» lays them out: plain links, and menus that open on hover
 * (or focus) — each row with something inside opens it beside itself, down to a list of the category's books.
 */
export default function SiteNav({ entries, flipped, menuFlipped }: { entries: MenuView[]; flipped: ReadonlySet<string>; menuFlipped: ReadonlySet<string> }) {
  const { pathname, search } = useLocation();
  return (
    <>
      {entries.map((item) => {
        // only the entry being looked at (or the one that holds it) is marked: NavLink would mark every link to /books together
        const current = entryIsCurrent(item, pathname, search);
        // screen readers: "page" only for the entry that IS the page; an entry that merely holds it (a section on one of its categories) is "true"
        const ariaCurrent = entryIsPage(item, pathname, search) ? ('page' as const) : current ? ('true' as const) : undefined;
        if (item.children.length === 0 && item.to && item.kind === 'node' && item.preview.length > 0) {
          // a node with books and nothing under it: a menu of a few of its books, and the button to all of it
          return (
            <div className={`nav-dropdown${menuFlipped.has(item.key) ? ' nav-dropdown--menu-flip' : ''}`} key={item.key} data-series={item.key} data-flyouts="0">
              <Link to={item.to} className={`nav-dropdown__trigger${current ? ' active' : ''}`} aria-current={ariaCurrent}>
                <span>{item.label}</span>
                <ChevronDown size={16} />
              </Link>
              <div className="nav-dropdown__menu nav-dropdown__menu--books" aria-label={`قائمة ${item.label}`}>
                {item.preview.map((product) => (
                  <Link to={`/book/${product.product_id}`} key={product.product_id}>{product.title}</Link>
                ))}
                <Link to={item.to} className="nav-dropdown__view">{viewAllLabel(item)}</Link>
              </div>
            </div>
          );
        }
        if (item.children.length === 0) {
          if (!item.to) return null;
          if (item.external) return <a key={item.key} href={item.to} target="_blank" rel="noopener noreferrer">{item.label}</a>;
          return <Link key={item.key} to={item.to} className={current ? 'active' : undefined} aria-current={ariaCurrent}>{item.label}</Link>;
        }
        const trigger = (
          <>
            <span>{item.label}</span>
            <ChevronDown size={16} />
          </>
        );
        return (
          <div
            className={`nav-dropdown${flipped.has(item.key) ? ' nav-dropdown--flip' : ''}${menuFlipped.has(item.key) ? ' nav-dropdown--menu-flip' : ''}`}
            key={item.key}
            data-series={item.key}
            data-flyouts={Math.max(...item.children.map(flyoutDepth))}
          >
            {item.to ? (
              <Link to={item.to} className={`nav-dropdown__trigger${current ? ' active' : ''}`} aria-current={ariaCurrent}>{trigger}</Link>
            ) : (
              <span className={`nav-dropdown__trigger nav-dropdown__trigger--group${current ? ' active' : ''}`} aria-current={ariaCurrent} tabIndex={0}>{trigger}</span>
            )}
            <div
              className={`nav-dropdown__menu${item.children.length > 8 ? ' nav-dropdown__menu--dense' : ''}`}
              aria-label={`قائمة ${item.label}`}
            >
              {item.to && item.kind === 'node' ? (
                <Link to={item.to} className="nav-dropdown__all">{viewAllLabel(item)}</Link>
              ) : item.kind === 'group' && item.groupTo ? (
                <Link to={item.groupTo} className="nav-dropdown__all" data-testid="group-all">{viewAllLabel(item)}</Link>
              ) : null}
              <FlyoutList items={item.children} />
            </div>
          </div>
        );
      })}
    </>
  );
}
