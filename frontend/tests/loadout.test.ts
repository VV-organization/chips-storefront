import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/lib/loadout.ts';
import type {Product} from '../src/lib/types.ts';

function offer(id: string, categoryId: string, priceMinor: number): Product {
  return {id, slug: 'offer-' + id, categoryId, priceMinor, availability: 'available'} as Product;
}
const catalog = [
  offer('p1', 'pistol', 17000), offer('p2', 'pistol', 34000),
  offer('r1', 'rifle', 17000), offer('r2', 'rifle', 34000),
  offer('k1', 'knife', 17000), offer('k2', 'knife', 34000),
];
const initial = [catalog[0], catalog[2], catalog[4]];
const nextIdsByPinMask = [
  ['p1','r1','k2'], ['p1','r1','k2'], ['p1','r1','k2'], ['p1','r1','k2'],
  ['p1','r2','k1'], ['p1','r2','k1'], ['p2','r1','k1'], ['p1','r1','k1'],
];

for (const [mask, expected] of nextIdsByPinMask.entries()) {
  test('recombination preserves pins and cycles in price order for mask ' + mask, () => {
    const pins = initial.map((_, index) => Boolean(mask & (1 << index)));
    const seen: string[][] = [];
    let selection = initial;
    do {
      const combination = model.recombine(catalog, selection, pins, '600');
      assert.ok(combination);
      const ids = combination.map(item => item.id);
      assert.ok(!seen.some(other => other.join() === ids.join()));
      seen.push(ids);
      pins.forEach((locked, index) => {
        if (locked) assert.equal(combination[index], initial[index]);
      });
      selection = combination;
    } while (selection.some((item, index) => item !== initial[index]));
    assert.deepEqual(seen[0], expected);
    assert.equal(seen.length, 2 ** pins.filter(pin => !pin).length);
  });
}

test('unavailable or stale pinned products cannot be silently replaced or quoted', () => {
  const pins = [true, false, false];
  for (const change of [{availability:'unavailable'}, {slug:undefined}, {priceMinor:0}, {priceMinor:85000}]) {
    const refreshed = catalog.map(item => item.id === 'p1' ? {...item, ...change} as Product : item);
    assert.equal(model.recombine(refreshed, initial, pins, '500'), null);
  }
  assert.equal(model.recombine(catalog.slice(1), initial, pins, '500'), null);
  assert.equal(model.recombine(catalog, initial, pins, 'abc'), null);
  assert.equal(model.recombine(catalog, initial, pins, '299.99'), null);
});

test('recombination fills unlocked positions using distinct purchasable offers', () => {
  const refreshed = catalog.map(item => item.id === 'p1' ? {...item, priceMinor:0} :
    item.id === 'k1' ? {...item, slug:'offer-r1'} : item);
  const next = model.recombine(refreshed, initial, [false, true, false], '500');
  assert.deepEqual(next?.map(item => item.id), ['p2','r1','k2']);
});

test('cart membership compares canonical live slugs even when curated ids differ', () => {
  const cart = initial.map(p => ({...p, id:'live-' + p.id}));
  assert.equal(model.loadoutPurchaseState(initial, cart), 'in-cart');
  assert.equal(model.loadoutPurchaseState(initial, [{...initial[0], slug:'different'}, ...cart.slice(1)]), 'available');
  assert.equal(model.loadoutPurchaseState(initial.slice(0, 2), cart), 'unavailable');
  assert.equal(model.loadoutPurchaseState([initial[0], initial[0], initial[2]], cart), 'unavailable');
});
