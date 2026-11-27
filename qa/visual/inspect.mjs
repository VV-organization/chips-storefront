// Export every unwaived computed property with querySelector-compatible selectors.
// Works offline on the compressed evidence, including reports from interrupted runs.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { selectors } from './selectors.mjs';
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
