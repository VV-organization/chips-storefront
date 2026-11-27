export const email = 'buyer@example.test';
export const otp = '123456';
export const steamId = '76561197960265770'; // Public test value, partner 42.
export const tradeUrl = 'https://steamcommunity.com/tradeoffer/new/?partner=42&token=TestOnly';
export const createdAt = '2026-01-01T12:00:00.000Z';
export const expiresAt = '2099-01-01T00:00:00.000Z';
export const csrf = 'local-fixture-csrf';
export const userId = '10000000-0000-4000-8000-000000000001';
export const rubMinor = coins => Math.floor((coins * 10 + 8) / 17);
export const config = {
  currency: 'Chips', rate: { fiatMinor: 100, coinMinor: 170 }, rateVersion: 'chips-17-10-v1',
  walletTopUp: { minimumCoinMinor: 1700, maximumCoinMinor: 999999999999, stepCoinMinor: 1 },
  steamRefill: { minimumRubMinor: 5000, maximumRubMinor: 943300, stepRubMinor: 100 },
  steamFeeBps: 500, paymentMethods: ['sbp'],
  capabilities: { checkoutEnabled: true, walletTopUpEnabled: true, steamRefillEnabled: true, guestSteamRefillEnabled: true },
};

const rows = [
  ['cs2', 'AK-47 | Asiimov (Minimal Wear)', 'AK-47', 'rifle', 1700],
  ['rust', 'QA Tempered Door', 'Door', 'door', 3400],
  ['tf2', 'QA Rocket Launcher', 'Rocket Launcher', 'primary', 5100],
];
export const products = rows.map(([game, title, weapon, categoryId, amountMinor], index) => ({
  id: '20000000-0000-4000-8000-00000000000' + (index + 1), slug: 'fixture-' + game,
  kind: 'skins', category: 'skins', game, categoryId, productType: categoryId, title, weapon, marketHashName: title,
  description: 'Local browser acceptance item', condition: game === 'cs2' ? 'MW' : '', stattrak: false,
  priceRevision: 'fixture-price-v1', pricingSettingId: 'fixture-prices', price: {currency: 'COINS', scale: 2, amountMinor, display: String(amountMinor / 100)},
  availability: 'available', fulfillmentMode: 'steam-trade', createdAt, popularity: 1, image: '/favicon.svg', imageAlt: title,
  meta: [], keywords: [], details: {specifications: [], fulfillment: {title: 'Steam', description: '', requirements: []}},
}));

export function cartDto(slugs, version) {
  const items = slugs.map(slug => {
    const product = products.find(p => p.slug === slug);
    return { product, productId: product.id, productSlug: slug, title: product.title, kind: 'skins', quantity: 1,
      recipient: {}, availability: product.availability, unitPriceCoinMinor: product.price.amountMinor, lineTotalCoinMinor: product.price.amountMinor };
  });
  return {version, items, totalCoinMinor: items.reduce((sum, row) => sum + row.lineTotalCoinMinor, 0), canCheckout: items.length > 0};
}
