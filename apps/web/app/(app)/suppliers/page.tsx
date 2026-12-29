import { Suspense } from 'react';
import { SuppliersView } from '@/components/suppliers/SuppliersView';

export const metadata = {
  title: 'Suppliers | 5G Chicken',
};

export default function SuppliersPage() {
  return (
    <Suspense>
      <SuppliersView />
    </Suspense>
  );
}
