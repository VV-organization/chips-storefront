import { notFound } from 'next/navigation';
import { loadCuratedCatalog, loadDetailProduct } from '@/lib/catalog-server';
import { CatalogDetail, DetailUnavailable } from '@/components/reference-item';

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const product = await loadDetailProduct(id).catch(() => undefined);
  return { title: product?.name ?? 'Предмет из каталога' };
}
export default async function Page({ params }: Props) {
  const { id } = await params;
  let product;
  try {
    product = await loadDetailProduct(id);
  } catch {
    return <DetailUnavailable retryHref={`/catalog/${encodeURIComponent(id)}`} />;
  }
  if (!product) notFound();
  const related = /^(swap-|baron-)/.test(id)
    ? (await loadCuratedCatalog()).products
        .filter((p) => p.categoryId === product.categoryId && p.id !== id)
        .slice(0, 4)
    : undefined;
  return <CatalogDetail product={product} related={related} />;
}
