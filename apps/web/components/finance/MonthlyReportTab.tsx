'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { COLORS, Empty, Loaded, Money, MonthPicker, Panel, Summary, Tabs, fmt, fmtDate, round2, thisMonth, useLoad } from './shared';

const PHONE_HIDDEN = ['fin_cost_each', 'fin_price'];

export function MonthlyReportTab() {
  const { t } = useTranslation();
  const [month, setMonth] = useState(thisMonth());
  const [view, setView] = useState<'withCredit' | 'withoutCredit'>('withCredit');
  const [allDishes, setAllDishes] = useState(false);
  const load = useLoad(`/finance/report?month=${month}`);
  const r = load.data;
  const costs = r?.[view];
  const otherExpenses = costs ? round2(costs.dailyExpenses + costs.businessExpenses) : 0;
  const dishes = r ? (allDishes ? r.analysis.dishes : r.analysis.dishes.slice(0, 10)) : [];

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <MonthPicker value={month} onChange={setMonth} />
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { value: 'withCredit', label: t('fin_with_credit') },
            { value: 'withoutCredit', label: t('fin_without_credit') },
          ]}
        />
      </div>

      <Loaded load={load}>
        {r && (
          <>
            <Summary
              label={costs.profit < 0 ? t('fin_loss') : t('fin_net_profit')}
              value={costs.profit}
              tone={costs.profit < 0 ? 'bad' : 'good'}
              segments={[
                { label: t('fin_purchases'), value: costs.purchases, color: COLORS.purchases },
                { label: t('fin_expenses'), value: otherExpenses, color: COLORS.expenses },
                { label: t('fin_tab_payroll'), value: costs.payroll, color: COLORS.salaries },
                { label: t('fin_net_profit'), value: costs.profit, color: COLORS.kept },
              ]}
            >
              <p className="mt-4 text-sm text-stone-600">{t(view === 'withCredit' ? 'fin_with_hint' : 'fin_without_hint')}</p>
              {view === 'withCredit' && costs.payroll === 0 && (
                <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                  {t('fin_no_payroll_counted')}{' '}
                  <a href="#payroll" className="whitespace-nowrap font-bold underline underline-offset-2">
                    {t('fin_open_payroll')}
                  </a>
                </p>
              )}
            </Summary>

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
              <Panel className="lg:col-span-3">
                <h2 className="mb-4 text-base font-bold">{t('fin_how_counted')}</h2>
                <dl className="space-y-3 text-sm">
                  <Row label={t('fin_sales')} value={r.sales} strong />
                  <Row label={t('fin_purchases')} value={costs.purchases} minus />
                  <Row label={t('fin_expenses')} value={otherExpenses} minus />
                  {costs.byCategory.map((c: any) => (
                    <Row key={c.category} label={t(`fin_cat_${c.category}`, c.category)} value={c.amount} sub />
                  ))}
                  <Row label={t('fin_tab_payroll')} value={costs.payroll} minus />
                  <div className={cn('flex items-baseline justify-between gap-3 border-t-2 border-stone-900 pt-3 font-bold', costs.profit < 0 && 'text-[#C11221]')}>
                    <dt>{costs.profit < 0 ? t('fin_loss') : t('fin_net_profit')}</dt>
                    <dd className="tabular-nums">{fmt(costs.profit)}</dd>
                  </div>
                </dl>
              </Panel>

              <Panel className="divide-y divide-stone-200 !py-0 lg:col-span-2">
                <Side title={t('fin_owed_now')}>
                  <Row label={t('fin_supplier_credit')} value={r.owedNow.suppliers} />
                  <Row label={t('fin_unpaid_salaries')} value={r.owedNow.salaries} />
                  {r.owedNow.advances > 0 && <Row label={t('fin_advances_open')} value={r.owedNow.advances} />}
                </Side>
                <Side title={t('fin_stock_value')} note={r.stock ? `${t('fin_as_of')} ${fmtDate(r.stock.takenAt)}` : t('fin_no_stock_value')}>
                  {r.stock && (
                    <>
                      <Row label={t('fin_main')} value={r.stock.main} />
                      <Row label={t('fin_kitchen')} value={r.stock.kitchen} />
                      <Row label={t('fin_total')} value={r.stock.total} strong />
                    </>
                  )}
                </Side>
                <Side title={t('fin_paid_from')}>
                  <Row label={t('fin_src_daily')} value={r.paidFrom.dailyCash} />
                  <Row label={t('fin_src_owner')} value={r.paidFrom.owner} />
                </Side>
                {(r.tips.received > 0 || r.tips.paid > 0) && (
                  <Side title={t('fin_tips')}>
                    <Row label={t('fin_received')} value={r.tips.received} />
                    <Row label={t('fin_given')} value={r.tips.paid} />
                  </Side>
                )}
              </Panel>
            </div>

            <div className="pt-4">
              <h2 className="font-heading text-xl font-semibold">{t('fin_analysis')}</h2>
              <p className="mt-1 max-w-prose text-sm text-stone-600">{t('fin_analysis_hint')}</p>
            </div>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
              <Panel className="lg:col-span-3">
                <div className="mb-3 flex items-baseline justify-between gap-3 text-base font-bold">
                  {t('fin_food_cost')} <Money value={r.analysis.foodCost} />
                </div>
                {dishes.length === 0 ? (
                  <Empty>{t('fin_no_sales')}</Empty>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-xs text-stone-600">
                      <tr className="border-b border-stone-200">
                        <th className="py-2 text-left font-bold">{t('fin_dish')}</th>
                        {['fin_sold', 'fin_cost_each', 'fin_price', 'fin_margin'].map((k) => (
                          <th key={k} className={cn('whitespace-nowrap py-2 pl-3 text-right font-bold', PHONE_HIDDEN.includes(k) && 'hidden sm:table-cell')}>
                            {t(k)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200 tabular-nums">
                      {dishes.map((d: any) => {
                        const margin = d.sales > 0 && d.cost > 0 ? ((d.sales - d.cost) / d.sales) * 100 : null;
                        return (
                          <tr key={d.name}>
                            <td className="py-2.5 font-semibold">{d.name}</td>
                            <td className="py-2 pl-3 text-right">{d.sold}</td>
                            <td className="hidden py-2 pl-3 text-right sm:table-cell">{d.cost > 0 ? fmt(d.cost / d.sold) : '–'}</td>
                            <td className="hidden py-2 pl-3 text-right sm:table-cell">{fmt(d.price)}</td>
                            <td className={cn('py-2 pl-3 text-right font-bold', margin !== null && margin < 30 && 'text-rose-700')}>{margin === null ? '–' : `${margin.toFixed(0)}%`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {!allDishes && r.analysis.dishes.length > 10 && (
                  <Button variant="outline" className="mt-3 h-10 w-full" onClick={() => setAllDishes(true)}>
                    {t('fin_show_all')} ({r.analysis.dishes.length})
                  </Button>
                )}
              </Panel>
              <Panel className="lg:col-span-2">
                <div className="mb-3 flex items-baseline justify-between gap-3 text-base font-bold">
                  {t('fin_waste')} <Money value={r.analysis.wastageCost} />
                </div>
                {r.analysis.wastage.length === 0 && <Empty>{t('fin_no_waste')}</Empty>}
                <dl className="space-y-2 text-sm">
                  {r.analysis.wastage.map((w: any) => (
                    <Row key={w.name} label={`${w.name} (${w.quantity.toLocaleString('en-US')} ${w.unit})`} value={w.cost} />
                  ))}
                </dl>
              </Panel>
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}

function Row({ label, value, minus, strong, sub }: { label: string; value: number; minus?: boolean; strong?: boolean; sub?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3', sub && 'pl-4 text-[13px] text-stone-600', strong && 'font-bold')}>
      <dt className={cn('min-w-0 break-words', !strong && 'text-stone-600')}>{label}</dt>
      <dd className={cn('whitespace-nowrap tabular-nums', !sub && !strong && 'font-semibold')}>
        {minus && value > 0 && '− '}
        {fmt(value)}
      </dd>
    </div>
  );
}

function Side({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <section className="py-4 sm:py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-base font-bold">{title}</h2>
        {note && <span className="text-[13px] text-stone-600">{note}</span>}
      </div>
      {children && <dl className="mt-3 space-y-2 text-sm">{children}</dl>}
    </section>
  );
}
