import type {Product} from './types.ts';
import {parseAmount, sumPrices} from './money.ts';

export const slots = ['pistol', 'rifle', 'knife'] as const;

export function hasLiveOffer(product: Product): product is Product & {slug: string} {
  return product.availability === 'available' && Boolean(product.slug) &&
    Number.isSafeInteger(product.priceMinor) && product.priceMinor > 0;
}

export function loadoutPurchaseState(items: Product[], cart: Product[]) {
  if (items.length !== slots.length || !items.every(hasLiveOffer) ||
      !items.every((item, index) => item.categoryId === slots[index]) ||
      new Set(items.map(item => item.slug)).size !== slots.length) return 'unavailable';

  const cartSlugs = new Set(cart.map(item => item.slug));
  return items.every(item => cartSlugs.has(item.slug)) ? 'in-cart' : 'available';
}

/** Slot order is part of both discovery experiences. Ties retain the editorial catalog order. */
export function* combinations(pools: Product[][]) {
  for (const pistol of pools[0]) {
    for (const rifle of pools[1]) {
      if (pistol.slug === rifle.slug) continue;
      for (const knife of pools[2]) {
        if (knife.slug !== rifle.slug && knife.slug !== pistol.slug) yield [pistol, rifle, knife];
      }
    }
  }
}

export function recombine(products: Product[], chosen: (Product | undefined)[], locked: boolean[], budget: string): Product[] | null {
  const limit = parseAmount(budget);
  if (limit === null || limit <= 0 || chosen.length !== slots.length || locked.length !== slots.length) return null;

  const pools = slots.map((slot, index) => products
    .filter(item => item.categoryId === slot && hasLiveOffer(item) && (!locked[index] || item.id === chosen[index]?.id))
    .sort((a, b) => a.priceMinor - b.priceMinor));

  // Return the next affordable combination after the selection, wrapping at the end.
  let first: Product[] | null = null;
  let foundCurrent = false;
  for (const bundle of combinations(pools)) {
    if (sumPrices(bundle.map(item => item.priceMinor)).rub > limit) continue;
    if (foundCurrent) return bundle;
    first ??= bundle;
    foundCurrent = bundle.every((item, index) => item.id === chosen[index]?.id);
  }
  return first;
}
