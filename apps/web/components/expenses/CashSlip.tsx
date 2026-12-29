'use client';

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Slip, SlipLine, SlipTotal } from '@/components/finance/Slip';
import { LoadError, dayKey, focusRing, shiftDay, useDayLabel } from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { CashDay } from './types';

/** The sum a cashier does at the end of the day, written as a till slip. */
export function CashSlip({
  day,
  onDay,
  load,
}: {
  day: string;
  onDay: (day: string) => void;
  load: { data: CashDay | null; error: string | null; loading: boolean; reload: () => void };
}) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const isToday = day >= dayKey();
  // While another day loads, the old sum is not shown under the new date
  const cash = load.data?.date === day ? load.data : undefined;
  const step = cn('flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-stone-600 transition hover:bg-stone-100 disabled:cursor-default disabled:text-stone-300 disabled:hover:bg-transparent', focusRing);
  return (
    <Slip label={t('exp_slip')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-bold text-stone-900">{t('exp_slip')}</h2>
          <div className="-mr-2 flex items-center">
            <button type="button" className={step} aria-label={t('fin_previous_day')} onClick={() => onDay(shiftDay(day, -1))}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span aria-live="polite" className="min-w-[72px] text-center text-sm font-bold text-stone-700">
              {dayLabel(day)}
            </span>
            <button type="button" className={step} aria-label={t('fin_next_day')} disabled={isToday} onClick={() => onDay(shiftDay(day, 1))}>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
        {load.error ? (
          <LoadError message={load.error} onRetry={load.reload} />
        ) : (
          <div aria-busy={!cash}>
            <dl className="mt-3 space-y-2 text-sm">
              <SlipLine label={t('exp_slip_sales')} value={cash?.cashSales} />
              <SlipLine label={t('exp_slip_out')} value={cash?.paidOut} minus />
              <SlipTotal label={t('exp_slip_total')} value={cash?.toCollect} bad={(cash?.toCollect ?? 0) < 0} />
            </dl>
            {cash && cash.toCollect < 0 && <p className="mt-2 text-[13px] font-semibold text-[#C11221]">{t('exp_slip_short')}</p>}
            <div className="mt-5 border-t border-dashed border-stone-300 pt-3 text-[13px]">
              <h3 className="mb-1.5 font-bold text-stone-700">{t('exp_slip_apart')}</h3>
              <dl className="space-y-1">
                <SlipLine label={t('exp_slip_tips')} value={cash?.cashTips} />
                <SlipLine label={t('exp_slip_mobile')} value={cash?.mobile} />
                <SlipLine label={t('exp_slip_bank')} value={cash?.bank} />
              </dl>
            </div>
          </div>
        )}
    </Slip>
  );
}
