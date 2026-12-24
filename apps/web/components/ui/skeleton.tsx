import React from 'react';
import { cn } from '@/lib/utils';

export type SkeletonCardVariant =
  | 'stock'
  | 'ledger'
  | 'transfer'
  | 'menu'
  | 'order'
  | 'staff'
  | 'table'
  | 'list';

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  rounded?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | 'full';
}

const ROUNDED_MAP: Record<NonNullable<SkeletonProps['rounded']>, string> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  '3xl': 'rounded-3xl',
  full: 'rounded-full',
};

/** Accessible shimmer placeholder block matching Big Tech skeleton loaders. */
export function Skeleton({ className, rounded = 'xl', ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn('skeleton-shimmer', ROUNDED_MAP[rounded], className)}
      {...props}
    />
  );
}

/** Subtle non-blocking top progress bar shown during background refreshes. */
export function TopRefreshBar({ active, className }: { active: boolean; className?: string }) {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-label="Refreshing data"
      aria-busy="true"
      className={cn('w-full h-0.5 bg-emerald-100 overflow-hidden relative flex-shrink-0', className)}
    >
      <div className="h-full w-1/3 bg-emerald-600 rounded-full loading-progress-bar" />
    </div>
  );
}

/** Reusable KPI / summary stat strip skeleton. */
export function StatCardsSkeleton({
  count = 4,
  gridClassName = 'grid grid-cols-2 sm:grid-cols-4 gap-3',
}: {
  count?: number;
  gridClassName?: string;
}) {
  return (
    <div aria-busy="true" className={gridClassName}>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="p-3.5 bg-white border border-stone-200/90 rounded-2xl space-y-2 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3 w-20" rounded="md" />
            <Skeleton className="h-5 w-5" rounded="md" />
          </div>
          <Skeleton className="h-6 w-16" rounded="lg" />
          <Skeleton className="h-2.5 w-24" rounded="md" />
        </div>
      ))}
    </div>
  );
}

