'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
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
      {fmt(value)} <span className="text-[0.75em] font-medium opacity-70">{t('fin_etb')}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
export const inputClass =
  'h-10 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-900 placeholder:font-medium placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-stone-100 disabled:text-stone-500';

export function Panel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-stone-200 bg-white p-4 sm:p-5', className)} {...props} />;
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
    <div role="tablist" className="flex w-full gap-1 rounded-xl bg-stone-200/70 p-1 sm:w-fit">
      {tabs.map(({ value: v, label, icon: Icon, count, alert }) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'flex min-h-[32px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:flex-none sm:px-4 sm:text-sm',
            value === v ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900',
          )}
        >
          {Icon && <Icon className={cn('hidden h-4 w-4 shrink-0 sm:block', value === v && 'text-emerald-700')} />}
          <span className="truncate">{label}</span>
          {!!count && (
            <span className={cn('flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-black leading-none tabular-nums', alert ? 'bg-[#C11221] text-white' : 'bg-stone-300/70 text-stone-700')}>{count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** One color per kind of money, the same on every tab. */
export const COLORS = {
  kept: 'bg-emerald-600',
  purchases: 'bg-amber-500',
  expenses: 'bg-[#9A5B13]',
  salaries: 'bg-stone-600',
  mobile: 'bg-cyan-700',
  bank: 'bg-stone-500',
  owed: 'bg-[#C11221]',
  advance: 'bg-stone-300',
};
export interface Segment {
  label: string;
  value: number;
  color: string;
}

/** One amount divided into its parts. The parts are also listed, so the colors are never needed to read it. */
export function Split({ segments, className }: { segments: Segment[]; className?: string }) {
  const parts = segments.filter((s) => s.value > 0);
  const total = parts.reduce((sum, s) => sum + s.value, 0);
  if (total <= 0) return null;
  return (
    <div className={className}>
      <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded-full">
        {parts.map((s) => (
          <span key={s.label} className={cn('min-w-[4px]', s.color)} style={{ flex: `${s.value} 1 0%` }} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1.5 text-sm sm:flex sm:flex-wrap">
        {parts.map((s) => (
          <div key={s.label} className="flex items-baseline gap-2">
            <span aria-hidden className={cn('h-2.5 w-2.5 shrink-0 rounded-sm', s.color)} />
            <dt className="min-w-0 truncate font-medium text-stone-600">{s.label}</dt>
            <dd className="ml-auto font-bold tabular-nums sm:ml-0">{fmt(s.value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The answer a tab opens with: one amount, what it is made of, and what can be done about it. */
export function Summary({
  label,
  value,
  tone = 'plain',
  aside,
  action,
  segments,
  children,
}: {
  label: string;
  value: number;
  tone?: 'plain' | 'good' | 'bad';
  aside?: React.ReactNode;
  action?: React.ReactNode;
  segments?: Segment[];
  children?: React.ReactNode;
}) {
  return (
    <Panel className="sm:!p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex min-h-[24px] flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-stone-600">
            {label}
            {aside}
          </div>
          <Money
            value={value}
            className={cn('mt-1 block font-heading text-4xl font-semibold sm:text-5xl', tone === 'good' && 'text-emerald-800', tone === 'bad' && 'text-[#C11221]')}
          />
        </div>
        {action && <div className="grid auto-cols-fr grid-flow-col gap-2 sm:flex sm:shrink-0">{action}</div>}
      </div>
      {segments && <Split segments={segments} className="mt-5" />}
      {children}
    </Panel>
  );
}

const stepClass =
  'flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 disabled:cursor-default disabled:text-stone-300 disabled:hover:bg-transparent';

function Stepper({ previous, next, onStep, children }: { previous: string; next: string | null; onStep: (v: string) => void; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex w-full rounded-xl border border-stone-300 bg-white sm:w-fit">
      <button type="button" aria-label={t('fin_previous')} title={t('fin_previous')} className={cn(stepClass, 'rounded-l-xl')} onClick={() => onStep(previous)}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      {children}
      <button type="button" aria-label={t('fin_next')} title={t('fin_next')} className={cn(stepClass, 'rounded-r-xl')} disabled={!next} onClick={() => next && onStep(next)}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

const shiftDay = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};
export const addMonths = (month: string, count: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7);
};

export function DayPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const max = todayKey();
  return (
    <Stepper previous={shiftDay(value, -1)} next={value < max ? shiftDay(value, 1) : null} onStep={onChange}>
      <input
        type="date"
        aria-label={t('fin_date')}
        max={max}
        value={value}
        onChange={(e) => e.target.value && e.target.value <= max && onChange(e.target.value)}
        className="h-10 min-w-0 flex-1 border-x border-stone-200 bg-transparent px-3 text-center text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
      />
    </Stepper>
  );
}

/** Not <input type="month">, because Firefox and Safari show that as an empty text field. */
export function MonthPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const max = thisMonth();
  const [year, setYear] = useState<number | null>(null); // The year shown in the open list
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const isOpen = year !== null;
  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setYear(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setYear(null);
      trigger.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);
  return (
    <div ref={box} className="relative w-full sm:w-fit">
      <Stepper
        previous={addMonths(value, -1)}
        next={value < max ? addMonths(value, 1) : null}
        onStep={(v) => {
          setYear(null);
          onChange(v);
        }}
      >
        <button
          ref={trigger}
          type="button"
          aria-expanded={isOpen}
          aria-label={`${t('fin_month')}: ${fmtMonth(value)}`}
          onClick={() => setYear(isOpen ? null : Number(value.slice(0, 4)))}
          className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 border-x border-stone-200 px-3 text-sm font-semibold transition hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 sm:w-44"
        >
          {fmtMonth(value)}
          <ChevronDown className={cn('h-4 w-4 text-stone-500 transition-transform motion-reduce:transition-none', isOpen && 'rotate-180')} />
        </button>
      </Stepper>
      {isOpen && (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-lg sm:right-auto sm:w-64">
          <div className="mb-1 flex items-center justify-between">
            <button type="button" aria-label={String(year - 1)} className={cn(stepClass, 'rounded-lg')} onClick={() => setYear(year - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold tabular-nums">{year}</span>
            <button type="button" aria-label={String(year + 1)} className={cn(stepClass, 'rounded-lg')} disabled={year >= Number(max.slice(0, 4))} onClick={() => setYear(year + 1)}>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
              const month = `${year}-${String(i + 1).padStart(2, '0')}`;
              return (
                <button
                  key={month}
                  type="button"
                  disabled={month > max}
                  aria-pressed={month === value}
                  onClick={() => {
                    onChange(month);
                    setYear(null);
                    trigger.current?.focus();
                  }}
                  className={cn(
                    'h-10 cursor-pointer rounded-lg text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-default disabled:text-stone-300',
                    month === value ? 'bg-emerald-600 text-white' : 'enabled:hover:bg-stone-100',
                  )}
                >
                  {new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short' })}
                </button>
              );
            })}
          </div>
        </div>
      )}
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
            'min-h-[42px] cursor-pointer rounded-xl border px-2 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 sm:text-sm',
            value === o.value
              ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600'
              : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50',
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

/** Small action on a row. The label is read out and shown on hover. */
export function IconAction({ icon: Icon, label, danger, onClick }: { icon: React.ElementType; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-stone-500 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
        danger ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-stone-100 hover:text-stone-900',
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

/** Shows loading, error or empty states around loaded data. */
export function Loaded({ load, children }: { load: { data: any; error: string | null; loading?: boolean; reload: () => void }; children: React.ReactNode }) {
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
      <div role="status" aria-label={t('fin_loading')} className="space-y-4">
        <div className="skeleton-shimmer h-36 rounded-2xl" />
        <div className="skeleton-shimmer h-64 rounded-2xl" />
      </div>
    );
  }
  // While another month loads, the old numbers are faded so they are not read as the new ones
  return (
    <div aria-busy={load.loading} className={cn('space-y-4 transition-opacity', load.loading && 'opacity-50')}>
      {children}
    </div>
  );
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

  // The page behind stays still, and focus returns to the button that opened the dialog
  // The opener is read while rendering, because a field with autoFocus takes the focus before effects run
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [opener]);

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
          'flex max-h-[94dvh] w-full flex-col rounded-t-2xl bg-white text-stone-900 shadow-2xl sm:rounded-2xl',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <h3 className="min-w-0 break-words font-heading text-lg font-semibold">{title}</h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label={t('common_close')} className="-mr-2 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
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
