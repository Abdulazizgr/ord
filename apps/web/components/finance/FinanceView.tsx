'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { shiftMonth, thisMonth, useMonthLabel } from './months';
import { Field, FormModal, ListSkeleton, LoadError, Money, Select, Tabs, dayKey, fmt, focusRing, send, useDayLabel, useLoad, useToast, StaleNote, useDialogBack } from './shared';
import { Slip, SlipLine, SlipTotal } from './Slip';

interface Result {
  /** null: no stock value was saved for the start of the period */
  stock: number | null;
  withoutCredit: number;
  credit: number;
  withCredit: number;
}
interface Saved {
  value: number;
  savedAt: string;
}
interface Lost {
  total: number;
  items: { name: string; unit: string; quantity: number; cost: number }[];
}
interface Report {
  sales: number;
  expenses: number;
  range: Result;
  now: Result;
  byCategory: { category: string; amount: number }[];
  dailyCash: number;
  company: number;
  unpaidSalaries: number;
  /** Set when the first stock value was saved after the period had started */
  stockCountedFrom: string | null;
  stock: { start: Saved | null; end: Saved | null; endIsNow: boolean; main: number; kitchen: number; canRestart: boolean };
  burned: Lost;
  damaged: Lost;
}

const PERIODS = ['month', 'last', 'three', 'year', 'custom'] as const;
type Period = (typeof PERIODS)[number];
const MAX_MONTHS = 12; // The server allows no more

