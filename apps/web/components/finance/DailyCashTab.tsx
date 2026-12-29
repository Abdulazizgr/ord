'use client';

import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import {
  COLORS,
  DayPicker,
  Empty,
  Field,
  FormModal,
  IconAction,
  Loaded,
  Money,
  MoneyInput,
  Panel,
  Pill,
  ReasonModal,
  Split,
  Summary,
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
      <DayPicker value={date} onChange={setDate} />

      <Loaded load={load}>
        {day && (
          <>
            <Summary
              label={t('fin_expected')}
              value={day.expected}
              tone={day.expected < 0 ? 'bad' : 'plain'}
              action={
                canChange && (
                  <>
                    {day.isToday && (
                      <Button size="lg" variant="outline" className="bg-white !text-sm" onClick={() => setDialog('tips')}>
                        {t('fin_give_tips')}
                      </Button>
                    )}
                    <Button size="lg" className="!text-sm" onClick={() => setDialog(day.openingEntered ? 'close' : 'opening')}>
                      {day.openingEntered ? t('fin_close_day') : t('fin_enter_opening')}
                    </Button>
                  </>
                )
              }
            >
              {canChange && !day.openingEntered && (
                <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                  <strong className="font-bold">{t('fin_opening_missing')}.</strong> {t('fin_opening_hint')}
                </p>
              )}
              {day.closed && (
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-stone-200 pt-4 text-sm">
                  <span className="font-medium">
                    {t('fin_counted')}: <Money value={day.closed.counted} className="font-bold" />
                  </span>
                  <DifferencePill value={day.closed.difference} />
                  <span className="flex items-center gap-1.5 text-stone-600">
                    <Lock className="h-4 w-4" />
                    {t('fin_closed_by')} {day.closed.byName}, {fmtTime(day.closed.at)}
                  </span>
                  {day.closed.notes && <span className="text-stone-600">{day.closed.notes}</span>}
                  {isOwner && (
                    <Button variant="outline" className="bg-white sm:ml-auto" onClick={() => post('/finance/cash/reopen', { date }).then(saved, (e) => notify(e.message, 'error'))}>
                      {t('fin_reopen')}
                    </Button>
                  )}
                </div>
              )}
            </Summary>

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
              <Panel className="lg:col-span-2">
                <h2 className="mb-4 text-base font-bold">{t('fin_how_counted')}</h2>
                <dl className="space-y-3 text-sm">
                  <Row
                    label={
                      <>
                        {t('fin_opening')}{' '}
                        {canChange && day.openingEntered && (
                          <button onClick={() => setDialog('opening')} className="-my-1 ml-1 cursor-pointer rounded px-1 py-1 font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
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
                  <div className="flex items-baseline justify-between gap-3 border-t-2 border-stone-900 pt-3">
                    <dt className="font-bold">{t('fin_expected')}</dt>
                    <dd className="font-bold tabular-nums">{fmt(day.expected)}</dd>
                  </div>
                </dl>
              </Panel>

              <div className="space-y-4 lg:col-span-3">
                {day.cashSales + day.mobileSales + day.bankSales > 0 && (
                  <Panel>
                    <h2 className="mb-4 text-base font-bold">{t('fin_sold_today')}</h2>
                    <Split
                      segments={[
                        { label: t('fin_in_drawer'), value: day.cashSales, color: COLORS.kept },
                        { label: t('fin_mobile'), value: day.mobileSales, color: COLORS.mobile },
                        { label: t('fin_bank'), value: day.bankSales, color: COLORS.bank },
                      ]}
                    />
                    {day.otherTips > 0 && (
                      <p className="mt-4 border-t border-stone-200 pt-3 text-sm text-stone-600">
                        {t('fin_other_tips')}: <Money value={day.otherTips} className="font-bold text-stone-900" />
                      </p>
                    )}
                  </Panel>
                )}
                <Panel>
                  <h2 className="text-base font-bold">{t('fin_money_taken')}</h2>
                  {day.movements.length === 0 && <Empty>{t('fin_none_taken')}</Empty>}
                  <ul className="mt-1 divide-y divide-stone-200">
                    {day.movements.map((m: any) => (
                      <li key={m.id} className="flex items-center gap-3 py-3 last:pb-0">
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-semibold">{m.kind === 'EXPENSE' ? t(`fin_cat_${m.description}`, m.description) : m.description || t(`fin_kind_${m.kind}`)}</div>
                          <div className="text-[13px] text-stone-600">
                            {t(`fin_kind_${m.kind}`)}, {fmtTime(m.date)}, {t('fin_by')} {m.recordedByName}
                          </div>
                        </div>
                        <Money value={m.amount} className="text-sm font-bold" />
                        {m.kind === 'TIP_PAYOUT' && canChange && <IconAction danger icon={X} label={t('fin_cancel_entry')} onClick={() => setDialog({ cancel: m.id })} />}
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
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
      <dd className="font-semibold tabular-nums">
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
