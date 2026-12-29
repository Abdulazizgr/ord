'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Banknote, FileBarChart, Receipt, Truck, Users } from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { DailyCashTab } from './DailyCashTab';
import { ExpensesTab } from './ExpensesTab';
import { MonthlyReportTab } from './MonthlyReportTab';
import { PayrollTab } from './PayrollTab';
import { SuppliersTab } from './SuppliersTab';
import { NotifyContext, useIsOwner } from './shared';

const TABS = [
  { id: 'cash', icon: Banknote, view: DailyCashTab, ownerOnly: false },
  { id: 'suppliers', icon: Truck, view: SuppliersTab, ownerOnly: false },
  { id: 'expenses', icon: Receipt, view: ExpensesTab, ownerOnly: false },
  { id: 'payroll', icon: Users, view: PayrollTab, ownerOnly: true },
  { id: 'report', icon: FileBarChart, view: MonthlyReportTab, ownerOnly: true },
];

export function FinanceView() {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const tabs = TABS.filter((tab) => isOwner || !tab.ownerOnly);
  const [active, setActive] = useState('cash');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // The tab is kept in the address, so a refresh or a link opens the same one
  useEffect(() => {
    const read = () => setActive(window.location.hash.slice(1).split('/')[0] || 'cash');
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    clearTimeout(timer.current);
    setToast({ message, type });
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];
  const View = current.view;

  // On phones the tabs scroll sideways, so the open one is brought into view
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = nav.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-current]');
    if (bar && tab) bar.scrollLeft = tab.offsetLeft - bar.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
  }, [current.id]);

  return (
    <NotifyContext.Provider value={notify}>
      <div className="flex w-full min-w-0 flex-1 flex-col bg-[#F8F9FA] font-sans text-stone-900">
        <div className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-8 px-3 sm:px-6">
            <h1 className="sr-only font-heading text-xl font-semibold sm:not-sr-only">{t('nav_finance')}</h1>
            <nav ref={nav} aria-label={t('nav_finance')} className="no-scrollbar flex min-w-0 flex-1 gap-5 overflow-x-auto sm:gap-7">
              {tabs.map(({ id, icon: Icon }) => (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={current.id === id ? 'page' : undefined}
                  className={cn(
                    'flex h-12 shrink-0 items-center gap-2 whitespace-nowrap border-b-[3px] pt-[3px] text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 sm:h-14',
                    current.id === id ? 'border-emerald-600 text-stone-900' : 'border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-900',
                  )}
                >
                  <Icon className={cn('hidden h-4 w-4 sm:block', current.id === id && 'text-emerald-700')} />
                  {t(`fin_tab_${id}`)}
                </a>
              ))}
            </nav>
          </div>
        </div>
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-3 pb-16 pt-4 sm:px-6 sm:pt-6">
          <View />
        </main>
      </div>
      {toast && (
        <div
          role="status"
          className={cn(
            'fixed bottom-6 left-1/2 z-[60] w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-xl px-5 py-3 text-sm font-bold text-white shadow-xl',
            toast.type === 'error' ? 'bg-rose-700' : 'bg-stone-900',
          )}
        >
          {toast.message}
        </div>
      )}
    </NotifyContext.Provider>
  );
}
