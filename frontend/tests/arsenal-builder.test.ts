import assert from 'node:assert/strict';
import test from 'node:test';
import type { Product } from '../src/lib/types.ts';
import { builderView, initialBuilder, updateBuilder } from '../src/lib/arsenal-builder.ts';

function offer(id: string, categoryId: string, priceMinor: number): Product {
  return { id, slug: 'live-' + id, categoryId, priceMinor, availability: 'available' } as Product;
}
const items = [
  offer('p1', 'pistol', 17000),
  offer('p2', 'pistol', 34000),
  offer('r', 'rifle', 17000),
  offer('k', 'knife', 17000),
];
test('manual choices and pins survive invalid budgets, repricing and failed recombination', () => {
  const initial = initialBuilder(items);
  const selected = updateBuilder(initial, items, { type: 'select', slot: 0, id: 'p2' });
  const pinned = updateBuilder(selected, items, { type: 'pin', slot: 0 });
  assert.deepEqual(updateBuilder(pinned, items, { type: 'select', slot: 0, id: 'p1' }), pinned);
  const invalid = updateBuilder(pinned, items, { type: 'budget', value: 'x' });
  const failed = updateBuilder(invalid, items, { type: 'recombine' });
  assert.deepEqual(failed.ids, ['p2', 'r', 'k']);
  assert.deepEqual(failed.pins, [true, false, false]);
  assert.equal(builderView(items, failed).quote?.withinBudget, false);
  const refreshed = items.map((p) => (p.id === 'p2' ? { ...p, priceMinor: 85000 } : p));
  assert.equal(builderView(refreshed, pinned).quote?.rub, 70000);
});

test('a vanished choice leaves its own slot empty and cannot quote a partial set', () => {
  const initial = initialBuilder(items);
  const refreshed = items.slice(1);
  const view = builderView(refreshed, initial);
  assert.deepEqual(
    view.chosen.map((p) => p?.id ?? null),
    [null, 'r', 'k'],
  );
  assert.equal(view.quote, null);
  const restored = updateBuilder(initial, refreshed, { type: 'select', slot: 0, id: 'p2' });
  assert.deepEqual(restored.ids, ['p2', 'r', 'k']);
  assert.ok(builderView(refreshed, restored).quote?.withinBudget);
});

test('a curated choice without a live price remains visible and has no purchase total', () => {
  const initial = initialBuilder(items);
  const expired = items.map((p) =>
    p.id === 'k' ? { ...p, availability: 'unavailable' as const, priceMinor: 0 } : p,
  );
  const view = builderView(expired, initial);
  assert.deepEqual(
    view.chosen.map((p) => p?.id),
    ['p1', 'r', 'k'],
  );
  assert.equal(view.quote, null);
  const failed = updateBuilder(initial, expired, { type: 'recombine' });
  assert.deepEqual(failed.ids, initial.ids);
});
