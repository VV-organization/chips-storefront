// Run multiple independent Chromium processes against one immutable pair of builds.
// Each process owns disjoint case directories and a separate incremental summary.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const args = process.argv.slice(2);
const out = args[2],
  n = Number(process.env.PARITY_SHARDS);
assert(Number.isSafeInteger(n) && n >= 2 && n <= 8, 'PARITY_SHARDS must be 2..8');
assert(!process.env.PARITY_SHARD, 'Choose either PARITY_SHARDS or PARITY_SHARD');
assert(n * Number(process.env.PARITY_JOBS ?? 2) <= 12, 'At most 12 concurrent browser pairs');
const workers = [];
function stop() {
  for (const p of workers) if (p.exitCode === null) p.kill('SIGTERM');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
const codes = await Promise.all(
  Array.from(
    { length: n },
    (_, i) =>
      new Promise((resolve, reject) => {
        const env = { ...process.env, PARITY_SHARD: i + 1 + '/' + n, PARITY_PART_SUMMARY: '1' };
        const p = spawn(process.execPath, [fileURLToPath(new URL('./measure.mjs', import.meta.url)), ...args], {
          env,
          stdio: 'inherit',
        });
        workers.push(p);
        p.on('error', reject);
        p.on('close', (code) => resolve(code ?? 2));
      }),
  ),
);
const summaries = await Promise.all(
  Array.from({ length: n }, (_, i) =>
    readFile(join(out, 'shard-' + (i + 1) + '.json'), 'utf8').then(JSON.parse),
  ),
);
const { shard, total, ...first } = summaries[0];
const results = summaries.flatMap((s) => s.results).sort((a, b) => a.id.localeCompare(b.id));
const planned = summaries.reduce((count, s) => count + s.planned, 0);
assert.equal(new Set(results.map((r) => r.id)).size, results.length, 'Overlapping shards');
await writeFile(join(out, 'summary.json'), JSON.stringify({ ...first, shards: n, planned, results }, null, 2));
process.exitCode = results.length !== planned || codes.some((c) => c > 1) ? 2 : Math.max(...codes);
