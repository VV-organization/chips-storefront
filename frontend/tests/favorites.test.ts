import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFavoritesStorage, createAccountFavorites } from '../src/lib/use-favorites.ts';

function browser(initial: string[]) {
  let raw = JSON.stringify(initial);
  const storage = createFavoritesStorage({read: () => raw, write: value => { raw = value; }});
  return { storage, snapshot: () => raw };
}

function account(owner: string, local: ReturnType<typeof browser>, existing: string[] = []) {
  let server = [...existing];
  let offline = false;
  const controller = createAccountFavorites(owner, local.storage, async (path, body) => {
    if (offline) throw new Error('Offline');
    if (path === '/favorites/merge' && body && 'ids' in body) server = [...new Set([...server, ...body.ids])];
    if (path === '/favorites/item' && body && 'id' in body) {
      const {id, saved} = body;
      server = saved ? [...new Set([...server, id])] : server.filter(item => item !== id);
    }
    return { ownerId: owner, ids: [...server] };
  });
  return {controller, server: () => server, offline: (value: boolean) => { offline = value; }};
}

test('guest keeps the legacy localStorage array and insertion order across games', async () => {
  const local = browser(['ref-rust-old', 'cs2-old', 'tf2-old', 'cs2-old']);
  await local.storage.toggle('cs2-old');
  await local.storage.toggle('cs2-old');
  assert.deepEqual(JSON.parse(local.snapshot()), ['ref-rust-old', 'tf2-old', 'cs2-old']);
});

test('a failed merge stays with its verified owner through logout and another customer login', async () => {
  const local = browser(['rust-old', 'tf2-old']);
  const a = account('steam-a', local, ['cs2', 'rust-old']);
  const b = account('steam-b', local);
  const signal = new AbortController().signal;
  a.offline(true);
  await a.controller.refresh(signal);
  assert.ok(a.controller.snapshot().error);
  assert.deepEqual(local.storage.guest(local.snapshot()), []);
  await local.storage.toggle('guest-b');
  await b.controller.refresh(signal);
  assert.deepEqual(b.server(), ['guest-b']);
  a.offline(false);
  await a.controller.refresh(signal);
  assert.deepEqual(a.server(), ['cs2', 'rust-old', 'tf2-old']);
  assert.deepEqual(JSON.parse(local.snapshot()), []);
});

test('rapid account edits serialize and never write account items into guest storage', async () => {
  const local = browser([]);
  const a = account('steam-a', local);
  const signal = new AbortController().signal;
  await a.controller.refresh(signal);
  await Promise.all(['x','y','x'].map(id => a.controller.toggle(id, signal)));
  assert.deepEqual(a.server(), ['y']);
  assert.deepEqual(a.controller.snapshot().ids, ['y']);
  assert.deepEqual(JSON.parse(local.snapshot()), []);
});

test('a response for a different cookie owner cannot populate the displayed list', async () => {
  const local = browser([]);
  const a = createAccountFavorites('steam-a', local.storage, async () => ({ ownerId: 'steam-b', ids: ['private'] }));
  await a.refresh(new AbortController().signal);
  assert.deepEqual(a.snapshot().ids, []);
  assert.ok(a.snapshot().error);
});

test('a changed session invalidates private favorites already on screen', async () => {
  const local = browser([]);
  let ownerId = 'steam-a';
  const a = createAccountFavorites(ownerId, local.storage, async () => ({ownerId, ids: [ownerId]}));
  const signal = new AbortController().signal;
  await a.refresh(signal);
  assert.deepEqual(a.snapshot().ids, ['steam-a']);
  ownerId = 'steam-b';
  await a.refresh(signal);
  assert.deepEqual(a.snapshot().ids, []);
});

test('a lost write response retries the same membership and an aborted response stays hidden', async () => {
  const local = browser([]);
  const server = new Set<string>();
  let loseResponse = true;
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const a = createAccountFavorites('steam-a', local.storage, async (_path, body) => {
    if (body && 'id' in body) {
      if (body.saved) server.add(body.id);
      else server.delete(body.id);
      if (loseResponse) { loseResponse = false; throw new Error('Lost response'); }
      if (body.id === 'delayed') { entered.resolve(); await gate.promise; }
    }
    return {ownerId: 'steam-a', ids: [...server]};
  });
  const session = new AbortController();
  await a.refresh(session.signal);
  await a.toggle('first', session.signal);
  assert.ok(a.snapshot().error);
  await a.retry(session.signal);
  assert.deepEqual(a.snapshot().ids, ['first']);
  const change = a.toggle('delayed', session.signal);
  await entered.promise;
  session.abort();
  gate.resolve();
  await change;
  assert.deepEqual(a.snapshot().ids, ['first']);
});
