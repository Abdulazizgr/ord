'use client';

import React, { useState } from 'react';
import { ArrowLeft, Banknote, CheckCircle2, CreditCard, MapPin, PackageOpen, Pencil, Phone, ShoppingBag, StickyNote, Truck, UserRound, Wallet, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { DeliveryModal } from './DeliveryModal';
import { PayModal, SupplierModal } from './SupplierForms';
import { Empty, Loaded, Money, Panel, Pill, ReasonModal, StatCard, Tabs, fmt, fmtDate, round2, todayKey, useLoad, useNotify } from './shared';

const PAGE = 10;
type Dialog = { type: 'edit' } | { type: 'delivery' } | { type: 'pay'; deliveryId?: string } | { type: 'cancel'; path: string; title: string } | null;

export function SupplierAvatar({ name, large }: { name: string; large?: boolean }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase();
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-xl bg-emerald-50 font-black text-emerald-800', large ? 'h-14 w-14 text-lg' : 'h-10 w-10 text-sm')}>
      {initials}
    </span>
  );
}

export function SupplierProfile({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const load = useLoad(`/finance/suppliers/${id}`);
  const s = load.data;
  const [view, setView] = useState<'purchases' | 'payments'>('purchases');
  const [limit, setLimit] = useState(PAGE);
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const done = (message: string) => {
    load.reload();
    notify(message);
  };
  const rows: any[] = s ? (view === 'purchases' ? s.deliveries : s.payments) : [];

  return (
    <>
      <Button variant="outline" className="h-10 bg-white" onClick={onBack}>
        <ArrowLeft className="h-4 w-4" /> {t('fin_back')}
      </Button>
      <Loaded load={load}>
        {s && (
          <>
            <Panel className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-4">
                <SupplierAvatar name={s.name} large />
                <div className="min-w-0">
                  <h3 className="flex flex-wrap items-center gap-2 text-xl font-black">
                    {s.name} {!s.isActive && <Pill tone="gray">{t('fin_inactive')}</Pill>}
                  </h3>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium text-stone-600">
                    <Info icon={Phone}>{s.phone}</Info>
                    <Info icon={UserRound}>{s.contactPerson}</Info>
                    <Info icon={MapPin}>{s.address}</Info>
                    <Info icon={StickyNote}>{s.notes}</Info>
                  </div>
                </div>
              </div>
              <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
                {s.owed > 0 && (
                  <Button size="lg" className="order-first col-span-2 !text-sm sm:order-last" onClick={() => setDialog({ type: 'pay' })}>
                    <CreditCard className="h-4 w-4" /> {t('fin_pay_credit')}
                  </Button>
                )}
                <Button size="lg" variant="outline" className="bg-white !text-sm" onClick={() => setDialog({ type: 'edit' })}>
                  <Pencil className="h-4 w-4" /> {t('common_edit')}
                </Button>
                {s.isActive && (
                  <Button size="lg" variant="outline" className="bg-white !text-sm" onClick={() => setDialog({ type: 'delivery' })}>
                    <Truck className="h-4 w-4" /> {t('fin_receive')}
                  </Button>
                )}
              </div>
            </Panel>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <StatCard icon={Wallet} tone={s.owed > 0 ? 'red' : 'green'} label={t('fin_you_owe')} className="col-span-2 lg:order-last lg:col-span-1">
                <Money value={s.owed} />
              </StatCard>
              <StatCard icon={ShoppingBag} label={t('fin_bought')}>
                <Money value={s.totalBought} />
              </StatCard>
              <StatCard icon={CheckCircle2} tone="green" label={t('fin_paid')}>
                <Money value={s.totalPaid} />
              </StatCard>
            </div>
            {s.openingBalance > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
                <span>
                  {t('fin_old_debt')}: <Money value={s.openingBalance} className="font-black" />
                </span>
                <Pill tone={s.openingDue > 0 ? 'amber' : 'green'}>{s.openingDue > 0 ? `${t('fin_left')}: ${fmt(s.openingDue)} ${t('fin_etb')}` : t('fin_paid_full')}</Pill>
              </div>
            )}

            <Tabs
              value={view}
              onChange={(v) => {
                setView(v);
                setLimit(PAGE);
              }}
              tabs={[
                { value: 'purchases', label: t('fin_supplier_purchases'), icon: PackageOpen, count: s.deliveries.length },
                { value: 'payments', label: t('fin_payments'), icon: Banknote, count: s.payments.length },
              ]}
            />
            {rows.length === 0 && (
              <Panel>
                <Empty>{t(view === 'purchases' ? 'fin_no_purchases' : 'fin_no_payments')}</Empty>
              </Panel>
            )}
            {view === 'purchases'
              ? rows.slice(0, limit).map((d) => (
                  <Purchase
                    key={d.id}
                    d={d}
                    onPay={() => setDialog({ type: 'pay', deliveryId: d.id })}
                    onCancel={() => setDialog({ type: 'cancel', path: `/finance/deliveries/${d.id}/cancel`, title: t('fin_cancel_purchase') })}
                  />
                ))
              : rows.length > 0 && (
                  <Panel className="overflow-hidden !p-0">
                    <ul className="divide-y divide-stone-200">
                      {rows.slice(0, limit).map((p) => (
                        <Payment key={p.id} p={p} onCancel={() => setDialog({ type: 'cancel', path: `/finance/supplier-payments/${p.id}/cancel`, title: t('fin_cancel_payment') })} />
                      ))}
                    </ul>
                  </Panel>
                )}
            {rows.length > limit && (
              <Button size="lg" variant="outline" className="w-full bg-white !text-sm" onClick={() => setLimit(limit + PAGE)}>
                {t('fin_show_more')} ({rows.length - limit})
              </Button>
            )}

            {dialog?.type === 'edit' && <SupplierModal supplier={s} onClose={close} onSaved={() => done(t('fin_saved'))} />}
            {dialog?.type === 'delivery' && <DeliveryModal supplierId={id} onClose={close} onSaved={() => done(t('fin_receive_saved'))} />}
            {dialog?.type === 'pay' && <PayModal supplierId={id} name={s.name} deliveryId={dialog.deliveryId} onClose={close} onSaved={() => done(t('fin_saved'))} />}
            {dialog?.type === 'cancel' && <ReasonModal title={dialog.title} path={dialog.path} onClose={close} onDone={() => done(t('fin_cancelled'))} />}
          </>
        )}
      </Loaded>
    </>
  );
}