function renderCardBody(variant: SkeletonCardVariant) {
  switch (variant) {
    case 'ledger':
      return (
        <>
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-32" rounded="full" />
            <Skeleton className="h-3 w-14" rounded="md" />
          </div>
          <Skeleton className="h-4 w-3/4" rounded="lg" />
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <Skeleton className="h-3 w-16" rounded="md" />
              <Skeleton className="h-3 w-14" rounded="md" />
            </div>
            <Skeleton className="h-3 w-5/6" rounded="md" />
          </div>
          <div className="pt-2 border-t border-stone-200 flex items-center justify-between">
            <Skeleton className="h-3 w-28" rounded="md" />
            <Skeleton className="h-3.5 w-16" rounded="md" />
          </div>
        </>
      );

    case 'stock':
      return (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1.5 flex-1">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-16" rounded="full" />
                <Skeleton className="h-4 w-20" rounded="full" />
              </div>
              <Skeleton className="h-5 w-3/4" rounded="lg" />
              <Skeleton className="h-3 w-1/2" rounded="md" />
            </div>
            <Skeleton className="h-8 w-8 shrink-0" rounded="xl" />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 bg-stone-50 border border-stone-200/80 rounded-2xl space-y-2">
              <Skeleton className="h-3 w-20" rounded="md" />
              <Skeleton className="h-6 w-24" rounded="lg" />
              <div className="flex gap-1.5 pt-1">
                <Skeleton className="h-8 flex-1" rounded="xl" />
                <Skeleton className="h-8 flex-1" rounded="xl" />
              </div>
            </div>
            <div className="p-3 bg-stone-50 border border-stone-200/80 rounded-2xl space-y-2">
              <Skeleton className="h-3 w-20" rounded="md" />
              <Skeleton className="h-6 w-24" rounded="lg" />
              <div className="flex gap-1.5 pt-1">
                <Skeleton className="h-8 flex-1" rounded="xl" />
                <Skeleton className="h-8 flex-1" rounded="xl" />
              </div>
            </div>
          </div>
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between">
            <Skeleton className="h-3 w-28" rounded="md" />
            <Skeleton className="h-4 w-20" rounded="md" />
          </div>
        </>
      );

    case 'transfer':
      return (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-24" rounded="lg" />
              <Skeleton className="h-5 w-20" rounded="full" />
            </div>
            <Skeleton className="h-4 w-3/4" rounded="lg" />
            <Skeleton className="h-3.5 w-2/3" rounded="md" />
          </div>
          <Skeleton className="h-9 w-28 shrink-0" rounded="xl" />
        </div>
      );

    case 'menu':
      return (
        <>
          <Skeleton className="aspect-square w-full" rounded="2xl" />
          <div className="space-y-1.5 pt-1">
            <Skeleton className="h-3 w-16" rounded="md" />
            <Skeleton className="h-4 w-4/5" rounded="lg" />
            <div className="flex items-center justify-between pt-1">
              <Skeleton className="h-5 w-20" rounded="lg" />
              <Skeleton className="h-8 w-16" rounded="xl" />
            </div>
          </div>
        </>
      );

    case 'list':
      return (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 flex-1 min-w-0">
            <Skeleton className="w-14 h-14 sm:w-16 sm:h-16 shrink-0" rounded="xl" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-3 w-16" rounded="md" />
              <Skeleton className="h-4 w-48 max-w-full" rounded="lg" />
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Skeleton className="h-5 w-20" rounded="lg" />
            <Skeleton className="h-8 w-16" rounded="xl" />
          </div>
        </div>
      );

    case 'order':
      return (
        <>
          <div className="pb-3 border-b border-stone-200/70 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-12" rounded="lg" />
                <Skeleton className="h-4 w-28" rounded="md" />
              </div>
              <Skeleton className="h-6 w-16" rounded="xl" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <Skeleton className="h-5 w-20" rounded="full" />
                <Skeleton className="h-5 w-16" rounded="full" />
              </div>
              <Skeleton className="h-3 w-28" rounded="md" />
            </div>
          </div>
          <div className="space-y-2 py-1">
            <div className="flex justify-between">
              <Skeleton className="h-3.5 w-40" rounded="md" />
              <Skeleton className="h-3.5 w-16" rounded="md" />
            </div>
            <div className="flex justify-between">
              <Skeleton className="h-3.5 w-32" rounded="md" />
              <Skeleton className="h-3.5 w-16" rounded="md" />
            </div>
          </div>
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between">
            <Skeleton className="h-5 w-24" rounded="lg" />
            <div className="flex gap-1.5">
              <Skeleton className="h-8 w-16" rounded="xl" />
              <Skeleton className="h-8 w-24" rounded="xl" />
            </div>
          </div>
        </>
      );

    case 'staff':
      return (
        <>
          <div className="flex items-center gap-3">
            <Skeleton className="w-12 h-12 shrink-0" rounded="full" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-32" rounded="lg" />
              <div className="flex gap-1.5">
                <Skeleton className="h-4 w-20" rounded="full" />
                <Skeleton className="h-4 w-14" rounded="full" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Skeleton className="h-10 w-full" rounded="xl" />
            <Skeleton className="h-10 w-full" rounded="xl" />
          </div>
          <div className="pt-2 border-t border-stone-200 flex gap-2">
            <Skeleton className="h-8 flex-1" rounded="xl" />
            <Skeleton className="h-8 flex-1" rounded="xl" />
          </div>
        </>
      );

    case 'table':
      return (
        <>
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-24" rounded="lg" />
            <Skeleton className="h-5 w-20" rounded="full" />
          </div>
          <Skeleton className="h-3.5 w-20" rounded="md" />
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between">
            <Skeleton className="h-7 w-24" rounded="xl" />
            <div className="flex gap-1.5">
              <Skeleton className="h-7 w-7" rounded="lg" />
              <Skeleton className="h-7 w-7" rounded="lg" />
            </div>
          </div>
        </>
      );
  }
}

/** Parameterizable responsive grid of content-aware shimmer cards. */
export function CardGridSkeleton({
  variant,
  count = 6,
  gridClassName,
}: {
  variant: SkeletonCardVariant;
  count?: number;
  gridClassName?: string;
}) {
  const defaultGrid =
    variant === 'transfer' || variant === 'list'
      ? 'space-y-3'
      : variant === 'table'
      ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4'
      : variant === 'menu'
      ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
      : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4';

  const cardChrome =
    variant === 'ledger'
      ? 'p-3.5 bg-stone-50 border border-stone-200 rounded-2xl flex flex-col justify-between gap-2.5'
      : variant === 'transfer'
      ? 'p-4 sm:p-5 bg-stone-50 border border-stone-200 rounded-2xl'
      : variant === 'list'
      ? 'bg-white border border-stone-200/90 rounded-2xl p-3 sm:p-4 shadow-xs'
      : 'p-4 sm:p-5 bg-white border border-stone-200/90 rounded-3xl shadow-xs flex flex-col justify-between gap-3';

  return (
    <div aria-busy="true" aria-label="Loading content" className={cn(gridClassName || defaultGrid)}>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className={cardChrome}>
          {renderCardBody(variant)}
        </div>
      ))}
    </div>
  );
}

