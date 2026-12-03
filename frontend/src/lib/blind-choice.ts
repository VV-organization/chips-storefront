import type { Product } from './types.ts';
import { combinations, hasLiveOffer, slots } from './loadout.ts';
import { parseAmount, sumPrices } from './money.ts';

export const traitLabels = {
  mono: 'Монохром',
  cool: 'Холодные оттенки',
  warm: 'Тёплые оттенки',
  clean: 'Лаконичное покрытие',
  pattern: 'Выразительный рисунок',
};
export type Trait = keyof typeof traitLabels;
// Deliberate editorial tags describe the visible finish, never its price or rarity.
const groups: { tags: Trait[]; ids: string[] }[] = [
  {
    tags: ['mono', 'clean'],
    ids: [
      'swap-1557c8700f3a',
      'baron-1a5f3d48-c150-4cf6-ad3a-9e5916c737c3',
      'baron-1058eb36-9557-4a3c-bde0-12a4937ea9cd',
      'swap-466dad7996bd',
      'baron-765cbc04-26de-413a-97c4-27ad9bfb150c',
      'baron-31bd019d-3af9-49e3-8df6-7ff2918fb067',
      'swap-a36fe80a549b',
      'baron-11915c97-9913-469f-8a22-27be8897762d',
    ],
  },
  {
    tags: ['mono', 'pattern'],
    ids: [
      'baron-83abe985-036c-4fc4-9eae-50dba886f7c5',
      'baron-2543db74-1727-4fe4-b923-decbc9dd9d1e',
      'baron-17bc1409-f27e-4b8d-bced-c703c60d054a',
      'baron-43721b9f-3c8b-46a0-804e-f25990b74c34',
      'baron-0e4fd888-26a4-4e5a-a122-161eb5d87e8d',
    ],
  },
  {
    tags: ['cool', 'clean'],
    ids: [
      'baron-4d87d012-3437-4ce8-8cdb-510b213f41d7',
      'swap-f552ddd674fb',
      'swap-8d1c7a992820',
      'swap-522f63d89206',
      'swap-a360a2cd8d9d',
      'swap-792a31fd6da7',
      'swap-118b28a7085c',
    ],
  },
  {
    tags: ['cool', 'pattern'],
    ids: [
      'baron-05740431-5c55-488c-9574-ea5b83637a00',
      'swap-81a203d41995',
      'baron-6144d89b-105c-482a-8dc0-07319aac4e69',
      'swap-0a7a560b8522',
      'swap-c3c3dcbd3587',
      'baron-6d0c0135-396b-4479-ab70-0a8155b6b541',
      'baron-dbd7237d-261c-4cbb-b704-1d55fdf0d91e',
      'baron-d978599a-2b79-43a4-891c-53b03d01f487',
      'baron-a2688596-7a1d-48bf-898c-779ad97102f5',
    ],
  },
  {
    tags: ['warm', 'clean'],
    ids: [
      'baron-116ac83e-d2ea-4804-8170-e13f2ef862b4',
      'swap-0889d5f8f420',
      'swap-e34d219eeaf3',
      'swap-d2e14f099361',
      'swap-978c1533a2f4',
    ],
  },
  {
    tags: ['warm', 'pattern'],
    ids: [
      'swap-ba19f94fd9cd',
      'swap-75bd510204bb',
      'baron-8f472a56-a332-4c38-b386-68497a9b9046',
      'swap-d4de79734801',
      'swap-35d1bd8ccb42',
      'baron-9329f0e9-76fc-4ae9-947e-d4b6d9e405c4',
      'baron-d245a0b8-ee63-4e67-9198-409841b76c87',
      'baron-b0695984-55b6-4137-b90e-4e8b272c47fc',
      'baron-ea5b71ef-436c-4b88-9527-4075708ea963',
    ],
  },
];
export const visualTraits: Record<string, Trait[]> = Object.fromEntries(
  groups.flatMap((g) => g.ids.map((id) => [id, g.tags])),
);
export const blindPairs = [
  ['swap-1557c8700f3a', 'baron-83abe985-036c-4fc4-9eae-50dba886f7c5'],
  ['baron-05740431-5c55-488c-9574-ea5b83637a00', 'swap-ba19f94fd9cd'],
  ['swap-75bd510204bb', 'swap-81a203d41995'],
  ['swap-522f63d89206', 'baron-8f472a56-a332-4c38-b386-68497a9b9046'],
  ['baron-2543db74-1727-4fe4-b923-decbc9dd9d1e', 'baron-4d87d012-3437-4ce8-8cdb-510b213f41d7'],
] as const;
type Duel = readonly [string, string];

