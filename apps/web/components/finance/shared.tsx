'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Ban, ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchApi } from '@/lib/api';
import { useTranslation } from '@/lib/i18n';
import { serverMessageAm } from '@/lib/server-messages';
import { useAppStore } from '@/lib/store';
import { useModalBackHandler } from '@/lib/useModalBackHandler';
import { cn } from '@/lib/utils';

export const useIsOwner = () => useAppStore((s) => s.currentUser?.role) === 'OWNER';

export const send = (path: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown = {}) =>
  fetchApi(path, { method, body: JSON.stringify(body) });

/** Turns an error into words the user can act on, in their language. */
function useErrorText() {
  const { t, lang } = useTranslation();
  return (e: unknown, saving = false) => {
    // fetch throws a TypeError when the server cannot be reached
    if (e instanceof TypeError) return t(saving ? 'fin_offline_saving' : 'fin_offline');
    const message = String((e as Error)?.message ?? e);
    return lang === 'am' ? serverMessageAm(message) : message;
  };
}

/**
 * Loads a path, again when it changes and when the user comes back to the page.
 * When a refresh fails, the figures already shown stay, and `stale` is true.
 */
export function useLoad<T = any>(path: string) {
  const errorText = useErrorText();
  const [state, setState] = useState<{ data: T | null; of: string | null; failed: unknown; loading: boolean }>({ data: null, of: null, failed: null, loading: true });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fetchApi(path);
      if (request === latest.current) setState({ data, of: path, failed: null, loading: false });
    } catch (e) {
      if (request === latest.current) setState((s) => ({ data: s.of === path ? s.data : null, of: s.of, failed: e, loading: false }));
    }
  }, [path]);
  useEffect(() => {
    reload();
    const onVisible = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      latest.current++; // An answer that arrives after this is ignored
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload]);
  const { data, failed, loading } = state;
  return { data, loading, reload, error: failed && !data ? errorText(failed) : null, stale: !!failed && !!data };
}

/** Shown above figures that could not be refreshed. */
export function StaleNote({ load }: { load: { stale: boolean; reload: () => void } }) {
  const { t } = useTranslation();
  if (!load.stale) return null;
  return (
    <p role="status" className="mb-4 flex flex-wrap items-center justify-between gap-x-4 rounded-2xl bg-amber-50 px-4 py-1.5 text-sm font-semibold text-amber-900">
      {t('fin_stale')}
      <button type="button" onClick={load.reload} className={cn('min-h-[40px] cursor-pointer rounded-lg underline underline-offset-4', focusRing)}>
        {t('fin_retry')}
      </button>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Formatting. All dates use Addis Ababa time, like the server.
// ---------------------------------------------------------------------------
const TZ = 'Africa/Addis_Ababa';
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const toNumber = (v: string) => (v.trim() === '' ? 0 : Number(v));
export const fmt = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
export const dayKey = (d: string | Date = new Date()) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
export const shiftDay = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

/** Today, Yesterday, or a date such as "Tue 29 Dec". */
export function useDayLabel() {
  const { t, lang } = useTranslation();
  return (day: string, asDate = false) => {
    const today = dayKey();
    if (!asDate && day === today) return t('fin_today');
    if (!asDate && day === shiftDay(today, -1)) return t('fin_yesterday');
    return new Date(`${day}T12:00:00Z`).toLocaleDateString(lang === 'am' ? 'am' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    });
  };
}

export function Money({ value, className }: { value: number; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cn('whitespace-nowrap tabular-nums', className)}>
      {fmt(value)} <span className="text-[max(0.7em,11px)] font-semibold">{t('fin_etb')}</span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Form parts. Text is 16px on phones, so iOS does not zoom into a field.
// ---------------------------------------------------------------------------
export const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
export const inputClass =
  'h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base font-semibold text-stone-900 placeholder:font-medium placeholder:text-stone-500 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 sm:h-10 sm:text-sm';

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[13px] font-bold text-stone-700">{label}</span>
      {children}
    </label>
  );
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={cn('relative block min-w-0', className)}>
      <select {...props} className={cn(inputClass, 'cursor-pointer appearance-none truncate pr-9')} />
      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" />
    </span>
  );
}

