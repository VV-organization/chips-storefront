'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState, type PointerEvent } from 'react';
import type { Product } from '@/lib/types';
import { Icon } from './icon';
import { OrbitalField } from './orbital-field';
import { ProductPrice } from './price';
import { useShop } from './shop-provider';

function moveStage(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const stage = event.currentTarget;
  const { left, top, width, height } = stage.getBoundingClientRect();
  stage.style.setProperty('--dx', `${(event.clientX - left - width / 2) * 0.018}px`);
  stage.style.setProperty('--dy', `${(event.clientY - top - height / 2) * 0.018}px`);
}

export function Hero({ products }: { products: Product[] }) {
  const { setPreviewProduct } = useShop();
  const [selection, setSelection] = useState<string | null>(null);
  const object = useRef<HTMLSpanElement>(null);
  const current = products.find(product => product.id === selection) ?? products[0];

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-stage" onPointerMove={moveStage} onPointerLeave={event => {
        event.currentTarget.style.setProperty('--dx', '0px');
        event.currentTarget.style.setProperty('--dy', '0px');
      }}>
        <OrbitalField objectRef={object} />
        <div className="hero-index">
          <span className="micro-label">CHIPS / COUNTER-STRIKE 2</span>
          <span className="micro-label">ТВОЙ ИНВЕНТАРЬ. ТВОЙ ХАРАКТЕР.</span>
        </div>
        <div className="hero-copy">
          <h1 id="hero-title"><span>Всё решают детали</span></h1>
          <p><span>Находи своё. Собирай сочетания. Выходи в игру.</span></p>
          <Link className="button primary" href="/catalog">Выбрать скин <Icon name="diagonal" /></Link>
        </div>
        {current && <><button className={`hero-object${current.categoryId === 'rifle' ? ' hero-object-rifle' : ''}`}
          onClick={() => setPreviewProduct(current)} aria-label={`Рассмотреть: ${current.name}`}>
          <span className="hero-object-parallax">
            <span className="hero-object-float" ref={object}>
              <span className="hero-object-reveal" key={current.id}>
                <Image src={current.imageUrl} alt={current.name} width={1536} height={1024} loading="eager" />
              </span>
            </span>
          </span>
          <span className="object-open"><Icon name="plus" size={18} /></span>
        </button>
        <div className="hero-selection">
          <div className="hero-product-caption">
            <span>{current.weapon}</span><strong>{current.finish}</strong><ProductPrice product={current} />
          </div>
          <div className="hero-selector" role="group" aria-label="Скин на обложке">
            {products.map((product, index) => (
              <button key={product.id} aria-label={`Показать ${product.name}`}
                aria-pressed={product === current} onClick={() => setSelection(product.id)}>
                <span>{String(index + 1).padStart(2, '0')}</span><span>{product.weapon}</span><b>{product === current ? '−' : '+'}</b>
              </button>
            ))}
          </div>
        </div>
        </>}
        <div className="hero-bottom">
          <span>1 ₽ <b>↔</b> 1,7 Chips</span><Link href="#topups">Дальше — больше <span>↓</span></Link>
        </div>
      </div>
    </section>
  );
}
