import "./test-support/isolated-environment";
import { requireSafeTestDatabase } from './common/database/test-database';
import { Pool, type PoolClient } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { beforeAll, afterAll } from 'vitest';

const target = requireSafeTestDatabase(process.env.CHIPS_TEST_DATABASE_URL);
process.env.DATABASE_URL = target;
const pool = new Pool({ connectionString: target, max: 1, connectionTimeoutMillis: 5000 });
let client: PoolClient | undefined;

// Hold the same session lock for the entire suite, including fixture teardown.
beforeAll(async () => {
  client = await pool.connect();
  const identity = await client.query<{ isolated: boolean }>(
    "SELECT current_database()='chips_test' AND current_user='chips_test' AND pg_get_userbyid(datdba)=current_user AS isolated FROM pg_database WHERE datname=current_database()",
  );
  if (!identity.rows[0]?.isolated) throw new Error('Unexpected test database identity');
  await client.query("SELECT pg_advisory_lock(hashtext('chips-test-suite'))");
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public');
  await migrate(drizzle(client), { migrationsFolder: './drizzle/migrations' });
}, 180_000);
afterAll(async () => {
  client?.release(true);
  await pool.end();
});
