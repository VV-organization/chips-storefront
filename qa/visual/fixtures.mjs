import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const catalog = JSON.parse(readFileSync(new URL('./fixtures/catalog.json', import.meta.url)));
export const catalogs = {
  cs2: catalog,
  ...Object.fromEntries(
    ['rust', 'tf2'].map((game) => [
      game,
      JSON.parse(readFileSync(new URL('./fixtures/' + game + '.json', import.meta.url))),
    ]),
  ),
};
const fromGit = (path) =>
  execFileSync('git', ['show', 'fa74061:frontend/' + path], {
    cwd: new URL('.', import.meta.url),
    maxBuffer: 8 * 1024 * 1024,
  });
const image = fromGit('public/catalog-hd/swap-64ba82db6655.webp');
export const home = JSON.parse(fromGit('src/data/catalog.json'));
const hashes = JSON.parse(readFileSync(new URL('./fixtures/home-hashes.json', import.meta.url)));
for (const p of home.products) p.marketHashName = hashes[p.id];
const wear = {
  'Прямо с завода': 'FN',
  'Немного поношенное': 'MW',
  'После полевых испытаний': 'FT',
  Поношенное: 'WW',
  'Закалённое в боях': 'BS',
};
export const description = 'Предмет тестового ассортимента.';
export const gameItems = Object.fromEntries(
  Object.entries(catalogs).map(([game, c]) => [
    game,
    c.rows.map(([id, name, categoryId, imageUrl, quote, weapon, rarity, marketHashName]) => {
      const priceMinor = Math.round(Math.round(quote * 1.7) * 1.7);
      const categoryName = c.categories.find((entry) => entry.id === categoryId).name;
      return {
        id: 'ref-' + game + '-' + id,
        referenceId: id,
        slug: id,
        game,
        name,
        categoryId,
        categoryName,
        imageUrl,
        priceMinor,
        weapon: weapon || categoryName,
        rarity,
        marketHashName,
        description,
        condition: game === 'cs2' ? 'После полевых испытаний' : '',
        float: null,
        stattrak: false,
        finish: game === 'cs2' ? name.split(' | ')[1].split(' (')[0] : name,
        source: { name: 'fixture', price: quote / 100, currency: 'Chips', rublesPerUnit: 1.7 },
      };
    }),
  ]),
);
export const items = gameItems.cs2;
const allOffers = [...Object.values(gameItems).flat(), ...home.products];
export function dto(p) {
  const category = p.categoryName ?? home.categories.find((c) => c.id === p.categoryId)?.name;
  const game = p.game ?? 'cs2';
  return {
    id: p.id,
    slug: p.slug ?? p.id,
    game,
    kind: 'skins',
    category,
    categoryId: p.referenceId ? (game === 'cs2' ? 'rifle' : game + ':' + category) : p.categoryId,
    productType: category,
    title: p.name,
    description: p.description,
    price: { currency: 'COINS', amountMinor: p.priceMinor, scale: 2, display: String(p.priceMinor / 100) },
    availability: 'available',
    fulfillmentMode: 'steam-trade',
    createdAt: catalog.capturedAt,
    popularity: 1,
    image: p.imageUrl,
    imageAlt: p.name,
    meta: [p.rarity, p.condition].filter(Boolean),
    keywords: [p.weapon, p.finish],
    weapon: p.weapon,
    condition: wear[p.condition] ?? '',
    rarity: p.rarity,
    stattrak: p.stattrak,
    marketHashName: p.marketHashName ?? p.name,
    priceRevision: 'fixture-price-v1',
    pricingSettingId: 'fixture-setting',
    details: {
      specifications: [{ label: 'Категория', value: category }],
      fulfillment: { title: 'Steam', description: '', requirements: [] },
    },
  };
}
const config = {
  paymentMethods: ['card', 'sbp'],
  walletTopUp: { minimumCoinMinor: 1700, maximumCoinMinor: 17000000, stepCoinMinor: 1 },
  capabilities: {
    guestSteamRefillEnabled: true,
    steamRefillEnabled: true,
    walletTopUpEnabled: true,
    checkoutEnabled: true,
  },
};
export function apiFixture(address, method, body, scene, favorites = [], csrf) {
  const u = new URL(address, 'http://fixture'),
    path = u.pathname;
  const game = u.searchParams.get('game') ?? body?.game ?? 'cs2';
  const list = (gameItems[game] ?? []).map(dto);
  const auth = scene.auth ?? false;
  const guest = !auth;
  if (path.startsWith('/api/favorites')) {
    const ownerId = 'fixture-user';
    if (!auth) return [401, { code: 'UNAUTHORIZED' }];
    if (method !== 'GET' && (csrf !== 'visual-fixture' || body?.ownerId !== ownerId))
      return [403, { code: 'FORBIDDEN' }];
    if (path === '/api/favorites/merge' && method === 'POST') {
      for (const id of body.ids) if (!favorites.includes(id)) favorites.push(id);
    } else if (path === '/api/favorites/item' && method === 'PUT') {
      const index = favorites.indexOf(body.id);
      if (body.saved && index === -1) favorites.push(body.id);
      if (!body.saved && index !== -1) favorites.splice(index, 1);
    } else if (path !== '/api/favorites' || method !== 'GET') return undefined;
    return [200, { ownerId, ids: [...favorites] }];
  }
  switch (method + ' ' + path) {
    case 'GET /api/storefront/config':
      return [200, config];
    case 'GET /api/session/me':
      return guest
        ? [401, { code: 'UNAUTHORIZED' }]
        : [200, { id: 'fixture-user', steam: { connected: true, steamId64: '76561198000000001' } }];
    case 'GET /api/session/csrf':
      return [200, { token: 'visual-fixture' }];
    case 'GET /api/wallet/me':
      return [200, { availableCoinMinor: scene.funds ?? 0, heldCoinMinor: 0 }];
    case 'GET /api/me/steam-trade-url/status':
      return [200, { configured: false }];
    case 'GET /api/orders/me':
      return [200, { orders: [] }];
    case 'GET /api/wallet/me/transactions':
      return [200, { transactions: [] }];
    case 'GET /api/payments/me/history':
      return [200, { payments: [] }];
    case 'GET /api/cart':
      return [
        200,
        {
          version: 1,
          canCheckout: true,
          totalCoinMinor: scene.cart ? items[0].priceMinor : 0,
          items: scene.cart
            ? [{ product: list[0], unitPriceCoinMinor: items[0].priceMinor, availability: 'available' }]
            : [],
        },
      ];
    case 'GET /api/catalog':
      return [
        200,
        {
          items: list,
          facets: {
            kinds: [],
            games: [],
            productTypes: (catalogs[game]?.categories ?? []).map((c) => ({ id: c.id, title: c.name })),
            conditions: [],
            fulfillmentModes: [],
            availability: [],
          },
          categoryCounts: { all: list.length, byCategory: { [list[0]?.categoryId ?? 'other']: list.length } },
          pagination: { total: list.length, hasMore: false, offset: 0, limit: 24 },
          pricing: { coinRate: { fiatCurrency: 'RUB', fiatMinor: 100, coinMinor: 170 } },
        },
      ];
    case 'POST /api/catalog/lookup':
      return [200, { items: allOffers.map(dto).filter((p) => body.slugs?.includes(p.slug)) }];
    case 'POST /api/catalog/by-hash':
      return [
        200,
        {
          items: allOffers
            .map(dto)
            .filter((p) => p.game === game && body.marketHashNames?.includes(p.marketHashName)),
        },
      ];
    case 'GET /api/catalog/preview':
      return [200, { items: home.products.map(dto) }];
    case 'GET /api/catalog/comparison-weapons':
      return [200, { weapons: [...new Set(home.products.map((p) => p.weapon))] }];
  }
  if (method === 'GET' && path.startsWith('/api/catalog/')) {
    const slug = decodeURIComponent(path.slice('/api/catalog/'.length));
    const product = allOffers.find((p) => [p.id, p.slug, p.referenceId].includes(slug));
    if (product) return [200, dto(product)];
  }
}
export async function installFixtures(context, url, scene, errors) {
  const favorites = [];
  const storage = {
    'chips:favorites': '[]',
    'chips:preview-login': scene.auth ? '1' : '0',
    'chips:cart': JSON.stringify(scene.cart ? [items[0].id] : []),
    'chips:cart-products': JSON.stringify(scene.cart ? [items[0]] : []),
    'chips:guest-basket:v1': JSON.stringify(scene.cart && !scene.auth ? [items[0]] : []),
  };
  await context.addInitScript((values) => {
    for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v);
  }, storage);
  await context.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (u.hostname === 'visual-fixture.invalid')
      return route.fulfill({ contentType: 'image/webp', body: image });
    if (u.origin !== new URL(url).origin) {
      errors.push('Unexpected origin ' + u.origin);
      return route.abort();
    }
    const file = path.match(/^\/catalog-data\/(cs2|rust|tf2)\.json$/);
    if (file) return route.fulfill({ json: catalogs[file[1]] });
    const details = path.match(/^\/catalog-data\/details\/(cs2|rust|tf2)\//);
    if (details)
      return route.fulfill({
        json: Object.fromEntries(gameItems[details[1]].map((p) => [p.referenceId, description])),
      });
    if (path.startsWith('/api/')) {
      const result = apiFixture(
        path + u.search,
        req.method(),
        req.postDataJSON(),
        scene,
        favorites,
        req.headers()['x-csrf-token'],
      );
      if (result) return route.fulfill({ status: result[0], json: result[1] });
      errors.push('Missing fixture ' + req.method() + ' ' + path);
      return route.fulfill({ status: 501, json: { code: 'VISUAL_FIXTURE_MISSING' } });
    }
    return route.continue();
  });
}
