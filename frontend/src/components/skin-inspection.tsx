'use client';

import { useId, useRef, useState, type PointerEvent } from 'react';
import { conditionCode } from '@/lib/filters';
import { gameName, hasWear } from '@/lib/games';
import type { Product } from '@/lib/types';
import { Icon } from './icon';
import { ProductImage } from './product-image';

const surfaces = {
  graphite: 'Графитовый',
  slate: 'Сланцевый',
  dark: 'Тёмный',
} as const;

export function SkinInspection({ product }: { product: Product }) {
  const [surface, setSurface] = useState('graphite');
  const [scale, setScale] = useState(1);
  const artwork = useRef<HTMLDivElement>(null);
  const rangeId = useId();
  const game = gameName(product);

  function setOrigin(x: number, y: number) {
    artwork.current?.style.setProperty('--inspect-x', `${x}%`);
    artwork.current?.style.setProperty('--inspect-y', `${y}%`);
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    if (scale === 1 || event.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    setOrigin((event.clientX - left) / width * 100, (event.clientY - top) / height * 100);
  }

  return (
    <section className={`inspection inspection-${surface}`} aria-label="Осмотр скина">
      <div className="inspection-top">
        <span>CHIPS / ДЕТАЛИ</span><span>{hasWear(product) ? conditionCode(product.condition) : game} <span className="inspection-cross">+</span></span>
      </div>
      <div className="inspection-viewport" onPointerMove={pan} onPointerLeave={() => setOrigin(50, 50)}>
        <span className="inspection-word" aria-hidden="true">{product.weapon}</span>
        <div className="inspection-object" ref={artwork} style={{ transform: `scale(${scale})` }}>
          <ProductImage src={product.imageUrl} alt={product.name} width={1100} height={850} loading="eager" fetchPriority="high" />
        </div>
        <span className="inspection-corner corner-one" aria-hidden="true" /><span className="inspection-corner corner-two" aria-hidden="true" />
      </div>
      <div className="inspection-tools">
        <div className="inspection-surfaces" role="group" aria-label="Фон осмотра">
          {Object.entries(surfaces).map(([key, label]) => (
            <button key={key} className={`surface-${key}`} aria-label={`${label} фон`}
              aria-pressed={surface === key} onClick={() => setSurface(key)} />
          ))}
        </div>
        <div className="inspection-zoom">
          <label htmlFor={rangeId}>Масштаб</label>
          <input id={rangeId} type="range" min="1" max="1.7" step="0.1" value={scale}
            onChange={event => setScale(event.target.valueAsNumber)} />
          <output htmlFor={rangeId}>{Math.round(scale * 100)}%</output>
          <button className="icon-button" aria-label="Сбросить масштаб" onClick={() => setScale(1)}><Icon name="swap" size={17} /></button>
        </div>
      </div>
      <div className="inspection-bottom"><span>ИЗОБРАЖЕНИЕ ПРЕДМЕТА</span><span>{product.stattrak ? 'STATTRAK™' : game}</span></div>
    </section>
  );
}
