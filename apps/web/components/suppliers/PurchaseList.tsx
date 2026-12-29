'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CancelButton, byDay, fmt, focusRing, round2, sumActive, useDayLabel } from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { Purchase } from './types';

export function DayHeading({ day, total }: { day: string; total: number }) {
  const dayLabel = useDayLabel();
  return (
    <h3 className="flex items-baseline justify-between gap-4 bg-stone-100 px-4 py-2 text-sm font-bold text-stone-800 sm:px-5">
      {dayLabel(day)}
      <span className="tabular-nums">{fmt(total)}</span>
    </h3>
  );
}

/** Cancelled records stay, but are hidden until asked for. */
export function useCancelled<T extends { cancelledAt: string | null }>(rows: T[]) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const count = rows.filter((r) => r.cancelledAt).length;
  const toggle = count > 0 && (
    <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)} className={cn('w-full cursor-pointer border-t border-stone-200 py-3.5 text-sm font-bold text-stone-600 hover:bg-stone-50 focus-visible:ring-inset', focusRing)}>
      {t(shown ? 'exp_hide_cancelled' : 'exp_show_cancelled')} ({count})
    </button>
  );
  return [shown ? rows : rows.filter((r) => !r.cancelledAt), toggle] as const;
}

/** What was bought, day by day, each written like its receipt. */
export function PurchaseList({ purchases, showSupplier, onCancel }: { purchases: Purchase[]; showSupplier?: boolean; onCancel: (p: Purchase) => void }) {
  const { t } = useTranslation();
  const [rows, toggle] = useCancelled(purchases);
  return (
    <>
      {rows.length === 0 && <p className="border-t border-stone-200 px-4 py-12 text-center text-sm font-semibold text-stone-600">{t('sup_no_purchases')}</p>}
      {byDay(rows).map(([day, list]) => (
        <section key={day}>
          <DayHeading day={day} total={sumActive(list, (p) => p.total)} />
          <ul className="divide-y divide-stone-200">
            {list.map((p) => (
              <li key={p.id} className={cn('px-4 py-4 text-sm sm:px-5', p.cancelledAt && 'text-stone-500')}>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 break-words font-bold">
                    {showSupplier &&
                      (p.supplier ? (
                        <Link href={`/suppliers/${p.supplier.id}`} className={cn('rounded underline decoration-stone-300 underline-offset-4 hover:decoration-stone-900', focusRing)}>
                          {p.supplier.name}
                        </Link>
                      ) : (
                        t('sup_without')
                      ))}
                    <span className={cn(showSupplier && 'block text-[13px] font-medium text-stone-600')}>{t(p.store === 'MAIN_STORE' ? 'sup_main' : 'sup_kitchen')}</span>
                  </p>
                  {p.canChange && <CancelButton label={`${t('sup_cancel_purchase')}: ${fmt(p.total)}`} onClick={() => onCancel(p)} />}
                </div>
                <ul className="mt-2 space-y-1.5">
                  {p.items.map((i) => (
                    <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 sm:grid-cols-[minmax(0,1fr)_190px_100px]">
                      <span className="min-w-0 break-words">{i.name}</span>
                      <span className="order-3 text-[13px] tabular-nums text-stone-600 sm:order-none sm:text-right sm:text-sm">
                        {i.quantity.toLocaleString('en-US')} {i.unit} × {fmt(i.unitPrice)}
                      </span>
                      <span className="text-right tabular-nums">{fmt(i.total)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="ml-auto mt-3 w-full space-y-1 border-t border-stone-200 pt-2 sm:w-[290px]">
                  <Sum label={t('sup_total')} value={p.total} className={cn('font-bold', p.cancelledAt && 'line-through')} />
                  {p.due > 0 && (
                    <>
                      <Sum label={t('sup_paid')} value={round2(p.total - p.due)} />
                      <Sum label={t('sup_unpaid')} value={p.due} className="font-bold text-[#C11221]" />
                    </>
                  )}
                </dl>
                <p className="mt-2 text-[13px] text-stone-500">
                  {t('exp_by')} {p.recordedByName}
                </p>
                {p.note && <p className="break-words text-[13px] text-stone-700">{p.note}</p>}
                {p.cancelledAt && (
                  <p className="break-words text-[13px] font-semibold">
                    {t('exp_cancelled')}: {p.cancelReason}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {toggle}
    </>
  );
}

function Sum({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className={cn('flex justify-between gap-4', className)}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{fmt(value)}</dd>
    </div>
  );
}
