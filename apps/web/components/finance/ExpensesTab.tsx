'use client';

import React, { useState } from 'react';
import { Layers, Package, Plus, Receipt, Tags, Trash2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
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
  Select,
  Tabs,
  defaultFunding,
  fmt,
  fmtDate,
  fmtMonth,
  inputClass,
  post,
  round2,
  thisMonth,
  toFunding,
  toNumber,
  todayKey,
  useIsOwner,
  useLoad,
  useNotify,
} from './shared';

const MONTHLY = ['RENT', 'ELECTRICITY', 'WATER'];

const addMonths = (month: string, count: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7);
};
const fmtMonths = (first: string, count: number) => (count > 1 ? `${fmtMonth(first)} – ${fmtMonth(addMonths(first, count - 1))}` : fmtMonth(first));

interface Categories {
  builtIn: string[];
  own: { id: string; name: string }[];
}

export function ExpensesTab() {
  const { t } = useTranslation();
  const notify = useNotify();
  const isOwner = useIsOwner();
  const [month, setMonth] = useState(thisMonth());
  const [type, setType] = useState<'ALL' | 'PURCHASE' | 'EXPENSE'>('ALL');
  const [source, setSource] = useState<'all' | 'dailyCash' | 'owner'>('all');
  const [dialog, setDialog] = useState<'add' | 'categories' | { cancel: string } | null>(null);
  const load = useLoad(`/finance/expenses?month=${month}`);
  const close = () => setDialog(null);
  const done = (message: string) => {
    load.reload();
    notify(message);
  };

  // With one source selected, every number shows only the part paid from it
  const amountOf = (r: any): number => (source === 'all' ? r.amount : r.sources?.[source] ?? 0);
  const paidFrom = ((load.data?.rows ?? []) as any[]).filter((r) => source === 'all' || amountOf(r) > 0);
  const totalOf = (wanted: string) => round2(paidFrom.filter((r) => !r.cancelledAt && (wanted === 'ALL' || r.type === wanted)).reduce((sum, r) => sum + amountOf(r), 0));
  const rows = paidFrom.filter((r) => type === 'ALL' || r.type === type);

  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input type="month" aria-label={t('fin_month')} className={cn(inputClass, '!h-12 sm:!w-48')} max={thisMonth()} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          {isOwner && (
            <Tabs
              value={source}
              onChange={setSource}
              tabs={[
                { value: 'all', label: t('fin_all') },
                { value: 'dailyCash', label: t('fin_src_daily') },
                { value: 'owner', label: t('fin_src_owner') },
              ]}
            />
          )}
        </div>
        <div className={cn('grid gap-2 sm:flex', isOwner ? 'grid-cols-2' : 'grid-cols-1')}>
          {isOwner && (
            <Button size="lg" variant="outline" className="bg-white !text-sm" onClick={() => setDialog('categories')}>
              <Tags className="h-4 w-4" /> {t('fin_categories')}
            </Button>
          )}
          <Button size="lg" className="!text-sm" onClick={() => setDialog('add')}>
            <Plus className="h-4 w-4" /> {t('fin_add_expense')}
          </Button>
        </div>
      </div>

      <Loaded load={load}>
        {load.data && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {(
                [
                  ['ALL', 'fin_total', Layers],
                  ['PURCHASE', 'fin_purchases', Package],
                  ['EXPENSE', 'fin_expenses', Receipt],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  aria-pressed={type === id}
                  onClick={() => setType(id)}
                  className={cn(
                    'flex min-w-0 cursor-pointer items-center gap-3 rounded-2xl border bg-white p-3.5 text-left shadow-xs transition sm:p-4',
                    id === 'ALL' && 'col-span-2 sm:col-span-1',
                    type === id ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-stone-200 hover:border-stone-300',
                  )}
                >
                  <span className={cn('hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex', type === id ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-600')}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-stone-500">{t(label)}</span>
                    <Money value={totalOf(id)} className="block truncate text-lg font-black sm:text-xl" />
                  </span>
                </button>
              ))}
            </div>
            {type === 'PURCHASE' && <p className="text-xs font-medium text-stone-500">{t('fin_purchases_note')}</p>}
            <Panel className="overflow-hidden !p-0">
              {rows.length === 0 && <Empty>{t('fin_no_expenses')}</Empty>}
              <ul className="divide-y divide-stone-200">
                {rows.map((r) => (
                  <ExpenseRow
                    key={r.id}
                    r={r}
                    amount={amountOf(r)}
                    // Deliveries from a supplier are cancelled on the supplier's page
                    onCancel={r.cancelledAt || r.supplierId ? undefined : () => setDialog({ cancel: r.type === 'EXPENSE' ? `expenses/${r.id}` : `deliveries/${r.id}` })}
                  />
                ))}
              </ul>
            </Panel>
          </>
        )}
      </Loaded>

      {dialog === 'add' && <ExpenseModal onClose={close} onSaved={() => done(t('fin_saved'))} />}
      {dialog === 'categories' && <CategoriesModal onClose={close} />}
      {dialog && typeof dialog === 'object' && <ReasonModal title={t('fin_cancel_entry')} path={`/finance/${dialog.cancel}/cancel`} onClose={close} onDone={() => done(t('fin_cancelled'))} />}
    </>
  );
}

