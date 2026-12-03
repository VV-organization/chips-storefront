import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blindPairs, visualTraits, tasteProfile, recommendBlindBundle } from '../src/lib/blind-choice.ts';
import * as blind from '../src/lib/blind-choice.ts';
import { sumPrices } from '../src/lib/money.ts';
import type { Product } from '../src/lib/types.ts';
const rawProducts = JSON.parse(fs.readFileSync(new URL('../src/data/catalog.json', import.meta.url), 'utf8'))
  .products as Product[];
const products = rawProducts.map((p) => ({
  ...p,
  slug: 'offer-' + p.id,
  availability: 'available' as const,
}));
const left = blindPairs.map((p) => p[0]),
  right = blindPairs.map((p) => p[1]);
test('a sold-out Bowie finish is replaced throughout all five rounds and in the revealed profile', () => {
  const live = products.filter((p) => p.id !== blindPairs[3][0]);
  const pairs = blind.availableBlindPairs(live);
  assert.equal(pairs.length, 5);
  assert.equal(new Set(pairs.flat()).size, 10);
  assert.equal(pairs[3][1], blindPairs[3][1]);
  const bowie = live.find((p) => p.id === pairs[3][0])!;
  assert.equal(bowie.weapon, 'Нож Боуи');
  assert.notEqual(bowie.finish, live.find((p) => p.id === pairs[3][1])!.finish);
  let state = blind.transition(blind.emptyBlindSession, { type: 'start' }, pairs);
  for (const [id] of pairs) {
    state = blind.transition(state, { type: 'choose', id }, pairs);
    state = blind.transition(state, { type: 'next' }, pairs);
  }
  assert.equal(state.step, 5);
  const result = recommendBlindBundle(live, state.answers, '30000', pairs);
  assert.ok(result.profile.chosen.includes(bowie.id));
  assert.ok(result.items);
});
test('all duels use available, different finishes of the same weapon and have visual descriptions', () => {
  for (const pair of blindPairs) {
    const items = pair.map((id) => products.find((p) => p.id === id)!);
    assert.ok(items.every(Boolean));
    assert.equal(
      items[0].weapon.replace('Нож Боуи', 'Bowie Knife'),
      items[1].weapon.replace('Нож Боуи', 'Bowie Knife'),
    );
    assert.notEqual(items[0].finish, items[1].finish);
    assert.ok(pair.every((id) => visualTraits[id]?.length));
  }
});
test('opposite choices change the profile and recommended bundle', () => {
  assert.notDeepEqual(tasteProfile(left).counts, tasteProfile(right).counts);
  const a = recommendBlindBundle(products, left, '30000'),
    b = recommendBlindBundle(products, right, '30000');
  assert.ok(a.items && b.items);
  assert.notDeepEqual(
    a.items.map((p) => p.id),
    b.items.map((p) => p.id),
  );
});
test('recommendations have three distinct categories and respect exact rounded total', () => {
  for (let mask = 0; mask < 32; mask++) {
    const answers = blindPairs.map((p, i) => p[(mask >> i) & 1]);
    for (const budget of ['7400', '10000', '30000']) {
      const r = recommendBlindBundle(products, answers, budget);
      if (r.items) {
        assert.deepEqual(
          r.items.map((p) => p.categoryId),
          ['pistol', 'rifle', 'knife'],
        );
        assert.ok(sumPrices(r.items.map((p) => p.priceMinor)).rub <= Number(budget) * 100);
      }
    }
  }
});
test('invalid, insufficient, incomplete and unavailable data never produce an addable bundle', () => {
  for (const budget of ['abc', '-1', '0', '1'])
    assert.equal(recommendBlindBundle(products, left, budget).items, null);
  assert.equal(recommendBlindBundle(products, left.slice(0, 2), '30000').items, null);
  const unavailable = recommendBlindBundle(
    products.filter((p) => p.categoryId !== 'knife'),
    left,
    '30000',
  );
  assert.equal(unavailable.items, null);
  assert.equal(unavailable.minimum, null);
  const small = recommendBlindBundle(products, left, '1');
  assert.ok(small.minimum! > 100);
});
test('edited answers change profile without counting an invalid duplicate vote', () => {
  assert.equal(tasteProfile([left[0], left[0]]).chosen.length, 1);
  const changed: string[] = [...left];
  changed[0] = right[0];
  assert.notDeepEqual(tasteProfile(left).counts, tasteProfile(changed).counts);
});

