import StoreDepartments from '@/components/StoreDepartments';
import { useSeo } from '@/hooks/useSeo';
import { titleFor } from '@/lib/seo';

export default function DepartmentsPage() {
  useSeo({
    title: titleFor('أقسام المتجر'),
    description: 'تصفح أقسام دار الفتح واختر القسم المناسب للوصول إلى كتبه.',
    path: '/store/departments',
  });

  return (
    <div className="page-sections">
      <StoreDepartments layout="grid" />
    </div>
  );
}
