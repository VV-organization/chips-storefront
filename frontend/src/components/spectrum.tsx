'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import { productHref } from '@/lib/games';
import { curatedColors, paletteView, type DiscoveryColor } from '@/lib/discovery';
import { useShop } from './shop-provider';
import { ProductPrice } from './price';
import { CartAction } from './products';
import { Icon } from './icon';
const palettes = [
  { id: 'mono' as const, label: 'Монохром', color: '#c6c9d0' },
  { id: 'blue' as const, label: 'Холодный', color: '#70a8d0' },
  { id: 'orange' as const, label: 'Тёплый', color: '#b77b50' },
];
export function Spectrum({ products }: { products: Product[] }) {
  const [{ color: selectedColor, selectedId }, setSelection] = useState<{ color: DiscoveryColor; selectedId: string }>({
    color: 'mono',
    selectedId: '',
  });
  const shop = useShop();
  const ids = new Set(products.map((p) => p.id));
  const choices = palettes.filter(({ id }) => curatedColors[id].some((item) => ids.has(item)));
  const color = choices.find((p) => p.id === selectedColor)?.id ?? choices[0]?.id;
  if (!color) return null;
  const { pool, index, current } = paletteView(products, color, selectedId);
  if (!current) return null;
  const added = Boolean(current.slug) && shop.cart.some((product) => product.slug === current.slug);
  return (
    <section className="section spectrum" id="collection" aria-labelledby="spectrum-title">
      <div className="spectrum-top">
        <h2 id="spectrum-title">Цвет решает</h2>
        <div className="palette-choices" role="group" aria-label="Цветовая подборка">
          {choices.map((p) => (
            <button
              aria-pressed={color === p.id}
              key={p.id}
              onClick={() => setSelection({ color: p.id, selectedId: '' })}
            >
              <i style={{ background: p.color }} />
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="spectrum-theatre">
        <div className="spectrum-caption">
          <span className="micro-label">
            {String(index + 1).padStart(2, '0')} / {String(pool.length).padStart(2, '0')}
          </span>
          <span className="weapon-name">{current.weapon}</span>
          <h3>
            <Link href={productHref(current)}>{current.finish}</Link>
          </h3>
          <p>{current.condition}</p>
          <ProductPrice product={current} />
          <div className="spectrum-actions">
            <CartAction product={current} added={added} />
            <button
              className="icon-button"
              aria-label={`${shop.favorites.includes(current.id) ? 'Убрать из избранного' : 'В избранное'}: ${current.name}`}
              aria-pressed={shop.favorites.includes(current.id)}
              onClick={() => shop.toggleFavorite(current.id)}
            >
              <Icon name="heart" />
            </button>
          </div>
        </div>
        <button
          className="spectrum-object"
          onClick={() => shop.setPreviewProduct(current)}
          aria-label={`Быстрый просмотр: ${current.name}`}
        >
          <Image src={current.imageUrl} alt={current.name} width={900} height={650} />
          <span>Рассмотреть ↗</span>
        </button>
        <div className="spectrum-dock" role="group" aria-label="Предметы подборки">
          {pool.map((p, i) => (
            <button
              key={p.id}
              aria-label={`Выбрать ${p.name}`}
              aria-pressed={index === i}
              onClick={() => setSelection({ color, selectedId: p.id })}
            >
              <span>{String(i + 1).padStart(2, '0')}</span>
              <Image src={p.imageUrl} alt="" width={150} height={100} />
            </button>
          ))}
        </div>
      </div>
      <div className="spectrum-foot">
        <span>Покрытия с общим цветовым настроением</span>
        <Link href="/catalog">Весь каталог ↗</Link>
      </div>
    </section>
  );
}
