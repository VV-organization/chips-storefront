import { cache } from 'react';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { curatedCatalog, getCatalog } from './catalog.ts';
import { mapProduct, catalogQuery, type CatalogApiPage, type CatalogApiProduct } from './catalog-adapter.ts';
import { emptyFilters } from './filters.ts';
import { expandSnapshot, mergeReferenceOffer, type ReferenceSnapshot } from './reference-catalog.ts';
import type { GameId } from './games.ts';
import type { Product } from './types.ts';

const origin = process.env.CHIPS_BACKEND_ORIGIN ?? 'http://127.0.0.1:5202';
function request(path: string, options?: RequestInit) {
  return fetch(`${origin.replace(/\/$/, '')}/catalog${path}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    ...options,
  });
}
async function byHash(game: GameId, marketHashNames: string[]) {
  if (!marketHashNames.length) return [];
  const response = await request('/by-hash', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ game, marketHashNames }),
  });
  if (!response.ok) throw new Error(`Catalog lookup returned ${response.status}`);
  const { items }: { items: CatalogApiProduct[] } = await response.json();
  return items.map(mapProduct);
}
export const loadCuratedCatalog = cache(async () => {
  const fallback = getCatalog();
  try {
    return curatedCatalog(
      await byHash(
        'cs2',
        fallback.products.map((p) => p.marketHashName!),
      ),
    );
  } catch (error) {
    console.error('Curated catalog unavailable', error instanceof Error ? error.message : '');
    return fallback;
  }
});
export const loadDetailProduct = cache(async (id: string) => {
  if (getCatalog().products.some((p) => p.id === id))
    return (await loadCuratedCatalog()).products.find((p) => p.id === id);
  const response = await request('/' + encodeURIComponent(id));
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error('Предмет не загрузился');
  return mapProduct(await response.json());
});
export async function loadRelated(product: Product) {
  const params = catalogQuery(product.game ?? 'cs2', { ...emptyFilters, category: product.categoryId }, 0, 5);
  const response = await request('?' + params);
  if (!response.ok) throw new Error('Категория не загрузилась');
  const page: CatalogApiPage = await response.json();
  return page.items
    .map(mapProduct)
    .filter((p) => p.id !== product.slug)
    .slice(0, 4);
}

const indices = new Map<
  GameId,
  Promise<{ snapshot: ReferenceSnapshot; byId: Map<string, ReferenceSnapshot['rows'][number]> }>
>();
function loadIndex(game: GameId) {
  let index = indices.get(game);
  if (!index) {
    index = readFile(path.join(process.cwd(), 'public', 'catalog-data', game + '.json'), 'utf8')
      .then((raw) => {
        const snapshot: ReferenceSnapshot = JSON.parse(raw);
        return { snapshot, byId: new Map(snapshot.rows.map((row) => [row[0], row])) };
      })
      .catch((error) => {
        indices.delete(game);
        throw error;
      });
    indices.set(game, index);
  }
  return index;
}
export async function resolveReferences(game: GameId, ids: string[]) {
  const { snapshot, byId } = await loadIndex(game);
  const rows = ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  const offers = await byHash(game, [...new Set(rows.map((row) => row[7]))]);
  return expandSnapshot({ ...snapshot, rows }).products.map((p) => mergeReferenceOffer(p, offers));
}
