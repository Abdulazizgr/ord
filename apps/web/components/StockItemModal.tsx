'use client';

import React, { useState, useEffect } from 'react';
import { X, Boxes, Tag, DollarSign, Sliders, Layers, Hash, Check, Plus, Edit3, Trash2 } from 'lucide-react';
import { fetchApi } from '@/lib/api';
import { useTranslation } from '@/lib/i18n';
import { useModalBackHandler } from '@/lib/useModalBackHandler';
import type { PurchaseStart } from '@/components/suppliers/PurchaseForm';

interface StockItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: any | null; // null for Create, item object for Edit
  units: any[];
  onSaved: () => void;
  /** Only the owner and manager may enter a starting quantity */
  canStartWithStock?: boolean;
  /** Opens the purchase form for a new item that was bought now */
  onBought?: (start: PurchaseStart) => void;
}

const CATEGORIES = [
  'General',
  'Coffee',
  'Dairy',
  'Produce',
  'Bakery',
  'Meat & Poultry',
  'Dry Goods & Grains',
  'Spices & Seasoning',
  'Beverage & Syrups',
  'Packaging & Supplies',
];

export function StockItemModal({ isOpen, onClose, item, units, onSaved, canStartWithStock, onBought }: StockItemModalProps) {
  const { t, lang } = useTranslation();
  const isEditing = Boolean(item);
  useModalBackHandler(isOpen, onClose);

  const [categories, setCategories] = useState<string[]>(CATEGORIES);
  const [manageCatsOpen, setManageCatsOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [editingCat, setEditingCat] = useState<string | null>(null);
  const [editingCatValue, setEditingCatValue] = useState('');
  const [catBusy, setCatBusy] = useState(false);

  const loadCategories = async () => {
    try {
      const res = await fetchApi('/inventory/categories');
      if (Array.isArray(res) && res.length > 0) {
        const names = res.map((c: any) => (typeof c === 'string' ? c : c.name)).filter(Boolean);
        if (names.length > 0) setCategories(names);
      }
    } catch {
      // keep fallback list
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadCategories();
      if (item?.id) {
        fetchApi('/inventory/ingredients/meta')
          .then((meta) => {
            const entry = meta?.[item.id];
            setIsCountable(entry ? entry.isCountable !== false : true);
          })
          .catch(() => setIsCountable(true));
      } else {
        setIsCountable(true);
      }
    }
  }, [isOpen]);

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('General');
  const [customCategory, setCustomCategory] = useState('');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [costPerUnit, setCostPerUnit] = useState('');
  const [reorderThresholdMain, setReorderThresholdMain] = useState('1000');
  const [reorderThresholdKitchen, setReorderThresholdKitchen] = useState('200');
  const [initialMainStock, setInitialMainStock] = useState('0');
  const [initialKitchenStock, setInitialKitchenStock] = useState('0');
  const [startFrom, setStartFrom] = useState<'' | 'HAVE' | 'BOUGHT'>('');
  const [isCountable, setIsCountable] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setName(item.name || '');
      setSku(item.sku || '');
      if (categories.includes(item.category)) {
        setCategory(item.category);
        setCustomCategory('');
      } else if (item.category) {
        setCategories((prev) => (prev.includes(item.category) ? prev : [...prev, item.category]));
        setCategory(item.category);
        setCustomCategory('');
      } else {
        setCategory('General');
        setCustomCategory('');
      }
      setBaseUnitId(item.baseUnitId || item.baseUnit?.id || (units[0]?.id ?? ''));
      setCostPerUnit(String(item.currentCostPerBaseUnit ?? '0'));
      setReorderThresholdMain(String(item.reorderThresholdMain ?? '1000'));
      setReorderThresholdKitchen(String(item.reorderThresholdKitchen ?? '200'));
    } else {
      setName('');
      setSku('');
      setCategory('General');
      setCustomCategory('');
      setBaseUnitId(units[0]?.id || '');
      setCostPerUnit('1.00');
      setReorderThresholdMain('1000');
      setReorderThresholdKitchen('200');
      setInitialMainStock('0');
      setInitialKitchenStock('0');
      setStartFrom('');
    }
    setError(null);
  }, [item, units, isOpen]);

  if (!isOpen) return null;

  const selectedUnit = units.find((u) => u.id === baseUnitId) || units[0];

  const mainStart = parseFloat(initialMainStock) || 0;
  const kitchenStart = parseFloat(initialKitchenStock) || 0;
  const hasStart = !isEditing && !!canStartWithStock && (mainStart > 0 || kitchenStart > 0);
  const boughtNow = hasStart && startFrom === 'BOUGHT';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a stock item name');
      return;
    }
    const costNum = parseFloat(costPerUnit);
    if (isNaN(costNum) || costNum < 0) {
      setError('Please enter a valid cost per base unit');
      return;
    }
    if (!baseUnitId) {
      setError('Please select a measurement unit');
      return;
    }

    if (hasStart && !startFrom) {
      setError(t('stk_start_q'));
      return;
    }
    if (boughtNow && mainStart > 0 && kitchenStart > 0) {
      setError(t('stk_one_store'));
      return;
    }

    const finalCategory = category === 'CUSTOM' ? (customCategory.trim() || 'General') : category;

    setSubmitting(true);
    setError(null);

    try {
      let savedId = item?.id;
      if (isEditing) {
        await fetchApi(`/inventory/ingredients/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            sku: sku.trim() || undefined,
            category: finalCategory,
            baseUnitId,
            currentCostPerBaseUnit: costNum,
            reorderThresholdMain: parseFloat(reorderThresholdMain) || 0,
            reorderThresholdKitchen: parseFloat(reorderThresholdKitchen) || 0,
          }),
        });
      } else {
        const created = await fetchApi('/inventory/ingredients', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            sku: sku.trim() || undefined,
            category: finalCategory,
            baseUnitId,
            currentCostPerBaseUnit: costNum,
            reorderThresholdMain: parseFloat(reorderThresholdMain) || 0,
            reorderThresholdKitchen: parseFloat(reorderThresholdKitchen) || 0,
            // A quantity bought now is added by the purchase, together with its expense
            initialMainStock: hasStart && !boughtNow ? mainStart : 0,
            initialKitchenStock: hasStart && !boughtNow ? kitchenStart : 0,
          }),
        });
        savedId = created?.id;
      }

      if (savedId) {
        await fetchApi(`/inventory/ingredients/${savedId}/meta`, {
          method: 'PATCH',
          body: JSON.stringify({ isCountable }),
        }).catch(() => {});
      }

      onSaved();
      onClose();
      if (boughtNow && savedId) {
        // 1.00 is only the starting value of the cost field, not a price somebody entered
        const start: PurchaseStart = {
          store: mainStart > 0 ? 'MAIN_STORE' : 'KITCHEN_STORE',
          line: { itemId: savedId, unitId: baseUnitId, quantity: String(mainStart || kitchenStart), price: costNum > 0 && costPerUnit !== '1.00' ? String(costNum) : '' },
        };
        // This dialog first takes its own step out of the browser history, which would close a dialog opened now
        setTimeout(() => onBought?.(start), 200);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to save stock item');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white text-stone-900 rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-stone-200 space-y-4 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-200 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
              <Boxes className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-stone-900">
                {isEditing ? `${t('stock_edit_item', 'Edit Stock Item')}: ${item?.name}` : t('stock_new_item', 'New Stock Item')}
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 bg-stone-100 hover:bg-stone-200 rounded-xl transition text-stone-500 hover:text-stone-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-300 rounded-2xl text-xs text-rose-700 flex items-center justify-between flex-shrink-0 font-medium">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="p-1 hover:bg-rose-100 rounded-lg text-rose-600">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto space-y-4 pr-1 no-scrollbar min-h-0">
          {/* Item Name & SKU */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-[11px] font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                <span>{t('stock_name_label', 'Stock Item Name')}</span>
                <span className="text-emerald-600">*</span>
              </label>
              <input
                type="text"
                required
                placeholder={lang === 'am' ? 'ምሳሌ፡ አረቢካ የቡና ፍሬ' : 'e.g. Arabica Coffee Beans'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-white border border-stone-300 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                <Hash className="w-3 h-3 text-stone-500" />
                <span>{t('stock_sku_label', 'SKU Code')}</span>
              </label>
              <input
                type="text"
                placeholder={lang === 'am' ? 'በራስ-ሰር የሚመነጭ' : 'Auto-generate'}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full bg-white border border-stone-300 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 uppercase"
              />
            </div>
          </div>

          {/* Category & Measurement Unit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag className="w-3 h-3 text-emerald-600" />
                  <span>{t('stock_category_label', 'Category')}</span>
                </label>
                <button
                  type="button"
                  onClick={() => setManageCatsOpen((v) => !v)}
                  className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  {manageCatsOpen ? 'Done' : 'Manage'}
                </button>
              </div>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-white border border-stone-300 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-stone-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat} className="bg-white text-stone-900">
                    {cat}
                  </option>
                ))}
                <option value="CUSTOM" className="bg-white text-stone-900">
                  + Custom Category...
                </option>
              </select>

              {manageCatsOpen && (
                <div className="mt-2 p-2.5 bg-stone-50 border border-stone-200 rounded-2xl space-y-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="New category name..."
                      className="flex-1 min-w-0 bg-white border border-stone-300 rounded-xl px-2.5 py-1.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={catBusy || !newCatName.trim()}
                      onClick={async () => {
                        setCatBusy(true);
                        try {
                          const res = await fetchApi('/inventory/categories', {
                            method: 'POST',
                            body: JSON.stringify({ name: newCatName.trim() }),
                          });
                          setNewCatName('');
                          await loadCategories();
                          if (res?.name) setCategory(res.name);
                          onSaved();
                        } catch (err: any) {
                          setError(err?.message || 'Failed to add category');
                        } finally {
                          setCatBusy(false);
                        }
                      }}
                      className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40 flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>

                  <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5 no-scrollbar">
                    {categories.map((cat) => (
                      <div key={cat} className="flex items-center justify-between gap-1.5 bg-white border border-stone-200 rounded-xl px-2.5 py-1.5 text-xs">
                        {editingCat === cat ? (
                          <>
                            <input
                              type="text"
                              value={editingCatValue}
                              onChange={(e) => setEditingCatValue(e.target.value)}
                              className="flex-1 min-w-0 bg-stone-50 border border-stone-300 rounded-lg px-2 py-0.5 text-xs text-stone-900"
                            />
                            <button
                              type="button"
                              disabled={catBusy || !editingCatValue.trim()}
                              onClick={async () => {
                                setCatBusy(true);
                                try {
                                  await fetchApi('/inventory/categories', {
                                    method: 'PATCH',
                                    body: JSON.stringify({ oldName: cat, newName: editingCatValue.trim() }),
                                  });
                                  if (category === cat) setCategory(editingCatValue.trim());
                                  setEditingCat(null);
                                  await loadCategories();
                                  onSaved();
                                } catch (err: any) {
                                  setError(err?.message || 'Failed to rename category');
                                } finally {
                                  setCatBusy(false);
                                }
                              }}
                              className="p-1 text-emerald-700 hover:bg-emerald-50 rounded-lg cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCat(null)}
                              className="p-1 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="font-semibold text-stone-800 truncate">{cat}</span>
                            {cat !== 'General' && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCat(cat);
                                    setEditingCatValue(cat);
                                  }}
                                  className="p-1 text-stone-500 hover:text-emerald-700 hover:bg-stone-100 rounded-lg cursor-pointer"
                                  title="Rename category"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={catBusy}
                                  onClick={async () => {
                                    setCatBusy(true);
                                    try {
                                      await fetchApi(`/inventory/categories?name=${encodeURIComponent(cat)}`, {
                                        method: 'DELETE',
                                      });
                                      if (category === cat) setCategory('General');
                                      await loadCategories();
                                      onSaved();
                                    } catch (err: any) {
                                      setError(err?.message || 'Failed to delete category');
                                    } finally {
                                      setCatBusy(false);
                                    }
                                  }}
                                  className="p-1 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                  title="Delete category"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {category === 'CUSTOM' && (
                <input
                  type="text"
                  placeholder={lang === 'am' ? 'የተለየ የምድብ ስም ያስገቡ...' : 'Enter custom category name...'}
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  className="w-full mt-2 bg-white border border-stone-300 rounded-2xl px-3.5 py-2 text-xs font-semibold text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-emerald-600" />
                <span>{t('stock_base_unit', 'Base Measurement Unit')}</span>
                <span className="text-emerald-600">*</span>
              </label>
              <select
                value={baseUnitId}
                onChange={(e) => setBaseUnitId(e.target.value)}
                className="w-full bg-white border border-stone-300 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-stone-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 cursor-pointer"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.symbol}) • {u.type}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Unit Cost Valuation */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-stone-700 uppercase tracking-wider flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <DollarSign className="w-3 h-3 text-emerald-600" />
                <span>{t('stock_cost_unit', 'Cost per Base Unit (ETB)')}</span>
                <span className="text-emerald-600">*</span>
              </span>
              <span className="text-[10px] text-emerald-700 font-bold lowercase">
                per {selectedUnit?.symbol || 'unit'}
              </span>
            </label>
            <div className="relative">
              <input
                type="number"
                step="any"
                required
                placeholder="0.00"
                value={costPerUnit}
                onChange={(e) => setCostPerUnit(e.target.value)}
                className="w-full bg-white border border-stone-300 rounded-2xl pl-4 pr-16 py-2.5 text-xs font-black text-stone-900 placeholder-stone-400 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-500">
                {lang === 'am' ? 'ብር' : 'ETB'} / {selectedUnit?.symbol || 'unit'}
              </span>
            </div>
          </div>

          {/* Reorder Threshold Alerts */}
          <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-2xl space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-stone-900">
              <Sliders className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('stock_alert_cutoffs', 'Low-Stock Alert Cutoffs')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] text-stone-600 uppercase font-bold">
                  {t('stock_main_alert', 'Main Warehouse Alert (≤)')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    value={reorderThresholdMain}
                    onChange={(e) => setReorderThresholdMain(e.target.value)}
                    className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-bold text-stone-500">{selectedUnit?.symbol}</span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] text-stone-600 uppercase font-bold">
                  {t('stock_kitchen_alert', 'Kitchen Store Alert (≤)')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    value={reorderThresholdKitchen}
                    onChange={(e) => setReorderThresholdKitchen(e.target.value)}
                    className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-bold text-stone-500">{selectedUnit?.symbol}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Initial Opening Stock (Create mode only) */}
          {!isEditing && canStartWithStock && (
            <div className="p-3.5 bg-emerald-50/50 border border-emerald-200/70 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <Boxes className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{t('stock_opening_balances', 'Opening Stock Balances (Optional)')}</span>
                </div>
                <span className="text-[10px] text-emerald-700 font-semibold">{lang === 'am' ? 'የመጀመሪያ የተገኘ እቃ ብዛት' : 'Initial On-Hand Quantity'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] text-stone-600 uppercase font-bold">{t('stock_main_opening', 'Main Store Opening Qty')}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      placeholder="0"
                      value={initialMainStock}
                      onChange={(e) => setInitialMainStock(e.target.value)}
                      className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                    />
                    <span className="text-xs font-bold text-stone-500">{selectedUnit?.symbol}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] text-stone-600 uppercase font-bold">{t('stock_kitchen_opening', 'Kitchen Store Opening Qty')}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="any"
                      placeholder="0"
                      value={initialKitchenStock}
                      onChange={(e) => setInitialKitchenStock(e.target.value)}
                      className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-900 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                    />
                    <span className="text-xs font-bold text-stone-500">{selectedUnit?.symbol}</span>
                  </div>
                </div>
              </div>
              {hasStart && (
                <fieldset className="border-t border-emerald-200/70 pt-3">
                  <legend className="sr-only">{t('stk_start_q')}</legend>
                  <p className="mb-2 text-xs font-bold text-stone-900">{t('stk_start_q')}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {([['HAVE', 'stk_start_have'], ['BOUGHT', 'stk_start_bought']] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={startFrom === value}
                        onClick={() => setStartFrom(value)}
                        className={`min-h-[44px] cursor-pointer rounded-xl border px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          startFrom === value ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {t(label)}
                      </button>
                    ))}
                  </div>
                  {startFrom && <p className="mt-2 text-[11px] font-medium text-stone-600">{t(startFrom === 'HAVE' ? 'stk_start_have_hint' : 'stk_start_bought_hint')}</p>}
                </fieldset>
              )}
            </div>
          )}

          {/* Countable vs Non-Countable Stock Mode */}
          <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-stone-50 border border-stone-200 cursor-pointer hover:border-emerald-300 transition">
            <input
              type="checkbox"
              checked={!isCountable}
              onChange={(e) => setIsCountable(!e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-600 rounded cursor-pointer"
            />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-stone-900">
                Non-Countable Stock Item (No exact amount per meal)
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5 leading-snug">
                Tick this if this item cannot be measured per single order (e.g. oil, salt, spices, sauces). It will not auto-deduct on orders; instead it tracks the last date given to Kitchen and lets Kitchen flag it as Low Stock (1 day left).
              </div>
            </div>
          </label>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-200 flex-shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold rounded-xl text-xs transition cursor-pointer"
            >
              {t('common_cancel', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>{submitting ? (lang === 'am' ? 'በማስቀመጥ ላይ...' : 'Saving...') : isEditing ? t('stock_update_button', 'Update Stock Item') : boughtNow ? t('stk_create_buy') : t('stock_create_button', 'Create Stock Item')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