function Info({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0 text-stone-400" />
      <span className="break-words">{children}</span>
    </span>
  );
}

function CancelButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button variant="outline" className="border-rose-200 bg-white text-rose-700 hover:bg-rose-50" onClick={onClick}>
      <XCircle className="h-4 w-4" /> {t('fin_cancel_short')}
    </Button>
  );
}

function Cancelled({ reason }: { reason: string }) {
  const { t } = useTranslation();
  return (
    <p className="text-xs font-semibold text-stone-600">
      {t('fin_cancelled')}: {reason}
    </p>
  );
}

/** One delivery: what was bought, what it cost, what is paid and what is left. */
function Purchase({ d, onPay, onCancel }: { d: any; onPay: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const paid = round2(d.total - d.due);
  const late = d.due > 0 && d.dueDate && d.dueDate < todayKey();
  return (
    <Panel className={cn('overflow-hidden !p-0', d.cancelledAt && 'opacity-70')}>
      <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-stone-50 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <div className="text-sm font-black">{fmtDate(d.date)}</div>
          <div className="text-xs font-medium text-stone-500">
            {[t(d.store === 'KITCHEN_STORE' ? 'fin_kitchen' : 'fin_main'), d.recordedByName && `${t('fin_by')} ${d.recordedByName}`, d.invoiceNumber && `${t('fin_invoice')}: ${d.invoiceNumber}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        {d.cancelledAt ? (
          <Pill tone="gray">{t('fin_cancelled')}</Pill>
        ) : d.due === 0 ? (
          <Pill tone="green">{t('fin_paid_full')}</Pill>
        ) : (
          <Pill tone={paid > 0 ? 'amber' : 'red'}>{t(paid > 0 ? 'fin_part_paid' : 'fin_not_paid')}</Pill>
        )}
      </div>

      <div className="px-4 sm:px-5">
        <div className="hidden grid-cols-[minmax(0,1fr)_110px_150px_120px] gap-3 border-b border-stone-100 py-2 text-xs font-bold text-stone-500 sm:grid">
          <span>{t('fin_product')}</span>
          <span className="text-right">{t('fin_quantity')}</span>
          <span className="text-right">{t('fin_unit_price')}</span>
          <span className="text-right">{t('fin_total')}</span>
        </div>
        <ul className="divide-y divide-stone-100">
          {d.items.map((i: any) => (
            <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-2.5 text-sm tabular-nums sm:grid-cols-[minmax(0,1fr)_110px_150px_120px]">
              <span className="font-bold">{i.name}</span>
              <span className="order-3 text-xs font-medium text-stone-500 sm:order-none sm:text-right sm:text-sm sm:text-stone-800">
                {i.quantity.toLocaleString('en-US')} {i.unit}
                <span className="sm:hidden">
                  {' '}
                  × {fmt(i.unitPrice)} / {i.priceUnit}
                </span>
              </span>
              <span className="hidden text-right text-stone-800 sm:block">
                {fmt(i.unitPrice)} / {i.priceUnit}
              </span>
              <span className="text-right font-bold">{fmt(i.totalCost)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-stone-200 px-4 py-3 sm:px-5">
        {d.cancelledAt ? (
          <Cancelled reason={d.cancelReason} />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <dl className="grid grid-cols-3 gap-3 sm:flex sm:gap-8">
              <Sum label={t('fin_total')} value={d.total} />
              <Sum label={t('fin_paid_full')} value={paid} tone="text-emerald-700" />
              <Sum label={t('fin_left')} value={d.due} tone={d.due > 0 ? 'text-rose-700' : 'text-stone-400'} />
            </dl>
            <div className="flex flex-wrap items-center gap-2">
              {d.due > 0 && d.dueDate && (
                <Pill tone={late ? 'red' : 'gray'}>
                  {late ? t('fin_overdue') : t('fin_due_date')}: {fmtDate(d.dueDate)}
                </Pill>
              )}
              <span className="ml-auto flex gap-2">
                <CancelButton onClick={onCancel} />
                {d.due > 0 && (
                  <Button onClick={onPay}>
                    <CreditCard className="h-4 w-4" /> {t('fin_pay')}
                  </Button>
                )}
              </span>
            </div>
          </div>
        )}
        {d.notes && <p className="mt-2 text-xs font-medium text-stone-500">{d.notes}</p>}
      </div>
    </Panel>
  );
}

function Sum({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className={cn('text-sm font-black tabular-nums sm:text-base', tone)}>{fmt(value)}</dd>
    </div>
  );
}

function Payment({ p, onCancel }: { p: any; onCancel: () => void }) {
  const { t } = useTranslation();
  return (
    <li className={cn('flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5', p.cancelledAt && 'opacity-70')}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
          <Banknote className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-black">
            {t(p.atDelivery ? 'fin_paid_at_delivery' : 'fin_credit_payment')}
            {p.cancelledAt && <Pill tone="gray">{t('fin_cancelled')}</Pill>}
          </div>
          <div className="text-xs font-medium text-stone-500">{[fmtDate(p.date), p.recordedByName && `${t('fin_by')} ${p.recordedByName}`, p.notes].filter(Boolean).join(' · ')}</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {p.sources?.dailyCash > 0 && <Pill tone="gray">{`${t('fin_src_daily')}: ${fmt(p.sources.dailyCash)}`}</Pill>}
            {p.sources?.owner > 0 && <Pill tone="gray">{`${t('fin_src_owner')}: ${fmt(p.sources.owner)}`}</Pill>}
          </div>
          {p.cancelledAt && <Cancelled reason={p.cancelReason} />}
        </div>
      </div>
      <div className="flex items-center justify-between gap-4">
        <Money value={p.amount} className={cn('text-base font-black', p.cancelledAt ? 'text-stone-500 line-through' : 'text-emerald-700')} />
        {!p.cancelledAt && <CancelButton onClick={onCancel} />}
      </div>
    </li>
  );
}
