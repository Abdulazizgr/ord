import { Suspense } from 'react';
import { PayrollView } from '@/components/payroll/PayrollView';

export const metadata = {
  title: 'Payroll | 5G Chicken',
};

export default function PayrollPage() {
  return (
    <Suspense>
      <PayrollView />
    </Suspense>
  );
}
