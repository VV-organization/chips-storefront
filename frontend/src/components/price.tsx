import type { Product } from '@/lib/types';
import { formatMinor, chipsToRub } from '@/lib/money';
export function Price({ minor, large = false }: { minor: number | null; large?: boolean }) {
  if (minor === null)
    return (
      <div className={`price ${large ? 'price-large' : ''}`} aria-label="Цена недоступна">
        <span className="price-main">
          — <small>Chips</small>
        </span>
        <small className="price-rub">— ₽</small>
      </div>
    );
  return (
    <div className={`price ${large ? 'price-large' : ''} ${minor >= 100_000_000 ? 'price-long' : ''}`}>
      <span className="price-main">
        {formatMinor(minor)} <small>Chips</small>
      </span>
      <small className="price-rub">≈ {formatMinor(chipsToRub(minor))} ₽</small>
    </div>
  );
}

export function ProductPrice({ product, large = false }: { product: Product; large?: boolean }) {
  return <Price minor={product.availability === 'available' ? product.priceMinor : null} large={large} />;
}
