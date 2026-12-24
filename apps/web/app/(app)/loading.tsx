import React from 'react';
import { CardGridSkeleton, Skeleton, StatCardsSkeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <div aria-busy="true" className="flex-1 overflow-hidden p-4 sm:p-6 space-y-5 bg-[#F8F9FA] max-w-7xl w-full mx-auto">
      <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-6 w-48" rounded="xl" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24" rounded="xl" />
            <Skeleton className="h-8 w-24" rounded="xl" />
          </div>
        </div>
        <Skeleton className="h-10 w-full" rounded="2xl" />
      </div>
      <StatCardsSkeleton count={4} />
      <CardGridSkeleton variant="order" count={6} />
    </div>
  );
}
