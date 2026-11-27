import { PNG } from 'pngjs';
import { rules } from './allowances.mjs';

const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const normalize = (s) => s?.replace(/[\s\u00a0]+/g, ' ').trim();
function changedText(node, other, policy) {
  return node.tags
    .map((id) => policy.get(id))
    .filter(Boolean)
    .find(
      (r) =>
        other.tags.includes(r.id) &&
        ((r.text &&
          normalize(node.own) === normalize(r.text[0]) &&
          normalize(other.own) === normalize(r.text[1])) ||
          (r.toText && normalize(other.own) === normalize(r.toText))),
    );
}
function structural(snapshot, key, side, policy) {
  const node = snapshot.nodes[key];
  return node.tags
    .map((id) => policy.get(id))
    .filter(Boolean)
    .find((rule) => {
      if (rule[side] !== undefined) return normalize(rule[side]) === normalize(node.text);
      if (side === 'removed' && rule.removeChildOf) {
        let parent = key;
        while ((parent = parent.slice(0, parent.lastIndexOf('/')))) {
          const owner = snapshot.nodes[parent];
          if (owner?.tags.includes(rule.removeChildOf))
            return normalize(owner.text) === normalize(policy.get(rule.removeChildOf).removed);
        }
      }
      return false;
    });
}
export function compare(a, b, pngA, pngB, scopedRules = rules, strict = false) {
  const policy = new Map(scopedRules.map((rule) => [rule.id, rule]));
  const differences = [],
    allowed = [];
  const stats = { elements: 0, pseudoPairs: 0, propertyComparisons: 0 };
  const cache = new Map();
  function record(kind, key, before, after, rule) {
    if (strict) rule = undefined;
    (rule ? allowed : differences).push({ kind, key, before, after, ...(rule ? { rule: rule.id } : {}) });
  }
  for (const key of new Set([...Object.keys(a.nodes), ...Object.keys(b.nodes)])) {
    const old = a.nodes[key],
      current = b.nodes[key];
    if (!old || !current) {
      const side = old ? 'removed' : 'added';
      const node = old ?? current;
      const rule = structural(old ? a : b, key, side, policy);
      record(side, key, old?.own, current?.own, rule);
      continue;
    }
    stats.elements++;
    const textRule = changedText(old, current, policy);
    if (old.own !== current.own) {
      record('text', key, old.own, current.own, textRule);
    }
    for (const prop of ['box', 'state'])
      if (!equal(old[prop], current[prop])) record(prop, key, old[prop], current[prop]);
    for (const pseudo of new Set([...Object.keys(old.pseudos), ...Object.keys(current.pseudos)])) {
      const ia = old.pseudos[pseudo],
        ib = current.pseudos[pseudo];
      if (ia == null || ib == null) {
        record('pseudo', key + pseudo, ia, ib);
        continue;
      }
      stats.pseudoPairs++;
      const pair = ia + '-' + ib;
      if (!cache.has(pair)) {
        const left = { ...a.base, ...a.styles[ia] },
          right = { ...b.base, ...b.styles[ib] };
        const changed = [];
        let count = 0;
        for (const k of new Set([...Object.keys(left), ...Object.keys(right)])) {
          const x = left[k] ?? null,
            y = right[k] ?? null;
          if (x === null && y === null) continue;
          count++;
          if (x !== y) changed.push([k, x, y]);
        }
        cache.set(pair, { changed, count });
      }
      const { changed, count } = cache.get(pair);
      stats.propertyComparisons += count;
      if (changed.length) differences.push({ kind: 'computed', key: key + pseudo, properties: changed });
    }
  }
  for (const parent of Object.keys(a.order)) {
    if (!b.order[parent]) continue;
    const left = a.order[parent].filter((k) => b.nodes[k]);
    const right = b.order[parent].filter((k) => a.nodes[k]);
    if (equal(left, right)) continue;
    const moved = right.find((k) => b.nodes[k].tags.includes('blind-position'));
    const i = right.indexOf(moved);
    const approved =
      i > 0 &&
      right[i - 1].includes('/section#categories[') &&
      equal(
        left.filter((k) => k !== moved),
        right.filter((k) => k !== moved),
      );
    record('order', parent, left, right, approved ? policy.get('blind-position') : undefined);
  }
  for (const key of new Set([...Object.keys(a.pseudoBounds), ...Object.keys(b.pseudoBounds)])) {
    const host = key.slice(0, key.lastIndexOf('::'));
    if (!a.nodes[host] || !b.nodes[host]) continue; // Host membership already reported.
    if (!equal(a.pseudoBounds[key], b.pseudoBounds[key]))
      record('pseudo-box', key, a.pseudoBounds[key], b.pseudoBounds[key]);
  }
  if (!equal(a.frame?.borderFrames, b.frame?.borderFrames))
    record('border-frames', 'first product card::after', a.frame?.borderFrames, b.frame?.borderFrames);
  if (!equal(a.animations, b.animations)) record('animations', 'document', a.animations, b.animations);
  if (!equal(a.scroll, b.scroll)) record('scroll', 'viewport', a.scroll, b.scroll);
  const ref = PNG.sync.read(pngA),
    cand = PNG.sync.read(pngB);
  if (ref.width !== cand.width || ref.height !== cand.height) throw Error('Viewport dimensions differ');
  const { width, height } = ref;
  const overlay = new PNG({ width, height });
  let pixels = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (ref.data.readUInt32BE(i) === cand.data.readUInt32BE(i)) continue;
      pixels++;
      overlay.data.set([255, 0, 90, 255], i);
    }
  return {
    report: { stats, differences, allowed, pixels },
    diff: pixels ? PNG.sync.write(overlay) : undefined,
  };
}
