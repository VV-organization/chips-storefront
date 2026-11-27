/** Integer hundredths of Chips and RUB. Round once at the transaction boundary. */
export const MAX_MONEY_MINOR = 999_999_999_999;

function minor(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_MONEY_MINOR) {
    throw new RangeError('MONEY_AMOUNT_INVALID');
  }
  return BigInt(value);
}
function bounded(value: bigint): number {
  if (value > BigInt(MAX_MONEY_MINOR)) throw new RangeError('MONEY_AMOUNT_OVERFLOW');
  return Number(value);
}
export function rubToChipsMinor(rubMinor: number): number {
  return bounded((minor(rubMinor) * 17n + 5n) / 10n);
}
export function chipsToRubReferenceMinor(chipsMinor: number): number {
  return bounded((minor(chipsMinor) * 10n + 8n) / 17n);
}
export function topUpFiatMinor(chipsMinor: number): number {
  if (chipsMinor < 1700) throw new RangeError('TOP_UP_AMOUNT_INVALID');
  return chipsToRubReferenceMinor(chipsMinor);
}
export function sumChipsMinor(amounts: readonly number[]): number {
  return bounded(amounts.reduce((total, value) => total + minor(value), 0n));
}
