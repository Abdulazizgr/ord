'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, Pencil, ShoppingCart } from 'lucide-react';
import { Slip, SlipLine, SlipTotal } from '@/components/finance/Slip';
import { CancelButton, CancelModal, ListSkeleton, LoadError, Tabs, byDay, fmt, focusRing, sumActive, useLoad, useToast, StaleNote, useDialogBack } from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { PurchaseForm } from './PurchaseForm';
import { DayHeading, PurchaseList, useCancelled } from './PurchaseList';
import { PayForm, SupplierForm } from './SupplierForms';
import { CancelPurchase } from './SuppliersView';
import type { Payment, Purchase, SupplierProfile } from './types';

type Dialog = { kind: 'purchase' | 'pay' | 'edit' } | { kind: 'cancelPurchase'; purchase: Purchase } | { kind: 'cancelPayment'; payment: Payment };

export function SupplierProfileView({ id }: { id: string }) {
  const { t } = useTranslation();
  const load = useLoad<SupplierProfile>(`/suppliers/${id}`);
  const [tab, setTab] = useState<'purchases' | 'payments'>('purchases');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setMessage] = useToast();
  const close = () => setDialog(null);
  useDialogBack(dialog !== null, close);
  const done = (message: string) => {
    load.reload();
    setMessage(message);
  };
  const s = load.data;

  return (
    <div className="flex-1 bg-[#F8F9FA] p-3 text-stone-900 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl pb-16">
        <Link href="/suppliers" className={cn('-ml-2 mb-2 inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2 text-sm font-bold text-stone-600 hover:text-stone-900', focusRing)}>
          <ChevronLeft aria-hidden className="h-4 w-4" /> {t('sup_all')}
        </Link>
        <StaleNote load={load} />
        {load.error ? (
          <LoadError message={load.error} onRetry={load.reload} />
        ) : !s ? (
          <ListSkeleton />
        ) : (
          <>
            <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="break-words font-heading text-2xl font-bold sm:text-3xl">{s.name}</h1>
                {(s.phone || !s.isActive) && (
                  <p className="mt-0.5 text-sm font-medium text-stone-600">
                    {!s.isActive ? t('sup_not_used') : <a href={`tel:${s.phone}`} className={cn('rounded underline decoration-stone-300 underline-offset-4', focusRing)}>{s.phone}</a>}
                  </p>
                )}
                {s.notes && <p className="mt-0.5 max-w-prose break-words text-sm text-stone-600">{s.notes}</p>}
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <Button size="lg" variant="outline" className="flex-1 bg-white !text-sm sm:flex-none" onClick={() => setDialog({ kind: 'edit' })}>
                  <Pencil aria-hidden className="h-4 w-4" /> {t('common_edit')}
                </Button>
                <Button size="lg" className="flex-1 !text-sm sm:flex-none" disabled={!s.isActive} onClick={() => setDialog({ kind: 'purchase' })}>
                  <ShoppingCart aria-hidden className="h-4 w-4" /> {t('sup_new_purchase')}
                </Button>
              </div>
            </header>

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <aside className="lg:sticky lg:top-24 lg:order-2">
                <Slip label={t('sup_account')}>
                  <h2 className="font-heading text-lg font-bold">{t('sup_account')}</h2>
                  <dl className="mt-3 space-y-2 text-sm">
                    {s.openingBalance > 0 && <SlipLine label={t('sup_old_debt')} value={s.openingBalance} />}
                    <SlipLine label={t('sup_bought')} value={s.bought} />
                    <SlipLine label={t('sup_paid')} value={s.paid} minus />
                    <SlipTotal label={t('sup_you_owe')} value={s.owed} bad={s.owed > 0} />
                  </dl>
                  {s.owed > 0 && (
                    <Button size="lg" className="mt-4 w-full !text-sm" onClick={() => setDialog({ kind: 'pay' })}>
                      {t('sup_pay_credit')}
                    </Button>
                  )}
                </Slip>
              </aside>

              <div className="min-w-0 space-y-3">
                <Tabs
                  label={s.name}
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { value: 'purchases', label: t('sup_purchased_items') },
                    { value: 'payments', label: t('sup_payments') },
                  ]}
                />
                <div aria-busy={load.loading} className="overflow-hidden rounded-3xl border border-stone-200/90 bg-white">
                  {tab === 'purchases' ? (
                    <PurchaseList purchases={s.purchases} onCancel={(purchase) => setDialog({ kind: 'cancelPurchase', purchase })} />
                  ) : (
                    <PaymentList payments={s.payments} onCancel={(payment) => setDialog({ kind: 'cancelPayment', payment })} />
                  )}
                </div>
              </div>
            </div>

            {dialog?.kind === 'purchase' && <PurchaseForm start={{ supplierId: id }} onClose={close} onSaved={() => done(t('sup_purchase_saved'))} />}
            {dialog?.kind === 'pay' && <PayForm supplier={s} onClose={close} onSaved={() => done(t('sup_payment_saved'))} />}
            {dialog?.kind === 'edit' && <SupplierForm supplier={s} onClose={close} onSaved={() => done(t('sup_saved'))} />}
            {dialog?.kind === 'cancelPurchase' && <CancelPurchase purchase={dialog.purchase} onClose={close} onDone={() => done(t('sup_purchase_cancelled'))} />}
            {dialog?.kind === 'cancelPayment' && (
              <CancelModal
                title={t('sup_cancel_payment')}
                name={s.name}
                amount={dialog.payment.amount}
                hint={t('sup_cancel_payment_hint')}
                path={`/suppliers/payments/${dialog.payment.id}/cancel`}
                onClose={close}
                onDone={() => done(t('sup_payment_cancelled'))}
              />
            )}
          </>
        )}
      </div>
      {toast}
    </div>
  );
}

