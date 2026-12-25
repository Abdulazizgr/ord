'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchApi } from '@/lib/api';
import { useTranslation } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------
export const NotifyContext = createContext<(message: string, type?: 'success' | 'error') => void>(() => {});
export const useNotify = () => useContext(NotifyContext);

export const useIsOwner = () => useAppStore((s) => s.currentUser?.role) === 'OWNER';

/** Loads a path and reloads when it changes. Answers for an older path are ignored. */
export function useLoad<T = any>(path: string | null) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const request = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const id = ++request.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fetchApi(path);
      if (id === request.current) setState({ data, error: null, loading: false });
    } catch (e: any) {
      if (id === request.current) setState((s) => ({ ...s, error: e.message, loading: false }));
    }
  }, [path]);
  useEffect(() => {
    reload();
  }, [reload]);
  const setData = useCallback((data: T) => {
    request.current++;
    setState({ data, error: null, loading: false });
  }, []);
  return { ...state, reload, setData };
}

export const post = (path: string, body: unknown = {}, method = 'POST') =>
  fetchApi(path, { method, body: JSON.stringify(body) });

// ---------------------------------------------------------------------------
// Formatting. All dates use Addis Ababa time, like the server.
// ---------------------------------------------------------------------------
const TZ = 'Africa/Addis_Ababa';
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const toNumber = (v: string) => (v.trim() === '' ? 0 : Number(v));
export const fmt = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
export const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
export const thisMonth = () => todayKey().slice(0, 7);
export const fmtDate = (d: string | Date) =>
  new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
export const fmtTime = (d: string | Date) =>
  new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const fmtMonth = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

export function Money({ value, className }: { value: number; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cn('tabular-nums whitespace-nowrap', className)}>
      {fmt(value)} <span className="text-[0.75em] font-bold opacity-70">{t('fin_etb')}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
export const inputClass =
  'h-10 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-900 placeholder:font-medium placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-stone-100 disabled:text-stone-500';

export function Panel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-3xl border border-stone-200/90 bg-white p-4 shadow-xs sm:p-5', className)} {...props} />;
}

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs font-bold text-stone-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs font-medium text-stone-500">{hint}</span>}
    </label>
  );
}

/** A normal select with the same look on every browser. */
export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cn('relative block min-w-0', className)}>
      <select {...props} className={cn(inputClass, 'cursor-pointer appearance-none truncate pr-9')} />
      <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-stone-500" />
    </span>
  );
}

