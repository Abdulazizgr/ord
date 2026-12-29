'use client';

import React, { useState } from 'react';
import { Field, FormModal, MoneyInput, Select, dayKey, inputClass, send, toNumber } from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';

/** The role of people who work here but do not use the system. */
export const NO_LOGIN = 'EMPLOYEE';

export interface PayOwner {
  /** One of the two. Somebody with a login may not have a pay record yet. */
  employeeId?: string | null;
  userId?: string | null;
  name: string;
  salary?: number | null;
  startedOn?: string;
}

export function SalaryForm({ person, onClose, onSaved }: { person: PayOwner; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [salary, setSalary] = useState(person.salary ? String(person.salary) : '');
  const [startedOn, setStartedOn] = useState(person.startedOn ?? dayKey());
  return (
    <FormModal
      title={`${t('stf_salary_of')} ${person.name}`}
      submitLabel={t('stf_save_salary')}
      disabled={!(toNumber(salary) > 0) || !startedOn}
      hint={t(startedOn ? 'fin_need_amount' : 'fin_need_date')}
      onClose={onClose}
      onSubmit={async () => {
        await send('/employees/pay', 'PATCH', { employeeId: person.employeeId, userId: person.userId, salary: toNumber(salary), startedOn });
        onSaved();
      }}
    >
      <div>
        <Field label={`${t('stf_salary')} (${t('fin_etb')})`}>
          <MoneyInput autoFocus required value={salary} onChange={setSalary} className="!h-14 font-heading !text-2xl font-bold" />
        </Field>
        {!!person.salary && <p className="mt-1.5 text-[13px] text-stone-600">{t('stf_salary_hint')}</p>}
      </div>
      <div>
        <Field label={t('stf_started')}>
          <input type="date" required className={inputClass} value={startedOn} onChange={(e) => setStartedOn(e.target.value)} />
        </Field>
        <p className="mt-1.5 text-[13px] text-stone-600">{t('stf_started_hint')}</p>
      </div>
    </FormModal>
  );
}

/** Edits somebody without a login. */
export function EmployeeForm({ person, onClose, onSaved }: { person: { id: string; name: string; jobTitle?: string | null; phone?: string | null }; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(person.name);
  const [jobTitle, setJobTitle] = useState(person.jobTitle ?? '');
  const [phone, setPhone] = useState(person.phone ?? '');
  return (
    <FormModal
      title={`${t('common_edit')} ${person.name}`}
      submitLabel={t('stf_save')}
      disabled={!name.trim()}
      hint={t('fin_need_name')}
      onClose={onClose}
      onSubmit={async () => {
        await send(`/employees/${person.id}`, 'PATCH', { name, jobTitle, phone });
        onSaved();
      }}
    >
      <Field label={t('stf_name')}>
        <input autoFocus required className={inputClass} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t('stf_job')}>
        <input className={inputClass} maxLength={80} placeholder={t('stf_job_ph')} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
      </Field>
      <Field label={t('stf_phone')}>
        <input type="tel" className={inputClass} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
    </FormModal>
  );
}

/** Somebody without a login starts using the system. */
export function LoginForm({
  person,
  roles,
  newPin,
  onClose,
  onSaved,
}: {
  person: { id: string; name: string };
  roles: { role: string; label: string }[];
  newPin: () => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState('WAITER');
  const [pin, setPin] = useState(newPin);
  const [password, setPassword] = useState('');
  const byPassword = role === 'MANAGER';
  return (
    <FormModal
      title={`${t('stf_give_login')}: ${person.name}`}
      submitLabel={t('stf_give_login')}
      disabled={byPassword ? password.trim().length < 6 : !/^\d{4,6}$/.test(pin)}
      hint={t(byPassword ? 'fin_need_password' : 'fin_need_pin')}
      onClose={onClose}
      onSubmit={async () => {
        await send(`/employees/${person.id}/login`, 'POST', { role, ...(byPassword ? { password } : { pinCode: pin }) });
        onSaved();
      }}
    >
      <p className="text-sm text-stone-600">{t('stf_give_login_hint')}</p>
      <Field label={t('staff_role_label', 'Role')}>
        <Select value={role} onChange={(e) => setRole(e.target.value)}>
          {roles.map((r) => (
            <option key={r.role} value={r.role}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      {byPassword ? (
        <Field label={t('stf_password')}>
          <input type="password" autoComplete="new-password" required minLength={6} className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      ) : (
        <Field label={t('stf_pin')}>
          <input inputMode="numeric" autoComplete="off" required maxLength={6} className={inputClass} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        </Field>
      )}
    </FormModal>
  );
}
