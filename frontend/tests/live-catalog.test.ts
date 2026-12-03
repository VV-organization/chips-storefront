import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyFilters } from '../src/lib/filters.ts';
import {
  catalogQuery,
  mapProduct,
  savedCatalogPage,
  type CatalogApiProduct,
} from '../src/lib/catalog-adapter.ts';
import { curatedCatalog, homeSelection } from '../src/lib/catalog.ts';
import {
  legacyCategory,
  mergeReferenceOffer,
  expandSnapshot,
  type ReferenceSnapshot,
} from '../src/lib/reference-catalog.ts';
import { curatedColors } from '../src/lib/discovery.ts';

const offer: CatalogApiProduct = {
  slug: 'server-assigned-slug',
  kind: 'skins',
  game: 'CS2',
  categoryId: 'rifle',
  title: 'AK-47 | Asiimov (Minimal Wear)',
  marketHashName: 'AK-47 | Asiimov (Minimal Wear)',
  description: 'Test',
  condition: 'MW',
  stattrak: false,
  weapon: 'AK-47',
  image: 'https://example.com/image.png',
  meta: [],
  price: { amountMinor: 98765 },
  availability: 'available',
  priceRevision: 'revision',
  pricingSettingId: 'setting',
};
test('curated joins backend offers by exact game and hash; every discovery ID and artwork survives stock loss', () => {
  const catalog = curatedCatalog([mapProduct(offer)]);
  assert.equal(catalog.products.length, 68);
  assert.ok(
    Object.values(curatedColors)
      .flat()
      .every((id) => catalog.products.some((p) => p.id === id)),
  );
  assert.ok(catalog.products.every((p) => p.float === null));
  const match = catalog.products.find((p) => p.id === 'swap-ba19f94fd9cd')!;
  assert.equal(match.slug, offer.slug);
  assert.equal(match.priceMinor, 98765);
  assert.match(match.imageUrl, /catalog-hd/);
  assert.deepEqual(
    catalog.products.filter((p) => p.availability === 'available').map((p) => p.id),
    [match.id],
  );
  assert.ok(
    curatedCatalog([mapProduct({ ...offer, game: 'rust' })]).products.every(
      (p) => p.availability === 'unavailable' && p.priceMinor === 0,
    ),
  );
});
test('live price, wear and action are gated by backend offer state', () => {
  assert.equal(mapProduct(offer).condition, 'Немного поношенное');
  assert.equal(mapProduct({ ...offer, game: 'tf2' }).condition, '');
  for (const dto of [
    { ...offer, availability: 'on-request' },
    { ...offer, price: { amountMinor: 0 } },
    { ...offer, availability: 'unavailable' },
  ]) {
    assert.equal(mapProduct(dto).availability, 'unavailable');
    assert.equal(mapProduct(dto).priceMinor, 0);
  }
});
test('home sections and covers only receive purchasable items when stock changes', () => {
  const rifle = mapProduct(offer);
  const pistol = { ...rifle, id: 'alternate-pistol', slug: 'pistol', categoryId: 'pistol' };
  const knife = { ...rifle, id: 'alternate-knife', slug: 'knife', categoryId: 'knife' };
  const stock = [
    { ...pistol, id: 'swap-0a7a560b8522', availability: 'unavailable' as const },
    { ...knife, id: 'swap-35d1bd8ccb42', priceMinor: 0 },
    { ...rifle, id: 'swap-ba19f94fd9cd', priceRevision: '' },
    pistol, rifle, knife,
  ];
  assert.deepEqual(homeSelection(stock).products, [pistol, rifle, knife]);
  assert.deepEqual(homeSelection(stock).covers, [rifle, pistol, knife]);
  assert.deepEqual(homeSelection([pistol]).covers, [pistol]);
  assert.deepEqual(homeSelection([]), { products: [], covers: [] });
});
test('server query scopes games, translations, numeric ranges and pagination', () => {
  const query = catalogQuery(
    'cs2',
    {
      ...emptyFilters,
      category: 'rifle',
      query: 'азимов',
      sort: 'price-desc',
      condition: 'FT',
      stattrak: true,
      min: '20,5',
      max: '1 000',
    },
    48,
  );
  assert.equal(query.get('game'), 'cs2');
  assert.equal(query.get('category'), 'skins');
  assert.equal(query.get('categoryId'), 'rifle');
  assert.equal(query.get('min'), '20.50');
  assert.equal(query.get('max'), '1000.00');
  assert.equal(query.get('stattrak'), '1');
  assert.equal(query.get('condition'), 'FT');
  assert.equal(query.get('q'), 'азимов');
  assert.equal(query.get('sort'), 'price-desc');
  assert.equal(query.get('limit'), '24');
  assert.equal(query.get('offset'), '48');
  const rust = catalogQuery('rust', { ...emptyFilters, condition: 'FT', stattrak: true }, 0);
  assert.equal(rust.has('condition'), false);
  assert.equal(rust.has('stattrak'), false);
});
test('favorites use the full saved selection, combine filters and count categories before category selection', () => {
  const p = mapProduct(offer);
  const items = [
    p,
    { ...p, id: 'another', categoryId: 'pistol' },
    { ...p, id: 'rust', game: 'rust' as const },
    { ...p, id: 'expensive', priceMinor: 999999 },
  ];
  const saved = savedCatalogPage(
    items,
    'cs2',
    { ...emptyFilters, query: 'Asiimov', condition: 'MW', category: 'rifle', max: '1000' },
    0,
  );
  assert.deepEqual(
    saved.products.map((p) => p.id),
    [p.id],
  );
  assert.equal(saved.total, 1);
  assert.deepEqual(saved.counts, { all: 2, byCategory: { rifle: 1, pistol: 1 } });
});
test('historical UUID detail preserves its ID and only accepts an exact game and market hash', () => {
  const snapshot: ReferenceSnapshot = {
    game: 'rust',
    capturedAt: '',
    categories: [{ id: 'rust:Armor', name: 'Armor' }],
    rows: [['uuid', 'Шапка', 'rust:Armor', '', 120, '', '', 'Hat']],
  };
  const reference = expandSnapshot(snapshot).products[0];
  assert.equal(
    mergeReferenceOffer(reference, [mapProduct({ ...offer, marketHashName: 'Hat' })]).availability,
    'unavailable',
  );
  assert.equal(
    mergeReferenceOffer(reference, [mapProduct({ ...offer, game: 'rust', marketHashName: 'hat' })])
      .priceMinor,
    0,
  );
  const item = mergeReferenceOffer(reference, [
    mapProduct({ ...offer, game: 'rust', marketHashName: 'Hat' }),
  ]);
  assert.equal(item.id, 'ref-rust-uuid');
  assert.equal(item.slug, offer.slug);
  assert.equal(item.priceMinor, 98765);
});

test('a generic Doppler listing cannot fulfill a phase-specific editorial card', () => {
  const hash = '★ Bayonet | Doppler (Factory New)';
  const slot = curatedCatalog([mapProduct({ ...offer, marketHashName: hash })]).products.find(
    (p) => p.id === 'swap-a360a2cd8d9d',
  )!;
  assert.equal(slot.finish, 'Doppler Phase 3');
  assert.equal(slot.availability, 'unavailable');
  assert.equal(slot.slug, undefined);
  assert.equal(slot.priceMinor, 0);
});

test('saved filter URLs retain the same Rust and TF2 category after migration', () => {
  assert.equal(legacyCategory('scmm:12d264de09a571d6851defcd'), 'rust:Clothing');
  assert.equal(legacyCategory('tf2_autobot:646b1045ad1e525978a10d5a'), 'tf2:Apparel');
  assert.equal(legacyCategory('rust:Clothing'), 'rust:Clothing');
});