/** Tabs inside a page. The selected one is white, so it does not compete with the main menu. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: NoInfer<T>; label: string; icon?: React.ElementType; count?: number; alert?: boolean }[];
  value: T;
  onChange: (v: NoInfer<T>) => void;
}) {
  return (
    <div role="tablist" className="flex w-full gap-1 rounded-2xl bg-stone-200/70 p-1 sm:w-fit">
      {tabs.map(({ value: v, label, icon: Icon, count, alert }) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'flex min-h-[40px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:flex-none sm:px-4 sm:text-sm',
            value === v ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900',
          )}
        >
          {Icon && <Icon className={cn('hidden h-4 w-4 shrink-0 sm:block', value === v && 'text-emerald-600')} />}
          <span className="truncate">{label}</span>
          {!!count && (
            <span className={cn('flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-black leading-none tabular-nums', alert ? 'bg-rose-600 text-white' : 'bg-stone-300/70 text-stone-700')}>{count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

const STAT_TONES = {
  gray: 'bg-stone-100 text-stone-600',
  green: 'bg-emerald-50 text-emerald-700',
  red: 'bg-rose-50 text-rose-700',
  amber: 'bg-amber-50 text-amber-700',
};
export function StatCard({ icon: Icon, label, tone = 'gray', className, children }: { icon: React.ElementType; label: string; tone?: keyof typeof STAT_TONES; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-3 rounded-2xl border border-stone-200/90 bg-white p-3.5 shadow-xs sm:p-4', className)}>
      <span className={cn('hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex', STAT_TONES[tone])}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold text-stone-500">{label}</div>
        <div className={cn('truncate text-lg font-black tabular-nums sm:text-xl', tone === 'red' && 'text-rose-700')}>{children}</div>
      </div>
    </div>
  );
}

export function MoneyInput({ value, onChange, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="0.01"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onWheel={(e) => e.currentTarget.blur()}
      {...props}
      className={cn(inputClass, 'tabular-nums', props.className)}
    />
  );
}

export function Choice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: NoInfer<T>; label: string; hint?: string }[];
  value: T;
  onChange: (v: NoInfer<T>) => void;
}) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'min-h-[42px] cursor-pointer rounded-xl border px-2 py-2 text-xs font-bold transition sm:text-sm',
            value === o.value
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100',
          )}
        >
          {o.label}
          {o.hint && <span className="block text-[11px] font-medium opacity-80">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

export function Pill({ tone, children }: { tone: 'green' | 'red' | 'amber' | 'gray'; children: React.ReactNode }) {
  const tones = {
    green: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    red: 'border-rose-200 bg-rose-50 text-rose-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    gray: 'border-stone-200 bg-stone-100 text-stone-600',
  };
  return <span className={cn('inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold', tones[tone])}>{children}</span>;
}

/** Shows loading, error or empty states around loaded data. */
export function Loaded({ load, children }: { load: { data: any; error: string | null; reload: () => void }; children: React.ReactNode }) {
  const { t } = useTranslation();
  if (load.error) {
    return (
      <Panel className="flex flex-col items-center gap-3 py-10 text-center text-sm font-semibold text-rose-700">
        <AlertCircle className="h-6 w-6" />
        {load.error}
        <Button variant="secondary" onClick={load.reload}>
          {t('fin_retry')}
        </Button>
      </Panel>
    );
  }
  if (!load.data) {
    return (
      <div className="flex justify-center py-16 text-stone-400">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }
  return <>{children}</>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-10 text-center text-sm font-medium text-stone-500">{children}</div>;
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------
/** A dialog with a form. onSubmit saves; the dialog shows any error and closes on success. */
export function FormModal({
  title,
  submitLabel,
  danger,
  wide,
  disabled,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  submitLabel?: string;
  danger?: boolean;
  wide?: boolean;
  disabled?: boolean;
  onClose: () => void;
  onSubmit: () => Promise<unknown>;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <form
        onSubmit={submit}
        className={cn(
          'flex max-h-[94dvh] w-full flex-col rounded-t-3xl bg-white text-stone-900 shadow-2xl sm:rounded-3xl',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <h3 className="text-base font-black">{title}</h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label={t('common_close')} className="cursor-pointer rounded-xl p-1.5 text-stone-500 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        <div className="space-y-3 border-t border-stone-200 px-5 py-4">
          {error && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}
          <div className="flex gap-2 sm:justify-end">
            <Button type="button" size="lg" variant="secondary" className="flex-1 !text-sm sm:flex-none" onClick={onClose} disabled={saving}>
              {danger ? t('fin_keep') : t('common_cancel')}
            </Button>
            <Button type="submit" size="lg" className="flex-1 !text-sm sm:flex-none" variant={danger ? 'destructive' : 'primary'} disabled={saving || disabled}>
              {saving ? t('fin_saving') : submitLabel ?? t('fin_save')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function ReasonModal({ title, path, hint, submitLabel, onClose, onDone }: { title: string; path: string; hint?: string; submitLabel?: string; onClose: () => void; onDone: (result: any) => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  return (
    <FormModal
      danger
      title={title}
      submitLabel={submitLabel ?? t('fin_cancel_entry')}
      disabled={!reason.trim()}
      onClose={onClose}
      onSubmit={async () => onDone(await post(path, { reason }))}
    >
      {hint && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">{hint}</p>}
      <Field label={t('fin_reason')}>
        <input autoFocus className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('fin_reason_ph')} />
      </Field>
    </FormModal>
  );
}

export interface FundingState {
  mode: 'DAILY' | 'OWNER' | 'BOTH';
  daily: string;
}
export const defaultFunding: FundingState = { mode: 'DAILY', daily: '' };

export const fromSources = (s: { dailyCash: number; owner: number }): FundingState =>
  s.owner === 0 ? defaultFunding : s.dailyCash === 0 ? { mode: 'OWNER', daily: '' } : { mode: 'BOTH', daily: String(s.dailyCash) };

export function toFunding(state: FundingState, total: number, isOwner: boolean) {
  if (!isOwner || state.mode === 'DAILY') return { dailyCash: total, owner: 0 };
  if (state.mode === 'OWNER') return { dailyCash: 0, owner: total };
  const dailyCash = Math.min(total, toNumber(state.daily));
  return { dailyCash, owner: round2(total - dailyCash) };
}

/** Daily cash, the owner's money, or both. Managers can only use the daily cash. */
export function FundingSource({ total, value, onChange, alreadyTaken = 0 }: { total: number; alreadyTaken?: number; value: FundingState; onChange: (v: FundingState) => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const cash = useLoad('/finance/cash');
  const funding = toFunding(value, total, isOwner);
  const tooMuch = cash.data && funding.dailyCash > cash.data.expected + alreadyTaken; // When editing, the old amount goes back first
  return (
    <div className="space-y-2">
      <span className="block text-xs font-bold text-stone-600">{isOwner ? t('fin_source') : t('fin_src_manager')}</span>
      {isOwner && (
        <Choice
          value={value.mode}
          onChange={(mode) => onChange({ ...value, mode })}
          options={[
            { value: 'DAILY', label: t('fin_src_daily') },
            { value: 'OWNER', label: t('fin_src_owner') },
            { value: 'BOTH', label: t('fin_src_both') },
          ]}
        />
      )}
      {isOwner && value.mode === 'BOTH' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fin_from_daily')}>
            <MoneyInput value={value.daily} max={total} onChange={(daily) => onChange({ ...value, daily })} placeholder="0" />
          </Field>
          <Field label={t('fin_from_owner')}>
            <input className={cn(inputClass, 'tabular-nums')} disabled value={fmt(funding.owner)} />
          </Field>
        </div>
      )}
      {tooMuch && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900">
          {t('fin_cash_warning')} <Money value={cash.data.expected} />
        </p>
      )}
    </div>
  );
}
