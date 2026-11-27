import type { Product } from './types.ts';
import { hasLiveOffer } from './loadout.ts';
import { chipsToRub } from './money.ts';

type Pair = [Product, Product];
export function comparison(products: Product[], requestedWeapon: string, ids: string[]) {
  const byWeapon = new Map<string, Product[]>();
  for (const product of products) {
    const group = byWeapon.get(product.weapon);
    if (group) group.push(product);
    else byWeapon.set(product.weapon, [product]);
  }
  const weapons = Array.from(byWeapon)
    .filter(([, group]) => group.length >= 2)
    .map(([name]) => name);
  const weapon = [requestedWeapon, 'AK-47'].find((name) => weapons.includes(name)) ?? weapons[0] ?? '';
  const pool = byWeapon.get(weapon) ?? [];
  const selectedLeft = pool.find((p) => p.id === ids[0]);
  const selectedRight = pool.find((p) => p.id === ids[1]);
  const left = selectedLeft ?? pool.find((p) => p.id !== selectedRight?.id);
  const right =
    selectedRight && selectedRight.id !== left?.id ? selectedRight : pool.find((p) => p.id !== left?.id);
  const pair: Pair | null = left && right ? [left, right] : null;
  return { weapons, weapon, pool, pair };
}

export function selectFinish(pair: Pair, side: number, id: string) {
  const opposite = pair[1 - side];
  const otherId = opposite.id === id ? pair[side].id : opposite.id;
  return side === 0 ? [id, otherId] : [otherId, id];
}

export function comparePrices([left, right]: Pair) {
  if (!hasLiveOffer(left) || !hasLiveOffer(right)) return null;
  const max = Math.max(left.priceMinor, right.priceMinor);
  return {
    cheaper: left.priceMinor === right.priceMinor ? null : left.priceMinor < right.priceMinor ? left : right,
    rubDifference: Math.abs(chipsToRub(left.priceMinor) - chipsToRub(right.priceMinor)),
    widths: [(left.priceMinor / max) * 100, (right.priceMinor / max) * 100],
  };
}
