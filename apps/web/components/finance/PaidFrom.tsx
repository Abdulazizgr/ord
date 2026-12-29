'use client';

import React, { useState } from 'react';
import type { CashDay } from '@/components/expenses/types';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Field, Money, MoneyInput, dayKey, fmt, focusRing, round2, toNumber, useIsOwner, useLoad } from './shared';

type Source = 'DAILY' | 'COMPANY' | 'BOTH';

export const chip = (on: boolean) =>
  cn(
    'min-h-[44px] cursor-pointer rounded-xl border px-3 text-sm font-bold transition focus-visible:ring-offset-1 sm:min-h-[40px]',
    focusRing,
    on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50',
  );

/** Where a payment comes from. `returned` is the daily cash an edited payment gives back first. */
export function usePaidFrom(total: number, date: string, start?: { dailyCash: number; company: number }, returned = 0) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const [chosen, setSource] = useState<Source | null>(!start ? null : !start.company ? 'DAILY' : start.dailyCash ? 'BOTH' : 'COMPANY');
  const [daily, setDaily] = useState(start?.company && start.dailyCash ? String(start.dailyCash) : '');
  const cash = useLoad<CashDay>(`/expenses/cash?date=${date || dayKey()}`);

  const available = cash.data?.date === date ? round2(cash.data.toCollect + returned) : null;
  // Until the owner chooses, an amount the daily cash cannot cover comes from the company
  const source = chosen ?? (isOwner && available !== null && total > available ? 'COMPANY' : 'DAILY');

  // The company part is always the rest, so the two parts cannot disagree with the amount
  const dailyCash = source === 'DAILY' ? total : source === 'COMPANY' ? 0 : round2(toNumber(daily));
  const company = round2(total - dailyCash);
  const over = source === 'BOTH' && total > 0 && company < 0;
  const empty = source === 'BOTH' && total > 0 && !over && (dailyCash <= 0 || company <= 0);

  const fields = (
    <div>
      {isOwner ? (
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-bold text-stone-700">{t('exp_paid_from')}</legend>
          <div className="grid grid-cols-3 gap-2">
            {([['DAILY', 'fin_daily'], ['COMPANY', 'fin_company'], ['BOTH', 'fin_both']] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={source === value} onClick={() => setSource(value)} className={cn(chip(source === value), 'px-1')}>
                {t(label)}
              </button>
            ))}
          </div>
          {source === 'BOTH' && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label={t('fin_daily')}>
                <MoneyInput value={daily} onChange={setDaily} aria-invalid={over} />
              </Field>
              <Field label={t('fin_company')}>
                <output className="flex h-11 items-center rounded-xl bg-stone-100 px-3 text-base font-semibold tabular-nums text-stone-700 sm:h-10 sm:text-sm">{fmt(Math.max(0, company))}</output>
              </Field>
            </div>
          )}
          {(over || empty) && (
            <p role="status" className={cn('mt-2 text-[13px] font-semibold', over ? 'text-rose-700' : 'text-stone-600')}>
              {t(over ? 'exp_split_over' : 'exp_split_empty')}
            </p>
          )}
        </fieldset>
      ) : (
        <p className="text-sm font-semibold text-stone-700">{t('exp_paid_from_mgr')}</p>
      )}
      {available !== null && dailyCash > 0 && dailyCash > available && !over && (
        <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-[13px] font-semibold text-amber-900">
          {t('exp_cash_low')} <Money value={available} />
        </p>
      )}
    </div>
  );
  const label = source === 'BOTH' ? `${t('fin_daily')} ${fmt(dailyCash)}, ${t('fin_company')} ${fmt(Math.max(0, company))}` : t(source === 'DAILY' ? 'fin_daily' : 'fin_company');
  // One line for the end of the form, because the choice itself may be scrolled away
  const summary = (
    <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm font-semibold text-stone-700">
      <span>
        {t('exp_paid_from')}: {label}
      </span>
      <Money value={total} className="font-bold text-stone-900" />
    </p>
  );
  return { funding: { dailyCash, company }, valid: !over && !empty, hint: over ? t('exp_split_over') : empty ? t('exp_split_empty') : null, fields, summary };
}
