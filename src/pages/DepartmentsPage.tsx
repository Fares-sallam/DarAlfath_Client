import StoreDepartments from '@/components/StoreDepartments';
import { siteOrigin, useSeo } from '@/hooks/useSeo';
import { staticSeo } from '@/lib/seo';

export default function DepartmentsPage() {
  // the same title, description and address the edge function writes into the page a crawler is sent
  useSeo(staticSeo('departments', siteOrigin()));

  return (
    <div className="page-sections">
      <StoreDepartments layout="grid" />
    </div>
  );
}
