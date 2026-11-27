import legacyCategories from '../data/legacy-categories.json' with { type: 'json' };
import type { Catalog, Product } from './types.ts';
import type { GameId } from './games.ts';
// Compact tuples keep the full searchable inventory out of the root React bundle.
export type CatalogRow = [
  id: string,
  name: string,
  category: string,
  image: string,
  quoteMinor: number,
  weapon: string,
  rarity: string,
  marketHashName: string,
];
export type ReferenceSnapshot = {
  game: GameId;
  capturedAt: string;
  totalCount?: number;
  categories: { id: string; name: string }[];
  rows: CatalogRow[];
};
export function expandSnapshot(snapshot: ReferenceSnapshot): Catalog {
  const categories = snapshot.categories.map((c) => ({ ...c, description: '' }));
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const products = snapshot.rows.map(
    ([id, name, categoryId, imageUrl, quote, weapon, rarity, marketHashName]): Product => {
      const condition =
        snapshot.game === 'cs2'
          ? (name.match(
              /\((Прямо с завода|Немного поношенное|После полевых испытаний|Поношенное|Закал[её]нное в боях)\)/,
            )?.[1] ?? '')
          : '';
      const clean = name.replace(
        /\s*\((Прямо с завода|Немного поношенное|После полевых испытаний|Поношенное|Закал[её]нное в боях)\)/,
        '',
      );
      const split = clean.split(' | ');
      return {
        id: `ref-${snapshot.game}-${id}`,
        referenceId: id,
        game: snapshot.game,
        name,
        categoryId,
        categoryName: names.get(categoryId) ?? '',
        imageUrl,
        condition,
        float: null,
        availability: 'unavailable',
        priceMinor: 0,
        weapon: weapon || (split.length > 1 ? split[0] : (names.get(categoryId) ?? '')),
        finish: split.length > 1 ? split.slice(1).join(' | ') : clean,
        rarity,
        stattrak: snapshot.game === 'cs2' && /StatTrak/i.test(name),
        marketHashName,
        description: '',
        source: {
          name: 'shop-skin.com',
          url: `https://shop-skin.com/catalog/${id}`,
          capturedAt: snapshot.capturedAt,
          price: quote / 100,
          currency: 'Creeps',
          rublesPerUnit: 1.7,
        },
      };
    },
  );
  return { mode: 'preview', categories, products, capturedAt: snapshot.capturedAt };
}
// A reference row identifies the original page and artwork. Only the backend can price it.
export function mergeReferenceOffer(reference: Product, offers: Product[]): Product {
  const offer = offers.find(
    (p) => p.game === reference.game && p.marketHashName === reference.marketHashName,
  );
  const categoryId =
    reference.game === 'cs2'
      ? legacyCategory(reference.categoryId)
      : reference.game + ':' + reference.categoryName;
  return {
    ...reference,
    categoryId,
    ...(offer && {
      categoryId: offer.categoryId,
      categoryName: offer.categoryName,
      slug: offer.slug,
      description: offer.description,
      priceRevision: offer.priceRevision,
      pricingSettingId: offer.pricingSettingId,
      condition: offer.condition,
      stattrak: offer.stattrak,
      imageUrl: reference.imageUrl || offer.imageUrl,
    }),
    availability: offer?.availability ?? 'unavailable',
    priceMinor: offer?.priceMinor ?? 0,
    float: null,
  };
}
const aliases: Record<string, string> = {
  ...legacyCategories,
  rifles: 'rifle',
  pistols: 'pistol',
  knives: 'knife',
  smgs: 'smg',
  csgo_inventory_weapon_category_rifles: 'rifle',
  csgo_inventory_weapon_category_pistols: 'pistol',
  sfui_invpanel_filter_melee: 'knife',
  csgo_inventory_weapon_category_smgs: 'smg',
  sfui_invpanel_filter_gloves: 'gloves',
  csgo_inventory_weapon_category_heavy: 'heavy',
};
export function legacyCategory(id: string) {
  return Object.hasOwn(aliases, id) ? aliases[id] : id;
}
export async function loadDescription(product: Product): Promise<string> {
  if (product.description || !product.referenceId) return product.description;
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/catalog-data/details/${product.game}/${product.referenceId.slice(0, 2)}.json`,
  );
  if (!response.ok) throw new Error('Описание не загрузилось');
  const descriptions: Record<string, string> = await response.json();
  return descriptions[product.referenceId] ?? '';
}
