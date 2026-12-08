import { Link, useLocation, type LinkProps } from 'react-router-dom';
import { linkIsCurrent } from '@/lib/navActive';

/** A link that is marked (`active`, aria-current) only while it is the page being looked at, item included: unlike NavLink, a /books?node=… link is not marked by every other /books page. */
export default function CurrentLink({ to, className, ...rest }: LinkProps & { to: string }) {
  const { pathname, search } = useLocation();
  const here = linkIsCurrent(to, pathname, search);
  return <Link to={to} className={[className, here ? 'active' : ''].filter(Boolean).join(' ') || undefined} aria-current={here ? 'page' : undefined} {...rest} />;
}
