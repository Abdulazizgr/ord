'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Ban, Banknote, Pencil, Plus, Tags, Truck, Wallet } from 'lucide-react';
import { usePeriod } from '@/components/finance/period';
import {
  CancelModal,
  ListSkeleton,
  LoadError,
  Money,
  Select,
  byDay,
  dayKey,
  fmt,
  focusRing,
  round2,
  useDayLabel,
  useIsOwner,
  useLoad,
  useToast,
  StaleNote,
  useDialogBack,
} from '@/components/finance/shared';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { CashSlip } from './CashSlip';
import { CategoriesModal } from './CategoriesModal';
import { ExpenseForm } from './ExpenseForm';
import type { CashDay, Category, ExpenseRow } from './types';

type Dialog = { kind: 'add' } | { kind: 'categories' } | { kind: 'edit' | 'cancel'; row: ExpenseRow };
const NO_FILTERS = { category: '', source: '', person: '' };

// Mobile: text and amount side by side. Desktop: a ledger, with one column for each source.
const ledger = 'grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_104px_104px_112px_80px]';
const ledgerManager = 'grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_112px_80px]';

export function ExpensesView() {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const dayLabel = useDayLabel();
  const period = usePeriod();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [showCancelled, setShowCancelled] = useState(false);
  const [slipDay, setSlipDay] = useState(dayKey());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setMessage] = useToast();
  useDialogBack(dialog !== null, () => setDialog(null));

  const { from, to } = period;
  const list = useLoad<ExpenseRow[]>(`/expenses?from=${from}&to=${to}`);
  const cash = useLoad<CashDay>(`/expenses/cash?date=${slipDay}`);
  const categories = useLoad<Category[]>('/expenses/categories');

  const done = (text: string) => {
    list.reload();
    cash.reload();
    setMessage(text);
  };

  const all = list.data ?? [];
  const label = (name: string) => t(`exp_cat_${name}`, name);
  const unique = (names: string[]) => Array.from(new Set(names)).sort((a, b) => label(a).localeCompare(label(b)));
  const matching = all.filter(
    (r) =>
      (!filters.category || r.category === filters.category) &&
      (!filters.person || r.recordedByName === filters.person) &&
      (!filters.source || (filters.source === 'daily' ? r.dailyCash : r.company) > 0),
  );
  const active = matching.filter((r) => !r.cancelledAt);
  // Nothing was paid for a cancelled expense, so a source filter hides it
  const cancelledCount = matching.length - active.length;
  const rows = showCancelled ? matching : active;
  const sum = (list: ExpenseRow[]) => {
    const daily = round2(list.reduce((s, r) => s + (filters.source === 'company' ? 0 : r.dailyCash), 0));
    const company = round2(list.reduce((s, r) => s + (filters.source === 'daily' ? 0 : r.company), 0));
    return { daily, company, total: round2(daily + company) };
  };
  const total = sum(active);
  const days = byDay(rows);
  const filtered = Object.values(filters).some(Boolean);
  const grid = isOwner ? ledger : ledgerManager;

  return (
    <div className="flex-1 bg-[#F8F9FA] p-3 text-stone-900 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl pb-16">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">{t('nav_expenses')}</h1>
          <div className="flex w-full gap-2 sm:w-auto">
            {isOwner && (
              <Button size="lg" variant="outline" className="flex-1 bg-white !text-sm sm:flex-none" disabled={!categories.data} onClick={() => setDialog({ kind: 'categories' })}>
                <Tags aria-hidden className="h-4 w-4" /> {t('exp_categories')}
              </Button>
            )}
            <Button size="lg" className="flex-1 !text-sm sm:flex-none" disabled={!categories.data} onClick={() => setDialog({ kind: 'add' })}>
              <Plus aria-hidden className="h-4 w-4" /> {t('exp_add')}
            </Button>
          </div>
        </header>
        <StaleNote load={list} />

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <aside className="lg:sticky lg:top-24 lg:order-2">
            <CashSlip day={slipDay} onDay={setSlipDay} load={cash} />
          </aside>

          <section aria-label={t('nav_expenses')} className="min-w-0 overflow-hidden rounded-3xl border border-stone-200/90 bg-white">
            <div className="space-y-4 p-4 sm:p-5">
              <div className={cn('grid grid-cols-2 gap-2', isOwner ? 'sm:grid-cols-4' : 'sm:grid-cols-3')}>
                {period.select}
                <Select aria-label={t('exp_f_category')} value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
                  <option value="">{t('exp_all_categories')}</option>
                  {unique([...all.map((r) => r.category), ...(filters.category ? [filters.category] : [])]).map((c) => (
                    <option key={c} value={c}>
                      {label(c)}
                    </option>
                  ))}
                </Select>
                {isOwner && (
                  <Select aria-label={t('exp_f_source')} value={filters.source} onChange={(e) => setFilters({ ...filters, source: e.target.value })}>
                    <option value="">{t('exp_any_source')}</option>
                    <option value="daily">{t('fin_daily')}</option>
                    <option value="company">{t('fin_company')}</option>
                  </Select>
                )}
                <Select className={isOwner ? undefined : 'col-span-2 sm:col-span-1'} aria-label={t('exp_f_person')} value={filters.person} onChange={(e) => setFilters({ ...filters, person: e.target.value })}>
                  <option value="">{t('exp_anyone')}</option>
                  {Array.from(new Set([...all.map((r) => r.recordedByName), ...(filters.person ? [filters.person] : [])])).sort().map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </Select>
              </div>
              {period.dates}
              {list.data && (
                <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
                  <p>
                    <span className="block text-sm font-semibold text-stone-600">{t(isOwner ? 'exp_paid_total' : 'exp_paid_total_mgr')}</span>
                    <Money value={total.total} className="font-heading text-2xl font-bold" />
                  </p>
                  {isOwner && !filters.source && (
                    <dl className="flex gap-6 text-sm">
                      <div>
                        <dt className="text-stone-600">{t('fin_daily')}</dt>
                        <dd className="font-bold tabular-nums">{fmt(total.daily)}</dd>
                      </div>
                      <div>
                        <dt className="text-stone-600">{t('fin_company')}</dt>
                        <dd className="font-bold tabular-nums">{fmt(total.company)}</dd>
                      </div>
                    </dl>
                  )}
                </div>
              )}
            </div>

            {list.error ? (
              <LoadError message={list.error} onRetry={list.reload} />
            ) : !list.data ? (
              <ListSkeleton />
            ) : (
              <div aria-busy={list.loading} className={cn('transition-opacity motion-reduce:transition-none', list.loading && 'opacity-50')}>
                {rows.length === 0 && (
                  <div className="flex flex-col items-center gap-3 border-t border-stone-200 px-4 py-12 text-center text-sm font-semibold text-stone-600">
                    <Wallet aria-hidden className="h-6 w-6 text-stone-400" />
                    {t(filtered ? 'exp_empty_filter' : 'exp_empty')}
                    {filtered && (
                      <Button variant="secondary" onClick={() => setFilters(NO_FILTERS)}>
                        {t('exp_clear')}
                      </Button>
                    )}
                  </div>
                )}
                {isOwner && rows.length > 0 && (
                  <div aria-hidden className={cn(grid, 'hidden pb-2 text-right text-[13px] font-semibold text-stone-600 lg:grid')}>
                    <span />
                    <span>{t('fin_daily')}</span>
                    <span>{t('fin_company')}</span>
                    <span>{t('exp_amount')}</span>
                  </div>
                )}
                {days.map(([day, dayRows]) => {
                  const s = sum(dayRows.filter((r) => !r.cancelledAt));
                  return (
                    <section key={day}>
                      <h2 className={cn(grid, 'items-baseline bg-stone-100 py-2 text-sm font-bold text-stone-800')}>
                        <span>{dayLabel(day)}</span>
                        {isOwner && <span className="hidden text-right tabular-nums lg:block">{s.daily ? fmt(s.daily) : ''}</span>}
                        {isOwner && <span className="hidden text-right tabular-nums lg:block">{s.company ? fmt(s.company) : ''}</span>}
                        <span className="text-right tabular-nums">{fmt(s.total)}</span>
                        {isOwner && s.daily > 0 && s.company > 0 && (
                          <span className="col-span-2 text-[13px] font-medium tabular-nums text-stone-600 lg:hidden">
                            {t('fin_daily')} {fmt(s.daily)}, {t('fin_company')} {fmt(s.company)}
                          </span>
                        )}
                      </h2>
                      <ul className="divide-y divide-stone-200">
                        {dayRows.map((r) => (
                          <Row key={r.id} r={r} grid={grid} source={filters.source} onEdit={() => setDialog({ kind: 'edit', row: r })} onCancel={() => setDialog({ kind: 'cancel', row: r })} />
                        ))}
                      </ul>
                    </section>
                  );
                })}
                {cancelledCount > 0 && (
                  <button
                    type="button"
                    aria-pressed={showCancelled}
                    onClick={() => setShowCancelled(!showCancelled)}
                    className={cn('w-full cursor-pointer border-t border-stone-200 py-3.5 text-sm font-bold text-stone-600 hover:bg-stone-50 focus-visible:ring-inset', focusRing)}
                  >
                    {t(showCancelled ? 'exp_hide_cancelled' : 'exp_show_cancelled')} ({cancelledCount})
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {toast}

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <ExpenseForm expense={dialog.kind === 'edit' ? dialog.row : undefined} categories={categories.data ?? []} onClose={() => setDialog(null)} onSaved={() => done(t('exp_saved'))} />
      )}
      {dialog?.kind === 'categories' && (
        <CategoriesModal
          categories={categories.data ?? []}
          reload={async () => {
            await categories.reload();
            list.reload(); // A renamed category changes the list
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelModal
          title={t('exp_cancel')}
          name={t(`exp_cat_${dialog.row.title}`, dialog.row.title)}
          amount={dialog.row.amount}
          hint={t('exp_cancel_hint')}
          path={`/expenses/${dialog.row.id}/cancel`}
          onClose={() => setDialog(null)}
          onDone={() => done(t('exp_cancel_done'))}
        />
      )}
    </div>
  );
}

function Row({ r, grid, source, onEdit, onCancel }: { r: ExpenseRow; grid: string; source: string; onEdit: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const category = t(`exp_cat_${r.category}`, r.category);
  const title = r.title && r.title !== r.category ? r.title : category;
  const automatic = r.type !== 'EXPENSE';
  const daily = source === 'company' ? 0 : r.dailyCash;
  const company = source === 'daily' ? 0 : r.company;
  const amount = r.cancelledAt ? r.amount : round2(daily + company);
  const from = [daily > 0 && 'fin_daily', company > 0 && 'fin_company'].filter(Boolean) as string[];
  // Automatic entries are corrected where they were created
  const origin =
    r.type === 'STOCK' || r.type === 'SUPPLIER'
      ? { icon: Truck, label: t(r.supplierId ? 'exp_open_supplier' : 'exp_open_purchase'), href: r.supplierId ? `/suppliers/${r.supplierId}` : '/suppliers?tab=purchases' }
      : r.payrollMonth && { icon: Banknote, label: t('exp_open_payroll'), href: `/payroll?month=${r.payrollMonth}` };
  // Phones have no tooltips, so the actions are written out there
  const action = cn('flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-[13px] font-bold text-stone-600 transition lg:h-10 lg:w-10 lg:px-0', focusRing);
  const recorder = `${t('exp_by')} ${r.recordedByName}`;
  return (
    <li className={cn(grid, 'items-start py-3 text-sm', r.cancelledAt && 'text-stone-500')}>
      <div className="min-w-0 space-y-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
          <span className="min-w-0 break-words">{title}</span>
          {(automatic || r.cancelledAt) && (
            <span title={automatic ? t('exp_auto_hint') : undefined} className="rounded-md bg-stone-100 px-1.5 py-0.5 text-xs font-semibold text-stone-600">
              {t(r.cancelledAt ? 'exp_cancelled' : 'exp_auto')}
            </span>
          )}
        </p>
        {title !== category && <p className="text-[13px] text-stone-600">{category}</p>}
        {r.note && <p className="break-words text-[13px] text-stone-700">{r.note}</p>}
        {r.cancelReason && <p className="break-words text-[13px]">{r.cancelReason}</p>}
        <p className={cn('text-[13px] text-stone-600', (origin || r.canChange) && 'hidden lg:block')}>{recorder}</p>
      </div>
      {isOwner && <span className="hidden text-right tabular-nums text-stone-700 lg:block">{daily > 0 && fmt(daily)}</span>}
      {isOwner && <span className="hidden text-right tabular-nums text-stone-700 lg:block">{company > 0 && fmt(company)}</span>}
      <div className="text-right">
        <span className={cn('font-bold tabular-nums', r.cancelledAt && 'line-through')}>{fmt(amount)}</span>
        {isOwner && !r.cancelledAt && (
          <span className="block text-[13px] text-stone-600 lg:hidden">
            {from.map((key) => (
              <span key={key} className="block tabular-nums">
                {t(key)} {from.length > 1 && fmt(key === 'fin_daily' ? daily : company)}
              </span>
            ))}
          </span>
        )}
      </div>
      {origin && (
        <div className="col-span-2 -mb-2 -mr-2 flex items-center justify-end lg:col-span-1 lg:-mt-2.5 lg:mb-0">
          <span className="mr-auto min-w-0 break-words text-[13px] text-stone-600 lg:hidden">{recorder}</span>
          <Link href={origin.href} className={cn(action, 'hover:bg-stone-100 hover:text-stone-900')} title={origin.label} aria-label={`${origin.label}: ${title}`}>
            <origin.icon aria-hidden className="h-4 w-4 shrink-0" />
            <span className="whitespace-nowrap lg:hidden">{origin.label}</span>
          </Link>
        </div>
      )}
      {r.canChange && (
        <div className="col-span-2 -mb-2 -mr-2 flex items-center justify-end lg:col-span-1 lg:-mt-2.5 lg:mb-0">
          <span className="mr-auto min-w-0 break-words text-[13px] text-stone-600 lg:hidden">{recorder}</span>
          <button type="button" className={cn(action, 'hover:bg-stone-100 hover:text-stone-900')} title={t('exp_edit')} aria-label={`${t('exp_edit')}: ${title}, ${fmt(r.amount)}`} onClick={onEdit}>
            <Pencil aria-hidden className="h-4 w-4" />
            <span className="lg:hidden">{t('common_edit')}</span>
          </button>
          <button type="button" className={cn(action, 'hover:bg-rose-50 hover:text-rose-700')} title={t('exp_cancel')} aria-label={`${t('exp_cancel')}: ${title}, ${fmt(r.amount)}`} onClick={onCancel}>
            <Ban aria-hidden className="h-4 w-4" />
            <span className="lg:hidden">{t('fin_cancel_record')}</span>
          </button>
        </div>
      )}
    </li>
  );
}
