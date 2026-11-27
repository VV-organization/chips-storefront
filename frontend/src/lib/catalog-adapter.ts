import { filterProducts, invalidPriceRange, type Filters } from './filters.ts';
import { parseAmount } from './money.ts';
import type { GameId } from './games.ts';
import type { Product } from './types.ts';

export type CatalogApiProduct = {
  slug: string;
  kind: string;
  game?: string;
  marketHashName: string;
  categoryId: string;
  title: string;
  description: string;
  condition: string;
  weapon: string;
  stattrak: boolean;
  image?: string;
  meta: string[];
  price: { amountMinor: number };
  availability: string;
  priceRevision: string;
  pricingSettingId: string;
};
export type CategoryCounts = { all: number; byCategory: Record<string, number> };
export type CatalogApiPage = {
  items: CatalogApiProduct[];
  categoryCounts: CategoryCounts;
  pagination: { offset: number; limit: number; total: number; hasMore: boolean };
};
export type CatalogPage = { products: Product[]; total: number; counts: CategoryCounts };

const wear: Record<string, string> = {
  FN: 'Прямо с завода',
  MW: 'Немного поношенное',
  FT: 'После полевых испытаний',
  WW: 'Поношенное',
  BS: 'Закалённое в боях',
};
const categories: Record<string, string> = {
  rifle: 'Винтовки',
  pistol: 'Пистолеты',
  knife: 'Ножи',
  gloves: 'Перчатки',
  smg: 'Пистолеты-пулемёты',
  heavy: 'Тяжёлое оружие',
  other: 'Другое',
};
export function categoryLabel(id: string) {
  return categories[id] ?? id.replace(/^(rust|tf2):/, '');
}

export function mapProduct(dto: CatalogApiProduct): Product {
  const game = dto.game?.toLowerCase();
  if (dto.kind !== 'skins' || (game !== 'cs2' && game !== 'rust' && game !== 'tf2'))
    throw new Error('Некорректная игра предмета');
  const amount = dto.price.amountMinor;
  const available =
    dto.availability === 'available' &&
    Boolean(dto.slug) &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= 999_999_999_999;
  const condition = game === 'cs2' ? (wear[dto.condition] ?? '') : '';
  const title = condition
    ? dto.title.replace(
        /\s*\((?:Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred|Прямо с завода|Немного поношенное|После полевых испытаний|Поношенное|Закал[её]нное в боях)\)$/i,
        '',
      )
    : dto.title;
  const finish = title.includes(' | ') ? title.slice(title.indexOf(' | ') + 3) : title;
  const imageUrl = dto.image && /^(?:https:\/\/|\/(?!\/))/.test(dto.image) ? dto.image : '';
  return {
    id: dto.slug,
    slug: dto.slug,
    game,
    name: dto.title,
    finish,
    imageUrl,
    description: dto.description,
    categoryId: dto.categoryId,
    categoryName: categoryLabel(dto.categoryId),
    condition,
    weapon: dto.weapon,
    float: null,
    rarity: dto.meta.find((m) => /тайн|секрет|запрещ|экстра/i.test(m)) ?? '',
    stattrak: game === 'cs2' && dto.stattrak,
    marketHashName: dto.marketHashName,
    availability: available ? 'available' : 'unavailable',
    priceMinor: available ? amount : 0,
    priceRevision: dto.priceRevision,
    pricingSettingId: dto.pricingSettingId,
    source: { name: 'SIH', url: '', capturedAt: '', price: 0, currency: '', rublesPerUnit: 0 },
  };
}

export const pageSize = 24;
export function catalogQuery(game: GameId, filters: Filters, offset: number, limit = pageSize) {
  const query = new URLSearchParams({
    category: 'skins',
    game,
    limit: String(limit),
    offset: String(offset),
    sort: filters.sort,
  });
  if (filters.category !== 'all') query.set('categoryId', filters.category);
  if (filters.query.trim()) query.set('q', filters.query.trim());
  for (const key of ['min', 'max'] as const) {
    const minor = parseAmount(filters[key], 10);
    if (minor !== null) query.set(key, (minor / 100).toFixed(2));
  }
  if (game === 'cs2') {
    if (filters.condition) query.set('condition', filters.condition);
    if (filters.stattrak) query.set('stattrak', '1');
  }
  return query;
}

export function savedCatalogPage(
  items: Product[],
  game: GameId,
  filters: Filters,
  offset: number,
): CatalogPage {
  const matching = filterProducts(
    items.filter((p) => p.game === game && (!(filters.min || filters.max) || p.availability === 'available')),
    { ...filters, category: 'all' },
  );
  const counts: CategoryCounts = { all: matching.length, byCategory: {} };
  for (const p of matching) counts.byCategory[p.categoryId] = (counts.byCategory[p.categoryId] ?? 0) + 1;
  const selected = matching.filter((p) => filters.category === 'all' || p.categoryId === filters.category);
  return { products: selected.slice(offset, offset + pageSize), total: selected.length, counts };
}

export const emptyPage: CatalogPage = { products: [], total: 0, counts: { all: 0, byCategory: {} } };
export async function readCatalogPage(
  game: GameId,
  filters: Filters,
  offset: number,
  signal: AbortSignal,
): Promise<CatalogPage> {
  if (invalidPriceRange(filters.min, filters.max)) return emptyPage;
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/api/catalog?${catalogQuery(game, filters, offset)}`,
    { signal, cache: 'no-store' },
  );
  if (!response.ok) throw new Error('Каталог не загрузился');
  const page: CatalogApiPage = await response.json();
  return { products: page.items.map(mapProduct), total: page.pagination.total, counts: page.categoryCounts };
}
