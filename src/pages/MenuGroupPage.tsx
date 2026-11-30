import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Strip } from '@/components/NodeStrips';
import { useCatalogNodes, useProductNodeLinks, useWebMenuItems } from '@/hooks/useCatalogTree';
import { usePrivateSeo } from '@/hooks/useSeo';
import { useProducts } from '@/hooks/useStorefront';
import { buildGroupPage, groupPath } from '@/lib/menuView';
import { nodeHref } from '@/lib/nodePage';

/**
 * What a group in the top menu opens (the button inside it): the nodes the group gathers, one under the other, each as a
 * strip of its books with its own «عرض الكل». The group is the dashboard's «خريطة العرض» row, so the page follows it.
 */
export default function MenuGroupPage() {
  const { itemId = '' } = useParams();
  const { data: items = [], isLoading: loadingItems } = useWebMenuItems();
  const { data: nodes = [], isLoading: loadingNodes } = useCatalogNodes();
  const { data: links = [], isLoading: loadingLinks } = useProductNodeLinks();
  const { data: products = [], isLoading: loadingProducts } = useProducts();
  const loading = loadingItems || loadingNodes || loadingLinks || loadingProducts;
  const page = useMemo(() => (loading ? null : buildGroupPage(items, nodes, links, products, itemId)), [loading, items, nodes, links, products, itemId]);

  // a page made from a menu row is not one to find in search results (its nodes have their own pages)
  usePrivateSeo(page?.label ?? 'كتب', groupPath(itemId));

  if (loading) return <div className="page-card" aria-busy="true"><p>جاري التحميل…</p></div>;
  if (!page) {
    return (
      <div className="page-card" data-testid="group-missing">
        <h1>الصفحة غير متاحة</h1>
        <p>القسم ده مش موجود أو مفيهوش كتب دلوقتي.</p>
        <Link to="/books" className="primary-button">كل الكتب</Link>
      </div>
    );
  }
  return (
    <>
      <section className="node-hero node-hero--plain" data-testid="group-hero">
        <div className="node-hero__text" data-align="right">
          <h1>{page.label}</h1>
          <p className="node-hero__count">{page.total} كتاب</p>
        </div>
      </section>
      <div className="node-strips" data-testid="group-strips">
        {page.strips.map((strip) => (
          <Strip key={strip.node.id} title={strip.node.name_ar} books={strip.books} total={strip.total} href={nodeHref(strip.node)} testId="group-strip" />
        ))}
      </div>
    </>
  );
}
