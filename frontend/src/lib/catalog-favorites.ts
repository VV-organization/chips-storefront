import { games, type GameId } from './games.ts';
import type { Product } from './types.ts';
import { mapProduct, type CatalogApiProduct } from './catalog-adapter.ts';

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
async function readReferences(game: GameId, ids: string[], signal: AbortSignal): Promise<Product[]> {
  const query = new URLSearchParams({ game });
  ids.forEach((id) => query.append('id', id));
  const response = await fetch(`${base}/catalog/reference?${query}`, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error('Предмет не загрузился');
  return (await response.json()).items;
}
export async function loadFavorites(ids: string[], curated: Product[], signal: AbortSignal) {
  const available = new Map(curated.map((p) => [p.id, p]));
  const refs: Record<GameId, string[]> = { cs2: [], rust: [], tf2: [] };
  const slugs: string[] = [];
  for (const id of new Set(ids)) {
    if (available.has(id)) continue;
    const ref = /^ref-(cs2|rust|tf2)-([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.exec(id);
    if (ref) refs[ref[1] as GameId].push(ref[2]);
    else if (id.length > 0 && id.length <= 250) slugs.push(id);
  }
  for (const { id: game } of games) {
    for (let i = 0; i < refs[game].length; i += 50) {
      for (const item of await readReferences(game, refs[game].slice(i, i + 50), signal))
        available.set(item.id, item);
    }
  }
  for (let i = 0; i < slugs.length; i += 50) {
    const response = await fetch(base + '/api/catalog/lookup', {
      method: 'POST',
      signal,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slugs: slugs.slice(i, i + 50) }),
    });
    if (!response.ok) throw new Error('Избранное не загрузилось');
    const { items }: { items: CatalogApiProduct[] } = await response.json();
    for (const item of items.map(mapProduct)) available.set(item.id, item);
  }
  return [...new Set(ids)].flatMap((id) => {
    const product = available.get(id);
    return product ? [product] : [];
  });
}
