import type { Product } from './types.ts';
import { duoQuote } from './duo.ts';
import { hasLiveOffer, loadoutPurchaseState, recombine, slots } from './loadout.ts';

type Builder = { ids: string[]; pins: boolean[]; budget: string; message: string };
type Action =
  | { type: 'select'; slot: number; id: string }
  | { type: 'pin'; slot: number }
  | { type: 'budget'; value: string }
  | { type: 'recombine' };

function slotOptions(products: Product[]) {
  return slots.map((category) =>
    products
      .filter((p) => p.categoryId === category)
      .sort((a, b) => Number(hasLiveOffer(b)) - Number(hasLiveOffer(a)) || a.priceMinor - b.priceMinor),
  );
}

export function initialBuilder(products: Product[]): Builder {
  return {
    ids: slotOptions(products).map((pool) => pool[0]?.id ?? ''),
    pins: [false, false, false],
    budget: '30 000',
    message: '',
  };
}

export function builderView(products: Product[], state: Builder, cart: Product[] = []) {
  const pools = slotOptions(products);
  const chosen = pools.map((pool, index) =>
    state.ids[index] ? pool.find((p) => p.id === state.ids[index]) : pool[0],
  );
  const items = chosen.filter((p): p is Product => Boolean(p));
  const purchase = loadoutPurchaseState(items, cart);
  const quote =
    purchase === 'unavailable'
      ? null
      : duoQuote(
          items.map((p) => p.priceMinor),
          state.budget,
        );
  return { pools, chosen, items, purchase, quote };
}

export function updateBuilder(state: Builder, products: Product[], action: Action): Builder {
  if (action.type === 'budget') return { ...state, budget: action.value, message: '' };
  const { pools, chosen } = builderView(products, state);
  const ids = chosen.map((item, index) => item?.id ?? state.ids[index]);
  if (action.type === 'pin') {
    return { ...state, ids, pins: state.pins.map((pin, i) => (i === action.slot ? !pin : pin)), message: '' };
  }
  if (action.type === 'select') {
    if (state.pins[action.slot] || !pools[action.slot]?.some((p) => p.id === action.id)) return state;
    ids[action.slot] = action.id;
    return { ...state, ids, message: '' };
  }
  const next = recombine(products, chosen, state.pins, state.budget);
  if (next) {
    const changed = next.some((p, index) => p.id !== ids[index]);
    return {
      ...state,
      ids: next.map((p) => p.id),
      message: changed
        ? 'Новый комплект подобран. Закреплённые предметы сохранены.'
        : 'Это единственный подходящий комплект. Открепи предмет или увеличь бюджет, чтобы увидеть другие варианты.',
    };
  }
  const unavailable = pools.some((pool, i) =>
    state.pins[i] ? !chosen[i] || !hasLiveOffer(chosen[i]) : !pool.some(hasLiveOffer),
  );
  return {
    ...state,
    message: unavailable
      ? 'Сейчас не хватает доступных предметов для полного комплекта. Текущий выбор сохранён.'
      : 'В этот бюджет комплект не помещается. Увеличь сумму или открепи дорогой предмет. Текущий выбор сохранён.',
  };
}
