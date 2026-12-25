'use client';

import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Layers, Package, Pencil, Plus, Receipt, Tags, Trash2 } from 'lucide-react';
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
  fromSources,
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

const addMonths = (month: string, count: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7);
};
const fmtMonths = (first: string, count: number) => (count > 1 ? `${fmtMonth(first)} – ${fmtMonth(addMonths(first, count - 1))}` : fmtMonth(first));

interface Category {
  id: string;
  name: string;
  code: string | null;
  isMonthly: boolean;
}

export function ExpensesTab() {
  const { t } = useTranslation();
  const notify = useNotify();
  const isOwner = useIsOwner();
  const [month, setMonth] = useState(thisMonth());
  const [type, setType] = useState<'ALL' | 'PURCHASE' | 'EXPENSE'>('ALL');
  const [source, setSource] = useState<'all' | 'dailyCash' | 'owner'>('all');
  const [dialog, setDialog] = useState<'add' | 'categories' | { edit: any } | { remove: any } | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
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
  const ofType = paidFrom.filter((r) => type === 'ALL' || r.type === type);
  const deleted = ofType.filter((r) => r.cancelledAt).length;
  const rows = ofType.filter((r) => showDeleted || !r.cancelledAt);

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
                    onEdit={() => setDialog({ edit: r })}
                    onDelete={() => setDialog({ remove: r })}
                  />
                ))}
              </ul>
            </Panel>
            {deleted > 0 && (
              <Button size="lg" variant="outline" className="w-full bg-white !text-sm" aria-pressed={showDeleted} onClick={() => setShowDeleted(!showDeleted)}>
                {showDeleted ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {t(showDeleted ? 'fin_hide_deleted' : 'fin_show_deleted')} ({deleted})
              </Button>
            )}
          </>
        )}
      </Loaded>

      {dialog === 'add' && <ExpenseModal onClose={close} onSaved={() => done(t('fin_saved'))} />}
      {dialog === 'categories' && (
        <CategoriesModal
          onClose={() => {
            close();
            load.reload(); // A renamed category changes the list
          }}
        />
      )}
      {dialog && typeof dialog === 'object' && 'edit' in dialog && <ExpenseModal expense={dialog.edit} onClose={close} onSaved={() => done(t('fin_saved'))} />}
      {dialog && typeof dialog === 'object' && 'remove' in dialog && (
        <ReasonModal
          title={`${t('common_delete')}: ${t(`fin_cat_${dialog.remove.title}`, dialog.remove.title)}`}
          hint={t(dialog.remove.type === 'PURCHASE' ? 'fin_delete_purchase_hint' : 'fin_delete_expense_hint')}
          submitLabel={t('common_delete')}
          path={`/finance/${dialog.remove.type === 'PURCHASE' ? 'deliveries' : 'expenses'}/${dialog.remove.id}/cancel`}
          onClose={close}
          onDone={() => done(t('fin_deleted'))}
        />
      )}
    </>
  );
}

function ExpenseRow({ r, amount, onEdit, onDelete }: { r: any; amount: number; onEdit: () => void; onDelete: () => void }) {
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
            {r.cancelledAt && <Pill tone="gray">{t('fin_deleted')}</Pill>}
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
        {!r.cancelledAt && (
          <div className="flex gap-2">
            {r.supplierId ? (
              // Changes stock and the supplier's credit, so it is corrected where all three are shown
              <Button variant="outline" className="bg-white" onClick={() => (window.location.hash = `#suppliers/${r.supplierId}`)}>
                {t('fin_open_supplier')} <ArrowRight className="h-4 w-4" />
              </Button>
            ) : r.canChange ? (
              <>
                {!purchase && (
                  <Button variant="outline" className="bg-white" aria-label={`${t('common_edit')}: ${r.title}`} onClick={onEdit}>
                    <Pencil className="h-4 w-4" /> {t('common_edit')}
                  </Button>
                )}
                <Button variant="outline" size="icon" className="border-rose-200 bg-white text-rose-700 hover:bg-rose-50" title={t('common_delete')} aria-label={`${t('common_delete')}: ${r.title}`} onClick={onDelete}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </>
            ) : null}
          </div>
        )}
      </div>
    </li>
  );
}

