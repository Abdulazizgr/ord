import React from 'react';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { fmt } from './shared';

// The torn end of a till slip
const TORN = 'conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 16px 100%';

/** A sum written as a till slip. Each money page has one, for the amount that matters most there. */
export function Slip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="drop-shadow-[0_1px_2px_rgba(28,25,23,0.18)]">
      <div className="rounded-t-2xl bg-white px-5 pb-7 pt-4" style={{ mask: TORN, WebkitMask: TORN }}>
        {children}
      </div>
    </section>
  );
}

export function SlipLine({ label, value, minus, signed }: { label: string; value?: number | string; minus?: boolean; signed?: boolean }) {
  const sign = typeof value !== 'number' || value === 0 ? '' : minus || value < 0 ? '− ' : signed ? '+ ' : '';
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="min-w-0 text-stone-600">{label}</dt>
      <dd className="shrink-0 font-bold tabular-nums text-stone-900">{value === undefined ? '…' : typeof value === 'string' ? value : `${sign}${fmt(Math.abs(value))}`}</dd>
    </div>
  );
}

export function SlipTotal({ label, detail, value, bad, minor }: { label: string; detail?: string; value?: number; bad?: boolean; minor?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn('flex items-baseline justify-between gap-4 pt-3', minor ? 'border-t border-stone-300' : 'border-t-2 border-stone-900')}>
      <dt className="min-w-0 font-bold text-stone-900">
        {label}
        {detail && <span className="block text-[13px] font-medium text-stone-600">{detail}</span>}
      </dt>
      <dd className={cn('whitespace-nowrap font-heading font-bold tabular-nums', minor ? 'text-xl' : 'text-3xl', bad ? 'text-[#C11221]' : minor ? 'text-stone-900' : 'text-emerald-800')}>
        {value === undefined ? '…' : fmt(value).replace('-', '−')}
        <span className="ml-1.5 text-sm font-semibold">{t('fin_etb')}</span>
      </dd>
    </div>
  );
}