// Captured from the design reference on its 68 curated prices at a 30,000 ₽ budget.
const expectedByPath = [
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Охотничий нож | Дамасская сталь'],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Охотничий нож | Дамасская сталь'],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Охотничий нож | Дамасская сталь'],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Охотничий нож | Дамасская сталь'],
  [
    'Desert Eagle | Механо-пушка',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Складной нож | Поверхностная закалка',
  ],
  [
    'Desert Eagle | Механо-пушка',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Складной нож | Поверхностная закалка',
  ],
  [
    'Desert Eagle | Механо-пушка',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Охотничий нож | Дамасская сталь',
  ],
  [
    'Desert Eagle | Механо-пушка',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Охотничий нож | Дамасская сталь',
  ],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'StatTrak™ M4A4 | The Emperor', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'StatTrak™ M4A4 | The Emperor', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'AK-47 | Asiimov', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['Desert Eagle | Механо-пушка', 'AK-47 | Asiimov', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['StatTrak™ Desert Eagle | Ржавый кобальт', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Патина'],
  ['USP-S | Путеводитель', 'M4A4 | Cyber Security', 'StatTrak™ ★ Складной нож | Поверхностная закалка'],
  ['StatTrak™ Desert Eagle | Ржавый кобальт', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Патина'],
  ['USP-S | Путеводитель', 'M4A4 | Cyber Security', 'Классический нож | Кровавая паутина'],
  [
    'StatTrak™ Desert Eagle | Ржавый кобальт',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Охотничий нож | Дамасская сталь',
  ],
  [
    'USP-S | Путеводитель',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Складной нож | Поверхностная закалка',
  ],
  [
    'StatTrak™ Desert Eagle | Ржавый кобальт',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Нож Боуи | Патина',
  ],
  [
    'USP-S | Путеводитель',
    'StatTrak™ M4A4 | The Emperor',
    'StatTrak™ ★ Складной нож | Поверхностная закалка',
  ],
  ['USP-S | Whiteout', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['USP-S | Путеводитель', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['USP-S | Whiteout', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['USP-S | Путеводитель', 'M4A4 | Cyber Security', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['P250 | Undertow', 'StatTrak™ M4A4 | The Emperor', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['USP-S | Путеводитель', 'StatTrak™ M4A4 | The Emperor', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['USP-S | Whiteout', 'StatTrak™ M4A4 | The Emperor', 'StatTrak™ ★ Нож Боуи | Убийство'],
  ['USP-S | Путеводитель', 'StatTrak™ M4A4 | The Emperor', 'StatTrak™ ★ Нож Боуи | Убийство'],
];
for (const [mask, expected] of expectedByPath.entries()) {
  test('blind path ' + mask + ' reveals the five votes and selects its reference bundle', () => {
    let session = blind.transition(blind.emptyBlindSession, { type: 'start' });
    const answers = blindPairs.map((pair, index) => pair[(mask >> index) & 1]);
    for (const answer of answers) {
      session = blind.transition(session, { type: 'choose', id: answer });
      session = blind.transition(session, { type: 'next' });
    }
    assert.equal(session.step, 5);
    assert.deepEqual(session.answers, answers);
    assert.deepEqual(
      recommendBlindBundle(products, session.answers, session.budget).items?.map((p) => p.name),
      expected,
    );
  });
}

test('blind session gates rounds, retains votes when editing and clears them on restart', () => {
  let session = blind.transition(blind.emptyBlindSession, { type: 'start' });
  assert.equal(blind.transition(session, { type: 'next' }), session);
  assert.equal(blind.transition(session, { type: 'choose', id: right[1] }), session);
  session = blind.transition(session, { type: 'choose', id: left[0] });
  session = blind.transition(session, { type: 'next' });
  session = blind.transition(session, { type: 'back' });
  assert.equal(session.answers[0], left[0]);
  session = blind.transition(session, { type: 'budget', value: '45000' });
  assert.deepEqual(blind.transition(session, { type: 'start' }), { answers: [], step: 0, budget: '45000' });
});

test('missing knife offers preserve the taste profile and yield no zero-cost quote', () => {
  const snapshot = products.map((p) =>
    p.categoryId === 'knife' ? { ...p, availability: 'unavailable' as const, priceMinor: 0 } : p,
  );
  const result = recommendBlindBundle(snapshot, left, '30000');
  assert.deepEqual(result.profile.chosen, left);
  assert.equal(result.minimum, null);
  assert.equal(result.items, null);
});
