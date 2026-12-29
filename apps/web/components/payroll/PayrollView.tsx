'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import { usePaidFrom } from '@/components/finance/PaidFrom';
import { Slip, SlipLine, SlipTotal } from '@/components/finance/Slip';
import {
  CancelButton,
  CancelModal,
  Field,
  FormModal,
  ListSkeleton,
  LoadError,
  Money,
  MoneyInput,
  dayKey,
  fmt,
  focusRing,
  inputClass,
  round2,
  send,
  toNumber,
  useDayLabel,
  useLoad,
  useToast,
  StaleNote,
  useDialogBack,
} from '@/components/finance/shared';
import { SalaryForm } from '@/components/staff/StaffForms';
import { shiftMonth, thisMonth, useMonthLabel } from '@/components/finance/months';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { getRolePermissions } from '@/lib/permissions';
import { cn } from '@/lib/utils';

interface Person {
  /** Empty until a salary is set for somebody with a login */
  employeeId: string | null;
  userId: string | null;
  itemId: string | null;
  name: string;
  jobTitle: string | null;
  role: string | null;
  hasLeft: boolean;
  startedOn: string;
  salary: number | null;
  bonus: number;
  deduction: number;
  net: number;
  note: string | null;
  paidAt: string | null;
  sources: { dailyCash: number; company: number };
}

type Dialog = { kind: 'pay'; people: Person[] } | { kind: 'adjust' | 'cancel' | 'salary'; person: Person };

const sum = (people: Person[], pick: (p: Person) => number) => round2(people.reduce((s, p) => s + pick(p), 0));