export function availableBlindPairs(products: Product[]): Duel[] {
  const offers = products.filter((p) => visualTraits[p.id] && hasLiveOffer(p));
  const byId = new Map(offers.map((p) => [p.id, p]));
  const groups = new Map<string, Product[]>();
  const weaponOf = (p: Product) => p.marketHashName?.split(' | ')[0].replace(/★|StatTrak™|Souvenir/g, '').trim() ?? p.weapon;
  for (const p of offers) {
    const weapon = weaponOf(p);
    const pool = groups.get(weapon);
    if (pool) pool.push(p);
    else groups.set(weapon, [p]);
  }
  const reserved = new Set<string>(blindPairs.flat().filter((id) => byId.has(id)));
  const pairs: Duel[] = [];
  for (const [left, right] of blindPairs) {
    const a = byId.get(left), b = byId.get(right);
    if (a && b) { pairs.push([left, right]); continue; }
    const kept = a ?? b;
    if (kept) {
      const partner = groups.get(weaponOf(kept))?.find((p) => !reserved.has(p.id) && p.finish !== kept.finish);
      if (partner) {
        reserved.add(partner.id);
        pairs.push(a ? [a.id, partner.id] : [partner.id, kept.id]);
        continue;
      }
    }
    for (const group of groups.values()) {
      const first = group.find((p) => !reserved.has(p.id));
      const second = first && group.find((p) => !reserved.has(p.id) && p.finish !== first.finish);
      if (!first || !second) continue;
      reserved.add(first.id);
      reserved.add(second.id);
      pairs.push([first.id, second.id]);
      break;
    }
  }
  return pairs;
}

export function tasteProfile(answers: string[], pairs: readonly Duel[] = blindPairs) {
  const chosen = answers.filter((id, index) => pairs[index]?.includes(id));
  const counts: Record<Trait, number> = { mono: 0, cool: 0, warm: 0, clean: 0, pattern: 0 };
  for (const id of chosen) {
    for (const trait of visualTraits[id]) counts[trait] += 1;
  }
  const ranked = (Object.keys(counts) as Trait[])
    .filter((trait) => counts[trait] > 0)
    .sort((a, b) => counts[b] - counts[a]);
  return { chosen, counts, ranked };
}

export function recommendBlindBundle(products: Product[], answers: string[], amount: string, pairs: readonly Duel[] = blindPairs) {
  const profile = tasteProfile(answers, pairs);
  const budget = parseAmount(amount);
  const invalidBudget = budget === null || budget <= 0;
  const scores = new Map<string, number>();
  const offers = products.filter((product) => visualTraits[product.id] && hasLiveOffer(product));
  for (const { id } of offers) {
    const affinity = visualTraits[id].reduce((total, trait) => total + profile.counts[trait], 0);
    scores.set(id, affinity + (profile.chosen.includes(id) ? 3 : 0));
  }

  const pools = slots.map((slot) => offers.filter((item) => item.categoryId === slot));
  let best: { items: Product[]; score: number; cost: number } | null = null;
  let minimum: number | null = null;
  for (const items of combinations(pools)) {
    const cost = sumPrices(items.map((item) => item.priceMinor)).rub;
    minimum = minimum === null ? cost : Math.min(minimum, cost);
    if (invalidBudget || cost > budget || profile.chosen.length !== blindPairs.length) continue;
    const score = items.reduce((sum, item) => sum + scores.get(item.id)!, 0);
    if (!best || score > best.score || (score === best.score && cost < best.cost)) {
      best = { items, score, cost };
    }
  }
  return { items: best?.items ?? null, minimum, budget, profile, invalidBudget };
}

export type BlindSession = { step: number; answers: string[]; budget: string };
export const emptyBlindSession: BlindSession = { step: -1, answers: [], budget: '30 000' };
export type BlindAction =
  | { type: 'start' | 'back' | 'next' }
  | { type: 'choose'; id: string }
  | { type: 'budget'; value: string };

export function transition(session: BlindSession, action: BlindAction, pairs: readonly Duel[] = blindPairs): BlindSession {
  const pair = pairs[session.step];
  switch (action.type) {
    case 'start':
      return { ...emptyBlindSession, step: 0, budget: session.budget };
    case 'budget':
      return { ...session, budget: action.value };
    case 'back':
      return session.step > 0 ? { ...session, step: session.step - 1 } : session;
    case 'next':
      return pair?.some((id) => id === session.answers[session.step])
        ? { ...session, step: session.step + 1 }
        : session;
    case 'choose': {
      if (!pair?.some((id) => id === action.id)) return session;
      const answers = session.answers.slice();
      answers[session.step] = action.id;
      return { ...session, answers };
    }
  }
}
