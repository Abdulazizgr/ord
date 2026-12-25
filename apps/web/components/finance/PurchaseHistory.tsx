'use client';

import React, { useState } from 'react';
import { Package, Search, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Empty, Loaded, Money, Panel, StatCard, fmt, fmtDate, inputClass, round2, thisMonth, useLoad } from './shared';

interface Line {
  id: string;
  date: string;
  item: string;
  supplier: { id: string; name: string } | null;
  store: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  priceUnit: string;
  totalCost: number;
}

const PAGE = 50;
const COLUMNS = 'lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_110px_150px_120px]';

/** Every product bought, grouped by day: what, how much, at which price and from whom. */
export function PurchaseHistory() {
  const { t } = useTranslation();
  const [month, setMonth] = useState(thisMonth()); // Empty = all time
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const load = useLoad<Line[]>(`/finance/purchases${month ? `?month=${month}` : ''}`);

  const from = (l: Line) => l.supplier?.name ?? t('fin_kind_PURCHASE');
  const q = search.trim().toLowerCase();
  const found = (load.data ?? []).filter((l) => l.item.toLowerCase().includes(q) || from(l).toLowerCase().includes(q));
  const days: { day: string; lines: Line[] }[] = [];
  for (const line of found.slice(0, limit)) {
    const day = fmtDate(line.date);
    if (days[days.length - 1]?.day !== day) days.push({ day, lines: [] });
    days[days.length - 1].lines.push(line);
  }

  return (
    <>
      <Panel className="flex flex-col gap-2 !p-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400" />
          <input
            aria-label={t('fin_search_purchase')}
            className={cn(inputClass, 'pl-9')}
            placeholder={t('fin_search_purchase')}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(PAGE);
            }}
          />
        </div>
        <div className="flex gap-2">
          <input type="month" aria-label={t('fin_month')} className={cn(inputClass, 'min-w-0 flex-1 sm:!w-44')} max={thisMonth()} value={month} onChange={(e) => setMonth(e.target.value)} />
          <Button variant={month ? 'outline' : 'primary'} aria-pressed={!month} className={cn('h-10', month && 'bg-white')} onClick={() => setMonth(month ? '' : thisMonth())}>
            {t('fin_all_time')}
          </Button>
        </div>
      </Panel>

      <Loaded load={load}>
        <div className="grid grid-cols-2 gap-3">
          <StatCard icon={ShoppingBag} label={t('fin_bought')}>
            <Money value={round2(found.reduce((sum, l) => sum + l.totalCost, 0))} />
          </StatCard>
          <StatCard icon={Package} label={t('fin_transactions')}>
            {found.length}
          </StatCard>
        </div>

        <Panel className="overflow-hidden !p-0">
          {found.length === 0 ? (
            <Empty>{q ? t('fin_no_match') : t('fin_no_purchases')}</Empty>
          ) : (
            <>
              <div className={cn('hidden gap-4 border-b border-stone-200 px-5 py-2.5 text-xs font-bold text-stone-500 lg:grid', COLUMNS)}>
                <span>{t('fin_product')}</span>
                <span>{t('fin_supplier')}</span>
                <span className="text-right">{t('fin_quantity')}</span>
                <span className="text-right">{t('fin_unit_price')}</span>
                <span className="text-right">{t('fin_total')}</span>
              </div>
              {days.map(({ day, lines }) => (
                <section key={day}>
                  <h4 className="border-b border-stone-200 bg-stone-100 px-4 py-2 text-xs font-black text-stone-700 sm:px-5">{day}</h4>
                  <ul className="divide-y divide-stone-100 border-b border-stone-200">
                    {lines.map((l) => (
                      <li key={l.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-4 py-3 text-sm tabular-nums sm:px-5 lg:items-center', COLUMNS)}>
                        <span className="font-bold">{l.item}</span>
                        <span className="order-3 truncate text-xs font-medium text-stone-500 lg:order-none lg:text-sm lg:text-stone-700">{from(l)}</span>
                        <span className="order-4 text-right text-xs font-medium text-stone-500 lg:order-none lg:text-sm lg:text-stone-800">
                          {l.quantity.toLocaleString('en-US')} {l.unit}
                          <span className="lg:hidden">
                            {' '}
                            × {fmt(l.unitPrice)} / {l.priceUnit}
                          </span>
                        </span>
                        <span className="hidden text-right text-stone-800 lg:block">
                          {fmt(l.unitPrice)} / {l.priceUnit}
                        </span>
                        <Money value={l.totalCost} className="text-right font-black" />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {found.length > limit && (
                <div className="p-3">
                  <Button size="lg" variant="outline" className="w-full bg-white !text-sm" onClick={() => setLimit(limit + PAGE)}>
                    {t('fin_show_more')} ({found.length - limit})
                  </Button>
                </div>
              )}
            </>
          )}
        </Panel>
      </Loaded>
    </>
  );
}
