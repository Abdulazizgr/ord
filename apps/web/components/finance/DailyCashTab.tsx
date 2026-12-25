'use client';

import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  Empty,
  Field,
  FormModal,
  Loaded,
  Money,
  MoneyInput,
  Panel,
  Pill,
  ReasonModal,
  fmt,
  fmtTime,
  inputClass,
  post,
  round2,
  toNumber,
  todayKey,
  useIsOwner,
  useLoad,
  useNotify,
} from './shared';

type Dialog = 'opening' | 'close' | 'tips' | { cancel: string } | null;

export function DailyCashTab() {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const notify = useNotify();
  const [date, setDate] = useState(todayKey());
  const [dialog, setDialog] = useState<Dialog>(null);
  const load = useLoad(`/finance/cash?date=${date}`);
  const day = load.data;
  const canChange = day && !day.closed && (day.isToday || isOwner);
  const saved = (next: any) => {
    load.setData(next);
    notify(t('fin_saved'));
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input type="date" aria-label={t('fin_date')} className={cn(inputClass, '!w-auto')} max={todayKey()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        {canChange && (
          <div className="flex flex-wrap gap-2">
            {day.isToday && (
              <Button variant="secondary" onClick={() => setDialog('tips')}>
                {t('fin_give_tips')}
              </Button>
            )}
            <Button onClick={() => setDialog(day.openingEntered ? 'close' : 'opening')}>
              {day.openingEntered ? t('fin_close_day') : t('fin_opening')}
            </Button>
          </div>
        )}
      </div>

      <Loaded load={load}>
        {day && (
          <>
            {canChange && !day.openingEntered && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-900">
                <span>
                  {t('fin_opening_missing')}
                  <span className="block text-xs font-medium">{t('fin_opening_hint')}</span>
                </span>
                <Button variant="secondary" onClick={() => setDialog('opening')}>
                  {t('fin_enter')}
                </Button>
              </div>
            )}
            {day.closed && (
              <Panel className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <span className="flex items-center gap-2 text-sm font-bold">
                  <Lock className="h-4 w-4 text-stone-500" />
                  {t('fin_closed_by')} {day.closed.byName}, {fmtTime(day.closed.at)}
                </span>
                <span className="text-sm">
                  {t('fin_counted')}: <Money value={day.closed.counted} className="font-black" />
                </span>
                <DifferencePill value={day.closed.difference} />
                {day.closed.notes && <span className="text-xs text-stone-500">{day.closed.notes}</span>}
                {isOwner && (
                  <Button variant="secondary" size="sm" className="ml-auto" onClick={() => post('/finance/cash/reopen', { date }).then(saved, (e) => notify(e.message, 'error'))}>
                    {t('fin_reopen')}
                  </Button>
                )}
              </Panel>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
              <Panel className="self-start lg:col-span-2">
                <dl className="space-y-3 text-sm font-semibold">
                  <Row
                    label={
                      <>
                        {t('fin_opening')}{' '}
                        {canChange && day.openingEntered && (
                          <button onClick={() => setDialog('opening')} className="ml-1 inline-flex h-7 cursor-pointer items-center rounded-lg border border-stone-200 bg-stone-100 px-2.5 text-xs font-bold text-stone-800 transition hover:bg-stone-200">
                            {t('fin_change')}
                          </button>
                        )}
                      </>
                    }
                    value={day.openingCash}
                  />
                  <Row label={t('fin_cash_sales')} value={day.cashSales} sign="+" />
                  {day.cashTips > 0 && <Row label={t('fin_cash_tips')} value={day.cashTips} sign="+" />}
                  <Row label={t('fin_paid_out')} value={day.paidOut} sign="−" />
                  {day.tipsPaid > 0 && <Row label={t('fin_tips_given')} value={day.tipsPaid} sign="−" />}
                </dl>
                <div className="mt-4 border-t border-stone-200 pt-4">
                  <div className="text-xs font-bold text-stone-500">{t('fin_expected')}</div>
                  <Money value={day.expected} className={cn('text-3xl font-black', day.expected < 0 ? 'text-rose-700' : 'text-emerald-800')} />
                </div>
                {(day.mobileSales > 0 || day.bankSales > 0 || day.otherTips > 0) && (
                  <dl className="mt-4 space-y-2 rounded-2xl bg-stone-50 p-3 text-xs font-semibold text-stone-600">
                    <div className="font-bold text-stone-800">{t('fin_not_cash')}</div>
                    {day.mobileSales > 0 && <Row label={t('fin_mobile')} value={day.mobileSales} />}
                    {day.bankSales > 0 && <Row label={t('fin_bank')} value={day.bankSales} />}
                    {day.otherTips > 0 && <Row label={t('fin_other_tips')} value={day.otherTips} />}
                  </dl>
                )}
              </Panel>

              <Panel className="lg:col-span-3">
                <h3 className="mb-2 text-sm font-black">{t('fin_money_taken')}</h3>
                {day.movements.length === 0 && <Empty>{t('fin_none_taken')}</Empty>}
                <ul className="divide-y divide-stone-100">
                  {day.movements.map((m: any) => (
                    <li key={m.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold">{m.kind === 'EXPENSE' ? t(`fin_cat_${m.description}`, m.description) : m.description || t(`fin_kind_${m.kind}`)}</div>
                        <div className="text-xs font-medium text-stone-500">
                          {t(`fin_kind_${m.kind}`)} · {m.recordedByName} · {fmtTime(m.date)}
                        </div>
                      </div>
                      <Money value={m.amount} className="text-sm font-black" />
                      {m.kind === 'TIP_PAYOUT' && canChange && (
                        <button aria-label={t('fin_cancel_entry')} title={t('fin_cancel_entry')} onClick={() => setDialog({ cancel: m.id })} className="cursor-pointer rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600">
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </>
        )}
      </Loaded>

      {day && dialog === 'opening' && <OpeningModal day={day} onClose={() => setDialog(null)} onSaved={saved} />}
      {day && dialog === 'close' && <CloseModal day={day} onClose={() => setDialog(null)} onSaved={saved} />}
      {day && dialog === 'tips' && <TipsModal day={day} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog && typeof dialog === 'object' && (
        <ReasonModal
          title={t('fin_cancel_entry')}
          path={`/finance/cash/tips/${dialog.cancel}/cancel`}
          onClose={() => setDialog(null)}
          onDone={() => {
            load.reload();
            notify(t('fin_cancelled'));
          }}
        />
      )}
    </>
  );
}

function Row({ label, value, sign }: { label: React.ReactNode; value: number; sign?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-stone-600">{label}</dt>
      <dd className="font-black tabular-nums">
        {sign} {fmt(value)}
      </dd>
    </div>
  );
}

function DifferencePill({ value }: { value: number }) {
  const { t } = useTranslation();
  if (value === 0) return <Pill tone="green">{t('fin_matches')}</Pill>;
  return (
    <Pill tone={value < 0 ? 'red' : 'amber'}>
      {fmt(Math.abs(value))} {t('fin_etb')} {value < 0 ? t('fin_short') : t('fin_over')}
    </Pill>
  );
}

function OpeningModal({ day, onClose, onSaved }: { day: any; onClose: () => void; onSaved: (d: any) => void }) {
  const { t } = useTranslation();
  const [cash, setCash] = useState(day.openingEntered ? String(day.openingCash) : day.suggestedOpening !== null ? String(day.suggestedOpening) : '');
  return (
    <FormModal title={t('fin_opening')} disabled={cash === ''} onClose={onClose} onSubmit={async () => onSaved(await post('/finance/cash/opening', { date: day.date, openingCash: toNumber(cash) }))}>
      <Field label={`${t('fin_amount')} (${t('fin_etb')})`} hint={day.suggestedOpening !== null ? `${t('fin_opening_last')}: ${fmt(day.suggestedOpening)}` : t('fin_opening_hint')}>
        <MoneyInput autoFocus value={cash} onChange={setCash} />
      </Field>
    </FormModal>
  );
}

function CloseModal({ day, onClose, onSaved }: { day: any; onClose: () => void; onSaved: (d: any) => void }) {
  const { t } = useTranslation();
  const [cash, setCash] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <FormModal
      title={t('fin_close_day')}
      submitLabel={t('fin_close_day')}
      disabled={cash === ''}
      onClose={onClose}
      onSubmit={async () => onSaved(await post('/finance/cash/close', { date: day.date, countedCash: toNumber(cash), notes }))}
    >
      <p className="text-sm font-medium text-stone-600">{t('fin_close_hint')}</p>
      <Field label={`${t('fin_counted')} (${t('fin_etb')})`}>
        <MoneyInput autoFocus value={cash} onChange={setCash} />
      </Field>
      {cash !== '' && (
        <div className="flex items-center justify-between rounded-2xl bg-stone-100 px-4 py-3 text-sm font-bold">
          <span>
            {t('fin_expected')}: {fmt(day.expected)}
          </span>
          <DifferencePill value={round2(toNumber(cash) - day.expected)} />
        </div>
      )}
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormModal>
  );
}

function TipsModal({ day, onClose, onSaved }: { day: any; onClose: () => void; onSaved: (d: any) => void }) {
  const { t } = useTranslation();
  const left = Math.max(0, round2(day.cashTips - day.tipsPaid));
  const [amount, setAmount] = useState(left > 0 ? String(left) : '');
  const [notes, setNotes] = useState('');
  return (
    <FormModal title={t('fin_give_tips')} disabled={toNumber(amount) <= 0} onClose={onClose} onSubmit={async () => onSaved(await post('/finance/cash/tips', { amount: toNumber(amount), notes }))}>
      <Field label={`${t('fin_amount')} (${t('fin_etb')})`} hint={`${t('fin_cash_tips')}: ${fmt(left)}`}>
        <MoneyInput autoFocus value={amount} onChange={setAmount} />
      </Field>
      <Field label={t('fin_notes')}>
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </FormModal>
  );
}