/** Adds a category, or changes one. Not a <form>, because it is also used inside the expense form. */
function CategoryEditor({ category, onSaved, onCancel }: { category?: Category; onSaved: (saved: Category) => Promise<void> | void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const label = category ? t(`fin_cat_${category.name}`, category.name) : '';
  const [name, setName] = useState(label);
  const [isMonthly, setIsMonthly] = useState(category?.isMonthly ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      // An unchanged name is not sent, so a default category stays translated
      const body = { isMonthly, ...(name.trim() === label ? {} : { name }) };
      const saved = await post(`/finance/expense-categories${category ? `/${category.id}` : ''}`, body, category ? 'PATCH' : 'POST');
      await onSaved(saved);
      if (!category) {
        setName('');
        setIsMonthly(false);
      }
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  };
  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-3">
      <input
        autoFocus
        aria-label={t(category ? 'fin_category_name' : 'fin_new_category')}
        placeholder={t('fin_new_category_ph')}
        maxLength={40}
        className={inputClass}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          save();
        }}
      />
      <label className="flex cursor-pointer items-start gap-2.5">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" checked={isMonthly} onChange={(e) => setIsMonthly(e.target.checked)} />
        <span>
          <span className="block text-sm font-bold">{t('fin_monthly_bill')}</span>
          <span className="block text-xs font-medium text-stone-500">{t('fin_monthly_bill_hint')}</span>
        </span>
      </label>
      {error && (
        <p role="alert" className="text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="outline" className="bg-white" disabled={saving} onClick={onCancel}>
            {t('common_cancel')}
          </Button>
        )}
        <Button type="button" disabled={!name.trim() || saving} onClick={save}>
          {t(category ? 'fin_save' : 'fin_add')}
        </Button>
      </div>
    </div>
  );
}

function CategoriesModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const load = useLoad<Category[]>('/finance/expense-categories');
  const [open, setOpen] = useState<{ id: string; mode: 'edit' | 'delete' } | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = async () => {
    await load.reload();
    setOpen(null);
  };
  const remove = async (id: string) => {
    setError(null);
    try {
      await post(`/finance/expense-categories/${id}`, {}, 'DELETE');
      await saved();
    } catch (e: any) {
      setError(e.message);
    }
  };
  return (
    <FormModal title={t('fin_categories')} submitLabel={t('fin_done')} onClose={onClose} onSubmit={async () => {}}>
      {open === 'new' ? (
        <CategoryEditor onSaved={saved} onCancel={() => setOpen(null)} />
      ) : (
        <Button type="button" size="lg" variant="outline" className="w-full bg-white !text-sm" onClick={() => setOpen('new')}>
          <Plus className="h-4 w-4" /> {t('fin_new_category_btn')}
        </Button>
      )}
      <Loaded load={load}>
        <ul className="space-y-2">
          {load.data?.map((c) => {
            const label = t(`fin_cat_${c.name}`, c.name);
            const mode = open && open !== 'new' && open.id === c.id ? open.mode : null;
            if (mode === 'edit') {
              return (
                <li key={c.id}>
                  <CategoryEditor category={c} onSaved={saved} onCancel={() => setOpen(null)} />
                </li>
              );
            }
            if (mode === 'delete') {
              return (
                <li key={c.id} className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-3">
                  <p className="text-sm font-bold text-rose-900">
                    {t('common_delete')}: {label}?
                  </p>
                  <p className="text-xs font-medium text-rose-900">{t('fin_category_remove_note')}</p>
                  {error && (
                    <p role="alert" className="text-xs font-bold text-rose-700">
                      {error}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" className="bg-white" onClick={() => setOpen(null)}>
                      {t('fin_keep')}
                    </Button>
                    <Button type="button" variant="destructive" onClick={() => remove(c.id)}>
                      {t('common_delete')}
                    </Button>
                  </div>
                </li>
              );
            }
            return (
              <li key={c.id} className="flex items-center gap-2 rounded-xl border border-stone-200 py-1.5 pl-3 pr-1.5">
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm font-bold">
                  <span className="min-w-0 break-words">{label}</span>
                  {c.isMonthly && <Pill tone="gray">{t('fin_monthly_bill')}</Pill>}
                </span>
                <Button type="button" variant="ghost" size="icon" title={t('common_edit')} aria-label={`${t('common_edit')}: ${label}`} onClick={() => setOpen({ id: c.id, mode: 'edit' })}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-rose-700 hover:bg-rose-50"
                  title={t('common_delete')}
                  aria-label={`${t('common_delete')}: ${label}`}
                  onClick={() => {
                    setError(null);
                    setOpen({ id: c.id, mode: 'delete' });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      </Loaded>
    </FormModal>
  );
}

function ExpenseModal({ expense, onClose, onSaved }: { expense?: any; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const categories = useLoad<Category[]>('/finance/expense-categories');
  const oldDate = expense ? new Date(expense.date).toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' }) : '';
  const [adding, setAdding] = useState(false);
  const [chosen, setCategory] = useState<string>(expense?.category ?? '');
  const [title, setTitle] = useState<string>(expense && expense.title !== expense.category ? expense.title : '');
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [periodMonth, setPeriodMonth] = useState<string>(expense?.periodMonth ?? (oldDate.slice(0, 7) || thisMonth()));
  const [coverMonths, setCoverMonths] = useState(String(expense?.coverMonths ?? 1));
  const [date, setDate] = useState(oldDate || todayKey());
  const [funding, setFunding] = useState(expense ? fromSources(expense.sources) : defaultFunding);
  const [notes, setNotes] = useState<string>(expense?.notes ?? '');
  const value = toNumber(amount);
  const list = categories.data ?? [];
  const category = chosen || list[0]?.name || '';
  const current = list.find((c) => c.name === category);
  // The category of an old expense may have been deleted since
  const names = [...(expense && !list.some((c) => c.name === expense.category) ? [expense.category] : []), ...list.map((c) => c.name)];
  const monthly = current ? current.isMonthly : !!expense?.periodMonth;
  const isOther = current?.code === 'OTHER';
  const cover = Number(coverMonths);

  return (
    <FormModal
      title={t(expense ? 'fin_edit_expense' : 'fin_add_expense')}
      disabled={value <= 0 || !category || !categories.data || (isOther && !title.trim())}
      onClose={onClose}
      onSubmit={async () => {
        const body = { category, title, ...(monthly ? { periodMonth, coverMonths: cover } : {}), date, notes, amount: value, funding: toFunding(funding, value, isOwner) };
        await post(expense ? `/finance/expenses/${expense.id}` : '/finance/expenses', body, expense ? 'PATCH' : 'POST');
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
          <div className="mt-2">
            <CategoryEditor
              onCancel={() => setAdding(false)}
              onSaved={async (saved) => {
                await categories.reload();
                setCategory(saved.name);
                setAdding(false);
              }}
            />
          </div>
        )}
      </div>
      <Field label={isOther ? t('fin_what_for') : `${t('fin_details')} (${t('fin_optional')})`}>
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={`${t('fin_amount')} (${t('fin_etb')})`}>
        <MoneyInput value={amount} onChange={setAmount} placeholder="0" />
      </Field>
      <FundingSource total={value} value={funding} onChange={setFunding} alreadyTaken={oldDate === todayKey() ? expense.sources.dailyCash : 0} />
      {monthly && (
        <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t(cover > 1 ? 'fin_first_month' : 'fin_which_month')}>
              <input type="month" required className={inputClass} value={periodMonth} onChange={(e) => setPeriodMonth(e.target.value)} />
            </Field>
            <Field label={t('fin_how_many_months')}>
              <Select value={coverMonths} onChange={(e) => setCoverMonths(e.target.value)}>
                {Array.from({ length: 24 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </Select>
            </Field>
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
