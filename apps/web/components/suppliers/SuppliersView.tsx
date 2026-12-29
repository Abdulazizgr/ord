'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronRight, Plus, Search, ShoppingCart } from 'lucide-react';
import { usePeriod } from '@/components/finance/period';
import { CancelModal, ListSkeleton, LoadError, Money, Tabs, fmt, focusRing, inputClass, round2, sumActive, useLoad, useToast, StaleNote, useDialogBack } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { PurchaseForm } from './PurchaseForm';
import { PurchaseList } from './PurchaseList';
import { PayForm, SupplierForm } from './SupplierForms';
import type { Purchase, Supplier } from './types';

type Tab = 'suppliers' | 'credits' | 'purchases';
type Dialog = { kind: 'purchase' } | { kind: 'supplier' } | { kind: 'pay'; supplier: Supplier } | { kind: 'cancel'; purchase: Purchase };

export function SuppliersView() {
  const { t } = useTranslation();
  const router = useRouter();
  const asked = useSearchParams().get('tab');
  const tab: Tab = asked === 'credits' || asked === 'purchases' ? asked : 'suppliers';
  const period = usePeriod();
  const suppliers = useLoad<Supplier[]>('/suppliers');
  const purchases = useLoad<Purchase[]>(`/purchases?from=${period.from}&to=${period.to}`);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setMessage] = useToast();
  const close = () => setDialog(null);
  useDialogBack(dialog !== null, close);

  const done = (message: string) => {
    suppliers.reload();
    purchases.reload();
    setMessage(message);
  };
  const all = suppliers.data ?? [];
  const text = search.trim().toLowerCase();
  // The ones no longer used come last
  const found = all.filter((s) => s.name.toLowerCase().includes(text) || s.phone?.includes(text)).sort((a, b) => Number(b.isActive) - Number(a.isActive));
  const owing = all.filter((s) => s.owed > 0).sort((a, b) => b.owed - a.owed);
  const load = tab === 'purchases' ? purchases : suppliers;

  return (
    <div className="flex-1 bg-[#F8F9FA] p-3 text-stone-900 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-5 pb-16">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">{t('nav_suppliers')}</h1>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button size="lg" variant="outline" className="flex-1 bg-white !text-sm sm:flex-none" onClick={() => setDialog({ kind: 'supplier' })}>
              <Plus aria-hidden className="h-4 w-4" /> {t('sup_add')}
            </Button>
            <Button size="lg" className="flex-1 !text-sm sm:flex-none" onClick={() => setDialog({ kind: 'purchase' })}>
              <ShoppingCart aria-hidden className="h-4 w-4" /> {t('sup_new_purchase')}
            </Button>
          </div>
        </header>

        <StaleNote load={load} />
        <Tabs
          label={t('nav_suppliers')}
          value={tab}
          onChange={(v) => router.replace(v === 'suppliers' ? '/suppliers' : `/suppliers?tab=${v}`, { scroll: false })}
          tabs={[
            { value: 'suppliers', label: t('nav_suppliers') },
            { value: 'credits', label: t('sup_credits') },
            { value: 'purchases', label: t('sup_transactions') },
          ]}
        />

        <div className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white">
          {tab === 'purchases' && (
            <div className="space-y-4 p-4 sm:p-5">
              <div className="sm:w-56">{period.select}</div>
              {period.dates}
              {purchases.data && (
                <p>
                  <span className="block text-sm font-semibold text-stone-600">{t('sup_bought_period')}</span>
                  <Money value={sumActive(purchases.data, (p) => p.total)} className="font-heading text-2xl font-bold" />
                </p>
              )}
            </div>
          )}
          {load.error ? (
            <LoadError message={load.error} onRetry={load.reload} />
          ) : !load.data ? (
            <ListSkeleton />
          ) : tab === 'purchases' ? (
            <div aria-busy={purchases.loading} className={cn('transition-opacity motion-reduce:transition-none', purchases.loading && 'opacity-50')}>
              <PurchaseList showSupplier purchases={purchases.data!} onCancel={(purchase) => setDialog({ kind: 'cancel', purchase })} />
            </div>
          ) : tab === 'credits' ? (
            owing.length === 0 ? (
              <p className="px-4 py-12 text-center text-sm font-semibold text-stone-600">{t('sup_no_credit')}</p>
            ) : (
              <>
                <p className="p-4 sm:p-5">
                  <span className="block text-sm font-semibold text-stone-600">{t('sup_owe_all')}</span>
                  <Money value={round2(owing.reduce((sum, s) => sum + s.owed, 0))} className="font-heading text-3xl font-bold text-[#C11221]" />
                </p>
                <ul className="divide-y divide-stone-200 border-t border-stone-200">
                  {owing.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                      <Link href={`/suppliers/${s.id}`} className={cn('min-w-0 flex-1 rounded-lg py-1', focusRing)}>
                        <span className="block break-words font-bold">{s.name}</span>
                        <span className="text-[13px] text-stone-600">{s.phone}</span>
                      </Link>
                      <Money value={s.owed} className="font-bold text-[#C11221]" />
                      <Button className="h-11 sm:h-10" aria-label={`${t('sup_pay')} ${s.name}`} onClick={() => setDialog({ kind: 'pay', supplier: s })}>
                        {t('sup_pay')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )
          ) : all.length === 0 ? (
            <div className="space-y-3 px-4 py-12 text-center text-sm font-semibold text-stone-600">
              <p>{t('sup_empty')}</p>
              <Button onClick={() => setDialog({ kind: 'supplier' })}>{t('sup_add')}</Button>
            </div>
          ) : (
            <>
              <div className="relative p-4 sm:p-5">
                <Search aria-hidden className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500 sm:left-8" />
                <input type="search" className={cn(inputClass, 'pl-10')} aria-label={t('sup_search')} placeholder={t('sup_search')} value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              {found.length === 0 && <p className="border-t border-stone-200 px-4 py-12 text-center text-sm font-semibold text-stone-600">{t('sup_no_match')}</p>}
              <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_140px_140px_20px] gap-4 px-5 pb-2 text-right text-[13px] font-semibold text-stone-600 sm:grid">
                <span />
                <span>{t('sup_bought')}</span>
                <span>{t('sup_you_owe')}</span>
              </div>
              <ul className="divide-y divide-stone-200 border-t border-stone-200">
                {found.map((s) => (
                  <li key={s.id}>
                    <Link
                      href={`/suppliers/${s.id}`}
                      className={cn('grid grid-cols-[minmax(0,1fr)_auto_20px] items-center gap-x-4 px-4 py-3 transition hover:bg-stone-50 focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_140px_140px_20px] sm:px-5', focusRing, !s.isActive && 'text-stone-500')}
                    >
                      <span className="min-w-0">
                        <span className="block break-words font-bold">{s.name}</span>
                        <span className="text-[13px] text-stone-600">{s.isActive ? s.phone : t('sup_not_used')}</span>
                      </span>
                      <span className="hidden text-right text-sm tabular-nums sm:block">{fmt(s.bought)}</span>
                      <span className="text-right text-sm">
                        <span className={cn('block tabular-nums', s.owed > 0 ? 'font-bold text-[#C11221]' : 'text-stone-500')}>{fmt(s.owed)}</span>
                        <span className="text-[13px] text-stone-600 sm:hidden">
                          {t('sup_bought')} {fmt(s.bought)}
                        </span>
                      </span>
                      <ChevronRight aria-hidden className="h-4 w-4 text-stone-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {toast}
      {dialog?.kind === 'purchase' && <PurchaseForm onClose={close} onSaved={() => done(t('sup_purchase_saved'))} />}
      {dialog?.kind === 'supplier' && <SupplierForm onClose={close} onSaved={() => done(t('sup_saved'))} />}
      {dialog?.kind === 'pay' && <PayForm supplier={dialog.supplier} onClose={close} onSaved={() => done(t('sup_payment_saved'))} />}
      {dialog?.kind === 'cancel' && <CancelPurchase purchase={dialog.purchase} onClose={close} onDone={() => done(t('sup_purchase_cancelled'))} />}
    </div>
  );
}

export function CancelPurchase({ purchase, onClose, onDone }: { purchase: Purchase; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  return (
    <CancelModal
      title={t('sup_cancel_purchase')}
      name={purchase.items.map((i) => i.name).join(', ')}
      amount={purchase.total}
      hint={t('sup_cancel_purchase_hint')}
      path={`/purchases/${purchase.id}/cancel`}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
