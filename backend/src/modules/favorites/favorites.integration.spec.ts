import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requireSafeTestDatabase } from '../../common/database/test-database';
import { commerceFixture, type CommerceFixture, type FixtureIdentity } from '../../test-support/commerce-fixture';

describe.skipIf(!process.env.CHIPS_TEST_DATABASE_URL)('Steam favorites', () => {
  let app: CommerceFixture;
  let alice: FixtureIdentity;
  let bob: FixtureIdentity;
  let email: FixtureIdentity;
  beforeAll(async () => {
    app = await commerceFixture(requireSafeTestDatabase(process.env.CHIPS_TEST_DATABASE_URL));
    alice = await app.identity('favorites-a');
    bob = await app.identity('favorites-b', false);
    await app.pool.query('UPDATE users SET steam_id64=$1 WHERE id=$2', ['76561198000000901', bob.userId]);
    email = await app.identity('favorites-email', false);
  });
  afterAll(async () => { await app.close(); });
  const get = (who: FixtureIdentity) => app.http().get('/favorites').set('Cookie', who.cookie);
  const merge = (who: FixtureIdentity, ids: string[]) => app.http().post('/favorites/merge')
    .set('Cookie', who.cookie).set('X-CSRF-Token', who.csrf).send({ ownerId: who.userId, ids });
  const set = (who: FixtureIdentity, id: string, saved: boolean) => app.http().put('/favorites/item')
    .set('Cookie', who.cookie).set('X-CSRF-Token', who.csrf).send({ ownerId: who.userId, id, saved });

  it('requires a Steam session, matching owner and session CSRF on writes', async () => {
    await app.http().get('/favorites').expect(401);
    await get(email).expect(403);
    await merge(email, ['legacy']).expect(403);
    await app.http().post('/favorites/merge').set('Cookie', alice.cookie)
      .send({ ownerId: alice.userId, ids: ['legacy'] }).expect(403);
    await app.http().put('/favorites/item').set('Cookie', bob.cookie).set('X-CSRF-Token', bob.csrf)
      .send({ ownerId: alice.userId, id: 'legacy', saved: true }).expect(409);
    await get(bob).expect(200, { ownerId: bob.userId, ids: [] });
  });

  it('preserves legacy and cross-game IDs in order across retries, sessions and a server restart', async () => {
    const legacy = 'ref-rust-13a2d82b-2529-438d-9611-2ec0aee80869';
    const saved = { ownerId: alice.userId, ids: ['cs2-existing', legacy, 'tf2-old'] };
    await set(alice, 'cs2-existing', true).expect(200);
    const guest = [legacy, 'tf2-old', 'cs2-existing', legacy];
    await merge(alice, guest).expect(200, saved);
    await merge(alice, guest).expect(200, saved);
    await app.restart();
    await get(alice).expect(200, saved);
    await get(bob).expect(200, { ownerId: bob.userId, ids: [] });
    await set(alice, legacy, false).expect(200);
    await set(alice, legacy, false).expect(200);
    await set(alice, legacy, true).expect(200, { ownerId: alice.userId, ids: ['cs2-existing', 'tf2-old', legacy] });
  });

  it('retains concurrent additions and rejects malformed batches atomically', async () => {
    await Promise.all([merge(bob, ['rust', 'shared']).expect(200), merge(bob, ['tf2', 'shared']).expect(200)]);
    const initial = await get(bob).expect(200);
    expect((initial.body as {ids: string[]}).ids.sort()).toEqual(['rust', 'shared', 'tf2']);
    await merge(bob, ['ok', '']).expect(400);
    await set(bob, 'x'.repeat(251), true).expect(400);
    const final = await get(bob).expect(200);
    expect((final.body as {ids: string[]}).ids.sort()).toEqual(['rust', 'shared', 'tf2']);
    await app.http().post('/session/logout').set('Cookie', bob.cookie).set('X-CSRF-Token', bob.csrf).expect(204);
    await get(bob).expect(401);
  });
});
