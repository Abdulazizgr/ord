'use client';

import React, { useState } from 'react';
import { chip, usePaidFrom } from '@/components/finance/PaidFrom';
import { Field, FormModal, MoneyInput, dayKey, inputClass, round2, send, toNumber, useIsOwner } from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';
import type { Category, ExpenseRow } from './types';

export function ExpenseForm({ expense, categories, onClose, onSaved }: { expense?: ExpenseRow; categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const today = dayKey();
  const oldDate = expense && dayKey(expense.date);
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [category, setCategory] = useState(expense?.category ?? '');
  const [note, setNote] = useState(expense?.note ?? '');
  const [date, setDate] = useState(oldDate ?? today);
  const total = round2(toNumber(amount));
  // When editing, the old amount goes back to the day's cash first
  const paidFrom = usePaidFrom(total, date, expense, oldDate === date ? expense?.dailyCash : 0);

  // The category of an old expense may have been removed since
  const names = [...categories.map((c) => c.name), ...(expense && !categories.some((c) => c.name === expense.category) ? [expense.category] : [])];
  const code = categories.find((c) => c.name === category)?.code;
  const needsNote = code === 'OTHER';

  return (
    <FormModal
      title={t(expense ? 'exp_edit' : 'exp_add')}
      submitLabel={t('exp_save')}
      disabled={!(total > 0) || !category || !date || (needsNote && !note.trim()) || !paidFrom.valid}
      hint={!(total > 0) ? t('fin_need_amount') : !category ? t('fin_need_category') : needsNote && !note.trim() ? t('fin_need_note') : !date ? t('fin_need_date') : paidFrom.hint}
      summary={paidFrom.summary}
      onClose={onClose}
      onSubmit={async () => {
        await send(expense ? `/expenses/${expense.id}` : '/expenses', expense ? 'PATCH' : 'POST', { amount: total, category, note, date, funding: paidFrom.funding });
        onSaved();
      }}
    >
      <Field label={`${t('exp_amount')} (${t('fin_etb')})`}>
        <MoneyInput autoFocus required value={amount} onChange={setAmount} className="!h-14 font-heading !text-2xl font-bold" />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-bold text-stone-700">{t('exp_category')}</legend>
        <div className="flex flex-wrap gap-2">
          {names.map((name) => (
            <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)} className={chip(category === name)}>
              {t(`exp_cat_${name}`, name)}
            </button>
          ))}
        </div>
      </fieldset>

      <Field label={t(needsNote ? 'exp_note_required' : code === 'KITCHEN_SUPPLIES' ? 'exp_note_supplies' : 'exp_note')}>
        <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={code === 'KITCHEN_SUPPLIES' ? t('exp_note_supplies_ph') : undefined} />
      </Field>

      {paidFrom.fields}

      {isOwner && (
        <Field label={t('exp_date')}>
          <input type="date" required className={inputClass} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      )}
    </FormModal>
  );
}
