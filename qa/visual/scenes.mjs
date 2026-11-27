import { items, gameItems } from './fixtures.mjs';

const catalog = { route: '/catalog', ready: '.product-card', fixtureCount: 4 };
const home = { route: '/', ready: '.hero-object' };
const cart = { route: '/cart', ready: '.cart-item', cart: true };
const account = { route: '/account', ready: '.account-page', auth: true };
const item = { route: '/item?game=cs2&id=' + items[0].referenceId, ready: '.inspection' };
export const scenes = {
  home,
  catalog,
  item,
  'home-topups': { ...home, anchor: '#topups' },
  'home-class': { ...home, anchor: '#categories' },
  'home-blind': { ...home, anchor: '#blind-choice' },
  'home-converter': { ...home, anchor: '.converter' },
  'home-faq': { ...home, anchor: '#faq' },
  'catalog-reveal': { ...catalog, revealTime: 320 },
  'mobile-menu': { ...catalog, action: 'menu' },
  'cart-empty': { route: '/cart', ready: '.empty-basket' },
  'cart-guest': cart,
  'cart-shortfall': { ...cart, auth: true },
  'cart-funded': { ...cart, auth: true, funds: 500000 },
  'account-guest': { route: '/account', ready: '.account-guest' },
  account,
  'account-topup': { ...account, action: 'balance' },
  'catalog-hover': { ...catalog, action: 'hover' },
  'catalog-focus': { ...catalog, action: 'focus' },
  'quick-view': { ...catalog, action: 'modal' },
  'modal-dismissed': { ...catalog, action: 'dismiss' },
  'intro-start': { ...home, motionTime: 0 },
  'intro-mid': { ...home, motionTime: 600 },
  'intro-late': { ...home, motionTime: 1800 },
};
for (const game of ['rust', 'tf2']) {
  scenes['catalog-' + game] = { ...catalog, game, route: '/catalog?game=' + game };
  scenes['item-' + game] = {
    ...item,
    game,
    route: '/item?game=' + game + '&id=' + gameItems[game][0].referenceId,
  };
}
scenes['filters-open'] = { ...catalog, action: 'filter' };
for (const transition of ['modal', 'filter', 'menu', 'hover', 'focus']) {
  for (const exit of [false, true])
    scenes[transition + (exit ? '-exit' : '-entry')] = {
      ...catalog,
      transition,
      exit,
      sample: ['hover', 'focus'].includes(transition) ? 110 : 220,
    };
}
scenes['touch-hold'] = { ...catalog, transition: 'hold', sample: 110, touch: true };

export function matrix(profile) {
  const sizes = new Map();
  function add(w, h) {
    sizes.set(w + 'x' + h, { w, h });
  }
  add(1440, 900);
  add(390, 844);
  if (profile === 'full') {
    for (const w of [360, 600, 850, 851, 1000, 1150, 1250].flatMap((n) => [n - 1, n, n + 1])) add(w, 900);
    for (const h of [619, 620, 621, 739, 740, 741]) for (const w of [599, 600, 601]) add(w, h);
  }
  const tasks = [];
  for (const { w, h } of sizes.values())
    for (const [name, scene] of Object.entries(scenes)) {
      if ((name === 'mobile-menu' || scene.transition === 'menu') && w > 600) continue;
      // The mouse/focus scenes also exercise narrow viewports with a physical mouse.
      // Other mobile scenes use Chromium's real coarse pointer and no-hover queries.
      const touch =
        scene.touch ??
        (w <= 850 &&
          !['hover', 'focus'].includes(scene.action) &&
          !['hover', 'focus'].includes(scene.transition));
      tasks.push({ name, w, h, touch, ...scene });
    }
  return tasks;
}
