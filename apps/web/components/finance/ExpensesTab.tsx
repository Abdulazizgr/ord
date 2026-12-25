'use client';

import React, { useState } from 'react';
import { Package, Plus, Receipt, X } from 'lucide-react';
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
  fmtMonth,
  inputClass,
  post,
  thisMonth,
  toFunding,
  toNumber,
  todayKey,
  useIsOwner,
  useLoad,
  useNotify,
} from './shared';

const CATEGORIES = ['TRANSPORT', 'CLEANING', 'MAINTENANCE', 'RENT', 'ELECTRICITY', 'WATER', 'OTHER'];
const MONTHLY = ['RENT', 'ELECTRICITY', 'WATER'];

export function ExpensesTab() {
  const { t } = useTranslation();
  const notify = useNotify();
  const [month, setMonth] = useState(thisMonth());
  const [filter, setFilter] = useState<'ALL' | 'PURCHASE' | 'EXPENSE'>('ALL');
  const [dialog, setDialog] = useState<'choose' | 'raw' | 'other' | { cancel: string } | null>(null);
  const load = useLoad(`/finance/expenses?month=${month}`);
  const rows = (load.data?.rows ?? []).filter((r: any) => filter === 'ALL' || r.type === filter);
  const done = (message: string) => {
    load.reload();
    notify(message);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input type="month" aria-label={t('fin_month')} className={cn(inputClass, '!w-auto')} max={thisMonth()} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <Button onClick={() => setDialog('choose')}>
          <Plus className="h-4 w-4" /> {t('fin_add_expense')}
        </Button>
      </div>

      <Loaded load={load}>
        {load.data && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  ['ALL', 'fin_total', load.data.totals.purchases + load.data.totals.expenses],
                  ['PURCHASE', 'fin_purchases', load.data.totals.purchases],
                  ['EXPENSE', 'fin_expenses', load.data.totals.expenses],
                ] as const
              ).map(([id, label, value]) => (
                <button
                  key={id}
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={cn(
                    'cursor-pointer rounded-3xl border bg-white p-4 text-left shadow-xs transition',
                    filter === id ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-stone-200 hover:border-stone-300',
                  )}
                >
                  <span className="block text-xs font-bold text-stone-500">{t(label)}</span>
                  <Money value={value} className="text-xl font-black" />
                </button>
              ))}
            </div>
            <Panel className="!py-1">
              {rows.length === 0 && <Empty>{t('fin_no_expenses')}</Empty>}
              <ul className="divide-y divide-stone-100">
                {rows.map((r: any) => (
                  <li key={r.id} className={cn('flex items-center gap-3 py-3', r.cancelledAt && 'opacity-60')}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-bold">
                        <span className="truncate">{t(`fin_cat_${r.title}`, r.title)}</span>
                        {r.cancelledAt && <Pill tone="gray">{t('fin_cancelled')}</Pill>}
                      </div>
                      <div className="text-xs font-medium text-stone-500">
                        {[
                          fmtDate(r.date),
                          r.type === 'PURCHASE' ? r.kind || t('fin_kind_PURCHASE') : r.title !== r.category && t(`fin_cat_${r.category}`, r.category),
                          r.periodMonth && `${t('fin_for_month')} ${fmtMonth(r.periodMonth)}`,
                          r.recordedByName,
                          r.notes,
                          r.cancelReason,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <div className="text-right">
                      <Money value={r.amount} className={cn('text-sm font-black', r.cancelledAt && 'line-through')} />
                      {r.sources && !r.cancelledAt && (
                        <div className="text-[11px] font-medium text-stone-500">
                          {[
                            r.sources.dailyCash > 0 && `${t('fin_src_daily')} ${fmt(r.sources.dailyCash)}`,
                            r.sources.owner > 0 && `${t('fin_src_owner')} ${fmt(r.sources.owner)}`,
                          ]
                            .filter(Boolean)
                            .join(' + ')}
                        </div>
                      )}
                    </div>
                    {!r.cancelledAt && !r.supplierId && (
                      <button
                        aria-label={t('fin_cancel_entry')}
                        title={t('fin_cancel_entry')}
                        onClick={() => setDialog({ cancel: r.type === 'EXPENSE' ? `expenses/${r.id}` : `deliveries/${r.id}` })}
                        className="cursor-pointer rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          </>
        )}
      </Loaded>

      {dialog === 'choose' && <ChooseType onClose={() => setDialog(null)} onChoose={setDialog} />}
      {dialog === 'raw' && <DeliveryModal market onClose={() => setDialog(null)} onSaved={() => done(t('fin_receive_saved'))} />}
      {dialog === 'other' && <ExpenseModal onClose={() => setDialog(null)} onSaved={() => done(t('fin_saved'))} />}
      {dialog && typeof dialog === 'object' && (
        <ReasonModal title={t('fin_cancel_entry')} path={`/finance/${dialog.cancel}/cancel`} onClose={() => setDialog(null)} onDone={() => done(t('fin_cancelled'))} />
      )}
    </>
  );
}

function ChooseType({ onClose, onChoose }: { onClose: () => void; onChoose: (v: 'raw' | 'other') => void }) {
  const { t } = useTranslation();
  const options = [
    { id: 'raw' as const, icon: Package, label: t('fin_raw'), hint: t('fin_raw_hint') },
    { id: 'other' as const, icon: Receipt, label: t('fin_other_exp'), hint: t('fin_other_hint') },
  ];
  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={t('fin_what_expense')} onClick={onClose}>
      <div className="w-full rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-black">{t('fin_what_expense')}</h3>
          <button onClick={onClose} aria-label={t('common_close')} className="cursor-pointer rounded-xl p-1.5 text-stone-500 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {options.map(({ id, icon: Icon, label, hint }) => (
            <button key={id} onClick={() => onChoose(id)} className="cursor-pointer rounded-2xl border border-stone-200 bg-stone-50 p-4 text-left transition hover:border-emerald-600 hover:bg-emerald-50">
              <Icon className="mb-3 h-6 w-6 text-emerald-700" />
              <span className="block text-sm font-black">{label}</span>
              <span className="block text-xs font-medium text-stone-500">{hint}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ExpenseModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const [category, setCategory] = useState('TRANSPORT');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<'DAILY' | 'BUSINESS'>('DAILY');
  const [periodMonth, setPeriodMonth] = useState(thisMonth());
  const [date, setDate] = useState(todayKey());
  const [funding, setFunding] = useState(defaultFunding);
  const [notes, setNotes] = useState('');
  const value = toNumber(amount);

  return (
    <FormModal
      title={t('fin_other_exp')}
      disabled={value <= 0 || (category === 'OTHER' && !title.trim())}
      onClose={onClose}
      onSubmit={async () => {
        await post('/finance/expenses', { category, title, kind, periodMonth, date, notes, amount: value, funding: toFunding(funding, value, isOwner) });
        onSaved();
      }}
    >
      <Field label={t('fin_category')}>
        <select
          className={inputClass}
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setKind(MONTHLY.includes(e.target.value) ? 'BUSINESS' : 'DAILY');
          }}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`fin_cat_${c}`)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={category === 'OTHER' ? t('fin_what_for') : `${t('fin_details')} (${t('fin_optional')})`}>
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={`${t('fin_amount')} (${t('fin_etb')})`}>
        <MoneyInput value={amount} onChange={setAmount} placeholder="0" />
      </Field>
      {value > 0 && <FundingSource total={value} value={funding} onChange={setFunding} />}
      {isOwner && (
        <>
          <div>
            <span className="mb-1 block text-xs font-bold text-stone-600">{t('fin_belongs')}</span>
            <Choice
              value={kind}
              onChange={setKind}
              options={[
                { value: 'DAILY', label: t('fin_that_day') },
                { value: 'BUSINESS', label: t('fin_whole_month') },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('fin_date')}>
              <input type="date" required className={inputClass} max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            {kind === 'BUSINESS' && (
              <Field label={t('fin_month')}>
                <input type="month" required className={inputClass} value={periodMonth} onChange={(e) => setPeriodMonth(e.target.value)} />
              </Field>
            )}
          </div>
        </>
      )}
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormModal>
  );
}