export function PayrollView() {
  const { t } = useTranslation();
  const monthLabel = useMonthLabel();
  const dayLabel = useDayLabel();
  const asked = useSearchParams().get('month') ?? '';
  const [month, setMonth] = useState(/^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth() ? asked : thisMonth());
  const load = useLoad<{ month: string; people: Person[] }>(`/payroll?month=${month}`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [toast, setMessage] = useToast();
  const close = () => setDialog(null);
  useDialogBack(dialog !== null, close);
  const done = (message: string) => {
    load.reload();
    setMessage(message);
  };

  // While another month loads, the old list is not shown under the new name
  const people = load.data?.month === month ? load.data.people : null;
  const withSalary = people?.filter((p) => p.salary) ?? [];
  const paid = withSalary.filter((p) => p.paidAt);
  const unpaid = withSalary.filter((p) => !p.paidAt);
  const notSet = people?.filter((p) => !p.salary) ?? [];
  const value = (pick: (p: Person) => number) => (people ? sum(withSalary, pick) : undefined);
  const left = people ? sum(unpaid, (p) => p.net) : undefined;
  const step = cn('flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-stone-600 transition hover:bg-stone-100 disabled:cursor-default disabled:text-stone-300 disabled:hover:bg-transparent', focusRing);

  return (
    <div className="flex-1 bg-[#F8F9FA] p-3 text-stone-900 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl pb-16">
        <h1 className="mb-5 font-heading text-2xl font-bold sm:text-3xl">{t('nav_payroll')}</h1>
        <StaleNote load={load} />
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <aside className="lg:sticky lg:top-24 lg:order-2">
            <Slip label={monthLabel(month)}>
              <div className="flex items-center justify-between gap-2">
                <h2 aria-live="polite" className="font-heading text-lg font-bold">
                  {monthLabel(month)}
                </h2>
                <div className="-mr-2 flex">
                  <button type="button" className={step} aria-label={t('pay_previous')} onClick={() => setMonth(shiftMonth(month, -1))}>
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" className={step} aria-label={t('pay_next')} disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <dl className={cn('mt-3 space-y-2 text-sm', load.error && 'hidden')}>
                <SlipLine label={t('pay_salaries')} value={value((p) => p.salary!)} />
                {!!value((p) => p.bonus) && <SlipLine label={t('pay_bonuses')} value={value((p) => p.bonus)} />}
                {!!value((p) => p.deduction) && <SlipLine label={t('pay_deductions')} value={value((p) => p.deduction)} minus />}
                <SlipLine label={t('sup_paid')} value={people ? sum(paid, (p) => p.net) : undefined} minus />
                <SlipTotal label={t('pay_left')} value={left} bad={!!left} />
              </dl>
              {unpaid.length > 1 && (
                <Button size="lg" className="mt-4 w-full !text-sm" disabled={unpaid.some((p) => p.net < 0)} onClick={() => setDialog({ kind: 'pay', people: unpaid })}>
                  {t('pay_everyone')} ({unpaid.length})
                </Button>
              )}
              {unpaid.some((p) => p.net < 0) && (
                <p className="mt-2 text-[13px] font-semibold text-rose-700">
                  {unpaid.find((p) => p.net < 0)!.name}: {t('pay_deduction_over')}
                </p>
              )}
              {notSet.length > 0 && (
                <p className="mt-3 text-[13px] font-medium text-stone-600">
                  {t('pay_no_salary')}: {notSet.length}
                </p>
              )}
              {paid.length > 0 && unpaid.length + notSet.length === 0 && <p className="mt-2 text-[13px] font-semibold text-emerald-800">{t('pay_all_paid')}</p>}
            </Slip>
          </aside>

          <section aria-label={monthLabel(month)} aria-busy={load.loading} className="min-w-0 overflow-hidden rounded-3xl border border-stone-200/90 bg-white">
            {load.error ? (
              <LoadError message={load.error} onRetry={load.reload} />
            ) : !people ? (
              <ListSkeleton />
            ) : people.length === 0 ? (
              <div className="space-y-3 px-4 py-12 text-center text-sm font-semibold text-stone-600">
                <p>{t('pay_empty')}</p>
                <Link href="/staff" className={cn('inline-block rounded underline underline-offset-4', focusRing)}>
                  {t('pay_open_staff')}
                </Link>
              </div>
            ) : (
              <>
                <Group title={t('pay_not_paid')} people={unpaid}>
                  {(p) => (
                    <>
                      <Who person={p}>
                        {p.bonus + p.deduction > 0 && (
                          <span className="block tabular-nums">
                            {t('stf_salary_short')} {fmt(p.salary!)}
                            {p.bonus > 0 && ` + ${t('pay_bonus')} ${fmt(p.bonus)}`}
                            {p.deduction > 0 && ` − ${t('pay_deduction')} ${fmt(p.deduction)}`}
                          </span>
                        )}
                        <button type="button" aria-label={`${t('pay_adjust')}: ${p.name}`} onClick={() => setDialog({ kind: 'adjust', person: p })} className={cn('-mb-2 block min-h-[44px] cursor-pointer rounded-lg text-left font-bold text-emerald-800 underline underline-offset-4 sm:hidden', focusRing)}>
                          {t('pay_adjust')}
                        </button>
                      </Who>
                      <span className={cn('font-bold tabular-nums', p.net < 0 && 'text-[#C11221]')}>{fmt(p.net)}</span>
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          title={t('pay_adjust')}
                          aria-label={`${t('pay_adjust')}: ${p.name}`}
                          onClick={() => setDialog({ kind: 'adjust', person: p })}
                          className={cn('hidden h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 sm:flex', focusRing)}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <Button className="h-11 sm:h-10" disabled={p.net < 0} aria-label={`${t('sup_pay')} ${p.name}`} onClick={() => setDialog({ kind: 'pay', people: [p] })}>
                          {t('sup_pay')}
                        </Button>
                      </span>
                    </>
                  )}
                </Group>
                <Group title={t('stf_not_set')} people={notSet}>
                  {(p) => (
                    <>
                      <Who person={p} />
                      <Button variant="secondary" className="col-span-2 h-11 sm:h-10" aria-label={`${t('stf_set_salary')}: ${p.name}`} onClick={() => setDialog({ kind: 'salary', person: p })}>
                        {t('stf_set_salary')}
                      </Button>
                    </>
                  )}
                </Group>
                <Group title={t('sup_paid')} people={paid}>
                  {(p) => (
                    <>
                      <Who person={p}>
                        <span className="block">
                          {t('pay_paid_on')}: {dayLabel(dayKey(p.paidAt!))}
                          {p.sources.dailyCash > 0 && `, ${t('fin_daily')} ${fmt(p.sources.dailyCash)}`}
                          {p.sources.company > 0 && `, ${t('fin_company')} ${fmt(p.sources.company)}`}
                        </span>
                      </Who>
                      <span className="font-bold tabular-nums">{fmt(p.net)}</span>
                      <CancelButton label={`${t('sup_cancel_payment')}: ${p.name}`} onClick={() => setDialog({ kind: 'cancel', person: p })} />
                    </>
                  )}
                </Group>
              </>
            )}
          </section>
        </div>
      </div>

      {toast}
      {dialog?.kind === 'pay' && <PayForm month={month} people={dialog.people} onClose={close} onSaved={() => done(t(dialog.people.length > 1 ? 'pay_saved_many' : 'sup_payment_saved'))} />}
      {dialog?.kind === 'adjust' && <AdjustForm month={month} person={dialog.person} onClose={close} onSaved={() => done(t('pay_adjusted'))} />}
      {dialog?.kind === 'salary' && <SalaryForm person={dialog.person} onClose={close} onSaved={() => done(t('stf_salary_saved'))} />}
      {dialog?.kind === 'cancel' && (
        <CancelModal
          title={t('sup_cancel_payment')}
          name={dialog.person.name}
          amount={dialog.person.net}
          hint={t('pay_cancel_hint')}
          path={`/payroll/payments/${dialog.person.itemId}/cancel`}
          onClose={close}
          onDone={() => done(t('sup_payment_cancelled'))}
        />
      )}
    </div>
  );
}

function Group({ title, people, children }: { title: string; people: Person[]; children: (p: Person) => React.ReactNode }) {
  if (people.length === 0) return null;
  return (
    <section>
      <h3 className="bg-stone-100 px-4 py-2 text-sm font-bold text-stone-800 sm:px-5">
        {title} ({people.length})
      </h3>
      <ul className="divide-y divide-stone-200">
        {people.map((p) => (
          <li key={p.employeeId ?? p.userId} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3 text-sm sm:px-5">
            {children(p)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Who({ person, children }: { person: Person; children?: React.ReactNode }) {
  const { t } = useTranslation();
  const job = person.jobTitle || (person.role && (getRolePermissions()[person.role]?.label ?? person.role));
  return (
    <div className="min-w-0">
      <p className="break-words font-bold">{person.name}</p>
      <div className="text-[13px] text-stone-600">
        {job}
        {person.hasLeft && <span className="block font-semibold">{t('pay_has_left')}</span>}
        {children}
        {person.note && <span className="block break-words">{person.note}</span>}
      </div>
    </div>
  );
}

function PayForm({ month, people, onClose, onSaved }: { month: string; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const monthLabel = useMonthLabel();
  const [date, setDate] = useState(dayKey());
  const total = sum(people, (p) => p.net);
  const paidFrom = usePaidFrom(total, date, { dailyCash: 0, company: total });
  const many = people.length > 1;
  return (
    <FormModal
      title={many ? `${t('pay_everyone')} (${people.length})` : `${t('sup_pay')} ${people[0].name}`}
      submitLabel={t('sup_save_payment')}
      disabled={!date || (total > 0 && !paidFrom.valid)}
      hint={date ? paidFrom.hint : t('fin_need_date')}
      summary={total > 0 && paidFrom.summary}
      onClose={onClose}
      onSubmit={async () => {
        await send(`/payroll/${month}/pay`, 'POST', { employeeIds: people.map((p) => p.employeeId), funding: paidFrom.funding, date });
        onSaved();
      }}
    >
      <div>
        <p className="text-sm font-semibold text-stone-600">{monthLabel(month)}</p>
        {many && (
          <ul className="mt-2 max-h-44 space-y-1.5 overflow-y-auto pr-3 text-sm">
            {people.map((p) => (
              <li key={p.employeeId} className="flex justify-between gap-4">
                <span className="min-w-0 break-words">{p.name}</span>
                <span className="tabular-nums">{fmt(p.net)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 flex items-baseline justify-between border-t-2 border-stone-900 pt-3 font-bold">
          {t('sup_total')}
          <Money value={total} className="font-heading text-2xl" />
        </p>
      </div>
      {total > 0 && paidFrom.fields}
      <Field label={t('exp_date')}>
        <input type="date" required className={inputClass} max={dayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
    </FormModal>
  );
}

function AdjustForm({ month, person, onClose, onSaved }: { month: string; person: Person; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [bonus, setBonus] = useState(person.bonus ? String(person.bonus) : '');
  const [deduction, setDeduction] = useState(person.deduction ? String(person.deduction) : '');
  const [note, setNote] = useState(person.note ?? '');
  const net = round2(person.salary! + toNumber(bonus) - toNumber(deduction));
  return (
    <FormModal
      title={`${t('pay_adjust')}: ${person.name}`}
      submitLabel={t('stf_save')}
      disabled={net < 0}
      onClose={onClose}
      onSubmit={async () => {
        await send(`/payroll/${month}/people/${person.employeeId}`, 'PATCH', { bonus: toNumber(bonus), deduction: toNumber(deduction), note });
        onSaved();
      }}
    >
      <p className="flex items-baseline justify-between text-sm font-bold">
        {t('stf_salary')}
        <Money value={person.salary!} />
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('pay_bonus')}>
          <MoneyInput autoFocus value={bonus} onChange={setBonus} />
        </Field>
        <Field label={t('pay_deduction')}>
          <MoneyInput value={deduction} onChange={setDeduction} />
        </Field>
      </div>
      <Field label={t('exp_note')}>
        <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div>
        <p className="flex items-baseline justify-between border-t-2 border-stone-900 pt-3 font-bold">
          {t('pay_to_pay')}
          <Money value={net} className={cn('font-heading text-2xl', net < 0 && 'text-[#C11221]')} />
        </p>
        {net < 0 && (
          <p role="status" className="mt-2 text-[13px] font-semibold text-rose-700">
            {t('pay_deduction_over')}
          </p>
        )}
      </div>
    </FormModal>
  );
}
