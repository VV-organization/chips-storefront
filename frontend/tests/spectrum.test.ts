import test from 'node:test';
import assert from 'node:assert/strict';
import * as discovery from '../src/lib/discovery.ts';
import type { Product } from '../src/lib/types.ts';
const ids = discovery.curatedColors.mono;
const catalog = [...ids]
  .reverse()
  .map((id, i) => ({ id, slug: 'live-' + i, availability: 'available', priceMinor: 1 }) as Product);
test('palette keeps editorial order and selection by curated id after a refresh', () => {
  const view = discovery.paletteView(catalog, 'mono', ids[2]);
  assert.deepEqual(
    view.pool.map((p) => p.id),
    ids,
  );
  assert.equal(view.index, 2);
  const refreshed = discovery.paletteView(
    catalog.filter((p) => p.id !== ids[1]),
    'mono',
    ids[2],
  );
  assert.equal(refreshed.current?.id, ids[2]);
  assert.equal(refreshed.index, 1);
});
test('a removed selection resets the dock and caption together to the first visible item', () => {
  const view = discovery.paletteView(catalog.slice(1), 'mono', ids.at(-1)!);
  assert.equal(view.current?.id, ids[0]);
  assert.equal(view.index, 0);
});
test('unavailable finishes remain browsable, empty palettes have no active item', () => {
  const view = discovery.paletteView(
    [{ ...catalog[0], availability: 'unavailable', priceMinor: 0 }],
    'mono',
    '',
  );
  assert.equal(view.current?.id, catalog[0].id);
  assert.equal(discovery.paletteView(catalog, 'blue', '').current, undefined);
});
