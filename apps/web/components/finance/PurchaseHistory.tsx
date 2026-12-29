'use client';

import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Empty, Loaded, Money, MonthPicker, Panel, Summary, fmt, fmtDate, inputClass, round2, thisMonth, useLoad } from './shared';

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
      <div className="flex flex-col gap-2 sm:flex-row">
        {month ? (
          <>
            <MonthPicker value={month} onChange={setMonth} />
            <Button variant="outline" className="h-[42px] bg-white" onClick={() => setMonth('')}>
              {t('fin_all_time')}
            </Button>
          </>
        ) : (
          <Button variant="outline" className="h-[42px] bg-white" onClick={() => setMonth(thisMonth())}>
            {t('fin_by_month')}
          </Button>
        )}
      </div>

      <Loaded load={load}>
        <Summary
          label={month ? t('fin_bought') : `${t('fin_bought')}, ${t('fin_all_time').toLowerCase()}`}
          value={round2(found.reduce((sum, l) => sum + l.totalCost, 0))}
          aside={<span className="font-normal">{`${t('fin_transactions')}: ${found.length}`}</span>}
        />

        <Panel className="overflow-hidden !p-0">
          <div className="relative border-b border-stone-200 p-3">
            <Search className="pointer-events-none absolute left-6 top-6 h-4 w-4 text-stone-500" />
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
          {found.length === 0 ? (
            <Empty>{q ? t('fin_no_match') : t('fin_no_purchases')}</Empty>
          ) : (
            <>
              <div className={cn('hidden gap-4 border-b border-stone-200 px-5 py-2.5 text-[13px] font-bold text-stone-700 lg:grid', COLUMNS)}>
                <span>{t('fin_product')}</span>
                <span>{t('fin_supplier')}</span>
                <span className="text-right">{t('fin_quantity')}</span>
                <span className="text-right">{t('fin_unit_price')}</span>
                <span className="text-right">{t('fin_total')}</span>
              </div>
              {days.map(({ day, lines }) => (
                <section key={day}>
                  <h4 className="border-b border-stone-200 bg-stone-100 px-4 py-2 text-[13px] font-bold text-stone-700 sm:px-5">{day}</h4>
                  <ul className="divide-y divide-stone-200 border-b border-stone-200">
                    {lines.map((l) => (
                      <li key={l.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-4 py-3 text-sm tabular-nums sm:px-5 lg:items-center', COLUMNS)}>
                        <span className="font-semibold">{l.item}</span>
                        <span className="order-3 truncate text-[13px] text-stone-600 lg:order-none lg:text-sm lg:text-stone-700">{from(l)}</span>
                        <span className="order-4 text-right text-[13px] text-stone-600 lg:order-none lg:text-sm lg:text-stone-800">
                          {l.quantity.toLocaleString('en-US')} {l.unit}
                          <span className="lg:hidden">
                            {' '}
                            × {fmt(l.unitPrice)} / {l.priceUnit}
                          </span>
                        </span>
                        <span className="hidden text-right text-stone-800 lg:block">
                          {fmt(l.unitPrice)} / {l.priceUnit}
                        </span>
                        <Money value={l.totalCost} className="text-right font-bold" />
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
