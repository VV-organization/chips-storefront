import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { cartExpectations, rulesFor } from './allowances.mjs';
import { compare } from './compare.mjs';

function page(nodes) {
  return {
    nodes,
    order: {},
    styles: [{}],
    base: { color: 'black' },
    animations: [],
    scroll: [0, 0],
    pseudoBounds: {},
  };
}
function image(corner) {
  const png = new PNG({ width: 16, height: 16 });
  png.data.fill(255);
  png.data[0] = corner;
  return PNG.sync.write(png);
}
const node = {
  tag: 'a',
  own: 'Скины',
  box: [0, 0, 16, 16],
  tags: ['nav-title'],
  pseudos: { '': 0 },
  state: {},
};
test('a changed corner in an approved label still fails the pixel comparison', () => {
  const left = page({ nav: node }),
    right = page({ nav: { ...node, own: 'Каталог скинов' } });
  const { report } = compare(left, right, image(255), image(254));
  assert.equal(report.allowed[0].rule, 'nav-title');
  assert.equal(report.pixels, 1);
});
test('a changed pixel in an added approved parent still fails', () => {
  const left = page({}),
    right = page({
      method: { ...node, own: '', text: 'Оплата с баланса Chips', tags: ['cart-method-container'] },
    });
  const { report } = compare(left, right, image(255), image(254), rulesFor({ cart: true }, 104));
  assert.equal(report.allowed[0].rule, 'cart-method-container');
  assert.equal(report.pixels, 1);
});

test('shortfall waiver requires the exact fixture amount and rounded rubles', () => {
  const scene = { auth: true, cart: true, funds: 0 },
    expected = cartExpectations(scene, 104);
  assert.equal(expected.shortfall, 'Не хватает 1,04 Chips (≈ 0,61 ₽)');
  const before = { ...node, own: 'Рублёвый итог рассчитан по общей сумме Chips.', tags: ['cart-shortfall'] };
  const measured = (value) =>
    compare(
      page({ total: before }),
      page({ total: { ...before, own: value } }),
      image(255),
      image(255),
      rulesFor(scene, 104),
    ).report;
  assert.equal(measured(expected.shortfall).allowed.length, 1);
  for (const mutation of ['Не хватает 1,05 Chips (≈ 0,61 ₽)', 'Не хватает 1,04 Chips (≈ 0,62 ₽)']) {
    assert.equal(measured(mutation).allowed.length, 0);
    assert.equal(measured(mutation).differences[0].kind, 'text');
  }
});
