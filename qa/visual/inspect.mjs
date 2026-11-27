// Export every unwaived computed property with querySelector-compatible selectors.
// Works offline on the compressed evidence, including reports from interrupted runs.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
const [out, caseFilter = '', propertyFilter = ''] = process.argv.slice(2);
if (!out) throw Error('Usage: node inspect.mjs REPORT_DIR [case substring] [property]');
const results = JSON.parse(readFileSync(join(out, 'summary.json'))).results;
const columns = [
  'case',
  'reference selector',
  'candidate selector',
  'property',
  'reference value',
  'candidate value',
];
const line = (fields) =>
  fields
    .map((s) =>
      String(s ?? '')
        .replaceAll('\t', '\\t')
        .replaceAll('\n', '\\n'),
    )
    .join('\t') + '\n';
process.stdout.write(line(columns));
function selectors(data) {
  const parents = new Map(),
    indices = new Map(),
    counts = new Map(),
    paths = new Map();
  const classes = (key) => data.nodes[key].cls.split(/\s+/).filter((c) => /^[a-zA-Z_-][\w-]*$/.test(c));
  for (const key of Object.keys(data.nodes))
    for (const c of classes(key)) counts.set(c, (counts.get(c) ?? 0) + 1);
  for (const [parent, children] of Object.entries(data.order)) {
    const byTag = new Map();
    for (const key of children) {
      const { tag } = data.nodes[key],
        index = (byTag.get(tag) ?? 0) + 1;
      byTag.set(tag, index);
      parents.set(key, parent);
      indices.set(key, index);
    }
  }
  for (const [key, node] of Object.entries(data.nodes)) {
    const unique = classes(key).find((c) => counts.get(c) === 1);
    const parent = paths.get(parents.get(key));
    const local = node.tag + ':nth-of-type(' + indices.get(key) + ')';
    paths.set(key, unique ? '.' + unique : parent ? parent + ' > ' + local : local);
  }
  return paths;
}
for (const row of results) {
  if (row.status !== 'diff' || !row.id.includes(caseFilter)) continue;
  const read = (name) => JSON.parse(gunzipSync(readFileSync(join(out, row.id, name + '.json.gz'))));
  const diff = read('diff').differences.filter((d) => d.kind === 'computed');
  if (!diff.length) continue;
  const [left, right] = [
    existsSync(join(out, row.id, 'control.json.gz')) ? 'control' : 'reference',
    'candidate',
  ].map((name) => selectors(read(name)));
  for (const d of diff) {
    const [node, pseudo] = d.key.split('::'),
      suffix = pseudo ? '::' + pseudo : '';
    for (const [p, a, b] of d.properties) {
      if (!propertyFilter || p === propertyFilter)
        process.stdout.write(line([row.id, left.get(node) + suffix, right.get(node) + suffix, p, a, b]));
    }
  }
}
