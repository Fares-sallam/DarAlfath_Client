/**
 * The website's top menu as the header draws it, worked out from the dashboard's «خريطة العرض» (menu rows), the catalog
 * tree and the books the visitor's country can see. Each entry is a link, a heading that only gathers sub-entries, or a
 * series / category / section with its own page; a node with nothing under it and no books is left out (an empty
 * door), and anything switched off is left out with everything inside it.
 */
import type { CatalogNode, NodeType, ProductLink } from '@/lib/catalogTree';
import { resolveMenu, type MenuItem, type ResolvedMenuItem } from '@/lib/menuMap';
import { nodeHref, orderBooks, productIdsUnder, type NodeStrip } from '@/lib/nodePage';
import type { ProductItem } from '@/types/store';

export interface MenuView {
  key: string;
  label: string;
  /** Where it goes; null for a heading that only gathers sub-entries. */
  to: string | null;
  /** A link to another site (opened in a new tab). */
  external: boolean;
  kind: ResolvedMenuItem['kind'];
  /** The node's page, when the entry is one (to show its count and «عرض كل كتب …»). */
  nodeId: string | null;
  /** The node's slug (a category is also opened as ?category=<slug>, e.g. from the strip under the header); null for the rest. */
  nodeSlug: string | null;
  /** What the node is (a section, series, category or collection); null for the rest. */
  nodeType: NodeType | null;
  /** How many books the node holds; for a group, how many different books its nodes hold together (a book in two of them counts once); 0 for the rest. */
  count: number;
  /** The menu row's id (null for a sub-entry the tree fills in on its own). */
  itemId: string | null;
  /** A group's page: its nodes one under the other (null for everything else, and for a group with no node in it). */
  groupTo: string | null;
  children: MenuView[];
  /** A few of the node's own books, for an entry with nothing below it. */
  preview: ProductItem[];
}

const FIXED_PATHS: Partial<Record<ResolvedMenuItem['kind'], string>> = { home: '/', books: '/books', contact: '/contact' };
const PREVIEW = 3;

const THE_TYPE: Record<NodeType, string> = { section: 'القسم', series: 'السلسلة', category: 'التصنيف', collection: 'المجموعة' };

/** The button that opens a node's whole page, named for what it really is: «عرض كل القسم …», «عرض كل السلسلة …», «عرض كل التصنيف …», «عرض كل المجموعة …». */
export function viewAllLabel(entry: Pick<MenuView, 'nodeType' | 'label'>): string {
  return entry.nodeType ? `عرض كل ${THE_TYPE[entry.nodeType]} ${entry.label}` : `عرض كل ${entry.label}`;
}

/** How many flyouts open one after another from a row: its own sub-menus and, last, a list of books (0 = none). */
export function flyoutDepth(entry: MenuView): number {
  if (entry.children.length > 0) return 1 + Math.max(...entry.children.map(flyoutDepth));
  return entry.preview.length > 0 ? 1 : 0;
}

/** Where a group's page lives (its nodes one under the other). */
export const groupPath = (itemId: string): string => `/group/${itemId}`;

/** The nodes a group gathers, in its order: a node stops the walk (what is under it is among its books already); a group inside it is walked into. */
export function groupNodeIds(children: readonly MenuView[]): string[] {
  const out: string[] = [];
  for (const child of children) {
    if (child.kind === 'node' && child.nodeId) out.push(child.nodeId);
    else if (child.kind === 'group') out.push(...groupNodeIds(child.children));
  }
  return [...new Set(out)];
}

/** The books of a node (and everything under it) that the visitor's country can see. */
function booksReader(nodes: readonly CatalogNode[], links: readonly ProductLink[], products: readonly ProductItem[]) {
  const byProduct = new Map<string, ProductItem>();
  for (const product of products) if (!byProduct.has(product.product_id)) byProduct.set(product.product_id, product);
  return (id: string) => [...productIdsUnder(nodes, links, id)].map((pid) => byProduct.get(pid)).filter((p): p is ProductItem => Boolean(p));
}

