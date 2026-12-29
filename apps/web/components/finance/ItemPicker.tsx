'use client';

import React, { useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { inputClass } from './shared';

/** Choose from a long list by typing a part of the name. The list opens inside the form, so nothing cuts it off. */
export function ItemPicker({ label, value, options, onChange }: { label: string; value: string; options: { id: string; name: string }[]; onChange: (id: string) => void }) {
  const { t } = useTranslation();
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const chosen = options.find((o) => o.id === value);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = options.filter((o) => words.every((w) => o.name.toLowerCase().includes(w)));

  const show = () => {
    setText('');
    // Nothing is marked until something is typed, so Enter cannot choose a wrong item
    setActive(options.findIndex((o) => o.id === value));
    setOpen(true);
  };
  const move = (to: number) => {
    const next = Math.min(Math.max(to, 0), found.length - 1);
    setActive(next);
    const row = list.current?.children[next] as HTMLElement | undefined;
    if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2;
  };
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      move(active + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') {
      e.preventDefault(); // Enter chooses the item instead of saving the form
      if (open && found[active]) choose(found[active].id);
      else if (!open) show();
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation(); // Closes the list, not the form
      setOpen(false);
    }
  };

  return (
    <div className="min-w-0 flex-1">
      <span className="relative block">
        <input
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && found[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          className={cn(inputClass, 'truncate pr-9')}
          placeholder={open && chosen ? chosen.name : t('sup_choose_item')}
          value={open ? text : chosen?.name ?? ''}
          onFocus={(e) => {
            // Only when the person comes to it, not when the dialog puts the focus here
            if (!open && (e.relatedTarget || !chosen)) show();
          }}
          onClick={() => !open && show()}
          onBlur={(e) => {
            // Going to another window and back keeps the search
            if (document.activeElement !== e.target) setOpen(false);
          }}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
        />
        <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" />
      </span>
      {open && (
        <ul id={listId} ref={list} role="listbox" aria-label={label} className="relative mt-1 max-h-56 overflow-y-auto rounded-xl border border-stone-300 bg-white py-1">
          {found.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.id === value}
              onMouseDown={(e) => e.preventDefault()} // Keeps the focus, so the list does not close first
              onClick={() => choose(o.id)}
              className={cn('flex min-h-[44px] cursor-pointer items-center break-words px-3 py-2 text-sm font-semibold hover:bg-stone-100 sm:min-h-[36px]', i === active && 'bg-stone-100', o.id === value && 'text-emerald-800')}
            >
              {o.name}
            </li>
          ))}
          {found.length === 0 && <li className="px-3 py-3 text-sm text-stone-600">{t('sup_no_item')}</li>}
        </ul>
      )}
    </div>
  );
}
