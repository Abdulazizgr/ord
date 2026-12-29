'use client';

import React, { useState } from 'react';
import { Pencil, Plus, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  COLORS,
  Choice,
  Empty,
  Field,
  FormModal,
  FundingSource,
  IconAction,
  Loaded,
  Money,
  MoneyInput,
  MonthPicker,
  Panel,
  Pill,
  ReasonModal,
  Select,
  Summary,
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
  useLoad,
  useNotify,
} from './shared';

type Dialog =
  | { type: 'employee'; employee?: any }
  | { type: 'advance'; employee: any }
  | { type: 'item' | 'pay' | 'undo'; item: any }
  | { type: 'approve' | 'payAll' }
  | { type: 'cancelAdvance'; id: string }
  | null;

const PAY_COLUMNS = 'lg:grid-cols-[minmax(0,1fr)_110px_90px_90px_90px_120px_200px]';

export function PayrollTab() {
  const { t } = useTranslation();
  const notify = useNotify();
  const [view, setView] = useState<'payroll' | 'employees'>('payroll');
  const [month, setMonth] = useState(thisMonth());
  const [dialog, setDialog] = useState<Dialog>(null);
  const staff = useLoad('/finance/employees');
  const payroll = useLoad(`/finance/payroll?month=${month}`);
  const run = payroll.data?.run;
  const sumOf = (pick: (item: any) => number) => round2((run?.items ?? []).reduce((sum: number, i: any) => sum + pick(i), 0));
  const close = () => setDialog(null);
  const saved = (next?: any) => {
    if (next?.month) payroll.setData(next);
    else payroll.reload();
    staff.reload();
    notify(t('fin_saved'));
  };
  const act = (path: string) => post(path).then(saved, (e) => notify(e.message, 'error'));
  const noStaff = staff.data && !staff.data.employees.some((e: any) => e.isActive);

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { value: 'payroll', label: t('fin_tab_payroll') },
            { value: 'employees', label: t('fin_employees') },
          ]}
        />
        {view === 'payroll' ? (
          <MonthPicker value={month} onChange={setMonth} />
        ) : (
          <Button size="lg" className="!text-sm" onClick={() => setDialog({ type: 'employee' })}>
            <Plus className="h-4 w-4" /> {t('fin_add_employee')}
          </Button>
        )}
      </div>

      {view === 'payroll' && (
        <Loaded load={payroll}>
          {!run && (
            <Panel className="flex flex-col items-center gap-4 py-12 text-center">
              <p className="text-sm font-medium text-stone-600">{noStaff ? t('fin_no_employees') : `${fmtMonth(month)}: ${t('fin_no_payroll')}`}</p>
              {noStaff ? (
                <Button onClick={() => setDialog({ type: 'employee' })}>{t('fin_add_employee')}</Button>
              ) : (
                <Button onClick={() => act(`/finance/payroll/${month}/prepare`)}>{t('fin_prepare')}</Button>
              )}
            </Panel>
          )}
          {run && (
            <>
              <Summary
                label={t('fin_payroll_cost')}
                value={run.totals.cost}
                aside={<Pill tone={run.status === 'APPROVED' ? 'green' : 'amber'}>{run.status === 'APPROVED' ? t('fin_approved') : t('fin_draft')}</Pill>}
                action={
                  <>
                    {run.status === 'DRAFT' && (
                      <Button size="lg" className="!text-sm" onClick={() => setDialog({ type: 'approve' })}>
                        {t('fin_approve')}
                      </Button>
                    )}
                    {run.status === 'APPROVED' && run.items.every((i: any) => !i.paidAt) && (
                      <Button size="lg" variant="outline" className="bg-white !text-sm" onClick={() => act(`/finance/payroll/${month}/reopen`)}>
                        {t('fin_back_draft')}
                      </Button>
                    )}
                    {run.status === 'APPROVED' && run.totals.unpaid > 0 && (
                      <Button size="lg" className="!text-sm" onClick={() => setDialog({ type: 'payAll' })}>
                        {t('fin_pay_all')}
                      </Button>
                    )}
                  </>
                }
                segments={[
                  { label: t('fin_paid_salaries'), value: sumOf((i) => (i.paidAt ? i.netPay : 0)), color: COLORS.kept },
                  { label: t('fin_open_advance'), value: sumOf((i) => i.advance), color: COLORS.advance },
                  { label: t('fin_still_unpaid'), value: run.totals.unpaid, color: run.status === 'APPROVED' ? COLORS.owed : COLORS.salaries },
                ]}
              />
              <Panel className="overflow-hidden !p-0">
                <div className={cn('hidden gap-4 border-b border-stone-200 bg-stone-100 px-5 py-2.5 text-[13px] font-bold text-stone-700 lg:grid', PAY_COLUMNS)}>
                  <span>{t('fin_name')}</span>
                  {['fin_salary', 'fin_bonus', 'fin_deduction', 'fin_advance', 'fin_net'].map((k) => (
                    <span key={k} className="text-right">
                      {t(k)}
                    </span>
                  ))}
                  <span />
                </div>
                <ul className="divide-y divide-stone-200">
                  {run.items.map((i: any) => {
                    const changed = i.bonus > 0 || i.deduction > 0 || i.advance > 0;
                    return (
                      <li key={i.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 px-4 py-3 text-sm tabular-nums sm:px-5 lg:gap-x-4', PAY_COLUMNS)}>
                        <div className="min-w-0">
                          <div className="break-words font-semibold">{i.employeeName}</div>
                          <div className="break-words text-[13px] text-stone-600">{[i.jobTitle, i.notes].filter(Boolean).join(', ')}</div>
                        </div>
                        {/* On phones only the amounts that change the salary are listed */}
                        <dl className={cn('order-last col-span-3 flex-wrap gap-x-4 gap-y-1 text-[13px] lg:order-none lg:contents lg:text-sm', changed ? 'flex' : 'hidden')}>
                          <Part label={t('fin_salary')} value={i.baseSalary} />
                          <Part label={t('fin_bonus')} value={i.bonus} sign="+" />
                          <Part label={t('fin_deduction')} value={i.deduction} sign="−" />
                          <Part label={t('fin_advance')} value={i.advance} sign="−" />
                        </dl>
                        <Money value={i.netPay} className={cn('text-right font-bold', i.paidAt && 'col-span-2 lg:col-span-1')} />
                        <div className={cn('flex items-center justify-end gap-2 whitespace-nowrap', i.paidAt && 'col-span-3 lg:col-span-1')}>
                          {run.status === 'DRAFT' && (
                            <Button variant="outline" className="bg-white" aria-label={`${t('fin_change')}: ${i.employeeName}`} onClick={() => setDialog({ type: 'item', item: i })}>
                              {t('fin_change')}
                            </Button>
                          )}
                          {run.status === 'APPROVED' && !i.paidAt && (
                            <Button aria-label={`${t('fin_mark_paid')}: ${i.employeeName}`} onClick={() => setDialog({ type: 'pay', item: i })}>
                              {t('fin_mark_paid')}
                            </Button>
                          )}
                          {i.paidAt && (
                            <>
                              <Pill tone="green">
                                {t('fin_paid_full')} {fmtDate(i.paidAt)}
                              </Pill>
                              <IconAction danger icon={Undo2} label={`${t('fin_undo')}: ${i.employeeName}`} onClick={() => setDialog({ type: 'undo', item: i })} />
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            </>
          )}
        </Loaded>
      )}

      {view === 'employees' && (
        <Loaded load={staff}>
          <Panel className="overflow-hidden !p-0">
            {staff.data?.employees.length === 0 && <Empty>{t('fin_no_employees')}</Empty>}
            <ul className="divide-y divide-stone-200">
              {staff.data?.employees.map((e: any) => (
                <li key={e.id} className={cn('px-4 py-3 sm:px-5', !e.isActive && 'opacity-70')}>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-[140px] flex-1">
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        {e.name} {!e.isActive && <Pill tone="gray">{t('fin_inactive')}</Pill>}
                      </div>
                      <div className="text-[13px] text-stone-600">{[e.jobTitle, e.phone].filter(Boolean).join(', ')}</div>
                    </div>
                    <Figure label={t('fin_salary')} value={e.monthlySalary} />
                    {e.openAdvance > 0 && <Figure label={t('fin_open_advance')} value={e.openAdvance} tone="text-amber-700" />}
                    <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
                      {e.isActive && (
                        <Button variant="outline" className="bg-white" aria-label={`${t('fin_give_advance')}: ${e.name}`} onClick={() => setDialog({ type: 'advance', employee: e })}>
                          {t('fin_give_advance')}
                        </Button>
                      )}
                      <IconAction icon={Pencil} label={`${t('fin_edit_employee')}: ${e.name}`} onClick={() => setDialog({ type: 'employee', employee: e })} />
                    </div>
                  </div>
                  {e.advances
                    .filter((a: any) => !a.settledMonth)
                    .map((a: any) => (
                      <div key={a.id} className="mt-2 flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 py-1 pl-3 pr-1 text-[13px] font-medium text-amber-900">
                        {[`${t('fin_advance')} ${fmt(a.amount)}`, fmtDate(a.date), a.notes].filter(Boolean).join(', ')}
                        <span className="ml-auto">
                          <IconAction danger icon={X} label={`${t('fin_cancel_entry')}: ${e.name}`} onClick={() => setDialog({ type: 'cancelAdvance', id: a.id })} />
                        </span>
                      </div>
                    ))}
                </li>
              ))}
            </ul>
          </Panel>
        </Loaded>
      )}

      {dialog?.type === 'employee' && <EmployeeModal employee={dialog.employee} logins={staff.data?.logins ?? []} onClose={close} onSaved={() => saved()} />}
      {dialog?.type === 'advance' && (
        <PayMoneyModal
          title={`${t('fin_give_advance')}: ${dialog.employee.name}`}
          onClose={close}
          onPay={async (amount, funding, notes) => {
            await post('/finance/advances', { employeeId: dialog.employee.id, amount, funding, notes });
            saved();
          }}
        />
      )}
      {dialog?.type === 'pay' && (
        <PayMoneyModal
          title={`${t('fin_mark_paid')}: ${dialog.item.employeeName}`}
          fixedAmount={dialog.item.netPay}
          onClose={close}
          onPay={async (_, funding) => saved(await post(`/finance/payroll-items/${dialog.item.id}/pay`, { funding }))}
        />
      )}
      {dialog?.type === 'item' && <ItemModal item={dialog.item} onClose={close} onSaved={saved} />}
      {dialog?.type === 'approve' && run && (
        <FormModal title={`${t('fin_approve')}: ${fmtMonth(month)}`} submitLabel={t('fin_approve')} onClose={close} onSubmit={async () => saved(await post(`/finance/payroll/${month}/approve`))}>
          <p className="text-sm font-medium">{t('fin_approve_q')}</p>
          <Figure label={t('fin_payroll_cost')} value={run.totals.cost} />
        </FormModal>
      )}
      {dialog?.type === 'payAll' && run && <PayAllModal month={month} total={run.totals.unpaid} onClose={close} onSaved={saved} />}
      {dialog?.type === 'undo' && <ReasonModal title={`${t('fin_undo')}: ${dialog.item.employeeName}`} path={`/finance/payroll-items/${dialog.item.id}/undo`} onClose={close} onDone={saved} />}
      {dialog?.type === 'cancelAdvance' && <ReasonModal title={t('fin_cancel_entry')} path={`/finance/advances/${dialog.id}/cancel`} onClose={close} onDone={() => saved()} />}
    </>
  );
}

/** A part of the salary. Phones show it with its label, and leave it out when it is zero. */
function Part({ label, value, sign }: { label: string; value: number; sign?: string }) {
  return (
    <div className={cn('gap-1.5 lg:block lg:text-right', value > 0 ? 'flex' : 'hidden')}>
      <dt className="text-stone-600 lg:sr-only">{label}</dt>
      <dd>{value > 0 ? `${sign ? `${sign} ` : ''}${fmt(value)}` : <span className="text-stone-400">–</span>}</dd>
    </div>
  );
}

function Figure({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <div className="text-[13px] text-stone-600">{label}</div>
      <Money value={value} className={cn('text-sm font-bold', tone)} />
    </div>
  );
}

function EmployeeModal({ employee, logins, onClose, onSaved }: { employee?: any; logins: any[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    name: employee?.name ?? '',
    jobTitle: employee?.jobTitle ?? '',
    phone: employee?.phone ?? '',
    userId: employee?.userId ?? '',
  });
  const [salary, setSalary] = useState(employee ? String(employee.monthlySalary) : '');
  const [isActive, setIsActive] = useState(employee?.isActive ?? true);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  return (
    <FormModal
      title={employee ? t('fin_edit_employee') : t('fin_add_employee')}
      disabled={!form.name.trim() || toNumber(salary) <= 0}
      onClose={onClose}
      onSubmit={async () => {
        const body = { ...form, userId: form.userId || null, monthlySalary: toNumber(salary), ...(employee ? { isActive } : {}) };
        await post(employee ? `/finance/employees/${employee.id}` : '/finance/employees', body, employee ? 'PATCH' : 'POST');
        onSaved();
      }}
    >
      <Field label={`${t('fin_login')} (${t('fin_optional')})`}>
        <Select
          value={form.userId}
          onChange={(e) => {
            const login = logins.find((l) => l.id === e.target.value);
            set({ userId: e.target.value, ...(login && !form.name ? { name: login.name, jobTitle: login.role.replace(/_/g, ' ').toLowerCase() } : {}) });
          }}
        >
          <option value="">{t('fin_no_login')}</option>
          {employee?.userId && <option value={employee.userId}>{employee.name}</option>}
          {logins.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('fin_name')}>
        <input className={inputClass} value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label={`${t('fin_salary')} (${t('fin_etb')})`}>
        <MoneyInput value={salary} onChange={setSalary} placeholder="0" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`${t('fin_job')} (${t('fin_optional')})`}>
          <input className={inputClass} value={form.jobTitle} onChange={(e) => set({ jobTitle: e.target.value })} />
        </Field>
        <Field label={`${t('fin_phone')} (${t('fin_optional')})`}>
          <input className={inputClass} inputMode="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
        </Field>
      </div>
      {employee && (
        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          {t('fin_active')}
        </label>
      )}
    </FormModal>
  );
}

function ItemModal({ item, onClose, onSaved }: { item: any; onClose: () => void; onSaved: (next: any) => void }) {
  const { t } = useTranslation();
  const [bonus, setBonus] = useState(item.bonus ? String(item.bonus) : '');
  const [deduction, setDeduction] = useState(item.deduction ? String(item.deduction) : '');
  const [notes, setNotes] = useState(item.notes ?? '');
  return (
    <FormModal
      title={item.employeeName}
      onClose={onClose}
      onSubmit={async () => onSaved(await post(`/finance/payroll-items/${item.id}`, { bonus: toNumber(bonus), deduction: toNumber(deduction), notes }, 'PATCH'))}
    >
      <Figure label={t('fin_salary')} value={item.baseSalary} />
      <Field label={`${t('fin_bonus')} (${t('fin_etb')})`}>
        <MoneyInput autoFocus value={bonus} onChange={setBonus} placeholder="0" />
      </Field>
      <Field label={`${t('fin_deduction')} (${t('fin_etb')})`}>
        <MoneyInput value={deduction} onChange={setDeduction} placeholder="0" />
      </Field>
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormModal>
  );
}

function PayMoneyModal({
  title,
  fixedAmount,
  onClose,
  onPay,
}: {
  title: string;
  fixedAmount?: number;
  onClose: () => void;
  onPay: (amount: number, funding: { dailyCash: number; owner: number }, notes: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [funding, setFunding] = useState({ ...defaultFunding, mode: 'OWNER' as 'DAILY' | 'OWNER' | 'BOTH' });
  const value = fixedAmount ?? toNumber(amount);
  return (
    <FormModal title={title} submitLabel={t('fin_mark_paid')} disabled={fixedAmount === undefined && value <= 0} onClose={onClose} onSubmit={() => onPay(value, toFunding(funding, value, true), notes)}>
      {fixedAmount !== undefined ? (
        <Figure label={t('fin_net')} value={fixedAmount} />
      ) : (
        <Field label={`${t('fin_amount')} (${t('fin_etb')})`}>
          <MoneyInput autoFocus value={amount} onChange={setAmount} placeholder="0" />
        </Field>
      )}
      {value > 0 && <FundingSource total={value} value={funding} onChange={setFunding} />}
      {fixedAmount === undefined && (
        <Field label={t('fin_notes')}>
          <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      )}
    </FormModal>
  );
}

function PayAllModal({ month, total, onClose, onSaved }: { month: string; total: number; onClose: () => void; onSaved: (next: any) => void }) {
  const { t } = useTranslation();
  const [source, setSource] = useState<'DAILY_CASH' | 'OWNER'>('OWNER');
  return (
    <FormModal title={t('fin_pay_all')} submitLabel={t('fin_pay_all')} onClose={onClose} onSubmit={async () => onSaved(await post(`/finance/payroll/${month}/pay-all`, { source }))}>
      <Figure label={t('fin_still_unpaid')} value={total} />
      <span className="block text-xs font-bold text-stone-600">{t('fin_source')}</span>
      <Choice
        value={source}
        onChange={setSource}
        options={[
          { value: 'OWNER', label: t('fin_src_owner') },
          { value: 'DAILY_CASH', label: t('fin_src_daily') },
        ]}
      />
    </FormModal>
  );
}
