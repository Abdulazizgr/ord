'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormModal, inputClass, send } from '@/components/finance/shared';
import { useTranslation } from '@/lib/i18n';
import type { Category } from './types';

/** Each change is saved at once, so the dialog only has a Done button. */
export function CategoriesModal({ categories, reload, onClose }: { categories: Category[]; reload: () => Promise<void>; onClose: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<{ id: string; mode: 'rename' | 'remove' } | null>(null);
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
      setOpen(null);
      setNewName('');
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  };
  const add = () => newName.trim() && run(() => send('/expenses/categories', 'POST', { name: newName }));
  const rename = (c: Category) => {
    // An unchanged name is not sent, so a default category stays translated
    if (!draft.trim() || draft.trim() === t(`exp_cat_${c.name}`, c.name)) return setOpen(null);
    run(() => send(`/expenses/categories/${c.id}`, 'PATCH', { name: draft }));
  };
  const onEnter = (action: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // Enter saves this name instead of closing the dialog
    action();
  };

  return (
    <FormModal title={t('exp_categories')} submitLabel={t('exp_done')} onClose={onClose}>
      <div className="flex gap-2">
        <input className={inputClass} aria-label={t('exp_cat_new')} placeholder={t('exp_cat_ph')} maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={onEnter(add)} />
        <Button type="button" className="h-11 sm:h-10" disabled={!newName.trim() || busy} onClick={add}>
          {t('common_add')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-rose-700">
          {error}
        </p>
      )}
      <ul className="divide-y divide-stone-200">
        {categories.map((c) => {
          const label = t(`exp_cat_${c.name}`, c.name);
          const mode = open?.id === c.id ? open.mode : null;
          if (mode === 'rename') {
            return (
              <li key={c.id} className="flex gap-2 py-2">
                <input autoFocus className={inputClass} aria-label={t('exp_cat_name')} maxLength={40} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onEnter(() => rename(c))} />
                <Button type="button" className="h-11 sm:h-10" disabled={!draft.trim() || busy} onClick={() => rename(c)}>
                  {t('exp_cat_rename')}
                </Button>
              </li>
            );
          }
          if (mode === 'remove') {
            return (
              <li key={c.id} className="space-y-2 py-3">
                <p className="text-sm font-bold">{label}</p>
                <p className="text-sm text-stone-600">{t('exp_cat_remove_q')}</p>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => setOpen(null)}>
                    {t('fin_keep')}
                  </Button>
                  <Button type="button" variant="destructive" disabled={busy} onClick={() => run(() => send(`/expenses/categories/${c.id}`, 'DELETE'))}>
                    {t('exp_cat_remove')}
                  </Button>
                </div>
              </li>
            );
          }
          return (
            <li key={c.id} className="flex items-center gap-1 py-1.5">
              <span className="min-w-0 flex-1 break-words text-sm font-bold">{label}</span>
              <Button
                type="button"
                variant="ghost"
                aria-label={`${t('exp_cat_rename')}: ${label}`}
                onClick={() => {
                  setDraft(label);
                  setOpen({ id: c.id, mode: 'rename' });
                }}
              >
                {t('exp_cat_rename')}
              </Button>
              <Button type="button" variant="ghost" className="!text-rose-700 hover:!bg-rose-50" aria-label={`${t('exp_cat_remove')}: ${label}`} onClick={() => setOpen({ id: c.id, mode: 'remove' })}>
                {t('exp_cat_remove')}
              </Button>
            </li>
          );
        })}
      </ul>
    </FormModal>
  );
}
