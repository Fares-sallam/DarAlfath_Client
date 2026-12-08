import { test, expect } from '@playwright/test';
import { entryIsCurrent, linkIsCurrent } from '../../src/lib/navActive';
import type { MenuView } from '../../src/lib/menuView';

// The rule that marks the menu entry of the page being looked at, tried on its own against the cases that go wrong:
// same path with another item, a longer path that merely starts the same, other filters, encoded values, outside links.
// (No browser: the function is called directly.)

type Case = [to: string, pathname: string, search: string, expected: boolean, why: string];

const CASES: Case[] = [
  // the home link is current on the home page only (a prefix rule would make "/" current everywhere)
  ['/', '/', '', true, 'home on home'],
  ['/', '/books', '', false, 'home is not current on /books'],
  ['/', '/contact', '', false, 'home is not current on /contact'],
  ['/', '/', '?utm_source=x', true, 'tracking params do not matter'],

  // a link to the whole list is current only while no single item is open
  ['/books', '/books', '', true, 'all books on the list'],
  ['/books', '/books', '?node=A', false, 'all books is not current inside a node'],
  ['/books', '/books', '?series=S', false, 'all books is not current inside a series'],
  ['/books', '/books', '?category=c', false, 'all books is not current inside a category'],
  ['/books', '/books', '?q=حروف&sort=title&view=list', true, 'search, sort and view are not an item'],
  ['/books', '/books', '?min=10&max=50&inStock=1', true, 'price/stock filters are not an item'],

  // the item itself
  ['/books?node=A', '/books', '?node=A', true, 'same node'],
  ['/books?node=A', '/books', '?node=B', false, 'another node (the bug: every /books link was marked)'],
  ['/books?node=A', '/books', '', false, 'no node open'],
  ['/books?node=A', '/books', '?node=A&sort=price', true, 'extra filters keep it marked'],
  ['/books?node=A', '/books', '?sort=price&node=A', true, 'parameter order does not matter'],
  ['/books?node=A', '/books', '?node=a', false, 'ids are exact, not case-folded'],
  ['/books?node=A', '/books', '?node=AB', false, 'a longer id is another node'],
  ['/books?node=A', '/books', '?node=', false, 'an empty id is not the node'],
  ['/books?node=A', '/categories', '?node=A', false, 'same query on another page'],
  ['/books?series=S', '/books', '?series=S', true, 'same series'],
  ['/books?series=S', '/books', '?series=T', false, 'another series'],
  ['/books?series=S', '/books', '?node=S', false, 'series and node are different parameters'],
  ['/books?category=c', '/books', '?category=c', true, 'same category'],
  ['/books?category=c', '/books', '?category=d', false, 'another category'],
  ['/books?category=c', '/books', '?category=c&node=Z', true, 'asks for the category only'],
  ['/books?series=S&node=N', '/books', '?series=S', false, 'a link that names two items needs both'],
  ['/books?series=S&node=N', '/books', '?series=S&node=N', true, 'both present'],

  // paths
  ['/books', '/books-extra', '', false, 'a path that only starts the same is another page'],
  ['/books', '/books/', '', true, 'trailing slash on the page'],
  ['/books/', '/books', '', true, 'trailing slash on the link'],
  ['/group/g1', '/group/g1', '', true, 'a group page'],
  ['/group/g1', '/group/g10', '', false, 'a group whose id starts the same'],
  ['/contact', '/contact', '', true, 'contact'],
  ['/contact', '/contact', '?node=A', false, 'a plain link with an item param on the page is still checked as "no item"'],

  // encoding
  ['/books?category=%D9%83%D8%AA%D8%A8', '/books', '?category=%D9%83%D8%AA%D8%A8', true, 'encoded arabic slug'],
  ['/books?category=كتب', '/books', '?category=%D9%83%D8%AA%D8%A8', true, 'raw vs encoded arabic slug'],
  ['/books?category=a%20b', '/books', '?category=a+b', true, 'space as %20 or +'],

  // things that are not an app page
  ['https://example.com/books?node=A', '/books', '?node=A', false, 'an outside site is never the current page'],
  ['//example.com/books?node=A', '/books', '?node=A', false, 'a protocol-relative outside link'],
  ['mailto:x@y.com', '/books', '', false, 'mailto'],
  ['/books#top', '/books', '', true, 'a fragment is ignored'],
  ['', '/', '', true, 'an empty link is this page (the base)'],
];

for (const [to, pathname, search, expected, why] of CASES) {
  test(`linkIsCurrent(${JSON.stringify(to)} | ${pathname}${search}) → ${expected}: ${why}`, () => {
    expect(linkIsCurrent(to, pathname, search)).toBe(expected);
  });
}

