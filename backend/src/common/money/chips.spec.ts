import { expect, it } from 'vitest';
import { rubToChipsMinor, chipsToRubReferenceMinor, topUpFiatMinor, sumChipsMinor, MAX_MONEY_MINOR } from './chips';

it('rounds rational conversions once including order totals', () => {
  expect(rubToChipsMinor(5)).toBe(9);
  expect(rubToChipsMinor(1000)).toBe(1700);
  expect(chipsToRubReferenceMinor(sumChipsMinor([1, 1]))).toBe(1);
  expect(chipsToRubReferenceMinor(3_782_378_348)).toBe(2_224_928_440);
});
it('accepts fractional Chips from the minimum and enforces the bound', () => {
  expect(topUpFiatMinor(1700)).toBe(1000);
  expect(topUpFiatMinor(1701)).toBe(1001);
  for (const value of [1699, 1.1, Infinity, NaN, MAX_MONEY_MINOR + 1]) {
    expect(() => topUpFiatMinor(value)).toThrow();
  }
  expect(() => sumChipsMinor([MAX_MONEY_MINOR, 1])).toThrow();
});