function PaymentList({ payments, onCancel }: { payments: Payment[]; onCancel: (p: Payment) => void }) {
  const { t } = useTranslation();
  const [rows, toggle] = useCancelled(payments);
  return (
    <>
      {rows.length === 0 && <p className="px-4 py-12 text-center text-sm font-semibold text-stone-600">{t('sup_no_payments')}</p>}
      {byDay(rows).map(([day, list]) => (
        <section key={day}>
          <DayHeading day={day} total={sumActive(list, (p) => p.amount)} />
          <ul className="divide-y divide-stone-200">
            {list.map((p) => (
              <li key={p.id} className={cn('flex items-start gap-3 px-4 py-3 text-sm sm:px-5', p.cancelledAt && 'text-stone-500')}>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-bold">{t(p.withPurchase ? 'sup_paid_with' : 'sup_paid_credit')}</p>
                  {!p.cancelledAt && p.sources && (
                    <p className="text-[13px] text-stone-600">
                      {[p.sources.dailyCash > 0 && `${t('fin_daily')} ${fmt(p.sources.dailyCash)}`, p.sources.company > 0 && `${t('fin_company')} ${fmt(p.sources.company)}`].filter(Boolean).join(', ')}
                    </p>
                  )}
                  {p.note && <p className="break-words text-[13px] text-stone-700">{p.note}</p>}
                  <p className="text-[13px] text-stone-500">
                    {t('exp_by')} {p.recordedByName}
                  </p>
                  {p.cancelledAt && (
                    <p className="break-words text-[13px] font-semibold">
                      {t('exp_cancelled')}: {p.cancelReason}
                    </p>
                  )}
                </div>
                <span className={cn('font-bold tabular-nums', p.cancelledAt && 'line-through')}>{fmt(p.amount)}</span>
                {p.canChange && <CancelButton label={`${t('sup_cancel_payment')}: ${fmt(p.amount)}`} onClick={() => onCancel(p)} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {toggle}
    </>
  );
}
