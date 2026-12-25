'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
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
  costPerBaseUnit: number;
  units: Unit[];
}
interface Line {
  item: Item;
  unitId: string;
  quantity: string;
  price: string;
}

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
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState('');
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

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items.data ?? [])
      .filter((i) => !lines.some((l) => l.item.id === i.id) && i.name.toLowerCase().includes(q))
      .slice(0, 8);
  }, [items.data, lines, search]);

  const addItem = (item: Item) => {
    setLines((prev) => [...prev, { item, unitId: item.units[0].id, quantity: '', price: '' }]);
    setSearch('');
  };
  const change = (id: string, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.item.id === id ? { ...l, ...patch } : l)));

  const ready =
    lines.length > 0 &&
    lines.every((l) => toNumber(l.quantity) > 0 && toNumber(l.price) > 0) &&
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
        ingredientId: l.item.id,
        unitId: l.unitId,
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
          {lines.map((l) => {
            const unit = l.item.units.find((u) => u.id === l.unitId)!;
            const qty = toNumber(l.quantity);
            const price = toNumber(l.price);
            const last = l.item.costPerBaseUnit * unit.factor;
            return (
              <div key={l.item.id} className="rounded-2xl border border-stone-200 bg-stone-50 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold">{l.item.name}</span>
                  <button type="button" aria-label={`${t('common_remove')} ${l.item.name}`} onClick={() => setLines(lines.filter((x) => x !== l))} className="cursor-pointer rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label={t('fin_quantity')}>
                    <div className="flex gap-1.5">
                      <MoneyInput step="any" value={l.quantity} onChange={(quantity) => change(l.item.id, { quantity })} placeholder="0" />
                      <select aria-label="Unit" className={`${inputClass} !w-[72px] shrink-0 !px-2`} value={l.unitId} onChange={(e) => change(l.item.id, { unitId: e.target.value })}>
                        {l.item.units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.symbol}
                          </option>
                        ))}
                      </select>
                    </div>
                  </Field>
                  <Field label={`${t('fin_total_price')} (${t('fin_etb')})`}>
                    <MoneyInput value={l.price} onChange={(p) => change(l.item.id, { price: p })} placeholder="0" />
                  </Field>
                </div>
                <p className="mt-1.5 text-xs font-medium text-stone-500">
                  {qty > 0 && price > 0 && (
                    <strong className="text-stone-800">
                      {fmt(price / qty)} / {unit.symbol}
                    </strong>
                  )}{' '}
                  {last > 0 && `(${t('fin_last_price')}: ${fmt(last)} / ${unit.symbol})`}
                </p>
              </div>
            );
          })}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400" />
            <input
              className={`${inputClass} pl-9`}
              placeholder={t('fin_add_item')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (search.trim() && matches[0]) addItem(matches[0]);
              }}
            />
          </div>
          {search.trim() && (
            <div className="overflow-hidden rounded-2xl border border-stone-200">
              {matches.length === 0 && <p className="p-3 text-xs text-stone-500">{t('fin_no_match')}</p>}
              {matches.map((i) => (
                <button key={i.id} type="button" onClick={() => addItem(i)} className="flex w-full cursor-pointer items-center gap-2 border-b border-stone-100 px-3 py-2.5 text-left text-sm font-semibold last:border-0 hover:bg-emerald-50">
                  <Plus className="h-4 w-4 text-emerald-600" />
                  {i.name}
                </button>
              ))}
            </div>
          )}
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
