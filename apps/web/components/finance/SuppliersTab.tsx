'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, CreditCard, Eye, History, Plus, Search, Truck, Users, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { DeliveryModal } from './DeliveryModal';
import { PurchaseHistory } from './PurchaseHistory';
import { PayModal, SupplierModal } from './SupplierForms';
import { SupplierAvatar, SupplierProfile } from './SupplierProfile';
import { Empty, Loaded, Money, Panel, Pill, StatCard, Tabs, fmtDate, inputClass, useLoad, useNotify } from './shared';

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
  const columns = credits ? 'lg:grid-cols-[minmax(0,1fr)_200px_140px_190px]' : 'lg:grid-cols-[minmax(0,1fr)_130px_140px_140px_100px]';

  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { value: 'all', label: t('fin_all_suppliers'), icon: Users },
            { value: 'credits', label: t('fin_credits'), icon: CreditCard, count: owing.length, alert: true },
            { value: 'history', label: t('fin_transactions'), icon: History },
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
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard icon={Wallet} tone={owing.length ? 'red' : 'green'} label={t('fin_total_owed')}>
              <Money value={owing.reduce((sum, s) => sum + s.owed, 0)} />
            </StatCard>
            <StatCard icon={AlertTriangle} tone={owing.some((s) => s.overdue) ? 'red' : 'gray'} label={t('fin_overdue_suppliers')}>
              {owing.filter((s) => s.overdue).length}
            </StatCard>
            <StatCard icon={Users} label={t('fin_tab_suppliers')} className="hidden lg:flex">
              {suppliers.length}
            </StatCard>
          </div>

          <Panel className="overflow-hidden !p-0">
            <div className="relative border-b border-stone-200 p-3">
              <Search className="pointer-events-none absolute left-6 top-6 h-4 w-4 text-stone-400" />
              <input aria-label={t('fin_search_supplier')} className={cn(inputClass, 'pl-9')} placeholder={t('fin_search_supplier')} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {shown.length === 0 ? (
              <Empty>{q ? t('fin_no_match') : credits ? t('fin_no_credits') : t('fin_no_suppliers')}</Empty>
            ) : (
              <>
                <div className={cn('hidden gap-4 border-b border-stone-200 bg-stone-50 px-5 py-2.5 text-xs font-bold text-stone-500 lg:grid', columns)}>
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
                    <li key={s.id} className={cn('p-4 lg:grid lg:items-center lg:gap-4 lg:px-5 lg:py-3', columns)}>
                      <div className="flex min-w-0 items-center gap-3">
                        <SupplierAvatar name={s.name} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-black">{s.name}</span>
                            {!s.isActive && <Pill tone="gray">{t('fin_inactive')}</Pill>}
                          </div>
                          <div className="truncate text-xs font-medium text-stone-500">{s.phone || t('fin_no_phone')}</div>
                        </div>
                        {s.overdue && !credits && <Pill tone="red">{t('fin_overdue')}</Pill>}
                      </div>

                      <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-stone-50 p-3 lg:contents">
                        {credits ? (
                          <Cell label={t('fin_due_date')}>
                            {s.nextDueDate ? (
                              <span className="flex flex-wrap items-center gap-1.5">
                                {fmtDate(s.nextDueDate)} {s.overdue && <Pill tone="red">{t('fin_overdue')}</Pill>}
                              </span>
                            ) : (
                              <span className="text-stone-400">{t('fin_no_date')}</span>
                            )}
                          </Cell>
                        ) : (
                          <>
                            <Cell label={t('fin_last_delivery')} className="hidden lg:block">
                              {s.lastDeliveryAt ? fmtDate(s.lastDeliveryAt) : <span className="text-stone-400">–</span>}
                            </Cell>
                            <Cell label={t('fin_bought')} right>
                              <Money value={s.totalBought} className="font-bold" />
                            </Cell>
                          </>
                        )}
                        <Cell label={t('fin_you_owe')} right>
                          {s.owed > 0 ? <Money value={s.owed} className="font-black text-rose-700" /> : <Pill tone="green">{t('fin_no_debt')}</Pill>}
                        </Cell>
                      </dl>

                      <div className="mt-3 flex gap-2 lg:mt-0 lg:justify-end">
                        <Button variant="outline" className="h-10 flex-1 bg-white font-bold lg:h-9 lg:flex-none" aria-label={`${t('fin_view')}: ${s.name}`} onClick={() => open(s.id)}>
                          <Eye className="h-4 w-4" /> {t('fin_view')}
                        </Button>
                        {credits && (
                          <Button className="h-10 flex-1 lg:h-9 lg:flex-none" aria-label={`${t('fin_pay')}: ${s.name}`} onClick={() => setDialog({ type: 'pay', supplier: s })}>
                            <CreditCard className="h-4 w-4" /> {t('fin_pay')}
                          </Button>
                        )}
                      </div>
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

/** A labelled value on phones, a table cell on wide screens. */
function Cell({ label, right, className, children }: { label: string; right?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('min-w-0 text-sm font-semibold', right && 'lg:text-right', className)}>
      <dt className="mb-0.5 text-xs font-medium text-stone-500 lg:sr-only">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