export function buildMenuView(
  items: readonly MenuItem[],
  nodes: readonly CatalogNode[],
  links: readonly ProductLink[],
  products: readonly ProductItem[],
): MenuView[] {
  if (items.length === 0 || nodes.length === 0) return [];
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const booksOf = booksReader(nodes, links, products);
  /** Different books across the nodes a group gathers (a book that is in two of them counts once). */
  const groupCount = (children: readonly MenuView[]): number => {
    const ids = new Set<string>();
    for (const nodeId of groupNodeIds(children)) for (const book of booksOf(nodeId)) ids.add(book.product_id);
    return ids.size;
  };

  const build = (entry: ResolvedMenuItem): MenuView | null => {
    if (!entry.visible) return null;
    const children = entry.children.map(build).filter((c): c is MenuView => c !== null);

    if (entry.kind === 'group') {
      return children.length === 0 ? null : {
        key: entry.key, label: entry.label, to: null, external: false, kind: 'group', nodeId: null, nodeSlug: null, nodeType: null, count: groupCount(children), itemId: entry.item?.id ?? null,
        groupTo: groupNodeIds(children).length > 0 && entry.item ? groupPath(entry.item.id) : null, children, preview: [],
      };
    }
    if (entry.kind === 'node') {
      const node = entry.nodeId ? nodeById.get(entry.nodeId) : undefined;
      if (!node) return null;
      const books = booksOf(node.id);
      if (books.length === 0 && children.length === 0) return null;
      return {
        key: entry.key, label: entry.label, to: nodeHref(node), external: false, kind: 'node', nodeId: node.id, nodeSlug: node.slug || null, nodeType: node.type, count: books.length, itemId: entry.item?.id ?? null, groupTo: null,
        children,
        preview: children.length === 0 ? orderBooks(books, node.id, links, node.books_sort_web).slice(0, PREVIEW) : [],
      };
    }
    if (entry.kind === 'link') {
      const url = entry.item?.url?.trim();
      if (!url) return null;
      return {
        key: entry.key, label: entry.label, to: url, external: !url.startsWith('/'), kind: 'link', nodeId: null, nodeSlug: null, nodeType: null, count: 0, itemId: entry.item?.id ?? null, groupTo: null, children, preview: [],
      };
    }
    const to = FIXED_PATHS[entry.kind];
    return to ? { key: entry.key, label: entry.label, to, external: false, kind: entry.kind, nodeId: null, nodeSlug: null, nodeType: null, count: 0, itemId: entry.item?.id ?? null, groupTo: null, children, preview: [] } : null;
  };

  return resolveMenu(items, nodes, 'web').map(build).filter((entry): entry is MenuView => entry !== null);
}

export interface GroupPageModel {
  itemId: string;
  label: string;
  /** different books across all its strips */
  total: number;
  /** one strip per node the group gathers, in the group's order */
  strips: NodeStrip[];
}

/** The page a group's button opens: one strip of books for each node the group gathers, one under the other. */
export function buildGroupPage(
  items: readonly MenuItem[],
  nodes: readonly CatalogNode[],
  links: readonly ProductLink[],
  products: readonly ProductItem[],
  itemId: string,
): GroupPageModel | null {
  const find = (list: readonly MenuView[]): MenuView | null => {
    for (const entry of list) {
      if (entry.kind === 'group' && entry.itemId === itemId) return entry;
      const inner = find(entry.children);
      if (inner) return inner;
    }
    return null;
  };
  const group = find(buildMenuView(items, nodes, links, products));
  if (!group) return null;
  const booksOf = booksReader(nodes, links, products);
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const strips: NodeStrip[] = [];
  for (const nodeId of groupNodeIds(group.children)) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    const ordered = orderBooks(booksOf(nodeId), nodeId, links, node.books_sort_web);
    if (ordered.length > 0) strips.push({ node, books: ordered.slice(0, Math.max(1, node.strips_limit)), total: ordered.length });
  }
  return strips.length === 0 ? null : { itemId, label: group.label, total: group.count, strips };
}
