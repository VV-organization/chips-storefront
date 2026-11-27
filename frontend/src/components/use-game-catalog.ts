'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  readCatalogPage,
  categoryLabel,
  emptyPage,
  savedCatalogPage,
  pageSize,
  type CatalogPage,
} from '@/lib/catalog-adapter';
import { loadFavorites } from '@/lib/catalog-favorites';
import type { GameId } from '@/lib/games';
import type { Product } from '@/lib/types';
import type { Filters } from '@/lib/filters';

export function useSavedProducts(ids: string[], curated: Product[]) {
  const key = JSON.stringify(ids);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; products: Product[]; error?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    loadFavorites(JSON.parse(key), curated, controller.signal)
      .then((products) => {
        if (!controller.signal.aborted) setState({ key, products });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, products: [], error: true });
      });
    return () => controller.abort();
  }, [key, curated, attempt]);
  return {
    products: state?.key === key ? state.products : undefined,
    error: state?.key === key && state.error,
    retry: () => setAttempt((a) => a + 1),
  };
}

type State = { key: string; page: CatalogPage; offset: number; nextOffset: number; error?: boolean };
export function useGameCatalog(game: GameId, filters: Filters, saved: boolean, savedProducts?: Product[]) {
  const filterKey = JSON.stringify(filters);
  const key = JSON.stringify([
    game,
    filterKey,
    saved,
    saved ? savedProducts?.map((p) => [p.id, p.priceRevision]) : null,
  ]);
  const [request, setRequest] = useState({ key, offset: 0, attempt: 0 });
  if (request.key !== key) setRequest({ key, offset: 0, attempt: 0 });
  const [state, setState] = useState<State>();
  const offset = request.key === key ? request.offset : 0;
  useEffect(() => {
    if (saved && !savedProducts) return;
    const controller = new AbortController();
    const params: Filters = JSON.parse(filterKey);
    const result = saved
      ? Promise.resolve(savedCatalogPage(savedProducts ?? [], game, params, offset))
      : readCatalogPage(game, params, offset, controller.signal);
    result
      .then((page) => {
        if (controller.signal.aborted) return;
        setState((prev) => {
          const products =
            offset > 0 && prev?.key === key
              ? [...new Map([...prev.page.products, ...page.products].map((p) => [p.id, p])).values()]
              : page.products;
          return {
            key,
            page: { ...page, products },
            offset,
            nextOffset: page.products.length ? offset + page.products.length : page.total,
          };
        });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setState((prev) =>
            prev?.key === key
              ? { ...prev, error: true }
              : { key, page: emptyPage, offset, nextOffset: 0, error: true },
          );
      });
    return () => controller.abort();
  }, [game, filterKey, key, offset, saved, savedProducts, request.attempt]);
  const current = state?.key === key ? state : undefined;
  const page = current?.page;
  const counts = page?.counts ?? emptyPage.counts;
  const categories = Object.keys(counts.byCategory).map((id) => ({ id, name: categoryLabel(id) }));
  const retry = useCallback(
    () => setRequest((r) => ({ key, offset, attempt: r.attempt + 1 })),
    [key, offset],
  );
  return {
    catalog: page && { products: page.products, categories },
    total: page?.total ?? 0,
    counts,
    hasMore: !!current && current.nextOffset < current.page.total,
    loading: !current || current.offset !== offset,
    error: current?.error,
    retry,
    more: () => setRequest({ key, offset: current?.nextOffset ?? pageSize, attempt: 0 }),
  };
}
