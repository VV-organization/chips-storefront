/** Must run before constructing a pool or executing destructive fixture SQL. */
export function requireSafeTestDatabase(target: string | undefined): string {
  if (!target) throw new Error('CHIPS_TEST_DATABASE_URL is required. Use isolated chips_test.');
  const url = new URL(target);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost', '127.0.0.1', 'postgres-test'].includes(url.hostname) || url.pathname !== '/chips_test' || url.username !== 'chips_test' || url.search || url.hash) {
    throw new Error('Refusing to reset a database other than local chips_test owned by chips_test.');
  }
  return target;
}
