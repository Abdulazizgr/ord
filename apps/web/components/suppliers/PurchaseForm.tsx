'use client';

import React, { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { chip, usePaidFrom } from '@/components/finance/PaidFrom';
import { ItemPicker } from '@/components/finance/ItemPicker';
import {
  Field,
  FormModal,
  ListSkeleton,
  LoadError,
  Money,
  MoneyInput,
  Select,
  dayKey,
  fmt,
  focusRing,
  inputClass,
  round2,
  send,
  toNumber,
  useIsOwner,
  useLoad,
} from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { Supplier } from './types';

interface Item {
  id: string;
  name: string;
  counted: boolean;
  costPerBaseUnit: number;
  units: { id: string; symbol: string; factor: number }[]; // Largest first
}
interface Line {
  key: number;
  itemId: string;
  unitId: string; // Empty = the largest unit of the item
  quantity: string;
  price: string;
}
export interface PurchaseStart {
  supplierId?: string;
  store?: 'MAIN_STORE' | 'KITCHEN_STORE';
  line?: Partial<Omit<Line, 'key'>>;
}

const NEW = 'new';
const NONE = 'none';

/** Everything bought for stock goes through here: from Suppliers, Add stock and a new stock item. */
export function PurchaseForm({ start, onClose, onSaved }: { start?: PurchaseStart; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const items = useLoad<Item[]>('/purchases/items');
  const suppliers = useLoad<Supplier[]>('/suppliers');
  const nextKey = useRef(1);

  const [supplier, setSupplier] = useState(start?.supplierId ?? '');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [store, setStore] = useState(start?.store ?? 'MAIN_STORE');
  const [lines, setLines] = useState<Line[]>([{ itemId: '', unitId: '', quantity: '', price: '', ...start?.line, key: 0 }]);
  const [paying, setPaying] = useState<'ALL' | 'PART' | 'NOTHING'>('ALL');
  const [part, setPart] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(dayKey());

  const withoutSupplier = supplier === NONE;
  const lineTotal = (l: Line) => round2(toNumber(l.quantity) * toNumber(l.price));
  const total = round2(lines.reduce((sum, l) => sum + lineTotal(l), 0));
  const paid = withoutSupplier || paying === 'ALL' ? total : paying === 'NOTHING' ? 0 : round2(toNumber(part));
  const credit = round2(total - paid);
  const partWrong = !withoutSupplier && paying === 'PART' && total > 0 && (paid <= 0 || credit <= 0);
  const paidFrom = usePaidFrom(paid, date);

  const itemOf = (l: Line) => items.data?.find((i) => i.id === l.itemId);
  const unitOf = (l: Line) => itemOf(l)?.units.find((u) => u.id === l.unitId) ?? itemOf(l)?.units[0];
  const change = (key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const ready =
    !!supplier && (supplier !== NEW || !!newName.trim()) && !!date && lines.every((l) => l.itemId && lineTotal(l) > 0) && !partWrong && (paid === 0 || paidFrom.valid);

  // What to do next, in the order of the form
  const hint = !supplier
    ? t('fin_need_supplier')
    : supplier === NEW && !newName.trim()
      ? t('fin_need_name')
      : lines.some((l) => !l.itemId)
        ? t('fin_need_item')
        : lines.some((l) => !(toNumber(l.quantity) > 0))
          ? t('fin_need_quantity')
          : lines.some((l) => !(lineTotal(l) > 0))
            ? t('fin_need_price')
            : partWrong
              ? t(credit < 0 ? 'sup_part_over' : 'sup_part_hint')
              : !date
                ? t('fin_need_date')
                : paid > 0 && paidFrom.hint;

  const submit = async () => {
    let supplierId: string | null = withoutSupplier ? null : supplier;
    if (supplier === NEW) {
      const created = await send('/suppliers', 'POST', { name: newName, phone: newPhone });
      // Stays chosen, so saving again after an error does not add the supplier twice
      supplierId = created.id;
      await suppliers.reload();
      setSupplier(created.id);
    }
    await send('/purchases', 'POST', {
      supplierId,
      store,
      items: lines.map((l) => ({ ingredientId: l.itemId, unitId: unitOf(l)!.id, quantity: toNumber(l.quantity), unitPrice: toNumber(l.price) })),
      paid,
      funding: paid > 0 ? paidFrom.funding : undefined,
      note,
      date,
    });
    onSaved();
  };

  const error = items.error || suppliers.error;
  const loaded = items.data && suppliers.data;
  const summary = (
    <div className="space-y-1">
      {paid > 0 && paidFrom.summary}
      {credit > 0 && (
        <p className="flex justify-between gap-4 text-sm font-semibold text-rose-800">
          {t('sup_becomes_credit')}
          <Money value={credit} className="font-bold" />
        </p>
      )}
    </div>
  );
  return (
    <FormModal wide title={t('sup_new_purchase')} submitLabel={t('sup_save_purchase')} disabled={!loaded || !ready} hint={loaded && hint} summary={summary} onClose={onClose} onSubmit={submit}>
      {error ? (
        <LoadError
          message={error}
          onRetry={() => {
            items.reload();
            suppliers.reload();
          }}
        />
      ) : !loaded ? (
        <ListSkeleton />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('sup_supplier')}>
              <Select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                <option value="" disabled>
                  {t('sup_choose')}
                </option>
                <option value={NONE}>{t('sup_without')}</option>
                <option value={NEW}>{t('sup_new')}</option>
                {suppliers.data!
                  .filter((s) => s.isActive || s.id === supplier)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label={t('sup_store')}>
              <Select value={store} onChange={(e) => setStore(e.target.value as typeof store)}>
                <option value="MAIN_STORE">{t('sup_main')}</option>
                <option value="KITCHEN_STORE">{t('sup_kitchen')}</option>
              </Select>
            </Field>
            {supplier === NEW && (
              <>
                <Field label={t('sup_name')}>
                  <input autoFocus className={inputClass} maxLength={120} value={newName} onChange={(e) => setNewName(e.target.value)} />
                </Field>
                <Field label={t('sup_phone')}>
                  <input type="tel" className={inputClass} maxLength={40} value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
                </Field>
              </>
            )}
          </div>

          <fieldset>
            <legend className="mb-1.5 text-[13px] font-bold text-stone-700">{t('sup_items')}</legend>
            <ul className="divide-y divide-stone-200 rounded-2xl border border-stone-200">
              {lines.map((l) => {
                const item = itemOf(l);
                const unit = unitOf(l);
                const usual = item && unit ? round2(item.costPerBaseUnit * unit.factor) : 0;
                return (
                  <li key={l.key} className="space-y-2 p-3">
                    <div className="flex gap-2">
                      <ItemPicker
                        label={t('sup_item')}
                        value={l.itemId}
                        options={items.data!.filter((i) => i.id === l.itemId || !lines.some((x) => x.itemId === i.id))}
                        onChange={(itemId) => itemId !== l.itemId && change(l.key, { itemId, unitId: '' })}
                      />
                      {lines.length > 1 && (
                        <button
                          type="button"
                          aria-label={`${t('common_remove')}: ${item?.name ?? t('sup_item')}`}
                          onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                          className={cn('flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-stone-500 hover:bg-rose-50 hover:text-rose-700 sm:h-10 sm:w-10', focusRing)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-[1fr_88px] gap-2 sm:grid-cols-[1fr_88px_1fr_110px] sm:items-end">
                      <Field label={t('sup_quantity')}>
                        <MoneyInput step="any" value={l.quantity} onChange={(quantity) => change(l.key, { quantity })} />
                      </Field>
                      <Field label={t('sup_unit')}>
                        <Select value={unit?.id ?? ''} disabled={!item || item.units.length < 2} onChange={(e) => change(l.key, { unitId: e.target.value })}>
                          {!item && <option value="" />}
                          {item?.units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.symbol}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label={unit ? `${t('sup_price_per')} ${unit.symbol}` : t('sup_price')}>
                        <MoneyInput step="any" value={l.price} onChange={(price) => change(l.key, { price })} />
                      </Field>
                      <p className="flex h-11 items-center justify-end self-end font-bold sm:h-10">
                        <Money value={lineTotal(l)} />
                      </p>
                    </div>
                    {usual > 0 && (
                      <p className="text-[13px] text-stone-600">
                        {t('sup_usual')}: {fmt(usual)} / {unit!.symbol}
                      </p>
                    )}
                    {item && !item.counted && <p className="text-[13px] text-stone-600">{t('sup_uncounted')}</p>}
                  </li>
                );
              })}
            </ul>
            <Button type="button" variant="secondary" className="mt-2 h-11 w-full sm:h-10" onClick={() => setLines((all) => [...all, { key: nextKey.current++, itemId: '', unitId: '', quantity: '', price: '' }])}>
              <Plus aria-hidden className="h-4 w-4" /> {t('sup_add_item')}
            </Button>
          </fieldset>

          <p className="flex items-baseline justify-between border-t-2 border-stone-900 pt-3 font-bold">
            {t('sup_total')}
            <Money value={total} className="font-heading text-2xl" />
          </p>

          {supplier && !withoutSupplier && (
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-bold text-stone-700">{t('sup_paid_now')}</legend>
              <div className="grid grid-cols-3 gap-2">
                {([['ALL', 'sup_pay_all'], ['PART', 'sup_pay_part'], ['NOTHING', 'sup_pay_nothing']] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={paying === value} onClick={() => setPaying(value)} className={cn(chip(paying === value), 'px-1')}>
                    {t(label)}
                  </button>
                ))}
              </div>
              {paying === 'PART' && (
                <div className="mt-3">
                  <Field label={`${t('sup_paid_amount')} (${t('fin_etb')})`}>
                    <MoneyInput autoFocus value={part} onChange={setPart} />
                  </Field>
                  {partWrong && (
                    <p role="status" className={cn('mt-2 text-[13px] font-semibold', credit < 0 ? 'text-rose-700' : 'text-stone-600')}>
                      {t(credit < 0 ? 'sup_part_over' : 'sup_part_hint')}
                    </p>
                  )}
                </div>
              )}
              {credit > 0 && !partWrong && (
                <p className="mt-3 flex justify-between rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-800">
                  {t('sup_becomes_credit')}
                  <Money value={credit} />
                </p>
              )}
            </fieldset>
          )}
          {paid > 0 && !partWrong && paidFrom.fields}

          <div className={cn('grid gap-4', isOwner && 'sm:grid-cols-2')}>
            {isOwner && (
              <Field label={t('sup_bought_on')}>
                <input type="date" required className={inputClass} max={dayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            )}
            <Field label={t('exp_note')}>
              <input className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </>
      )}
    </FormModal>
  );
}
