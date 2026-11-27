import { expect, it } from 'vitest';
import { requireSafeTestDatabase } from './test-database';
it('rejects missing, foreign and nonlocal databases before any reset', () => {
  for (const target of [undefined, 'postgres://foreign_test:x@localhost/foreign_test', 'postgres://chips_test:x@production/chips_test', 'postgres://root:x@localhost/chips_test', 'postgres://chips_test:x@localhost/chips', 'https://chips_test:x@localhost/chips_test']) {
    expect(() => requireSafeTestDatabase(target)).toThrow();
  }
});
it('accepts only explicitly isolated local test targets', () => {
  expect(requireSafeTestDatabase('postgres://chips_test:local@127.0.0.1:55440/chips_test')).toContain('/chips_test');
});