test('linkIsCurrent: a malformed link never throws', () => {
  expect(() => linkIsCurrent('http://[bad', '/', '')).not.toThrow();
  expect(linkIsCurrent('http://[bad', '/', '')).toBe(false);
});

const entry = (over: Partial<MenuView>): MenuView => ({
  key: 'k', label: 'عنصر', to: null, external: false, kind: 'node', nodeId: null, nodeSlug: null, nodeType: null, count: 0,
  itemId: null, groupTo: null, children: [], preview: [], ...over,
});

test('entryIsCurrent: an entry is marked when it is the page, or holds it at any depth, and never for a sibling', () => {
  const deep = entry({ key: 'deep', to: '/books?node=D3' });
  const tree = entry({
    key: 'top', to: '/books?node=T',
    children: [
      entry({ key: 'c1', to: '/books?node=D1', children: [entry({ key: 'c2', to: '/books?node=D2', children: [deep] })] }),
      entry({ key: 'c1b', to: '/books?node=X' }),
    ],
  });
  const sibling = entry({ key: 'sib', to: '/books?node=S', children: [entry({ key: 's1', to: '/books?node=S1' })] });

  expect(entryIsCurrent(tree, '/books', '?node=T')).toBe(true); // itself
  expect(entryIsCurrent(tree, '/books', '?node=D1')).toBe(true); // a child
  expect(entryIsCurrent(tree, '/books', '?node=D3')).toBe(true); // three levels down
  expect(entryIsCurrent(sibling, '/books', '?node=D3')).toBe(false);
  expect(entryIsCurrent(tree, '/books', '?node=S1')).toBe(false);
  expect(entryIsCurrent(tree, '/books', '')).toBe(false);
  expect(entryIsCurrent(tree, '/contact', '')).toBe(false);
});

test('entryIsCurrent: a heading with no link is marked through what is inside it, and its own page counts', () => {
  const group = entry({
    key: 'g', kind: 'group', to: null, groupTo: '/group/gid',
    children: [entry({ key: 'n', to: '/books?node=N' })],
  });
  expect(entryIsCurrent(group, '/books', '?node=N')).toBe(true);
  expect(entryIsCurrent(group, '/group/gid', '')).toBe(true);
  expect(entryIsCurrent(group, '/group/other', '')).toBe(false);
  expect(entryIsCurrent(entry({ key: 'empty' }), '/books', '?node=N')).toBe(false);
});

test('entryIsCurrent: an outside link is never marked, even with the same path, and does not hide a real child', () => {
  const outside = entry({ key: 'o', to: 'https://example.com/books?node=A', external: true });
  expect(entryIsCurrent(outside, '/books', '?node=A')).toBe(false);
  const parent = entry({ key: 'p', to: null, children: [outside, entry({ key: 'real', to: '/books?node=A' })] });
  expect(entryIsCurrent(parent, '/books', '?node=A')).toBe(true);
});

test('entryIsCurrent: the same node is recognised however its page is opened (?node=, ?series=, ?category=<slug>), and no other', () => {
  const category = entry({ key: 'c', to: '/books?node=CAT', nodeId: 'CAT', nodeSlug: 'handwriting' });
  const series = entry({ key: 's', to: '/books?series=SER', nodeId: 'SER', nodeSlug: 'main-series', nodeType: 'series' });
  const top = entry({ key: 't', to: '/books?node=TOP', nodeId: 'TOP', nodeSlug: 'top', children: [category] });

  // the strip under the header opens a category by its slug
  expect(entryIsCurrent(category, '/books', '?category=handwriting')).toBe(true);
  expect(entryIsCurrent(top, '/books', '?category=handwriting')).toBe(true); // the section that holds it
  expect(entryIsCurrent(category, '/books', '?category=handwritin')).toBe(false); // a slug that only starts the same
  expect(entryIsCurrent(category, '/books', '?category=HANDWRITING')).toBe(false);
  // a series is linked as ?series= but a departments card or a breadcrumb may open it as ?node=
  expect(entryIsCurrent(series, '/books', '?node=SER')).toBe(true);
  expect(entryIsCurrent(series, '/books', '?series=SER')).toBe(true);
  expect(entryIsCurrent(series, '/books', '?node=SER2')).toBe(false);
  // only the books page opens items this way
  expect(entryIsCurrent(category, '/categories', '?category=handwriting')).toBe(false);
  // an entry with no node (a plain link) is never matched by an item parameter
  expect(entryIsCurrent(entry({ key: 'l', to: '/contact', kind: 'link' }), '/books', '?node=CAT')).toBe(false);
});