export function FinanceView() {
  const { t } = useTranslation();
  const monthLabel = useMonthLabel();
  const dayLabel = useDayLabel();
  const current = thisMonth();
  const [period, setPeriod] = useState<Period>('month');
  const [custom, setCustom] = useState({ from: current, to: current });
  const [view, setView] = useState<'range' | 'now'>('range');
  const [restarting, setRestarting] = useState(false);
  const [toast, setMessage] = useToast();
  useDialogBack(restarting, () => setRestarting(false));

  const { from, to } = {
    month: { from: current, to: current },
    last: { from: shiftMonth(current, -1), to: shiftMonth(current, -1) },
    three: { from: shiftMonth(current, -2), to: current },
    year: { from: `${current.slice(0, 4)}-01`, to: current },
    custom,
  }[period];
  const load = useLoad<Report>(`/finance?from=${from}&to=${to}`);
  const r = load.data;
  const result = r?.[view];
  const isRange = view === 'range';
  const months = (last: string, count: number) => Array.from({ length: count }, (_, i) => shiftMonth(last, -i));

  return (
    <div className="flex-1 bg-[#F8F9FA] p-3 text-stone-900 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl pb-16">
        <header className="mb-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-heading text-2xl font-bold sm:text-3xl">{t('nav_finance')}</h1>
            <Select className="w-full sm:w-52" aria-label={t('fnc_period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
              {PERIODS.map((p) => (
                <option key={p} value={p}>
                  {t(`fnc_p_${p}`)}
                </option>
              ))}
            </Select>
          </div>
          {period === 'custom' && (
            <div className="grid grid-cols-2 gap-2 sm:ml-auto sm:max-w-md">
              <Field label={t('fnc_from')}>
                <Select
                  value={custom.from}
                  onChange={(e) => {
                    const start = e.target.value;
                    const latest = shiftMonth(start, MAX_MONTHS - 1);
                    // The last month follows, so the period is never backwards or too long
                    setCustom({ from: start, to: custom.to < start ? start : custom.to > latest ? latest : custom.to });
                  }}
                >
                  {months(current, 36).map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('fnc_to')}>
                <Select value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })}>
                  {months(shiftMonth(custom.from, MAX_MONTHS - 1), MAX_MONTHS)
                    .filter((m) => m <= current)
                    .map((m) => (
                      <option key={m} value={m}>
                        {monthLabel(m)}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
          )}
        </header>
        <StaleNote load={load} />

        {load.error ? (
          <div className="rounded-3xl border border-stone-200/90 bg-white">
            <LoadError message={load.error} onRetry={load.reload} />
          </div>
        ) : (
          <div aria-busy={load.loading} className={cn('grid items-start gap-5 transition-opacity motion-reduce:transition-none lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]', load.loading && r && 'opacity-50')}>
            <div className="space-y-4 lg:sticky lg:top-24">
              <Tabs
                label={t('fnc_view')}
                value={view}
                onChange={setView}
                tabs={[
                  { value: 'range', label: t('fnc_range') },
                  { value: 'now', label: t('fnc_now') },
                ]}
              />
              <Slip label={t('nav_finance')}>
                <h2 className="font-heading text-lg font-bold">{from === to ? monthLabel(from) : `${monthLabel(from)} – ${monthLabel(to)}`}</h2>
                <p className="mt-1 text-[13px] text-stone-600">{t(isRange ? 'fnc_range_hint' : 'fnc_now_hint')}</p>
                <dl className="mt-4 space-y-3 text-sm">
                  <SlipLine label={t('fnc_sales')} value={r?.sales} />
                  <SlipLine label={t('fnc_expenses')} value={r?.expenses} minus />
                  <SlipLine label={t(isRange ? 'fnc_stock_change' : 'fnc_stock_now')} value={result ? result.stock ?? t('fnc_no_stock') : undefined} signed />
                  <SlipTotal minor label={t('fnc_without')} detail={t('fnc_without_hint')} value={result?.withoutCredit} bad={!!result && result.withoutCredit < 0} />
                  <div className="pt-2">
                    <SlipLine label={t(isRange ? 'fnc_credit_range' : 'fnc_credit_now')} value={result?.credit} minus />
                  </div>
                  <SlipTotal label={t('fnc_with')} detail={t('fnc_with_hint')} value={result?.withCredit} bad={!!result && result.withCredit < 0} />
                </dl>
                {r && r.unpaidSalaries > 0 && (
                  <dl className="mt-4 border-t border-dashed border-stone-300 pt-3 text-[13px]">
                    <SlipLine label={t('fnc_salaries_out')} value={r.unpaidSalaries} />
                  </dl>
                )}
                {isRange && r?.stockCountedFrom && (
                  <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] font-medium text-amber-900">
                    {t('fnc_counted_from')} {dayLabel(dayKey(r.stockCountedFrom), true)}. {t('fnc_counted_from_hint')}
                  </p>
                )}
                {result && result.stock === null && <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] font-medium text-amber-900">{t('fnc_no_stock_hint')}</p>}
              </Slip>
            </div>

            <div className="min-w-0 divide-y divide-stone-200 rounded-3xl border border-stone-200/90 bg-white">
              {!r ? (
                <ListSkeleton />
              ) : (
                <>
                  <Expenses r={r} />
                  <Section title={t('fnc_unpaid')} link={{ href: '/suppliers', label: t('fnc_open_suppliers') }} note={t('fnc_unpaid_hint')}>
                    <Line label={t('fnc_credit_now')} value={r.now.credit} />
                    <Line label={t('fnc_unpaid_salaries')} value={r.unpaidSalaries} />
                  </Section>
                  <Stock r={r} onRestart={() => setRestarting(true)} />
                  <Section title={t('fnc_lost')} note={t('fnc_lost_hint')}>
                    <LostLine label={t('fnc_burned')} lost={r.burned} />
                    <LostLine label={t('fnc_damaged')} lost={r.damaged} />
                  </Section>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {toast}
      {restarting && r && (
        <FormModal
          title={t('fnc_restart')}
          submitLabel={t('fnc_restart')}
          onClose={() => setRestarting(false)}
          onSubmit={async () => {
            await send('/finance/starting-stock', 'POST');
            load.reload();
            setMessage(t('fnc_restart_done'));
          }}
        >
          <p className="text-sm text-stone-700">{t('fnc_restart_q')}</p>
          <dl className="space-y-2 text-sm">
            {r.stock.start && <Line label={t('fnc_stock_start')} value={r.stock.start.value} />}
            <Line label={t('fnc_stock_today')} value={r.now.stock ?? 0} strong />
          </dl>
        </FormModal>
      )}
    </div>
  );
}

function Expenses({ r }: { r: Report }) {
  const { t } = useTranslation();
  const largest = r.byCategory[0]?.amount || 1;
  return (
    <Section title={t('fnc_by_type')} link={{ href: '/expenses', label: t('fnc_open_expenses') }}>
      {r.byCategory.length === 0 && <p className="text-stone-600">{t('fnc_none')}</p>}
      {r.byCategory.map((c) => (
        <div key={c.category} className="space-y-1.5">
          <Line label={t(`exp_cat_${c.category}`, c.category)} value={c.amount} />
          <div aria-hidden className="h-1.5 rounded-full bg-stone-100">
            <div className="h-full min-w-[3px] rounded-full bg-emerald-600" style={{ width: `${(c.amount / largest) * 100}%` }} />
          </div>
        </div>
      ))}
      {r.byCategory.length > 0 && (
        <div className="space-y-2 border-t border-stone-200 pt-3">
          <h3 className="font-bold">{t('exp_paid_from')}</h3>
          <Line label={t('fin_daily')} value={r.dailyCash} />
          <Line label={t('fin_company')} value={r.company} />
          <Line label={t('fnc_expenses')} value={r.expenses} strong />
        </div>
      )}
    </Section>
  );
}

function Stock({ r, onRestart }: { r: Report; onRestart: () => void }) {
  const { t } = useTranslation();
  const dayLabel = useDayLabel();
  const { start, end, endIsNow, main, kitchen, canRestart } = r.stock;
  const saved = (s: Saved) => `${t('fnc_saved')} ${dayLabel(dayKey(s.savedAt))}`;
  return (
    <Section title={t('fnc_stock')}>
      <Line label={t('fnc_stock_start')} detail={start ? saved(start) : undefined} value={start ? start.value : t('fnc_no_stock')} />
      {!endIsNow && <Line label={t('fnc_stock_end')} detail={end ? saved(end) : undefined} value={end ? end.value : t('fnc_no_stock')} />}
      <Line label={t('fnc_stock_today')} detail={`${t('fnc_main')} ${fmt(main)}, ${t('fnc_kitchen')} ${fmt(kitchen)}`} value={r.now.stock ?? 0} strong />
      {canRestart && (
        <button type="button" onClick={onRestart} className={cn('-ml-2 min-h-[40px] cursor-pointer rounded-xl px-2 text-sm font-bold text-emerald-800 underline underline-offset-4 hover:text-emerald-600', focusRing)}>
          {t('fnc_restart')}
        </button>
      )}
    </Section>
  );
}

function Section({ title, note, link, children }: { title: string; note?: string; link?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section className="p-4 sm:p-5">
      <div className="mb-2 flex min-h-[44px] flex-wrap items-center justify-between gap-x-4">
        <h2 className="font-heading text-lg font-bold">{title}</h2>
        {link && (
          <Link href={link.href} className={cn('inline-flex min-h-[44px] items-center rounded-lg text-sm font-bold text-emerald-800 underline underline-offset-4 hover:text-emerald-600', focusRing)}>
            {link.label}
          </Link>
        )}
      </div>
      <div className="space-y-3 text-sm">{children}</div>
      {note && <p className="mt-3 max-w-prose text-[13px] text-stone-600">{note}</p>}
    </section>
  );
}

function Line({ label, detail, value, strong }: { label: string; detail?: string; value: number | string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="min-w-0 break-words">
        <span className={strong ? 'font-bold' : 'text-stone-700'}>{label}</span>
        {detail && <span className="block text-[13px] tabular-nums text-stone-600">{detail}</span>}
      </span>
      {typeof value === 'number' ? <Money value={value} className="shrink-0 font-bold" /> : <span className="shrink-0 text-stone-600">{value}</span>}
    </div>
  );
}

function LostLine({ label, lost }: { label: string; lost: Lost }) {
  if (lost.items.length === 0) return <Line label={label} value={0} />;
  return (
    <details className="group">
      <summary className={cn('flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 rounded-lg [&::-webkit-details-marker]:hidden', focusRing)}>
        <span className="flex min-w-0 items-center gap-1.5 text-stone-700">
          {label}
          <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-stone-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </span>
        <Money value={lost.total} className="shrink-0 font-bold" />
      </summary>
      <ul className="mt-2 space-y-1.5 border-l-2 border-stone-200 pl-3 text-[13px] text-stone-600">
        {lost.items.map((i) => (
          <li key={i.name} className="flex justify-between gap-4">
            <span className="min-w-0 break-words">
              {i.name}, {fmt(i.quantity)} {i.unit}
            </span>
            <span className="shrink-0 tabular-nums">{fmt(i.cost)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
