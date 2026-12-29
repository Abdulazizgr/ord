import { SupplierProfileView } from '@/components/suppliers/SupplierProfileView';

export const metadata = {
  title: 'Supplier | 5G Chicken',
};

export default function SupplierPage({ params }: { params: { id: string } }) {
  return <SupplierProfileView id={params.id} />;
}
