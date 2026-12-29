'use client';

import React, { useState } from 'react';
import { usePaidFrom } from '@/components/finance/PaidFrom';
import { Field, FormModal, Money, MoneyInput, dayKey, focusRing, inputClass, round2, send, toNumber, useIsOwner } from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { SupplierProfile } from './types';

export function SupplierForm({ supplier, onClose, onSaved }: { supplier?: SupplierProfile; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [debt, setDebt] = useState(supplier?.openingBalance ? String(supplier.openingBalance) : '');
  const [isActive, setIsActive] = useState(supplier?.isActive ?? true);
  return (
    <FormModal
      title={t(supplier ? 'sup_edit' : 'sup_add')}
      submitLabel={t('sup_save')}
      disabled={!name.trim()}
      hint={t('fin_need_name')}
      onClose={onClose}
      onSubmit={async () => {
        const body = { name, phone, notes, ...(isOwner ? { openingBalance: toNumber(debt) } : {}), ...(supplier ? { isActive } : {}) };
        const saved = await send(supplier ? `/suppliers/${supplier.id}` : '/suppliers', supplier ? 'PATCH' : 'POST', body);
        onSaved(saved.id);
      }}
    >
      <Field label={t('sup_name')}>
        <input autoFocus required className={inputClass} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t('sup_phone')}>
        <input type="tel" className={inputClass} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      {isOwner && (
        <div>
          <Field label={`${t('sup_old_debt')} (${t('fin_etb')})`}>
            <MoneyInput value={debt} onChange={setDebt} />
          </Field>
          <p className="mt-1.5 text-[13px] text-stone-600">{t('sup_old_debt_hint')}</p>
        </div>
      )}
      <Field label={t('exp_note')}>
        <input className={inputClass} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {supplier && (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-bold">
          <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          {t('sup_still_used')}
        </label>
      )}
    </FormModal>
  );
}

export function PayForm({ supplier, onClose, onSaved }: { supplier: { id: string; name: string; owed: number }; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(dayKey());
  const [note, setNote] = useState('');
  const paying = round2(toNumber(amount));
  const left = round2(supplier.owed - paying);
  const paidFrom = usePaidFrom(paying, date);
  return (
    <FormModal
      title={`${t('sup_pay')} ${supplier.name}`}
      submitLabel={t('sup_save_payment')}
      disabled={!(paying > 0) || left < 0 || !date || !paidFrom.valid}
      hint={!(paying > 0) ? t('fin_need_amount') : left < 0 ? t('sup_pay_over') : !date ? t('fin_need_date') : paidFrom.hint}
      summary={paidFrom.summary}
      onClose={onClose}
      onSubmit={async () => {
        await send(`/suppliers/${supplier.id}/payments`, 'POST', { amount: paying, funding: paidFrom.funding, note, date });
        onSaved();
      }}
    >
      <p className="flex items-baseline justify-between text-sm font-bold">
        {t('sup_you_owe')}
        <Money value={supplier.owed} className="font-heading text-xl text-[#C11221]" />
      </p>
      <div>
        <Field label={`${t('exp_amount')} (${t('fin_etb')})`}>
          <MoneyInput autoFocus required value={amount} onChange={setAmount} className="!h-14 font-heading !text-2xl font-bold" />
        </Field>
        <div className="mt-2 flex min-h-[40px] items-center justify-between gap-3 text-sm font-semibold">
          <button type="button" onClick={() => setAmount(String(supplier.owed))} className={cn('h-10 cursor-pointer rounded-xl bg-stone-100 px-4 font-bold text-stone-800 hover:bg-stone-200', focusRing)}>
            {t('sup_pay_everything')}
          </button>
          <span role="status" className={left < 0 ? 'text-rose-700' : 'text-stone-600'}>
            {left < 0 ? t('sup_pay_over') : paying > 0 && <>{t('sup_left')}: <Money value={left} /></>}
          </span>
        </div>
      </div>
      {paying > 0 && left >= 0 && paidFrom.fields}
      {isOwner && (
        <Field label={t('exp_date')}>
          <input type="date" required className={inputClass} max={dayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      )}
      <Field label={t('exp_note')}>
        <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormModal>
  );
}
