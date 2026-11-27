'use client';
import { useState, type CSSProperties } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import { productHref } from '@/lib/games';
import { comparison, selectFinish, comparePrices } from '@/lib/skin-compare';
import { hasLiveOffer } from '@/lib/loadout';
import { formatMinor } from '@/lib/money';
import { Price } from './price';
import { ChoicePanel } from './choice-panel';
export function SkinCompare({ products }: { products: Product[] }) {
  const [selection, setSelection] = useState({ weapon: '', ids: [] as string[] });
  const [split, setSplit] = useState(50);
  const { weapons, weapon, pool, pair } = comparison(products, selection.weapon, selection.ids);
  if (!pair) return null;
  const [left, right] = pair;
  const prices = comparePrices(pair);
  return (
    <section className="section compare-lab" id="compare" aria-labelledby="compare-title">
      <div className="chapter-heading">
        <h2 id="compare-title">
          Один силуэт. <em>Два характера</em>
        </h2>
        <p>Сдвинь границу, чтобы рассмотреть оба покрытия.</p>
      </div>
      <div className="compare-instrument">
        <div className="compare-command">
          <ChoicePanel
            label="Оружие"
            value={weapon}
            options={weapons.map((w) => ({ value: w, label: w }))}
            onChange={(weapon) => setSelection({ weapon, ids: [] })}
          />
          <span className="micro-label">A / B · СКИНЫ CS2</span>
        </div>
        <div className="compare-canvas" style={{ '--split': `${split}%` } as CSSProperties}>
          <span className="compare-letter letter-a" aria-hidden="true">
            A
          </span>
          <span className="compare-letter letter-b" aria-hidden="true">
            B
          </span>
          <div className="compare-layer compare-right">
            <Image src={right.imageUrl} alt={`B: ${right.name}`} width={1000} height={600} />
          </div>
          <div className="compare-layer compare-left">
            <Image src={left.imageUrl} alt={`A: ${left.name}`} width={1000} height={600} />
          </div>
          <span className="compare-divider" aria-hidden="true">
            <b>↔</b>
          </span>
          <input
            className="compare-range"
            type="range"
            min="0"
            max="100"
            value={split}
            aria-label="Граница сравнения"
            aria-valuetext={`${split}% покрытия A`}
            onChange={(e) => setSplit(Number(e.target.value))}
          />
          <span className="compare-hint">Двигай границу ↔</span>
        </div>
        <div className="compare-pickers">
          {pair.map((p, i) => (
            <ChoicePanel
              key={i}
              label={i === 0 ? 'Покрытие A' : 'Покрытие B'}
              value={p.id}
              options={pool.map((p) => ({
                value: p.id,
                label: p.finish,
                detail: p.condition,
                image: p.imageUrl,
              }))}
              onChange={(id) => setSelection({ weapon, ids: selectFinish(pair, i, id) })}
            />
          ))}
        </div>
        <div className="compare-readout">
          {pair.map((p, i) => (
            <article key={p.id}>
              <div className="readout-name">
                <b>{i === 0 ? 'A' : 'B'}</b>
                <h3>{p.finish}</h3>
                <Link href={productHref(p)} aria-label={`Открыть ${p.name}`}>
                  ↗
                </Link>
              </div>
              {hasLiveOffer(p) ? <Price minor={p.priceMinor} /> : <div className="price">Недоступно</div>}
              <div className="measure-track">
                <span style={{ width: `${prices?.widths[i] ?? 0}%` }} />
              </div>
              <dl>
                <div>
                  <dt>Float</dt>
                  <dd>{p.float?.toFixed(6) ?? '—'}</dd>
                </div>
                <div>
                  <dt>Износ</dt>
                  <dd>{p.condition}</dd>
                </div>
                <div>
                  <dt>StatTrak™</dt>
                  <dd>{p.stattrak ? 'Есть' : 'Нет'}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
        <div className="compare-delta" role="status">
          {!prices ? (
            <span>Сравнение цен недоступно</span>
          ) : prices.cheaper ? (
            <>
              <span>{prices.cheaper.finish} дешевле на</span>
              <strong>
                {formatMinor(prices.rubDifference)} <small>₽</small>
              </strong>
            </>
          ) : (
            <span>Одинаковая стоимость</span>
          )}
          <p>
            Float описывает износ.
            <br />
            Цена зависит и от других свойств.
          </p>
        </div>
      </div>
    </section>
  );
}
