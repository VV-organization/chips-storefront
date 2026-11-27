import Link from 'next/link';
import { ProductCard, ProductDetails } from './products';
import { loadRelated, resolveReferences } from '@/lib/catalog-server';
import type { Product } from '@/lib/types';
import type { GameId } from '@/lib/games';

export function DetailUnavailable({ retryHref }: { retryHref: string }) {
  return (
    <div className="page-container empty-state">
      <h1>Предмет не загрузился</h1>
      <a className="button primary" href={retryHref}>
        Повторить
      </a>
    </div>
  );
}
export async function CatalogDetail({ product, related }: { product: Product; related?: Product[] }) {
  const categoryHref = `/catalog?game=${product.game}&category=${encodeURIComponent(product.categoryId)}`;
  const similar = related ?? (await loadRelated(product).catch(() => []));
  return (
    <div className="page-container detail-page">
      <nav className="breadcrumbs" aria-label="Хлебные крошки">
        <Link href="/">Главная</Link>
        <span>/</span>
        <Link href={`/catalog?game=${product.game}`}>Каталог</Link>
        <span>/</span>
        <span>{product.name}</span>
      </nav>
      <ProductDetails key={product.id} product={product} />
      <section className="section">
        <div className="section-heading">
          <h2>Ещё в твоём стиле</h2>
          <Link className="text-link" href={categoryHref}>
            Вся категория ↗
          </Link>
        </div>
        <div className="product-grid">
          {similar.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>
    </div>
  );
}
export async function ReferenceItem({ game, id }: { game: GameId; id: string }) {
  let product: Product | undefined;
  if (/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) {
    try {
      [product] = await resolveReferences(game, [id]);
    } catch {
      return <DetailUnavailable retryHref={`/item?game=${game}&id=${encodeURIComponent(id)}`} />;
    }
  }
  if (!product)
    return (
      <div className="page-container empty-state">
        <h1>Предмет не найден</h1>
        <Link href={`/catalog?game=${game}`} className="button primary">
          Вернуться в каталог
        </Link>
      </div>
    );
  return <CatalogDetail product={product} />;
}
