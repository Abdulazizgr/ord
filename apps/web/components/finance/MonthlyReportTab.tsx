'use client';

import React, { useState } from 'react';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Choice, Empty, Loaded, Money, Panel, fmt, fmtDate, inputClass, thisMonth, useLoad } from './shared';

export function MonthlyReportTab() {
  const { t } = useTranslation();
  const [month, setMonth] = useState(thisMonth());
  const [view, setView] = useState<'withCredit' | 'withoutCredit'>('withCredit');
  const [allDishes, setAllDishes] = useState(false);
  const load = useLoad(`/finance/report?month=${month}`);
  const r = load.data;
  const costs = r?.[view];
  const dishes = r ? (allDishes ? r.analysis.dishes : r.analysis.dishes.slice(0, 10)) : [];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input type="month" aria-label={t('fin_month')} className={cn(inputClass, '!w-auto')} max={thisMonth()} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <div className="w-full sm:w-80">
          <Choice
            value={view}
            onChange={setView}
            options={[
              { value: 'withCredit', label: t('fin_with_credit') },
              { value: 'withoutCredit', label: t('fin_without_credit') },
            ]}
          />
        </div>
      </div>

      <Loaded load={load}>
        {r && (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
              <Panel className="lg:col-span-3">
                <p className="mb-4 text-xs font-medium text-stone-500">{t(view === 'withCredit' ? 'fin_with_hint' : 'fin_without_hint')}</p>
                <dl className="space-y-3 text-sm font-semibold">
                  <Row label={t('fin_sales')} value={r.sales} strong />
                  <Row label={t('fin_purchases')} value={costs.purchases} minus />
                  <Row label={t('fin_daily_exp')} value={costs.dailyExpenses} minus />
                  <Row label={t('fin_business_exp')} value={costs.businessExpenses} minus />
                  {costs.byCategory.map((c: any) => (
                    <Row key={c.category} label={t(`fin_cat_${c.category}`, c.category)} value={c.amount} sub />
                  ))}
                  <Row label={t('fin_tab_payroll')} value={costs.payroll} minus />
                </dl>
                <div className={cn('mt-5 rounded-2xl p-4', costs.profit < 0 ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800')}>
                  <div className="text-xs font-bold">{costs.profit < 0 ? t('fin_loss') : t('fin_net_profit')}</div>
                  <Money value={costs.profit} className="text-3xl font-black" />
                </div>
              </Panel>

              <div className="space-y-4 lg:col-span-2">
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
              </div>
            </div>

            <div className="pt-4">
              <h3 className="text-base font-black">{t('fin_analysis')}</h3>
              <p className="text-xs font-medium text-stone-500">{t('fin_analysis_hint')}</p>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
              <Panel className="overflow-x-auto lg:col-span-3">
                <div className="mb-3 flex items-baseline justify-between gap-3 text-sm font-black">
                  {t('fin_food_cost')} <Money value={r.analysis.foodCost} />
                </div>
                {dishes.length === 0 ? (
                  <Empty>{t('fin_no_sales')}</Empty>
                ) : (
                  <table className="w-full min-w-[440px] text-sm">
                    <thead className="text-xs text-stone-500">
                      <tr className="border-b border-stone-200">
                        <th className="py-2 text-left font-bold">{t('fin_dish')}</th>
                        {['fin_sold', 'fin_cost_each', 'fin_price', 'fin_margin'].map((k) => (
                          <th key={k} className="py-2 pl-3 text-right font-bold">
                            {t(k)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 font-semibold tabular-nums">
                      {dishes.map((d: any) => {
                        const margin = d.sales > 0 && d.cost > 0 ? ((d.sales - d.cost) / d.sales) * 100 : null;
                        return (
                          <tr key={d.name}>
                            <td className="py-2 font-bold">{d.name}</td>
                            <td className="py-2 pl-3 text-right">{d.sold}</td>
                            <td className="py-2 pl-3 text-right">{d.cost > 0 ? fmt(d.cost / d.sold) : '–'}</td>
                            <td className="py-2 pl-3 text-right">{fmt(d.price)}</td>
                            <td className={cn('py-2 pl-3 text-right font-black', margin !== null && margin < 30 && 'text-rose-700')}>{margin === null ? '–' : `${margin.toFixed(0)}%`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {!allDishes && r.analysis.dishes.length > 10 && (
                  <button onClick={() => setAllDishes(true)} className="mt-3 h-9 w-full cursor-pointer rounded-xl border border-stone-200 bg-stone-100 text-xs font-bold text-stone-800 transition hover:bg-stone-200">
                    {t('fin_show_all')} ({r.analysis.dishes.length})
                  </button>
                )}
              </Panel>
              <Panel className="self-start lg:col-span-2">
                <div className="mb-3 flex items-baseline justify-between gap-3 text-sm font-black">
                  {t('fin_waste')} <Money value={r.analysis.wastageCost} />
                </div>
                {r.analysis.wastage.length === 0 && <Empty>{t('fin_no_waste')}</Empty>}
                <dl className="space-y-2 text-sm font-semibold">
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
    <div className={cn('flex items-baseline justify-between gap-3', sub && 'pl-4 text-xs text-stone-500')}>
      <dt className={cn(!strong && !sub && 'text-stone-600', strong && 'font-black')}>{label}</dt>
      <dd className={cn('tabular-nums', !sub && 'font-black')}>
        {minus && value > 0 && '− '}
        {fmt(value)}
      </dd>
    </div>
  );
}

function Side({ title, note, children }: { title: string; note?: string; children?: React.ReactNode }) {
  return (
    <Panel>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-black">{title}</h3>
        {note && <span className="text-xs font-medium text-stone-500">{note}</span>}
      </div>
      <dl className="space-y-2 text-sm font-semibold">{children}</dl>
    </Panel>
  );
}
