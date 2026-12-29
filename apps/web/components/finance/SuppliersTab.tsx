'use client';

import React, { useEffect, useState } from 'react';
import { ChevronRight, Plus, Search, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { DeliveryModal } from './DeliveryModal';
import { PurchaseHistory } from './PurchaseHistory';
import { PayModal, SupplierModal } from './SupplierForms';
import { SupplierProfile } from './SupplierProfile';
import { COLORS, Empty, Loaded, Money, Panel, Pill, Summary, Tabs, fmt, fmtDate, inputClass, round2, useLoad, useNotify } from './shared';

type Dialog = { type: 'add' } | { type: 'delivery' } | { type: 'pay'; supplier: any } | null;

const HASH = '#suppliers';
const idFromHash = () => (window.location.hash.startsWith(`${HASH}/`) ? window.location.hash.slice(HASH.length + 1) : null);

export function SuppliersTab() {
  const { t } = useTranslation();
  const notify = useNotify();
  const load = useLoad<any[]>('/finance/suppliers');
  const [view, setView] = useState<'all' | 'credits' | 'history'>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [saves, setSaves] = useState(0); // Reloads the transactions after a new delivery

  // The open supplier is kept in the address, so the browser's back button returns to the list
  const { reload } = load;
  useEffect(() => {
    setOpenId(idFromHash());
    const read = () => {
      const id = idFromHash();
      setOpenId(id);
      window.scrollTo(0, 0);
      if (!id) reload();
    };
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [reload]);

  if (openId) return <SupplierProfile id={openId} onBack={() => (window.location.hash = HASH)} />;

  const open = (id: string) => (window.location.hash = `${HASH}/${id}`);
  const suppliers = load.data ?? [];
  const owing = suppliers
    .filter((s) => s.owed > 0)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.nextDueDate ?? '9').localeCompare(b.nextDueDate ?? '9') || b.owed - a.owed);
  const credits = view === 'credits';
  const q = search.trim().toLowerCase();
  const shown = (credits ? owing : suppliers).filter((s) => s.name.toLowerCase().includes(q) || (s.phone ?? '').includes(q));
  const done = (message: string) => {
    load.reload();
    setSaves((n) => n + 1);
    notify(message);
  };
  const columns = credits ? 'lg:grid-cols-[minmax(0,1fr)_230px_140px_110px]' : 'lg:grid-cols-[minmax(0,1fr)_130px_140px_140px_20px]';
  // The five largest debts; the rest is one part, so the list below the bar stays short
  const largest = [...owing].sort((a, b) => b.owed - a.owed);
  const rest = largest.slice(5);
  const debts = [
    ...largest.slice(0, 5).map((s) => ({ label: s.name, value: s.owed, color: s.overdue ? COLORS.owed : COLORS.purchases })),
    { label: t('fin_other_suppliers'), value: round2(rest.reduce((sum, s) => sum + s.owed, 0)), color: rest.some((s) => s.overdue) ? COLORS.owed : COLORS.purchases },
  ];

  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { value: 'all', label: t('fin_all_suppliers') },
            { value: 'credits', label: t('fin_credits'), count: owing.length, alert: true },
            { value: 'history', label: t('fin_transactions') },
          ]}
        />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button size="lg" variant="outline" className="bg-white !text-sm" onClick={() => setDialog({ type: 'add' })}>
            <Plus className="h-4 w-4" /> {t('fin_add_supplier')}
          </Button>
          <Button size="lg" className="!text-sm" onClick={() => setDialog({ type: 'delivery' })}>
            <Truck className="h-4 w-4" /> {t('fin_receive')}
          </Button>
        </div>
      </div>

      {view === 'history' ? (
        <PurchaseHistory key={saves} />
      ) : (
        <Loaded load={load}>
          <Summary
            label={t('fin_total_owed')}
            value={round2(owing.reduce((sum, s) => sum + s.owed, 0))}
            aside={owing.some((s) => s.overdue) && <Pill tone="red">{`${t('fin_overdue_suppliers')}: ${owing.filter((s) => s.overdue).length}`}</Pill>}
            segments={debts}
          >
            {owing.some((s) => s.overdue) && <p className="mt-3 text-[13px] text-stone-600">{t('fin_overdue_note')}</p>}
          </Summary>

          <Panel className="overflow-hidden !p-0">
            <div className="relative border-b border-stone-200 p-3">
              <Search className="pointer-events-none absolute left-6 top-6 h-4 w-4 text-stone-400" />
              <input aria-label={t('fin_search_supplier')} className={cn(inputClass, 'pl-9')} placeholder={t('fin_search_supplier')} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {shown.length === 0 ? (
              <Empty>{q ? t('fin_no_match') : credits ? t('fin_no_credits') : t('fin_no_suppliers')}</Empty>
            ) : (
              <>
                <div className={cn('hidden gap-4 border-b border-stone-200 bg-stone-100 px-5 py-2.5 text-[13px] font-bold text-stone-700 lg:grid', columns)}>
                  <span>{t('fin_supplier')}</span>
                  {credits ? (
                    <span>{t('fin_due_date')}</span>
                  ) : (
                    <>
                      <span>{t('fin_last_delivery')}</span>
                      <span className="text-right">{t('fin_bought')}</span>
                    </>
                  )}
                  <span className="text-right">{t('fin_you_owe')}</span>
                  <span />
                </div>
                <ul className="divide-y divide-stone-200">
                  {shown.map((s) => (
                    <li key={s.id} className={cn('relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-sm transition-colors hover:bg-stone-50 sm:px-5', columns)}>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {/* The whole row opens the supplier */}
                          <button
                            type="button"
                            onClick={() => open(s.id)}
                            className="min-w-0 cursor-pointer break-words text-left font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-emerald-500"
                          >
                            {s.name}
                          </button>
                          {!s.isActive && <Pill tone="gray">{t('fin_inactive')}</Pill>}
                          {s.overdue && !credits && <Pill tone="red">{t('fin_overdue')}</Pill>}
                        </div>
                        <div className="text-[13px] text-stone-600">{s.phone || t('fin_no_phone')}</div>
                      </div>
                      {credits ? (
                        <div className="order-3 flex flex-wrap items-center gap-2 text-[13px] text-stone-600 lg:order-none lg:text-sm">
                          {s.nextDueDate ? (
                            <>
                              <span className="lg:sr-only">{t('fin_due_date')}</span> {fmtDate(s.nextDueDate)}
                            </>
                          ) : (
                            t('fin_no_date')
                          )}
                          {s.overdue && <Pill tone="red">{t('fin_overdue')}</Pill>}
                        </div>
                      ) : (
                        <>
                          <div className="hidden text-stone-600 lg:block">{s.lastDeliveryAt ? fmtDate(s.lastDeliveryAt) : '–'}</div>
                          <div className="hidden text-right tabular-nums lg:block">{fmt(s.totalBought)}</div>
                        </>
                      )}
                      <div className="text-right">
                        {s.owed > 0 ? <Money value={s.owed} className="font-bold text-[#C11221]" /> : <span className="text-[13px] text-stone-600">{t('fin_no_debt')}</span>}
                      </div>
                      {credits ? (
                        <div className="relative order-4 flex justify-end">
                          <Button aria-label={`${t('fin_pay')}: ${s.name}`} onClick={() => setDialog({ type: 'pay', supplier: s })}>
                            {t('fin_pay')}
                          </Button>
                        </div>
                      ) : (
                        <ChevronRight aria-hidden className="hidden h-4 w-4 text-stone-400 lg:block" />
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </Loaded>
      )}

      {dialog?.type === 'add' && <SupplierModal onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
      {dialog?.type === 'delivery' && <DeliveryModal onClose={() => setDialog(null)} onSaved={() => done(t('fin_receive_saved'))} />}
      {dialog?.type === 'pay' && <PayModal supplierId={dialog.supplier.id} name={dialog.supplier.name} onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
    </>
  );
}
