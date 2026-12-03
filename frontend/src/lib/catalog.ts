import snapshot from '../data/catalog.json' with { type: 'json' };
import hashes from '../data/curated-hashes.json' with { type: 'json' };
import { hasLiveOffer } from './loadout.ts';
import type { Catalog, Product } from './types.ts';

const marketHashes: Record<string, string> = hashes;
export function curatedCatalog(offers: Product[]): Catalog {
  const byHash = new Map(offers.filter((p) => p.game === 'cs2').map((p) => [p.marketHashName, p]));
  const products = snapshot.products.map((original): Product => {
    const marketHashName = marketHashes[original.id];
    // Generic Doppler hashes do not identify the phase depicted and named on these cards.
    const offer = /\bPhase [1-4]\b/i.test(original.name) ? undefined : byHash.get(marketHashName);
    return {
      ...original,
      game: 'cs2',
      categoryName: snapshot.categories.find((c) => c.id === original.categoryId)?.name,
      imageUrl: (process.env.NEXT_PUBLIC_BASE_PATH ?? '') + original.imageUrl,
      marketHashName,
      float: null,
      availability: offer?.availability ?? 'unavailable',
      priceMinor: offer?.priceMinor ?? 0,
      slug: offer?.slug,
      priceRevision: offer?.priceRevision,
      pricingSettingId: offer?.pricingSettingId,
    };
  });
  return { mode: 'live', products, categories: snapshot.categories, capturedAt: '' };
}
export function getCatalog(): Catalog {
  return { ...curatedCatalog([]), mode: 'unavailable' };
}

const coverSlots = [
  { category: 'rifle', id: 'swap-ba19f94fd9cd' }, // AK-47 | Asiimov
  { category: 'pistol', id: 'swap-0a7a560b8522' }, // P250 | Undertow
  { category: 'knife', id: 'swap-35d1bd8ccb42' }, // M9 Bayonet | Tiger Tooth
];

export function homeSelection(catalog: Product[]) {
  const products = catalog.filter((p) => hasLiveOffer(p) && p.priceRevision);
  const preferred = coverSlots.map(({ category, id }) =>
    products.find((p) => p.id === id) ?? products.find((p) => p.categoryId === category),
  );
  const used = new Set(preferred.map((p) => p?.slug));
  const covers = preferred.flatMap((item) => {
    const cover = item ?? products.find((p) => !used.has(p.slug));
    if (!cover) return [];
    used.add(cover.slug);
    return [cover];
  });
  return { products, covers };
}
export const featuredIds = [
  'swap-0282387e3432',
  'swap-5c3715c0960b',
  'baron-1a5f3d48-c150-4cf6-ad3a-9e5916c737c3',
  'swap-6aa7ec4ed3fb',
  'swap-a360a2cd8d9d',
  'swap-8d1c7a992820',
  'swap-ba19f94fd9cd',
  'swap-64ba82db6655',
];
export function featuredProducts(products: Product[]) {
  return featuredIds.map((id) => products.find((p) => p.id === id)).filter((p): p is Product => Boolean(p));
}