function ExpenseRow({ r, amount, onCancel }: { r: any; amount: number; onCancel?: () => void }) {
  const { t } = useTranslation();
  const purchase = r.type === 'PURCHASE';
  const Icon = purchase ? Package : Receipt;
  const details = [
    fmtDate(r.date),
    purchase ? r.kind || t('fin_kind_PURCHASE') : r.title !== r.category && t(`fin_cat_${r.category}`, r.category),
    r.periodMonth && `${t('fin_for_month')} ${fmtMonths(r.periodMonth, r.coverMonths)}`,
    r.recordedByName && `${t('fin_by')} ${r.recordedByName}`,
    r.notes,
    r.cancelReason,
  ].filter(Boolean);
  return (
    <li className={cn('flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5', r.cancelledAt && 'opacity-70')}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', purchase ? 'bg-stone-100 text-stone-600' : 'bg-emerald-50 text-emerald-700')}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-black">
            {t(`fin_cat_${r.title}`, r.title)}
            {r.cancelledAt && <Pill tone="gray">{t('fin_cancelled')}</Pill>}
          </div>
          <div className="text-xs font-medium text-stone-500">{details.join(' · ')}</div>
          {r.sources && !r.cancelledAt && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {r.sources.dailyCash > 0 && <Pill tone="green">{`${t('fin_src_daily')}: ${fmt(r.sources.dailyCash)}`}</Pill>}
              {r.sources.owner > 0 && <Pill tone="amber">{`${t('fin_src_owner')}: ${fmt(r.sources.owner)}`}</Pill>}
              {r.sources.dailyCash + r.sources.owner === 0 && <Pill tone="red">{t('fin_not_paid')}</Pill>}
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 sm:justify-end">
        <Money value={amount} className={cn('text-base font-black', r.cancelledAt && 'text-stone-500 line-through')} />
        {onCancel && (
          <Button variant="outline" className="border-rose-200 bg-white text-rose-700 hover:bg-rose-50" onClick={onCancel}>
            <XCircle className="h-4 w-4" /> {t('fin_cancel_short')}
          </Button>
        )}
      </div>
    </li>
  );
}

/** A name and an Add button. Enter adds too, without saving the form around it. */
function NewCategory({ onAdded, autoFocus }: { onAdded: (name: string) => Promise<void> | void; autoFocus?: boolean }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const created = await post('/finance/expense-categories', { name });
      await onAdded(created.name);
      setName('');
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  };
  return (
    <div>
      <div className="flex gap-2">
        <input
          autoFocus={autoFocus}
          aria-label={t('fin_new_category')}
          placeholder={t('fin_new_category_ph')}
          maxLength={40}
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            add();
          }}
        />
        <Button type="button" className="h-10" disabled={!name.trim() || saving} onClick={add}>
          {t('fin_add')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

function CategoriesModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const load = useLoad<Categories>('/finance/expense-categories');
  const notify = useNotify();
  const remove = async (id: string) => {
    try {
      await post(`/finance/expense-categories/${id}`, {}, 'DELETE');
      load.reload();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  };
  return (
    <FormModal title={t('fin_categories')} submitLabel={t('fin_done')} onClose={onClose} onSubmit={async () => {}}>
      <NewCategory autoFocus onAdded={load.reload} />
      <Loaded load={load}>
        <div>
          <h4 className="mb-1.5 text-xs font-bold text-stone-600">{t('fin_your_categories')}</h4>
          {load.data?.own.length === 0 && <p className="rounded-xl bg-stone-50 p-3 text-sm font-medium text-stone-500">{t('fin_no_categories')}</p>}
          <ul className="space-y-1.5">
            {load.data?.own.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 py-1.5 pl-3 pr-1.5 text-sm font-bold">
                <span className="min-w-0 break-words">{c.name}</span>
                <Button type="button" variant="ghost" size="icon" aria-label={`${t('common_remove')} ${c.name}`} className="text-stone-500 hover:bg-rose-50 hover:text-rose-700" onClick={() => remove(c.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
          {!!load.data?.own.length && <p className="mt-2 text-xs font-medium text-stone-500">{t('fin_category_remove_note')}</p>}
        </div>
        <div>
          <h4 className="mb-1.5 text-xs font-bold text-stone-600">{t('fin_builtin_categories')}</h4>
          <div className="flex flex-wrap gap-1.5">
            {load.data?.builtIn.map((c) => (
              <Pill key={c} tone="gray">
                {t(`fin_cat_${c}`)}
              </Pill>
            ))}
          </div>
        </div>
      </Loaded>
    </FormModal>
  );
}

function ExpenseModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const categories = useLoad<Categories>('/finance/expense-categories');
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState('TRANSPORT');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [periodMonth, setPeriodMonth] = useState(thisMonth());
  const [coverMonths, setCoverMonths] = useState('1');
  const [date, setDate] = useState(todayKey());
  const [funding, setFunding] = useState(defaultFunding);
  const [notes, setNotes] = useState('');
  const value = toNumber(amount);
  const monthly = MONTHLY.includes(category);
  const cover = category === 'RENT' ? Number(coverMonths) : 1;
  const names = categories.data ? [...categories.data.builtIn.filter((c) => c !== 'OTHER'), ...categories.data.own.map((c) => c.name), 'OTHER'] : [category];

  return (
    <FormModal
      title={t('fin_add_expense')}
      disabled={value <= 0 || categories.loading || (category === 'OTHER' && !title.trim())}
      onClose={onClose}
      onSubmit={async () => {
        await post('/finance/expenses', { category, title, ...(monthly ? { periodMonth, coverMonths: cover } : {}), date, notes, amount: value, funding: toFunding(funding, value, isOwner) });
        onSaved();
      }}
    >
      <div>
        <Field label={t('fin_category')}>
          <span className="flex gap-2">
            <Select className="flex-1" value={category} onChange={(e) => setCategory(e.target.value)}>
              {names.map((c) => (
                <option key={c} value={c}>
                  {t(`fin_cat_${c}`, c)}
                </option>
              ))}
            </Select>
            {isOwner && !adding && (
              <Button type="button" variant="outline" className="h-10 bg-white" onClick={() => setAdding(true)}>
                <Plus className="h-4 w-4" /> {t('fin_new')}
              </Button>
            )}
          </span>
        </Field>
        {categories.error && <p className="mt-1.5 text-xs font-semibold text-rose-700">{categories.error}</p>}
        {adding && (
          <div className="mt-2 rounded-2xl border border-stone-200 bg-stone-50 p-3">
            <NewCategory
              autoFocus
              onAdded={async (name) => {
                await categories.reload();
                setCategory(name);
                setAdding(false);
              }}
            />
          </div>
        )}
      </div>
      <Field label={category === 'OTHER' ? t('fin_what_for') : `${t('fin_details')} (${t('fin_optional')})`}>
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={`${t('fin_amount')} (${t('fin_etb')})`}>
        <MoneyInput value={amount} onChange={setAmount} placeholder="0" />
      </Field>
      <FundingSource total={value} value={funding} onChange={setFunding} />
      {monthly && (
        <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3">
          <div className={cn('grid gap-3', category === 'RENT' && 'sm:grid-cols-2')}>
            <Field label={t(cover > 1 ? 'fin_first_month' : 'fin_which_month')}>
              <input type="month" required className={inputClass} value={periodMonth} onChange={(e) => setPeriodMonth(e.target.value)} />
            </Field>
            {category === 'RENT' && (
              <Field label={t('fin_how_many_months')}>
                <Select value={coverMonths} onChange={(e) => setCoverMonths(e.target.value)}>
                  {Array.from({ length: 24 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {cover > 1 && periodMonth && (
            <p className="mt-2 text-xs font-semibold text-stone-700">
              {fmtMonths(periodMonth, cover)}
              {value > 0 && (
                <>
                  {': '}
                  <Money value={round2(value / cover)} /> {t('fin_each_month')}
                </>
              )}
            </p>
          )}
        </div>
      )}
      {isOwner && (
        <Field label={t('fin_paid_on')}>
          <input type="date" required className={inputClass} max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      )}
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormModal>
  );
}
