'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  Field,
  FormModal,
  FundingSource,
  Loaded,
  Money,
  MoneyInput,
  defaultFunding,
  fmt,
  fmtDate,
  inputClass,
  post,
  round2,
  toFunding,
  toNumber,
  todayKey,
  useIsOwner,
  useLoad,
} from './shared';

export function SupplierModal({ supplier, onClose, onSaved }: { supplier?: any; onClose: () => void; onSaved: () => void }) {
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

interface Debt {
  id: string; // Empty = no specific delivery: the oldest debt is paid first
  title: string;
  detail: string;
  late?: boolean;
  amount: number;
}

export function PayModal({ supplierId, name, deliveryId, onClose, onSaved }: { supplierId: string; name: string; deliveryId?: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const load = useLoad(`/finance/suppliers/${supplierId}`);
  const supplier = load.data;
  const [target, setTarget] = useState(deliveryId ?? '');
  const [amount, setAmount] = useState('');
  const [funding, setFunding] = useState(defaultFunding);
  const [notes, setNotes] = useState('');

  const unpaid = (supplier?.deliveries ?? []).filter((d: any) => d.due > 0).reverse(); // Oldest first
  // With a single debt there is nothing to choose
  const debtCount = unpaid.length + (supplier?.openingDue > 0 ? 1 : 0);
  const debts: Debt[] =
    debtCount < 2
      ? []
      : [
          { id: '', title: t('fin_pay_any'), detail: t('fin_pay_any_hint'), amount: supplier.owed },
          ...unpaid.map((d: any) => ({
            id: d.id,
            title: d.items.map((i: any) => i.name).join(', '),
            detail: [fmtDate(d.date), d.dueDate && `${t('fin_due_date')} ${fmtDate(d.dueDate)}`].filter(Boolean).join(' · '),
            late: !!d.dueDate && d.dueDate < todayKey(),
            amount: d.due,
          })),
        ];
  const limit = debts.find((d) => d.id === target)?.amount ?? supplier?.owed ?? 0;
  const value = toNumber(amount);
  const left = round2(limit - value);

  return (
    <FormModal
      title={t('fin_pay_credit')}
      submitLabel={value > 0 ? `${t('fin_pay')} ${fmt(value)} ${t('fin_etb')}` : t('fin_pay')}
      disabled={!supplier || value <= 0 || left < 0}
      onClose={onClose}
      onSubmit={async () => {
        await post(`/finance/suppliers/${supplierId}/payments`, {
          purchaseOrderId: debts.length ? target || null : null,
          notes,
          funding: toFunding(funding, value, isOwner),
        });
        onSaved();
      }}
    >
      <Loaded load={load}>
        {supplier && (
          <>
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-stone-900">{name}</div>
                <div className="text-xs font-semibold text-rose-800">{t('fin_you_owe')}</div>
              </div>
              <Money value={supplier.owed} className="text-xl font-black text-rose-700" />
            </div>

            {debts.length > 0 && (
              <fieldset className="min-w-0">
                <legend className="mb-1.5 text-xs font-bold text-stone-600">{t('fin_pay_which')}</legend>
                <div className="max-h-60 space-y-2 overflow-y-auto">
                  {debts.map((d) => (
                    <label
                      key={d.id}
                      className={cn(
                        'flex cursor-pointer items-center gap-3 rounded-2xl border p-3 transition',
                        target === d.id ? 'border-emerald-600 bg-emerald-50' : 'border-stone-200 bg-white hover:bg-stone-50',
                      )}
                    >
                      <input type="radio" name="debt" className="h-4 w-4 shrink-0 accent-emerald-600" checked={target === d.id} onChange={() => setTarget(d.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{d.title}</span>
                        <span className={cn('block text-xs font-medium', d.late ? 'text-rose-700' : 'text-stone-500')}>{d.detail}</span>
                      </span>
                      <Money value={d.amount} className="text-sm font-black" />
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <div>
              <Field label={`${t('fin_pay_amount')} (${t('fin_etb')})`}>
                <MoneyInput autoFocus max={limit} value={amount} onChange={setAmount} placeholder="0" className="!h-12 !text-lg !font-black" />
              </Field>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" onClick={() => setAmount(String(limit))}>
                  {t('fin_pay_full')}
                </Button>
                <Button type="button" variant="secondary" onClick={() => setAmount(String(round2(limit / 2)))}>
                  {t('fin_pay_half')}
                </Button>
                {value > 0 && (
                  <span className={cn('ml-auto text-xs font-bold', left < 0 ? 'text-rose-700' : 'text-stone-600')}>
                    {left < 0 ? `${t('fin_pay_too_much')} ${fmt(limit)}` : `${t('fin_left_after')}: ${fmt(left)} ${t('fin_etb')}`}
                  </span>
                )}
              </div>
            </div>
            {value > 0 && left >= 0 && <FundingSource total={value} value={funding} onChange={setFunding} />}
            <Field label={t('fin_notes')}>
              <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </>
        )}
      </Loaded>
    </FormModal>
  );
}
