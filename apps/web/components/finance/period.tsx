'use client';

import React, { useState } from 'react';
import { useTranslation } from '@/lib/i18n';
import { Field, Select, dayKey, inputClass, shiftDay } from './shared';

const PERIODS = ['today', 'week', 'month', 'last', 'custom'] as const;
type Period = (typeof PERIODS)[number];

/** The dates a list shows. `select` goes with the other filters, and `dates` under them. */
export function usePeriod() {
  const { t } = useTranslation();
  const today = dayKey();
  const [period, setPeriod] = useState<Period>('month');
  const [custom, setCustom] = useState({ from: today, to: today });

  const thisMonth = `${today.slice(0, 7)}-01`;
  const lastEnd = shiftDay(thisMonth, -1);
  const range = {
    today: { from: today, to: today },
    week: { from: shiftDay(today, -6), to: today },
    month: { from: thisMonth, to: today },
    last: { from: `${lastEnd.slice(0, 7)}-01`, to: lastEnd },
    custom,
  }[period];

  const select = (
    <Select aria-label={t('exp_period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
      {PERIODS.map((p) => (
        <option key={p} value={p}>
          {t(`exp_p_${p}`)}
        </option>
      ))}
    </Select>
  );
  const dates = period === 'custom' && (
    <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
      <Field label={t('exp_from')}>
        <input type="date" className={inputClass} max={custom.to} value={custom.from} onChange={(e) => e.target.value && e.target.value <= custom.to && setCustom({ ...custom, from: e.target.value })} />
      </Field>
      <Field label={t('exp_to')}>
        <input type="date" className={inputClass} min={custom.from} max={today} value={custom.to} onChange={(e) => e.target.value >= custom.from && setCustom({ ...custom, to: e.target.value })} />
      </Field>
    </div>
  );
  return { ...range, select, dates };
}
