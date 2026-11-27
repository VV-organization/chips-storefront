'use client';

import { useState } from 'react';
import { chipsToRub, inputAmount, parseAmount, rubToChips } from '@/lib/money';

type Currency = 'rub' | 'chips';
type Entry = { currency: Currency; text: string };

function amounts(entry: Entry | null) {
  if (!entry) return { rub: '1 000', chips: '1 700', invalid: false };

  const minor = parseAmount(entry.text);
  const convert = entry.currency === 'rub' ? rubToChips : chipsToRub;
  const counterpart = minor === null ? '' : inputAmount(convert(minor));
  return {
    rub: entry.currency === 'rub' ? entry.text : counterpart,
    chips: entry.currency === 'chips' ? entry.text : counterpart,
    invalid: entry.text !== '' && minor === null,
  };
}

export function Converter() {
  const [entry, setEntry] = useState<Entry | null>(null);
  const { rub, chips, invalid } = amounts(entry);

  return (
    <section className="converter section" aria-labelledby="converter-title">
      <div className="converter-heading"><h2 id="converter-title">Простая математика</h2></div>
      <div className="converter-equation">
        <label>
          <input aria-label="Рубли" value={rub} inputMode="decimal" maxLength={12}
            onChange={event => setEntry({ currency: 'rub', text: event.target.value })} aria-invalid={invalid} />
          <span>рублей</span>
        </label>
        <span className="equation-equals" aria-hidden="true">=</span>
        <label>
          <input aria-label="Chips" value={chips} inputMode="decimal" maxLength={12}
            onChange={event => setEntry({ currency: 'chips', text: event.target.value })} aria-invalid={invalid} />
          <span>Chips</span>
        </label>
      </div>
      <div className="converter-rule">
        <span>Фиксированный курс</span><strong>1 ₽ / 1,7 Chips</strong><span>Без скрытой конвертации</span>
      </div>
      {invalid && <p className="form-message" role="status">Введите сумму до двух знаков после запятой.</p>}
    </section>
  );
}
