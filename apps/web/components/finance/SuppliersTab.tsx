'use client';

import React, { useState } from 'react';
import { ArrowLeft, ChevronDown, Pencil, Phone, Plus, Search, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { DeliveryModal } from './DeliveryModal';
import {
  Choice,
  Empty,
  Field,
  FormModal,
  FundingSource,
  Loaded,
  Money,
  MoneyInput,
  Panel,
  Pill,
  ReasonModal,
  defaultFunding,
  fmt,
  fmtDate,
  inputClass,
  post,
  toFunding,
  toNumber,
  todayKey,
  useIsOwner,
  useLoad,
  useNotify,
} from './shared';

type Dialog = { type: 'add' } | { type: 'delivery'; supplierId?: string } | { type: 'pay'; supplier: any } | null;

export function SuppliersTab() {
  const { t } = useTranslation();
  const notify = useNotify();
  const load = useLoad<any[]>('/finance/suppliers');
  const [view, setView] = useState<'all' | 'credits'>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  if (openId) {
    return (
      <SupplierProfile
        id={openId}
        onBack={() => {
          setOpenId(null);
          load.reload();
        }}
      />
    );
  }

  const suppliers = load.data ?? [];
  const owing = suppliers
    .filter((s) => s.owed > 0)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.nextDueDate ?? '9').localeCompare(b.nextDueDate ?? '9') || b.owed - a.owed);
  const q = search.trim().toLowerCase();
  const shown = (view === 'credits' ? owing : suppliers).filter((s) => s.name.toLowerCase().includes(q) || (s.phone ?? '').includes(q));
  const totalOwed = owing.reduce((sum, s) => sum + s.owed, 0);
  const done = (message: string) => {
    load.reload();
    notify(message);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-80">
          <Choice
            value={view}
            onChange={setView}
            options={[
              { value: 'all', label: t('fin_all_suppliers') },
              { value: 'credits', label: `${t('fin_credits')}${owing.length ? ` (${owing.length})` : ''}` },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setDialog({ type: 'add' })}>
            <Plus className="h-4 w-4" /> {t('fin_add_supplier')}
          </Button>
          <Button onClick={() => setDialog({ type: 'delivery' })}>
            <Truck className="h-4 w-4" /> {t('fin_receive')}
          </Button>
        </div>
      </div>

      <Loaded load={load}>
        {view === 'credits' && (
          <Panel className="border-rose-200 bg-rose-50/60">
            <div className="text-xs font-bold text-rose-900">{t('fin_total_owed')}</div>
            <Money value={totalOwed} className="text-3xl font-black text-rose-800" />
          </Panel>
        )}
        <Panel className="!p-0">
          <div className="relative border-b border-stone-100 p-3">
            <Search className="pointer-events-none absolute left-6 top-6 h-4 w-4 text-stone-400" />
            <input className={cn(inputClass, 'pl-9')} placeholder={t('fin_search_supplier')} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {shown.length === 0 && <Empty>{q ? t('fin_no_match') : view === 'credits' ? t('fin_no_credits') : t('fin_no_suppliers')}</Empty>}
          <ul className="divide-y divide-stone-100">
            {shown.map((s) => (
              <li key={s.id} className="flex items-center gap-3 pr-4 hover:bg-stone-50">
                <button onClick={() => setOpenId(s.id)} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3.5 text-left">
                  <span className="min-w-[150px] flex-1">
                    <span className="flex items-center gap-2 text-sm font-black">
                      <span className="truncate">{s.name}</span>
                      {!s.isActive && <Pill tone="gray">{t('fin_inactive')}</Pill>}
                    </span>
                    <span className="block text-xs font-medium text-stone-500">
                      {[s.phone, s.lastDeliveryAt && `${t('fin_last_delivery')}: ${fmtDate(s.lastDeliveryAt)}`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {view === 'all' && (
                    <span className="hidden text-right text-xs font-medium text-stone-500 sm:block">
                      {t('fin_bought')}
                      <Money value={s.totalBought} className="block text-sm font-bold text-stone-800" />
                    </span>
                  )}
                  {s.owed > 0 && (
                    <span className="text-xs font-medium text-stone-500 sm:text-right">
                      {t('fin_you_owe')}
                      <Money value={s.owed} className="block text-sm font-black text-rose-700" />
                    </span>
                  )}
                </button>
                {view === 'credits' && (
                  <>
                    {s.nextDueDate && (
                      <Pill tone={s.overdue ? 'red' : 'gray'}>
                        {s.overdue ? t('fin_overdue') : t('fin_due')} {fmtDate(s.nextDueDate)}
                      </Pill>
                    )}
                    <Button size="sm" onClick={() => setDialog({ type: 'pay', supplier: s })}>
                      {t('fin_pay')}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      </Loaded>

      {dialog?.type === 'add' && <SupplierModal onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
      {dialog?.type === 'delivery' && <DeliveryModal onClose={() => setDialog(null)} onSaved={() => done(t('fin_receive_saved'))} />}
      {dialog?.type === 'pay' && <PayModal supplier={dialog.supplier} onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
    </>
  );
}

function SupplierProfile({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const load = useLoad(`/finance/suppliers/${id}`);
  const s = load.data;
  const [dialog, setDialog] = useState<'edit' | 'delivery' | 'pay' | { cancel: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const done = (message: string) => {
    load.reload();
    notify(message);
  };

  // One timeline with the balance after each entry, newest first
  const history = React.useMemo(() => {
    if (!s) return [];
    const entries = [
      ...s.deliveries.map((d: any) => ({ ...d, type: 'delivery', change: d.total, order: 0 })),
      ...s.payments.map((p: any) => ({ ...p, type: 'payment', change: -p.amount, order: 1 })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    let balance = s.openingBalance;
    for (const e of entries) {
      if (!e.cancelledAt) balance += e.change;
      e.balance = balance;
    }
    return entries.reverse();
  }, [s]);

  return (
    <>
      <button onClick={onBack} className="flex cursor-pointer items-center gap-1.5 text-sm font-bold text-stone-600 hover:text-stone-900">
        <ArrowLeft className="h-4 w-4" /> {t('fin_back')}
      </button>
      <Loaded load={load}>
        {s && (
          <>
            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 text-xl font-black">
                    {s.name} {!s.isActive && <Pill tone="gray">{t('fin_inactive')}</Pill>}
                  </h3>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm font-medium text-stone-600">
                    {s.phone && (
                      <a href={`tel:${s.phone}`} className="flex items-center gap-1 text-emerald-700">
                        <Phone className="h-3.5 w-3.5" /> {s.phone}
                      </a>
                    )}
                    {[s.contactPerson, s.address, s.notes].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setDialog('edit')}>
                    <Pencil className="h-4 w-4" /> {t('common_edit')}
                  </Button>
                  {s.isActive && (
                    <Button variant={s.owed > 0 ? 'secondary' : 'primary'} onClick={() => setDialog('delivery')}>
                      <Truck className="h-4 w-4" /> {t('fin_receive')}
                    </Button>
                  )}
                  {s.owed > 0 && <Button onClick={() => setDialog('pay')}>{t('fin_pay_credit')}</Button>}
                </div>
              </div>
              <div className="mt-5 grid grid-cols-1 gap-4 border-t border-stone-100 pt-4 sm:grid-cols-3">
                <Stat label={t('fin_bought')} value={s.totalBought} />
                <Stat label={t('fin_paid')} value={s.totalPaid} />
                <Stat label={t('fin_you_owe')} value={s.owed} tone={s.owed > 0 ? 'text-rose-700' : 'text-emerald-700'} />
              </div>
              {s.openingBalance > 0 && (
                <p className="mt-3 text-xs font-medium text-stone-500">
                  {t('fin_old_debt')}: {fmt(s.openingBalance)} {s.openingDue > 0 && `(${fmt(s.openingDue)} ${t('fin_unpaid')})`}
                </p>
              )}
            </Panel>

            <Panel className="!p-0">
              <h4 className="px-4 pt-4 text-sm font-black sm:px-5">{t('fin_history')}</h4>
              {history.length === 0 && <Empty>{t('fin_no_history')}</Empty>}
              <ul className="mt-2 divide-y divide-stone-100">
                {history.map((e: any) => {
                  const isDelivery = e.type === 'delivery';
                  const open = expanded === e.id;
                  return (
                    <li key={e.id} className={cn('px-4 sm:px-5', e.cancelledAt && 'opacity-60')}>
                      <button aria-expanded={open} onClick={() => setExpanded(open ? null : e.id)} className="flex w-full cursor-pointer items-center gap-3 py-3 text-left">
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                            {isDelivery ? t('fin_delivery') : t('fin_payment')}
                            {e.cancelledAt ? (
                              <Pill tone="gray">{t('fin_cancelled')}</Pill>
                            ) : (
                              isDelivery &&
                              (e.due > 0 ? (
                                <Pill tone={e.dueDate && e.dueDate < todayKey() ? 'red' : 'amber'}>
                                  {fmt(e.due)} {t('fin_unpaid')}
                                  {e.dueDate && ` · ${t('fin_due')} ${fmtDate(e.dueDate)}`}
                                </Pill>
                              ) : (
                                <Pill tone="green">{t('fin_paid_full')}</Pill>
                              ))
                            )}
                          </span>
                          <span className="block truncate text-xs font-medium text-stone-500">
                            {fmtDate(e.date)}
                            {isDelivery ? ` · ${e.items.map((i: any) => i.name).join(', ')}` : e.atDelivery ? ` · ${t('fin_paid_at_delivery')}` : ''}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className={cn('block text-sm font-black tabular-nums', e.cancelledAt && 'line-through', !isDelivery && 'text-emerald-700')}>
                            {isDelivery ? '+' : '−'} {fmt(Math.abs(e.change))}
                          </span>
                          <span className="block text-xs font-medium tabular-nums text-stone-500">
                            {t('fin_balance')} {fmt(e.balance)}
                          </span>
                        </span>
                        <ChevronDown className={cn('h-4 w-4 shrink-0 text-stone-400 transition', open && 'rotate-180')} />
                      </button>
                      {open && (
                        <div className="mb-4 space-y-2 rounded-2xl bg-stone-50 p-4 text-xs font-medium text-stone-600">
                          {isDelivery && (
                            <table className="w-full text-sm">
                              <tbody>
                                {e.items.map((i: any) => (
                                  <tr key={i.id} className="border-b border-stone-200 last:border-0">
                                    <td className="py-1.5 font-bold text-stone-900">{i.name}</td>
                                    <td className="py-1.5 text-right tabular-nums">
                                      {i.quantity.toLocaleString('en-US')} {i.unit}
                                    </td>
                                    <td className="py-1.5 text-right font-bold tabular-nums text-stone-900">{fmt(i.totalCost)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                          <p>
                            {[
                              isDelivery && e.poNumber,
                              isDelivery && (e.store === 'KITCHEN_STORE' ? t('fin_kitchen') : t('fin_main')),
                              e.invoiceNumber && `${t('fin_invoice')}: ${e.invoiceNumber}`,
                              e.sources?.dailyCash > 0 && `${t('fin_from_daily')}: ${fmt(e.sources.dailyCash)}`,
                              e.sources?.owner > 0 && `${t('fin_from_owner')}: ${fmt(e.sources.owner)}`,
                              e.recordedByName && `${t('fin_by')} ${e.recordedByName}`,
                              e.notes,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {e.cancelledAt ? (
                            <p className="font-bold text-rose-700">
                              {t('fin_cancelled')}: {e.cancelReason}
                            </p>
                          ) : (
                            <button
                              onClick={() => setDialog({ cancel: isDelivery ? `deliveries/${e.id}` : `supplier-payments/${e.id}` })}
                              className="cursor-pointer font-bold text-rose-700 underline"
                            >
                              {t('fin_cancel_entry')}
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>

            {dialog === 'edit' && <SupplierModal supplier={s} onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
            {dialog === 'delivery' && <DeliveryModal supplierId={id} onClose={() => setDialog(null)} onSaved={() => done(t('fin_receive_saved'))} />}
            {dialog === 'pay' && <PayModal supplier={s} onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
            {dialog && typeof dialog === 'object' && (
              <ReasonModal title={t('fin_cancel_entry')} path={`/finance/${dialog.cancel}/cancel`} onClose={() => setDialog(null)} onDone={() => done(t('fin_cancelled'))} />
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <div className="text-xs font-bold text-stone-500">{label}</div>
      <Money value={value} className={cn('text-xl font-black', tone)} />
    </div>
  );
}

function SupplierModal({ supplier, onClose, onSaved }: { supplier?: any; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const [form, setForm] = useState({
    name: supplier?.name ?? '',
    phone: supplier?.phone ?? '',
    contactPerson: supplier?.contactPerson ?? '',
    address: supplier?.address ?? '',
    notes: supplier?.notes ?? '',
  });
  const [oldDebt, setOldDebt] = useState(supplier?.openingBalance ? String(supplier.openingBalance) : '');
  const [isActive, setIsActive] = useState(supplier?.isActive ?? true);
  const input = (key: keyof typeof form, label: string, required = false) => (
    <Field label={required ? label : `${label} (${t('fin_optional')})`}>
      <input className={inputClass} autoFocus={required} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </Field>
  );
  return (
    <FormModal
      title={supplier ? t('fin_edit_supplier') : t('fin_add_supplier')}
      disabled={!form.name.trim()}
      onClose={onClose}
      onSubmit={async () => {
        const body = { ...form, ...(isOwner ? { openingBalance: toNumber(oldDebt) } : {}), ...(supplier ? { isActive } : {}) };
        await post(supplier ? `/finance/suppliers/${supplier.id}` : '/finance/suppliers', body, supplier ? 'PATCH' : 'POST');
        onSaved();
      }}
    >
      {input('name', t('fin_name'), true)}
      {input('phone', t('fin_phone'))}
      {input('contactPerson', t('fin_contact'))}
      {input('address', t('fin_address'))}
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </Field>
      {isOwner && (
        <Field label={`${t('fin_old_debt')} (${t('fin_etb')})`}>
          <MoneyInput value={oldDebt} onChange={setOldDebt} placeholder="0" />
        </Field>
      )}
      {supplier && (
        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          {t('fin_active')}
        </label>
      )}
    </FormModal>
  );
}

function PayModal({ supplier, onClose, onSaved }: { supplier: any; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const unpaid = (supplier.deliveries ?? []).filter((d: any) => d.due > 0);
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [funding, setFunding] = useState(defaultFunding);
  const [notes, setNotes] = useState('');
  const limit = unpaid.find((d: any) => d.id === target)?.due ?? supplier.owed;
  const value = toNumber(amount);
  return (
    <FormModal
      title={`${t('fin_pay_credit')}: ${supplier.name}`}
      submitLabel={t('fin_pay')}
      disabled={value <= 0 || value > limit}
      onClose={onClose}
      onSubmit={async () => {
        await post(`/finance/suppliers/${supplier.id}/payments`, {
          purchaseOrderId: target || null,
          notes,
          funding: toFunding(funding, value, isOwner),
        });
        onSaved();
      }}
    >
      {unpaid.length > 0 && (
        <Field label={t('fin_pay_which')}>
          <select className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">
              {t('fin_oldest_first')} ({fmt(supplier.owed)})
            </option>
            {unpaid.map((d: any) => (
              <option key={d.id} value={d.id}>
                {fmtDate(d.date)}, {d.items.map((i: any) => i.name).join(', ')} ({fmt(d.due)})
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={`${t('fin_amount')} (${t('fin_etb')})`} hint={`${t('fin_you_owe')}: ${fmt(limit)}`}>
        <div className="flex gap-2">
          <MoneyInput autoFocus max={limit} value={amount} onChange={setAmount} placeholder="0" />
          <Button type="button" variant="secondary" className="h-10" onClick={() => setAmount(String(limit))}>
            {t('fin_pay_full')}
          </Button>
        </div>
      </Field>
      {value > 0 && <FundingSource total={value} value={funding} onChange={setFunding} />}
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormModal>
  );
}
