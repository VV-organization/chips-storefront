'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import { initialBuilder, builderView, updateBuilder } from '@/lib/arsenal-builder';
import { slots, hasLiveOffer } from '@/lib/loadout';
import { formatMinor, chipsToRub, parseAmount } from '@/lib/money';
import { Icon } from './icon';
import { ChoicePanel } from './choice-panel';
import { Price } from './price';
import { useShop } from './shop-provider';
const labels = ['Пистолет', 'Винтовка', 'Нож'];
export function ArsenalBuilder({ products }: { products: Product[] }) {
  const shop = useShop(),
    [state, setState] = useState(() => initialBuilder(products));
  const { pools, chosen, items, quote, purchase } = builderView(products, state, shop.cart);
  const { pins: locked, budget, message } = state;
  function send(action: Parameters<typeof updateBuilder>[2]) {
    setState((previous) => updateBuilder(previous, products, action));
  }
  return (
    <section className="section arsenal" id="arsenal" aria-labelledby="arsenal-title">
      <div className="section-heading">
        <div>
          <h2 id="arsenal-title">Три вещи. Один характер</h2>
        </div>
        <p>
          Оставь любимый скин.
          <br /> Подбери к нему комплект по бюджету.
        </p>
      </div>
      <div className="arsenal-workspace">
        <div className="loadout-slots">
          {chosen.map((p, i) => (
            <article className={`loadout-slot ${locked[i] ? 'is-pinned' : ''}`} key={slots[i]}>
              <div className="slot-header">
                <span>
                  0{i + 1} / {labels[i]}
                </span>
                <button
                  aria-label={`${locked[i] ? 'Открепить' : 'Закрепить'}: ${labels[i]}`}
                  aria-pressed={locked[i]}
                  onClick={() => send({ type: 'pin', slot: i })}
                >
                  <Icon name={locked[i] ? 'check' : 'plus'} size={15} />
                  {locked[i] ? 'Закреплён' : 'Закрепить'}
                </button>
              </div>
              {p && (
                <>
                  <button
                    className="slot-object"
                    aria-label={`Рассмотреть комплект: ${p.name}`}
                    onClick={() => shop.setPreviewProduct(p)}
                  >
                    <Image src={p.imageUrl} alt={p.name} width={400} height={300} />
                  </button>
                  <span className="weapon-name">{p.weapon}</span>
                  <h3>{p.finish}</h3>
                  {hasLiveOffer(p) ? <Price minor={p.priceMinor} /> : <div className="price">Недоступно</div>}
                </>
              )}
              <ChoicePanel
                label={`${labels[i]} в комплекте`}
                value={p?.id ?? ''}
                disabled={locked[i] || !pools[i].length}
                options={pools[i].map((p) => ({
                  value: p.id,
                  label: `${p.weapon} · ${p.finish}`,
                  detail: hasLiveOffer(p)
                    ? `${formatMinor(chipsToRub(p.priceMinor))} ₽ · ${p.condition}`
                    : 'Недоступно',
                  image: p.imageUrl,
                }))}
                onChange={(id) => send({ type: 'select', slot: i, id })}
              />
            </article>
          ))}
        </div>
        <div className="loadout-console">
          <div className="loadout-budget">
            <label htmlFor="arsenal-budget">Бюджет комплекта</label>
            <div className="money-input">
              <input
                id="arsenal-budget"
                value={budget}
                inputMode="decimal"
                maxLength={12}
                aria-invalid={parseAmount(budget) === null}
                onChange={(e) => send({ type: 'budget', value: e.target.value })}
              />
              <span>₽</span>
            </div>
            <button className="button secondary" onClick={() => send({ type: 'recombine' })}>
              <Icon name="swap" size={18} />
              Подобрать сочетание
            </button>
          </div>
          <div className="loadout-summary">
            <div>
              <span className="fine-print">ТРИ ПРЕДМЕТА</span>
              {quote ? (
                <Price minor={quote.chips} large />
              ) : (
                <div className="price price-large">Недоступно</div>
              )}
            </div>
            <div>
              <div className={`budget-status ${quote?.withinBudget ? 'within' : ''}`} role="status">
                {!quote
                  ? 'Комплект недоступен'
                  : quote.remaining === null
                    ? 'Введите бюджет в рублях'
                    : quote.withinBudget
                      ? `В бюджете · остаток ${formatMinor(quote.remaining)} ₽`
                      : `Выше бюджета на ${formatMinor(-quote.remaining)} ₽`}
              </div>
              {purchase === 'in-cart' ? (
                <Link href="/cart" className="button primary full" onClick={shop.dismissNotice}>
                  Перейти в корзину <Icon name="arrow" />
                </Link>
              ) : (
                <button
                  className="button primary full"
                  disabled={purchase !== 'available' || !quote?.withinBudget}
                  onClick={() => shop.addMany(items)}
                >
                  Добавить комплект <Icon name="plus" />
                </button>
              )}
            </div>
          </div>
        </div>
        {message && (
          <p className="loadout-message" role="status">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
