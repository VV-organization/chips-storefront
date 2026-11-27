// List exact initial viewport RGBA differences without assigning causality to a
// bounding box. The deepest containing DOM rect is a location hint for debugging.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { selectors } from './selectors.mjs';

const [out, filter = ''] = process.argv.slice(2);
if (!out) throw Error('Usage: node pixels.mjs REPORT_DIR [case substring]');
const rows = JSON.parse(readFileSync(join(out, 'summary.json'))).results;
console.log('case\tx\ty\tcontrol RGBA\tcandidate RGBA\tdeepest containing candidate rect');
for (const row of rows) {
  if (!row.pixels || !row.id.includes(filter)) continue;
  const dir = join(out, row.id);
  const file = existsSync(join(dir, 'control.png')) ? 'control.png' : 'reference.png';
  const a = PNG.sync.read(readFileSync(join(dir, file)));
  const b = PNG.sync.read(readFileSync(join(dir, 'candidate.png')));
  if (a.width !== b.width || a.height !== b.height) throw Error('Viewport dimensions differ in ' + row.id);
  const snapshot = JSON.parse(gunzipSync(readFileSync(join(dir, 'candidate.json.gz'))));
  const css = selectors(snapshot);
  const nodes = Object.entries(snapshot.nodes).reverse().map(([key, node]) => ({
    key, box: node.box, depth: key.split('/').length,
  })).sort((left, right) => right.depth - left.depth);
  const rgb = (value) => value.toString(16).padStart(8, '0');
  for (let offset = 0; offset < a.data.length; offset += 4) {
    const old = a.data.readUInt32BE(offset), current = b.data.readUInt32BE(offset);
    if (old === current) continue;
    const x = (offset / 4) % b.width, y = Math.floor(offset / 4 / b.width);
    const host = nodes.find(({box: [l, t, w, h]}) => l <= x + 0.5 && x + 0.5 < l + w && t <= y + 0.5 && y + 0.5 < t + h);
    console.log([row.id, x, y, rgb(old), rgb(current), css.get(host?.key) ?? ''].join('\t'));
  }
}
