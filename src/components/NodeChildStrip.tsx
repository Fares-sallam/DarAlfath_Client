import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import ScrollRail from '@/components/ScrollRail';
import SectionHeader from '@/components/SectionHeader';
import { useNodePagePreview } from '@/lib/displayPreview';
import { CHILD_STRIP_DEFAULT_SIZE, childStripSettings, nodeHref, type NodePageModel } from '@/lib/nodePage';

/**
 * The sub-categories of a series / section as a strip of pictures with their names, right under the page's name and text
 * (the books' own strips come after it). A card opens that category's books. It moves by itself one card at a time and starts
 * over from the first once it reaches the end, when the dashboard says so; the dashboard turns the strip on or off per page,
 * and picks each picture (the category's own picture; one without it gets the house mark). While the dashboard edits the page
 * its unsaved draft is what is drawn.
 */
export default function NodeChildStrip({ page }: { page: NodePageModel }) {
  const draft = useNodePagePreview(page.node.id);
  const settings = childStripSettings(draft ? { ...page.node, ...draft } : page.node);
  if (!settings.show || page.cards.length === 0) return null;
  const images = draft?.child_images ?? {};
  // the usual size draws no style at all, so a page nobody resized is exactly what it always was
  const scale = settings.size === CHILD_STRIP_DEFAULT_SIZE ? undefined : ({ '--child-scale': settings.size / 100 } as CSSProperties);

  return (
    <section className="child-strip" style={scale} data-testid="child-strip" data-auto={settings.auto ? 'on' : 'off'} data-secs={settings.secs} data-size={settings.size}>
      <SectionHeader title="التصنيفات الفرعية" subtitle={`${page.cards.length} تصنيف`} />
      <ScrollRail ariaLabel="التصنيفات الفرعية" className="child-strip__rail" drag autoMs={settings.auto ? settings.secs * 1000 : undefined}>
        {page.cards.map(({ node, total }) => {
          const picture = node.id in images ? images[node.id] : node.image_url;
          return (
            <Link key={node.id} to={nodeHref(node)} className="child-card" data-testid="child-card" draggable={false} aria-label={`${node.name_ar}، ${total} كتاب`}>
              <span className={`child-card__pic${picture ? '' : ' child-card__pic--empty'}`}>
                {picture ? <img src={picture} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
              </span>
              <span className="child-card__name">{node.name_ar}</span>
            </Link>
          );
        })}
      </ScrollRail>
    </section>
  );
}
