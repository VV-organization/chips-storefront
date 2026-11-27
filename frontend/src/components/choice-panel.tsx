'use client';

import Image from 'next/image';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './icon';
import { Modal } from './modal';

export type Choice = { value: string; label: string; detail?: string; image?: string };
type ChoiceProps = {
  label: string;
  value: string;
  options: Choice[];
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function ChoicePanel({ label, value, options, onChange, disabled = false }: ChoiceProps) {
  // A closed panel has no search session. An empty query shows all options.
  const [query, setQuery] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const selection = options.find(option => option.value === value)?.label ?? 'Выбрать';
  const withImages = options.some(option => option.image);
  const search = query?.toLocaleLowerCase('ru');
  const results = search ? options.filter(option =>
    `${option.label} ${option.detail ?? ''}`.toLocaleLowerCase('ru').includes(search)) : options;

  function moveFocus(event: KeyboardEvent) {
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('button');
    if (!buttons) return;
    const index = Array.from(buttons).findIndex(button => button === document.activeElement);
    const last = buttons.length - 1;
    let target: number;
    switch (event.key) {
      case 'Home': target = 0; break;
      case 'End': target = last; break;
      case 'ArrowUp': target = Math.max(0, index - 1); break;
      case 'ArrowDown': target = Math.min(last, index + 1); break;
      default: return;
    }
    event.preventDefault();
    buttons[target]?.focus();
  }

  return (
    <>
      <button type="button" className="choice-trigger" aria-label={`${label}: ${selection}`}
        aria-haspopup="dialog" disabled={disabled} onClick={() => setQuery('')}>
        <span><small>{label}</small><strong>{selection}</strong></span><Icon name="chevron" size={17} />
      </button>
      {query !== null && (
        <Modal title={label} wide={withImages} onClose={() => setQuery(null)}>
          <div className="choice-panel">
            <span className="micro-label">CHIPS / ВЫБОР</span><h2>{label}</h2>
            {options.length > 5 && (
              <label className="search-input">
                <Icon name="search" size={18} />
                <input aria-label={`Поиск: ${label}`} placeholder="Название или покрытие" value={query}
                  onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => { if (event.key === 'ArrowDown') moveFocus(event); }} />
              </label>
            )}
            <p className="choice-count" role="status">Найдено: {results.length}</p>
            <div ref={list} className={`choice-options ${withImages ? 'with-images' : ''}`} onKeyDown={moveFocus}>
              {results.map(option => (
                <button type="button" key={option.value} aria-pressed={option.value === value}
                  onClick={() => { onChange(option.value); setQuery(null); }}>
                  {option.image && <Image src={option.image} alt="" width={240} height={160} />}
                  <span><strong>{option.label}</strong>{option.detail && <small>{option.detail}</small>}</span>
                  <span className="choice-check" aria-hidden="true">{option.value === value ? '✓' : '↗'}</span>
                </button>
              ))}
            </div>
            {results.length === 0 && <p className="choice-empty">Ничего не найдено. Попробуйте другое название.</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