export function MoneyInput({ onChange, className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { onChange: (v: string) => void }) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="0.01"
      placeholder="0"
      autoComplete="off"
      onWheel={(e) => e.currentTarget.blur()}
      {...props}
      onChange={(e) => onChange(e.target.value)}
      className={cn(inputClass, 'tabular-nums', className)}
    />
  );
}

// Set by the open dialog. True when it wants to ask before closing.
let holdOpen: (() => boolean) | null = null;

/** The phone's Back button closes the dialog, but asks first when something was typed. */
export const useDialogBack = (isOpen: boolean, onClose: () => void) =>
  useModalBackHandler(isOpen, () => {
    if (holdOpen?.()) return false;
    onClose();
  });

/**
 * A dialog with a form. onSubmit saves; the dialog shows any error and closes on success.
 * The page that opens it calls useDialogBack, so the phone's Back button closes it.
 * hint says what is still missing. summary repeats, next to the button, what is about to be saved.
 */
export function FormModal({
  title,
  submitLabel,
  danger,
  wide,
  disabled,
  hint,
  summary,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  submitLabel: string;
  danger?: boolean;
  wide?: boolean;
  disabled?: boolean;
  hint?: string | false | null;
  summary?: React.ReactNode;
  onClose: () => void;
  /** Leave out for a dialog that saves each change by itself */
  onSubmit?: () => Promise<unknown>;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const [asking, setAsking] = useState(false);
  const errorText = useErrorText();
  const box = useRef<HTMLFormElement>(null);

  // The opener is read while rendering, because a field with autoFocus takes the focus before effects run
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, [opener]);

  // Typed text is not thrown away by a wrong tap
  const mustAsk = !!onSubmit && typed && !danger;
  const tryClose = () => {
    if (saving) return;
    if (mustAsk && !asking) setAsking(true);
    else onClose();
  };
  useEffect(() => {
    holdOpen = () => {
      if (!saving && (!mustAsk || asking)) return false;
      if (!saving) setAsking(true);
      return true;
    };
    return () => {
      holdOpen = null;
    };
  }, [saving, mustAsk, asking]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') asking ? setAsking(false) : tryClose();
    if (e.key !== 'Tab' || !box.current) return;
    // Tab stays inside the dialog
    const items = Array.from(box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)'));
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge || (e.shiftKey && document.activeElement === box.current)) {
      e.preventDefault();
      (e.shiftKey ? items[items.length - 1] : items[0])?.focus();
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || disabled) return;
    if (!onSubmit) return onClose();
    setSaving(true);
    setError(null);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(errorText(err, true));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4" onKeyDown={onKeyDown}>
      <form
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={submit}
        onChange={() => {
          setTyped(true);
          setAsking(false);
        }}
        className={cn('flex max-h-[94dvh] w-full flex-col rounded-t-3xl bg-white text-stone-900 shadow-2xl focus:outline-none sm:rounded-3xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
          <h2 className="min-w-0 break-words font-heading text-xl font-bold">{title}</h2>
          <button type="button" onClick={tryClose} disabled={saving} aria-label={t('common_close')} className={cn('-mr-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100', focusRing)}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-3">{children}</div>
        <div className="space-y-3 px-5 pb-5 pt-3">
          {error && (
            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">
              {error}
            </p>
          )}
          {asking ? (
            <div role="alertdialog" aria-label={t('fin_discard_q')} className="space-y-3">
              <p className="text-sm font-bold">{t('fin_discard_q')}</p>
              <div className="flex gap-2">
                <Button key="keep" type="button" size="lg" variant="secondary" autoFocus className="flex-1 !text-sm" onClick={() => setAsking(false)}>
                  {t('fin_keep_editing')}
                </Button>
                <Button key="discard" type="button" size="lg" variant="destructive" className="flex-1 !text-sm" onClick={onClose}>
                  {t('fin_discard')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {disabled && hint ? (
                <p role="status" className="text-[13px] font-semibold text-stone-600">
                  {hint}
                </p>
              ) : (
                summary
              )}
              <div className="flex gap-2">
                {onSubmit && (
                  <Button key="cancel" type="button" size="lg" variant="secondary" className="flex-1 !text-sm" onClick={tryClose} disabled={saving}>
                    {danger ? t('fin_keep') : t('common_cancel')}
                  </Button>
                )}
                <Button key="save" type="submit" size="lg" className="flex-1 !text-sm" variant={danger ? 'destructive' : 'primary'} disabled={saving || disabled}>
                  {saving ? t('fin_saving') : submitLabel}
                </Button>
              </div>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

export function CancelButton({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cn('-my-1.5 -mr-2 flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-[13px] font-bold text-stone-600 transition hover:bg-rose-50 hover:text-rose-700 sm:h-10 sm:w-10 sm:px-0', focusRing)}>
      <Ban aria-hidden className="h-4 w-4" />
      <span className="sm:hidden">{t('fin_cancel_record')}</span>
    </button>
  );
}

/** Cancelling always needs a reason, because the old record stays in the list. */
export function CancelModal({ title, name, amount, hint, path, onClose, onDone }: { title: string; name: string; amount: number; hint: string; path: string; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  return (
    <FormModal
      danger
      title={title}
      submitLabel={title}
      disabled={!reason.trim()}
      hint={t('fin_need_reason')}
      onClose={onClose}
      onSubmit={async () => {
        await send(path, 'POST', { reason });
        onDone();
      }}
    >
      <p className="flex items-baseline justify-between gap-4 font-bold">
        <span className="min-w-0 break-words">{name}</span>
        <Money value={amount} />
      </p>
      <p className="text-sm text-stone-600">{hint}</p>
      <Field label={t('fin_reason')}>
        <input autoFocus className={inputClass} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('fin_reason_ph')} />
      </Field>
    </FormModal>
  );
}

/** A short message at the bottom of the page, such as "Expense saved". */
export function useToast() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 3000);
    return () => clearTimeout(timer);
  }, [message]);
  const toast = (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
      {message && <p className="rounded-xl bg-stone-900 px-4 py-3 text-sm font-bold text-white shadow-lg">{message}</p>}
    </div>
  );
  return [toast, setMessage] as const;
}

/** Split into days, keeping the order. */
export function byDay<T extends { date: string }>(rows: T[]) {
  const days: [string, T[]][] = [];
  for (const r of rows) {
    const day = dayKey(r.date);
    if (days[days.length - 1]?.[0] !== day) days.push([day, []]);
    days[days.length - 1][1].push(r);
  }
  return days;
}

export function ListSkeleton() {
  const { t } = useTranslation();
  return (
    <div role="status" aria-label={t('fin_loading')} className="space-y-3 p-5">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="skeleton-shimmer h-14 rounded-xl" />
      ))}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm font-semibold text-rose-700">
      <AlertCircle aria-hidden className="h-6 w-6" />
      {message}
      <Button variant="secondary" onClick={onRetry}>
        {t('fin_retry')}
      </Button>
    </div>
  );
}

export const sumActive = <T extends { cancelledAt: string | null }>(rows: T[], amount: (row: T) => number) =>
  round2(rows.reduce((sum, r) => sum + (r.cancelledAt ? 0 : amount(r)), 0));

/** Tabs inside a page. */
export function Tabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: { value: NoInfer<T>; label: string }[]; value: T; onChange: (v: NoInfer<T>) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-2xl bg-stone-200/70 p-1 sm:w-fit">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-pressed={value === tab.value}
          onClick={() => onChange(tab.value)}
          className={cn(
            'min-h-[40px] min-w-0 flex-1 cursor-pointer rounded-xl px-3 text-sm font-bold transition sm:flex-none sm:px-5',
            focusRing,
            value === tab.value ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