/** 3-column KDS Kanban shimmer board matching New / Preparing / Ready columns. */
export function KdsBoardSkeleton() {
  return (
    <div aria-busy="true" className="flex-1 flex flex-col overflow-hidden">
      <div className="lg:hidden grid grid-cols-3 p-1 bg-white border border-stone-200/90 rounded-2xl mx-3 sm:mx-5 mt-2.5 mb-1 gap-1.5 flex-shrink-0">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" rounded="xl" />
        ))}
      </div>
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4 p-3 sm:p-5 overflow-hidden">
        {Array.from({ length: 3 }).map((_, colIdx) => (
          <div
            key={colIdx}
            className={`${colIdx === 0 ? 'flex' : 'hidden lg:flex'} flex-col bg-stone-100/70 border border-stone-200/90 rounded-3xl p-3.5 sm:p-4 gap-3`}
          >
            <div className="pb-2.5 border-b border-stone-200/80 flex items-center gap-2">
              <Skeleton className="h-4 w-36" rounded="md" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              {Array.from({ length: 2 }).map((_, cardIdx) => (
                <div key={cardIdx} className="bg-white border border-stone-200/90 rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-5 w-12" rounded="lg" />
                    <div className="flex gap-1.5">
                      <Skeleton className="h-5 w-14" rounded="full" />
                      <Skeleton className="h-5 w-20" rounded="full" />
                    </div>
                  </div>
                  <Skeleton className="h-3 w-28" rounded="md" />
                  <div className="space-y-2 py-2 border-t border-b border-stone-100">
                    <Skeleton className="h-4 w-3/4" rounded="md" />
                    <Skeleton className="h-4 w-2/3" rounded="md" />
                  </div>
                  <Skeleton className="h-10 w-full" rounded="xl" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Profit & Financial Analytics full-page skeleton. */
export function AnalyticsSkeleton() {
  return (
    <div aria-busy="true" className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-[#F8F9FA] no-scrollbar">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="bg-white border border-stone-200/90 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10" rounded="2xl" />
            <Skeleton className="h-7 w-48" rounded="xl" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-40" rounded="2xl" />
            <Skeleton className="h-9 w-44" rounded="2xl" />
          </div>
        </div>
        <StatCardsSkeleton count={4} gridClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white border border-stone-200/90 rounded-3xl p-5 space-y-4 shadow-xs">
            <Skeleton className="h-5 w-44" rounded="lg" />
            <Skeleton className="h-64 w-full" rounded="2xl" />
          </div>
          <div className="bg-white border border-stone-200/90 rounded-3xl p-5 space-y-3 shadow-xs">
            <Skeleton className="h-5 w-36" rounded="lg" />
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-stone-100 last:border-none">
                <Skeleton className="h-4 w-32" rounded="md" />
                <Skeleton className="h-4 w-16" rounded="md" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Inventory workspace shimmer skeleton matching header, tabs, KPIs, search & cards. */
export function InventoryWorkspaceSkeleton() {
  return (
    <div aria-busy="true" className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-[#F8F9FA] no-scrollbar">
      <div className="bg-white border border-stone-200 rounded-3xl p-5 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-200">
          <Skeleton className="h-6 w-48" rounded="xl" />
          <div className="flex gap-2">
            <Skeleton className="h-9 w-28" rounded="xl" />
            <Skeleton className="h-9 w-32" rounded="xl" />
          </div>
        </div>
        <StatCardsSkeleton count={4} />
        <Skeleton className="h-11 w-full" rounded="2xl" />
        <div className="flex flex-col sm:flex-row justify-between gap-3">
          <Skeleton className="h-9 w-64" rounded="2xl" />
          <Skeleton className="h-9 w-56" rounded="2xl" />
        </div>
      </div>
      <CardGridSkeleton variant="stock" count={6} />
    </div>
  );
}

/** Full authenticated shell skeleton (Navbar + Station Workspace) used on hard reload & navigation. */
export function AppShellSkeleton() {
  return (
    <div aria-busy="true" className="h-screen h-[100dvh] w-full flex flex-col bg-[#F8F9FA] overflow-hidden">
      {/* Top Navbar Skeleton */}
      <header className="bg-white border-b border-stone-200/90 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <Skeleton className="w-9 h-9" rounded="full" />
          <div className="space-y-1">
            <Skeleton className="h-4 w-24" rounded="md" />
            <Skeleton className="h-2.5 w-32 hidden sm:block" rounded="md" />
          </div>
        </div>
        <div className="hidden md:flex items-center gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-20" rounded="xl" />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-8" rounded="full" />
          <Skeleton className="h-8 w-16" rounded="full" />
          <Skeleton className="h-9 w-24" rounded="full" />
        </div>
      </header>

      {/* Main Content Skeleton */}
      <div className="flex-1 overflow-hidden p-4 sm:p-6 space-y-5 max-w-7xl w-full mx-auto">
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
    </div>
  );
}
