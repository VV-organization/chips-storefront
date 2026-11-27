'use client';

import {useEffect, useMemo, useRef, useSyncExternalStore} from 'react';
import {createSafeStorage} from './browser-storage.ts';
import type {Customer, request} from './commerce';

const key = 'chips:favorites';
const empty: string[] = [];
const initial = {ids: empty, error: ''};
const serverSnapshot = () => initial;
const emptySubscription = () => () => {};
const browser = createSafeStorage(() => localStorage);

function uniqueIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 250 && !id.includes('\0')))] : [];
}

type LocalList = {guest: string[]; pending: Map<string, string[]>};

function parse(raw: string): LocalList {
  let stored;
  try { stored = JSON.parse(raw); } catch { stored = []; }
  if (Array.isArray(stored)) return {guest: uniqueIds(stored), pending: new Map()};
  return {
    guest: uniqueIds(stored?.guest),
    pending: new Map(Object.entries(stored?.pending ?? {}).map(([owner, ids]) => [owner, uniqueIds(ids)])),
  };
}

async function locked<T>(name: string, work: () => T | Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(name, work);
  return work();
}

export function createFavoritesStorage(port: {read: () => string; write: (raw: string) => void}) {
  function save({guest, pending}: LocalList) {
    // Ordinary guest lists keep their original array format. An interrupted import
    // keeps guest and claimed IDs in one atomic localStorage record until acknowledged.
    port.write(JSON.stringify(pending.size ? {guest, pending: Object.fromEntries(pending)} : guest));
  }
  return {
    guest: (raw: string) => parse(raw).guest,
    toggle: (id: string) => locked(key, () => {
      const list = parse(port.read());
      list.guest = list.guest.includes(id) ? list.guest.filter(item => item !== id) : [...list.guest, id];
      save(list);
    }),
    claim: (owner: string) => locked(key, () => {
      const list = parse(port.read());
      const pending = list.pending.get(owner) ?? [];
      if (!list.guest.length) return pending;
      const ids = [...new Set([...pending, ...list.guest])];
      list.pending.set(owner, ids);
      save({guest: [], pending: list.pending});
      return ids;
    }),
    acknowledge: (owner: string, saved: string[]) => locked(key, () => {
      const list = parse(port.read());
      const imported = new Set(saved);
      const remaining = list.pending.get(owner)?.filter(id => !imported.has(id));
      if (remaining?.length) list.pending.set(owner, remaining);
      else list.pending.delete(owner);
      save(list);
    }),
  };
}

const guestSnapshot = () => browser.read(key, '[]');
const local = createFavoritesStorage({
  read: guestSnapshot,
  write: raw => {
    browser.write(key, raw);
    window.dispatchEvent(new Event(key));
  },
});

function subscribeGuest(listener: () => void) {
  function external(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    browser.invalidate(key);
    listener();
  }
  window.addEventListener('storage', external);
  window.addEventListener(key, listener);
  return () => {
    window.removeEventListener('storage', external);
    window.removeEventListener(key, listener);
  };
}

type Change = {ids: string[]} | {id: string; saved: boolean};
type Response = {ownerId: string; ids: string[]};
type Call = (path: string, body: Change | undefined, signal: AbortSignal) => Promise<Response>;

export function createAccountFavorites(owner: string, storage: ReturnType<typeof createFavoritesStorage>, call: Call) {
  let state = initial;
  let loaded = false;
  let retryChange: {id: string; saved: boolean} | undefined;
  let queue = Promise.resolve();
  const listeners = new Set<() => void>();
  function publish(ids: string[], error = '') {
    state = {ids, error};
    listeners.forEach(listener => listener());
  }
  async function send(path: string, body: Change | undefined, signal: AbortSignal) {
    signal.throwIfAborted();
    const response = await call(path, body, signal);
    signal.throwIfAborted();
    if (response.ownerId !== owner) throw new Error('Session changed');
    return response.ids;
  }
  async function load(signal: AbortSignal) {
    const pending = await storage.claim(owner);
    let ids: string[] = [];
    if (!pending.length) ids = await send('/favorites', undefined, signal);
    for (let i = 0; i < pending.length; i += 100) {
      const batch = pending.slice(i, i + 100);
      ids = await send('/favorites/merge', {ids: batch}, signal);
      await storage.acknowledge(owner, batch);
    }
    signal.throwIfAborted();
    loaded = true;
    publish(ids);
  }
  function enqueue(signal: AbortSignal, work: () => Promise<void>) {
    queue = queue.then(() => locked(key + ':' + owner, async () => {
      if (!signal.aborted) await work();
    })).catch(() => {
      if (!signal.aborted) {
        loaded = false;
        publish(empty, 'Не удалось обновить избранное.');
      }
    });
    return queue;
  }
  async function save(change: {id: string; saved: boolean}, signal: AbortSignal) {
    retryChange = change;
    const ids = await send('/favorites/item', change, signal);
    retryChange = undefined;
    loaded = true;
    publish(ids);
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    refresh: (signal: AbortSignal) => enqueue(signal, () => load(signal)),
    retry: (signal: AbortSignal) => enqueue(signal, () => retryChange ? save(retryChange, signal) : load(signal)),
    toggle: (id: string, signal: AbortSignal) => enqueue(signal, async () => {
      if (!loaded) await load(signal);
      await save({id, saved: !state.ids.includes(id)}, signal);
    }),
  };
}

export function useFavorites(identity: {user: Customer; csrf: string} | null, ready: boolean, api: typeof request) {
  const owner = identity?.user.steam.connected ? identity.user.id : '';
  const csrf = identity?.csrf;
  const account = useMemo(() => owner ? createAccountFavorites(owner, local, (path, body, signal) =>
    api<Response>(path, body && {...body, ownerId: owner}, {csrf, signal, method: path === '/favorites/item' ? 'PUT' : undefined}),
  ) : null, [api, csrf, owner]);
  const session = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!account || !ready) return;
    const controller = new AbortController();
    session.current = controller;
    void account.refresh(controller.signal);
    return () => { controller.abort(); session.current = null; };
  }, [account, ready]);

  const remote = useSyncExternalStore(account?.subscribe ?? emptySubscription, account?.snapshot ?? serverSnapshot, serverSnapshot);
  const raw = useSyncExternalStore(subscribeGuest, guestSnapshot, () => '[]');
  const guest = useMemo(() => local.guest(raw), [raw]);
  return {
    favorites: ready ? (account ? remote.ids : guest) : empty,
    favoritesError: ready && account ? remote.error : '',
    retryFavorites: () => { if (session.current) void account?.retry(session.current.signal); },
    toggleFavorite(id: string) {
      if (!ready) return;
      if (!account) void local.toggle(id);
      else if (session.current) void account.toggle(id, session.current.signal);
    },
  };
}
