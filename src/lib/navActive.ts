/**
 * Which menu link is the page being looked at. React Router's NavLink compares the PATH only, so every link to
 * /books?node=… (all the series and categories of the top menu and the strip) looked "current" together and the
 * whole row was shaded. A link is current when it is the same path AND the same item (?node= / ?series= / ?category=).
 */
import type { MenuView } from '@/lib/menuView';

/** The filters that make /books a different page: which item it shows. */
const ITEM_PARAMS = ['node', 'series', 'category'] as const;

const trimSlash = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path);

const BASE = 'http://local.invalid';

export function linkIsCurrent(to: string, pathname: string, search: string): boolean {
  let target: URL;
  try {
    target = new URL(to, BASE);
  } catch {
    return false;
  }
  // a link to another site (absolute, protocol-relative, mailto:) is never a page of this one, whatever its path
  if (target.origin !== BASE) return false;
  const want = trimSlash(target.pathname);
  const here = trimSlash(pathname);
  const samePath = want === '/' ? here === '/' : here === want || here.startsWith(`${want}/`);
  if (!samePath) return false;

  const have = new URLSearchParams(search);
  const asked = ITEM_PARAMS.filter((key) => target.searchParams.has(key));
  // A link to the whole list («الكتب») is current only while no single item is open.
  if (asked.length === 0) return ITEM_PARAMS.every((key) => !have.has(key));
  return asked.every((key) => target.searchParams.get(key) === have.get(key));
}

/**
 * The same catalog item can be opened in three ways: ?node=<id>, ?series=<id> (a series keeps its id) and ?category=<slug> (the strip under the header).
 * An entry that is a node is the page when the URL names that node in any of them.
 */
function opensNode(item: MenuView, pathname: string, search: string): boolean {
  if (!item.nodeId || trimSlash(pathname) !== '/books') return false;
  const query = new URLSearchParams(search);
  const id = query.get('node') ?? query.get('series');
  if (id && id === item.nodeId) return true;
  const slug = query.get('category');
  return Boolean(slug && item.nodeSlug && slug === item.nodeSlug);
}

/** The entry itself is the page being looked at (not just something inside it). */
export function entryIsPage(item: MenuView, pathname: string, search: string): boolean {
  if (item.to && !item.external && linkIsCurrent(item.to, pathname, search)) return true;
  if (opensNode(item, pathname, search)) return true;
  return Boolean(item.groupTo && linkIsCurrent(item.groupTo, pathname, search));
}

/** The entry is the page being looked at, or holds it somewhere inside (so «القصص والموسوعات» stays marked on one of its categories). */
export function entryIsCurrent(item: MenuView, pathname: string, search: string): boolean {
  return entryIsPage(item, pathname, search) || item.children.some((child) => entryIsCurrent(child, pathname, search));
}
