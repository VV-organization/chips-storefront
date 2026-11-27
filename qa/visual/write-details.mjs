import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gameItems, description } from './fixtures.mjs';
for (const [game, items] of Object.entries(gameItems)) {
  const groups = new Map();
  for (const { referenceId: id } of items) {
    const prefix = id.slice(0, 2),
      group = groups.get(prefix) ?? {};
    group[id] = description;
    groups.set(prefix, group);
  }
  const dir = join(process.argv[2], game);
  await mkdir(dir, { recursive: true });
  for (const [prefix, map] of groups) await writeFile(join(dir, prefix + '.json'), JSON.stringify(map));
}
