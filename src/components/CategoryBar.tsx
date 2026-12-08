import { Link, useLocation } from 'react-router-dom';
import { linkIsCurrent } from '@/lib/navActive';
import { useWebTree } from '@/hooks/useCatalogTree';
import { useCategoryBar, useSiteContent } from '@/hooks/useStorefront';
import { webBarCategories } from '@/lib/webCatalog';

/**
 * Persistent category strip under the header, on every page — the one-click jump (the header's hover
 * menus hold the full submenus).
 *
 * Which categories show, and in what order, is set in the dashboard (السلاسل والتصنيفات → شريط
 * التصنيفات: the website's own switch and order), as is "كل الكتب" at its head; "كل التصنيفات" (the page of every category) always
 * follows it. Only categories with books in them are ever listed,
 * so the strip fills in on its own as the catalog grows.
 */
export default function CategoryBar() {
  const { pathname, search } = useLocation();
  const tree = useWebTree();
  // The older table is read only when the tree can't be (nothing to draw from).
  const legacy = useCategoryBar({ enabled: !tree.loading && !tree.hasTree });
  const categories = tree.hasTree
    ? webBarCategories(tree.nodes, tree.counts).map((node) => ({ id: node.slug, name: node.name_ar.trim() }))
    : legacy.data;
  const isLoading = tree.loading || (!tree.hasTree && legacy.isLoading);
  const { data: content, isLoading: contentLoading } = useSiteContent();
  const showAll = content?.all_books_in_bar ?? true;

  // Drawn once it's known what goes in it, so nothing appears and then leaves.
  if (isLoading || contentLoading || (categories.length === 0 && !showAll)) return null;

  // Only the pill of the page being looked at is marked (NavLink would mark every /books?category=… pill together).
  const pill = (to: string) => {
    const current = linkIsCurrent(to, pathname, search);
    return { className: `category-bar__pill${current ? ' active' : ''}`, 'aria-current': current ? ('page' as const) : undefined };
  };

  return (
    <nav className="category-bar" aria-label="التصنيفات">
      <div className="container category-bar__track">
        {showAll && (
          <Link to="/books" {...pill('/books')}>
            كل الكتب
          </Link>
        )}
        <Link to="/categories" {...pill('/categories')}>
          كل التصنيفات
        </Link>
        {categories.map((category) => (
          <Link
            key={category.id}
            to={`/books?category=${category.id}`}
            {...pill(`/books?category=${category.id}`)}
          >
            {category.name}
          </Link>
        ))}
      </div>
    </nav>
  );
}
