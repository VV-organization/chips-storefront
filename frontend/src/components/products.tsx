'use client';
import { useEffect, useState } from 'react';
import { ProductImage } from './product-image';
import { gameName, hasWear, productHref } from '@/lib/games';
import { loadDescription } from '@/lib/reference-catalog';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import { conditionCode } from '@/lib/filters';
import { CartNotice, useShop } from './shop-provider';
import { Icon } from './icon';
import { ProductPrice } from './price';
import { Modal } from './modal';
import { SkinInspection } from './skin-inspection';
export function ProductCard({ product }: { product: Product }) {
  const shop = useShop();
  const added = shop.cart.some((p) => p.id === product.id);
  return (
    <article className={`product-card rarity-${product.categoryId}`}>
      <div className="product-meta">
        <span>{product.stattrak ? 'STATTRAK™' : gameName(product)}</span>
        {hasWear(product) && <abbr title={product.condition}>{conditionCode(product.condition)}</abbr>}
        <button
          className="favorite-button"
          aria-label={`${shop.favorites.includes(product.id) ? 'Убрать из избранного' : 'В избранное'}: ${product.name}`}
          aria-pressed={shop.favorites.includes(product.id)}
          onClick={() => shop.toggleFavorite(product.id)}
        >
          <Icon name="heart" size={17} />
        </button>
      </div>
      <button
        className="product-image-button"
        aria-label={`Быстрый просмотр: ${product.name}`}
        onClick={() => shop.setPreviewProduct(product)}
      >
        <ProductImage
          src={product.imageUrl.replace(/\/1024fx768f$/, '/1024x768')}
          alt={product.name}
          width={600}
          height={450}
        />
        <span className="quick-label">
          <Icon name="eye" size={15} /> Быстрый просмотр
        </span>
      </button>
      <div className="product-info">
        <span className="weapon-name">{product.weapon}</span>
        <h3>
          <Link href={productHref(product)}>{product.finish}</Link>
        </h3>
        <p className="card-float">{hasWear(product) ? product.condition : product.rarity}</p>
        <div className="product-bottom">
          <ProductPrice product={product} />
          <CartAction product={product} compact added={added} />
        </div>
      </div>
    </article>
  );
}
export function ProductDetails({ product, quick = false }: { product: Product; quick?: boolean }) {
  const shop = useShop();
  const category = product.categoryName ?? shop.categories.find((c) => c.id === product.categoryId)?.name;
  const splitTitle = product.name.includes(' | ');
  const [referenceDescription, setDescription] = useState<{ id: string; text: string }>();
  const description =
    product.description || (referenceDescription?.id === product.id ? referenceDescription.text : '');
  useEffect(() => {
    let active = true;
    if (product.referenceId && !product.description)
      loadDescription(product)
        .then((text) => {
          if (active) setDescription({ id: product.id, text });
        })
        .catch(() => {
          if (active) setDescription({ id: product.id, text: 'Описание временно недоступно.' });
        });
    return () => {
      active = false;
    };
  }, [product]);
  return (
    <div className={`product-detail ${quick ? 'quick-detail' : 'full-detail'}`}>
      {!quick ? (
        <SkinInspection product={product} />
      ) : (
        <div className="detail-visual">
          <span className="eyebrow">
            {gameName(product)}
            {hasWear(product) ? ` / ${conditionCode(product.condition)}` : ''}
          </span>
          <ProductImage src={product.imageUrl} alt={product.name} width={900} height={700} loading="eager" />
          <span className="detail-image-note">
            {product.weapon} <span>↗</span>
          </span>
        </div>
      )}
      <div className="detail-content">
        <span className="eyebrow pink">
          {category} {product.stattrak ? ' / STATTRAK™' : ''}
        </span>
        {quick ? (
          <h2>
            {splitTitle ? (
              <>
                {product.weapon}
                <span>{product.finish}</span>
              </>
            ) : (
              product.finish
            )}
          </h2>
        ) : (
          <h1>
            {splitTitle ? (
              <>
                {product.weapon}
                <span>{product.finish}</span>
              </>
            ) : (
              product.finish
            )}
          </h1>
        )}
        {product.condition && <p className="muted">{product.condition}</p>}
        {!quick && (
          <div className="skin-specs">
            <div>
              <span>Категория</span>
              <strong>{category}</strong>
            </div>
            {(product.stattrak || product.rarity) && (
              <div>
                <span>Качество</span>
                <strong>{product.stattrak ? 'StatTrak™' : product.rarity}</strong>
              </div>
            )}
          </div>
        )}
        {hasWear(product) && (
          <div className="float-block">
            <div>
              <span>Степень износа / Float</span>
              <strong>{product.float === null ? 'Не указан' : product.float.toFixed(6)}</strong>
            </div>
            <div className="float-track">
              {product.float !== null && <span style={{ left: `${Math.min(100, product.float * 100)}%` }} />}
            </div>
            <div className="float-labels">
              <span>FN</span>
              <span>MW</span>
              <span>FT</span>
              <span>WW</span>
              <span>BS</span>
            </div>
          </div>
        )}
        <div className="detail-price-block">
          <span className="eyebrow">СТОИМОСТЬ</span>
          <ProductPrice product={product} large />
        </div>
        <CartAction product={product} added={shop.cart.some((p) => p.id === product.id)} />
        <div className="payment-row">
          <span>Оплата</span>
          <b>с баланса Chips</b>
        </div>
        {quick && (
          <Link
            className="text-link"
            href={productHref(product)}
            onClick={() => shop.setPreviewProduct(null)}
          >
            Подробнее о предмете <Icon name="diagonal" size={16} />
          </Link>
        )}
        <p className="product-description">{description}</p>
      </div>
    </div>
  );
}
export function QuickView() {
  const shop = useShop();
  return shop.previewProduct ? (
    <Modal
      wide
      title={shop.previewProduct.name}
      onClose={() => shop.setPreviewProduct(null)}
      footer={<CartNotice />}
    >
      <ProductDetails product={shop.previewProduct} quick />
    </Modal>
  ) : null;
}

export function CartAction({
  product,
  added,
  compact = false,
}: {
  product: Product;
  added: boolean;
  compact?: boolean;
}) {
  const shop = useShop();
  const inCart = added || Boolean(product.slug && shop.cart.some((p) => (p.slug ?? p.id) === product.slug));
  const className = compact ? `add-button ${inCart ? 'added' : ''}` : 'button primary full';
  if (product.availability !== 'available' || !product.slug)
    return (
      <button
        disabled
        className={compact ? 'add-button' : 'button primary full'}
        aria-label={`Недоступно: ${product.name}`}
      >
        {compact ? <Icon name="close" /> : 'Недоступно'}
      </button>
    );
  return inCart ? (
    <Link
      className={className}
      href="/cart"
      aria-label={compact ? `Перейти в корзину: ${product.name}` : undefined}
      onClick={() => {
        shop.setPreviewProduct(null);
        shop.dismissNotice();
      }}
    >
      {compact ? (
        <span>
          Перейти
          <br />в корзину
        </span>
      ) : (
        <>
          <Icon name="cart" />
          Перейти в корзину
          <Icon name="arrow" />
        </>
      )}
    </Link>
  ) : (
    <button
      className={className}
      onClick={() => shop.add(product)}
      aria-label={compact ? `В корзину: ${product.name}` : undefined}
    >
      <Icon name={compact ? 'plus' : 'cart'} />
      {!compact && (
        <>
          В корзину
          <Icon name="arrow" />
        </>
      )}
    </button>
  );
}
