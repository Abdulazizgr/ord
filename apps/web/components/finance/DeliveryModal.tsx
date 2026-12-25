'use client';

import React, { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import {
  Choice,
  Field,
  FormModal,
  FundingSource,
  Loaded,
  Money,
  MoneyInput,
  defaultFunding,
  fmt,
  inputClass,
  post,
  round2,
  toFunding,
  toNumber,
  todayKey,
  useIsOwner,
  useLoad,
} from './shared';

interface Unit {
  id: string;
  symbol: string;
  factor: number;
}
interface Item {
  id: string;
  name: string;
  baseUnitId: string; // The unit shown on the Stock page
  costPerBaseUnit: number;
  units: Unit[];
}
interface Line {
  key: number;
  item: Item | null; // Null until an item is chosen
  quantity: string;
  price: string;
}

const emptyLine = (key: number): Line => ({ key, item: null, quantity: '', price: '' });

const NEW = '__new__';
const MARKET = '__market__';

/** Goods received from a supplier, or bought at the market without one. */
export function DeliveryModal({
  supplierId,
  market,
  onClose,
  onSaved,
}: {
  supplierId?: string;
  market?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const isOwner = useIsOwner();
  const items = useLoad<Item[]>('/finance/items');
  const suppliers = useLoad<any[]>('/finance/suppliers');

  const [supplier, setSupplier] = useState(supplierId ?? (market ? MARKET : ''));
  const [newSupplier, setNewSupplier] = useState({ name: '', phone: '' });
  const [store, setStore] = useState<'MAIN_STORE' | 'KITCHEN_STORE'>('MAIN_STORE');
  const [lines, setLines] = useState<Line[]>([emptyLine(0)]);
  const nextKey = useRef(1);
  const [paid, setPaid] = useState('');
  const [funding, setFunding] = useState(defaultFunding);
  const [dueDate, setDueDate] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(todayKey());

  const total = round2(lines.reduce((s, l) => s + toNumber(l.price), 0));
  const isMarket = supplier === MARKET;
  const paidNow = isMarket ? total : toNumber(paid);
  const credit = round2(total - paidNow);

  const change = (key: number, patch: Partial<Line>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const chooseItem = (key: number, id: string) => {
    const item = items.data?.find((i) => i.id === id);
    if (item) change(key, { item });
  };
  const addLine = () => setLines((prev) => [...prev, emptyLine(nextKey.current++)]);

  const ready =
    lines.every((l) => l.item && toNumber(l.quantity) > 0 && toNumber(l.price) > 0) &&
    credit >= 0 &&
    supplier !== '' &&
    (supplier !== NEW || newSupplier.name.trim() !== '');

  const submit = async () => {
    let id: string | null = isMarket ? null : supplier;
    if (supplier === NEW) {
      const created = await post('/finance/suppliers', newSupplier);
      // Keep the created supplier selected, so trying again does not create it twice
      id = created.id;
      await suppliers.reload();
      setSupplier(created.id);
    }
    await post('/finance/deliveries', {
      supplierId: id,
      store,
      invoiceNumber,
      notes,
      date,
      dueDate: credit > 0 ? dueDate || null : null,
      funding: toFunding(funding, paidNow, isOwner),
      items: lines.map((l) => ({
        ingredientId: l.item!.id,
        unitId: l.item!.baseUnitId,
        quantity: toNumber(l.quantity),
        totalCost: toNumber(l.price),
      })),
    });
    onSaved();
  };

  return (
    <FormModal wide title={t('fin_receive')} disabled={!ready} onClose={onClose} onSubmit={submit}>
      <Loaded load={{ data: items.data && suppliers.data, error: items.error || suppliers.error, reload: () => { items.reload(); suppliers.reload(); } }}>
        <Field label={t('fin_supplier')}>
          <select className={inputClass} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="" disabled>
              {t('fin_choose_supplier')}
            </option>
            {suppliers.data?.filter((s) => s.isActive).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={NEW}>+ {t('fin_new_supplier')}</option>
            <option value={MARKET}>{t('fin_no_supplier')}</option>
          </select>
        </Field>
        {supplier === NEW && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('fin_name')}>
              <input autoFocus className={inputClass} value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} />
            </Field>
            <Field label={`${t('fin_phone')} (${t('fin_optional')})`}>
              <input className={inputClass} inputMode="tel" value={newSupplier.phone} onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })} />
            </Field>
          </div>
        )}

        <div>
          <span className="mb-1 block text-xs font-bold text-stone-600">{t('fin_store')}</span>
          <Choice
            value={store}
            onChange={setStore}
            options={[
              { value: 'MAIN_STORE', label: t('fin_main') },
              { value: 'KITCHEN_STORE', label: t('fin_kitchen') },
            ]}
          />
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-bold text-stone-600">{t('fin_items')}</span>
          {lines.map((l, index) => {
            const unit = l.item?.units.find((u) => u.id === l.item!.baseUnitId);
            const large = l.item?.units[0]; // kg or litre; easier to check than grams
            const qty = toNumber(l.quantity);
            const price = toNumber(l.price);
            const last = l.item && large ? l.item.costPerBaseUnit * large.factor : 0;
            // An item chosen on another line cannot be chosen again
            const options = (items.data ?? []).filter((i) => !lines.some((other) => other.key !== l.key && other.item?.id === i.id));
            return (
              <div key={l.key} className="rounded-2xl border border-stone-200 bg-stone-50 p-3">
                <div className="mb-3 flex items-center gap-2">
                  <select
                    aria-label={`${t('fin_item')} ${index + 1}`}
                    autoFocus={index > 0 && !l.item}
                    className={`${inputClass} min-w-0 flex-1`}
                    value={l.item?.id ?? ''}
                    onChange={(e) => chooseItem(l.key, e.target.value)}
                  >
                    <option value="" disabled>
                      {t('fin_choose_item')}
                    </option>
                    {options.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      aria-label={`${t('common_remove')} ${l.item?.name ?? `${t('fin_item')} ${index + 1}`}`}
                      onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                      className="shrink-0 cursor-pointer rounded-lg p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={t('fin_quantity')}>
                    <div className="flex gap-1.5">
                      <MoneyInput step="any" value={l.quantity} onChange={(quantity) => change(l.key, { quantity })} placeholder="0" />
                      {unit && <span className="flex h-10 min-w-[48px] shrink-0 items-center justify-center rounded-xl bg-stone-200 px-3 text-sm font-black text-stone-700">{unit.symbol}</span>}
                    </div>
                  </Field>
                  <Field label={`${t('fin_total_price')} (${t('fin_etb')})`}>
                    <MoneyInput value={l.price} onChange={(p) => change(l.key, { price: p })} placeholder="0" />
                  </Field>
                </div>
                {unit && large && (
                  <p className="mt-1.5 text-xs font-medium text-stone-500">
                    {qty > 0 && large.id !== unit.id && (
                      <strong className="text-stone-800">
                        {qty.toLocaleString('en-US')} {unit.symbol} = {(qty / large.factor).toLocaleString('en-US', { maximumFractionDigits: 3 })} {large.symbol}
                        {price > 0 && ' · '}
                      </strong>
                    )}
                    {qty > 0 && price > 0 && (
                      <strong className="text-stone-800">
                        {fmt((price / qty) * large.factor)} {t('fin_etb')} / {large.symbol}
                      </strong>
                    )}{' '}
                    {last > 0 && `(${t('fin_last_price')}: ${fmt(last)} / ${large.symbol})`}
                  </p>
                )}
              </div>
            );
          })}
          <Button type="button" variant="secondary" className="w-full" disabled={lines.some((l) => !l.item) || lines.length >= (items.data?.length ?? 0)} onClick={addLine}>
            <Plus className="h-4 w-4" /> {t('fin_add_item')}
          </Button>
        </div>

        <div className="flex items-center justify-between rounded-2xl bg-stone-100 px-4 py-3">
          <span className="text-sm font-bold text-stone-600">{t('fin_total')}</span>
          <Money value={total} className="text-lg font-black" />
        </div>

        {!isMarket && total > 0 && (
          <div className="space-y-2">
            <Field label={`${t('fin_paid_now')} (${t('fin_etb')})`}>
              <MoneyInput value={paid} max={total} onChange={setPaid} placeholder="0" />
            </Field>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <button type="button" onClick={() => setPaid(String(total))} className="cursor-pointer rounded-lg bg-stone-100 px-3 py-1.5 hover:bg-stone-200">
                {t('fin_pay_full')}
              </button>
              <button type="button" onClick={() => setPaid('')} className="cursor-pointer rounded-lg bg-stone-100 px-3 py-1.5 hover:bg-stone-200">
                {t('fin_nothing')}
              </button>
              {credit > 0 && (
                <span className="ml-auto text-rose-700">
                  {t('fin_becomes_credit')}: <Money value={credit} />
                </span>
              )}
            </div>
          </div>
        )}
        {paidNow > 0 && <FundingSource total={paidNow} value={funding} onChange={setFunding} />}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!isMarket && credit > 0 && (
            <Field label={`${t('fin_due_date')} (${t('fin_optional')})`}>
              <input type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          )}
          {isOwner && (
            <Field label={t('fin_date')}>
              <input type="date" required className={inputClass} max={todayKey()} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          )}
          <Field label={`${t('fin_invoice')} (${t('fin_optional')})`}>
            <input className={inputClass} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
          </Field>
          <Field label={t('fin_notes')}>
            <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </Loaded>
    </FormModal>
  );
}
