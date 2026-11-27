import test from 'node:test';
import assert from 'node:assert/strict';
import type { Product } from '../src/lib/types.ts';
import { comparison, selectFinish, comparePrices } from '../src/lib/skin-compare.ts';

function skin(id: string, weapon: string, priceMinor: number): Product {
  return { id, weapon, priceMinor, availability: 'available', slug: 'live-' + id } as Product;
}
const items = [
  skin('d1', 'D', 30),
  skin('d2', 'D', 10),
  skin('solo', 'Solo', 20),
  skin('ak1', 'AK-47', 19),
  skin('ak2', 'AK-47', 20),
  skin('ak3', 'AK-47', 40),
];
test('default and refreshed comparison only use weapons with two finishes', () => {
  const view = comparison(items, '', []);
  assert.deepEqual(view.weapons, ['D', 'AK-47']);
  assert.deepEqual(
    view.pair?.map((p) => p.id),
    ['ak1', 'ak2'],
  );
  const refreshed = comparison(items.slice(0, 4), 'AK-47', ['ak2', 'ak1']);
  assert.deepEqual(
    refreshed.pair?.map((p) => p.id),
    ['d1', 'd2'],
  );
  assert.equal(comparison(items.slice(0, 1), '', []).pair, null);
});
test('choosing the opposite finish swaps the pair, a third finish replaces just one side', () => {
  const pair = comparison(items, 'AK-47', ['ak2', 'ak1']).pair!;
  assert.deepEqual(selectFinish(pair, 0, 'ak1'), ['ak1', 'ak2']);
  assert.deepEqual(selectFinish(pair, 1, 'ak2'), ['ak1', 'ak2']);
  assert.deepEqual(selectFinish(pair, 1, 'ak3'), ['ak2', 'ak3']);
});
test('compares rounded displayed ruble prices and withholds comparisons for a missing offer', () => {
  const pair = comparison(items, 'AK-47', []).pair!;
  assert.deepEqual(comparePrices(pair), { cheaper: pair[0], rubDifference: 1, widths: [95, 100] });
  assert.equal(comparePrices([items[0], { ...items[1], priceMinor: 0 }]), null);
  assert.equal(comparePrices([items[0], { ...items[1], availability: 'unavailable' }]), null);
});
