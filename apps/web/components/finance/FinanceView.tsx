'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Banknote, FileBarChart, Receipt, Truck, Users, Wallet } from 'lucide-react';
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

  return (
    <NotifyContext.Provider value={notify}>
      <div className="flex w-full min-w-0 flex-1 flex-col bg-[#F8F9FA] font-sans text-stone-900">
        <div className="flex flex-col justify-between gap-3 border-b border-stone-200/90 bg-white px-3 py-3 shadow-2xs sm:px-6 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
              <Wallet className="h-5 w-5" />
            </div>
            <h2 className="text-base font-black tracking-tight">{t('nav_finance')}</h2>
          </div>
          <nav className="no-scrollbar flex max-w-full gap-1.5 overflow-x-auto rounded-2xl border border-stone-200 bg-stone-100 p-1.5">
            {tabs.map(({ id, icon: Icon }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={current.id === id ? 'page' : undefined}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition',
                  current.id === id ? 'bg-emerald-600 text-white shadow-xs' : 'text-stone-600 hover:bg-stone-200/50 hover:text-stone-900',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {t(`fin_tab_${id}`)}
              </a>
            ))}
          </nav>
        </div>
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-4 p-3 pb-16 sm:p-6">
          <View />
        </main>
      </div>
      {toast && (
        <div
          role="status"
          className={cn(
            'fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-2xl px-5 py-3 text-sm font-bold text-white shadow-xl',
            toast.type === 'error' ? 'bg-rose-700' : 'bg-stone-900',
          )}
        >
          {toast.message}
        </div>
      )}
    </NotifyContext.Provider>
  );
}
