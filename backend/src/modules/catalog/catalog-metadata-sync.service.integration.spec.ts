import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppModule } from "../../app.module";
import type { CatalogMetadataProvider } from "./providers/metadata/catalog-metadata-provider";
import { CatalogMetadataSyncService } from "./catalog-metadata-sync.service";
import { CatalogSupplierSyncService } from "./catalog-supplier-sync.service";

const databaseUrl = process.env.CHIPS_TEST_DATABASE_URL;

async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

describe.skipIf(!databaseUrl)("catalog metadata sync", () => {
  let app: INestApplication;
  let pool: Pool;

  beforeAll(() => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.CATALOG_PUBLIC_GAMES = "cs2,rust,tf2";
    pool = new Pool({ connectionString: databaseUrl });
  });

  afterAll(async () => {
    delete process.env.DATABASE_URL;
    delete process.env.CATALOG_PUBLIC_GAMES;
    await pool.end();
  });

  afterEach(async () => { await app.close(); });

  beforeEach(async () => {
    app = await createApp();
    await pool.query("TRUNCATE catalog_metadata_items, catalog_metadata_snapshots, supplier_listings, catalog_sync_runs RESTART IDENTITY");
    await pool.query("DELETE FROM catalog_products WHERE supplier_provider = 'sih' AND supplier_item_id = 'P250 | Sand Dune (Field-Tested)'");
  });

  it("keeps the published snapshot on partial metadata, failed promotion and a delayed stale response", async () => {
    const suppliers = app.get(CatalogSupplierSyncService);
    const sync = app.get(CatalogMetadataSyncService);
    const names = ["P250 | Sand Dune (Field-Tested)", "AK-47 | Redline (Field-Tested)"];
    const stock = names.map(marketHashName => ({
      game: "cs2" as const, marketHashName, availableQuantity: 4, imageUrl: null, priceMicrousd: 900n,
    }));
    await suppliers.syncSihGame({ game: "cs2", client: { getItems: () => Promise.resolve(stock) } });
    const items = names.map(marketHashName => ({
      game: "cs2" as const, provider: "csgo_api" as const, locale: "ru" as const,
      marketHashName, title: marketHashName, description: "First", imageUrl: "https://cdn.example/a", tags: [], raw: {},
    }));
    const firstAt = new Date("2026-02-01");
    const nextAt = new Date("2026-02-02");
    const good = { game: "cs2" as const, provider: "csgo_api" as const, locale: "ru" as const, items,
      sourceUrl: "https://example.test", sourceHash: "good", sourceItemCount: 2, filteredOutCount: 0,
      collapsedDuplicateCount: 0, metadata: {}, observedAt: firstAt,
    };
    const run = (observedAt: Date, fetch: CatalogMetadataProvider["fetch"]) =>
      sync.syncGame({ game: "cs2", observedAt, provider: { provider: "csgo_api", game: "cs2", locale: "ru", fetch } });
    await expect(run(firstAt, () => Promise.resolve({ ...good, items: items.map(row => ({ ...row, imageUrl: null })) })))
      .rejects.toThrow("CATALOG_METADATA_SYNC_INCOMPLETE");
    const first = await run(firstAt, () => Promise.resolve(good));
    const changed = items.map(row => ({ ...row, description: "Changed" }));
    await expect(run(nextAt, () => Promise.resolve({ ...good, sourceHash: "partial", sourceItemCount: 1, items: changed.slice(0, 1) })))
      .rejects.toThrow("CATALOG_METADATA_SYNC_INCOMPLETE");
    await expect(run(nextAt, () => Promise.resolve({ ...good, sourceHash: "broken-fields", items: changed.map(row => ({ ...row, imageUrl: null })) })))
      .rejects.toThrow("CATALOG_METADATA_SYNC_INCOMPLETE");
    await pool.query("ALTER TABLE catalog_products ADD CONSTRAINT reject_fixture_description CHECK (description <> 'Changed') NOT VALID");
    try {
      await expect(run(nextAt, () => Promise.resolve({ ...good, sourceHash: "failed", items: changed }))).rejects.toThrow();
    } finally {
      await pool.query("ALTER TABLE catalog_products DROP CONSTRAINT reject_fixture_description");
    }
    const snapshots = await pool.query("SELECT source_hash, observed_at FROM catalog_metadata_snapshots");
    expect(snapshots.rows).toEqual([{ source_hash: "good", observed_at: firstAt }]);
    const cached = await pool.query("SELECT DISTINCT description, snapshot_id FROM catalog_metadata_items");
    expect(cached.rows).toEqual([{ description: "First", snapshot_id: first.snapshotId }]);
    const publicRows = await pool.query("SELECT description, public_enabled FROM catalog_products WHERE supplier_item_id = ANY($1) AND lower(game)='cs2'", [names]);
    expect(publicRows.rows).toEqual([{ description: "First", public_enabled: true }, { description: "First", public_enabled: true }]);
    let release!: () => void;
    let didStart!: () => void;
    const started = new Promise<void>(resolve => { didStart = resolve; });
    const delayed = run(nextAt, async () => {
      didStart();
      await new Promise<void>(resolve => { release = resolve; });
      return { ...good, sourceHash: "stale" };
    });
    await started;
    await run(new Date("2026-02-03"), () => Promise.resolve({ ...good, sourceHash: "new", items: changed }));
    release();
    await expect(delayed).rejects.toThrow("CATALOG_METADATA_SYNC_STALE");
  });

  it("keeps committed TF2 metadata and products when a later fetch serves an older provider schema", async () => {
    const suppliers = app.get(CatalogSupplierSyncService);
    const sync = app.get(CatalogMetadataSyncService);
    const game = "tf2" as const;
    const provider = "tf2_autobot" as const;
    const locale = "en" as const;
    const names = ["TF2 schema clock A", "TF2 schema clock B"];
    const putStock = (count: number) => suppliers.syncSihGame({ game, client: {
      getItems: () => Promise.resolve(names.slice(0, count).map(marketHashName => ({
        game, marketHashName, availableQuantity: 1, priceMicrousd: 900n, imageUrl: null,
      }))),
    } });
    const publish = (day: number, schemaTime: number, sourceHash: string, description: string) => {
      const observedAt = new Date(Date.UTC(2026, 1, day));
      return sync.syncGame({ game, observedAt, provider: { game, provider, locale,
        fetch: ({ marketHashNames }) => Promise.resolve({
          game, provider, locale, observedAt, sourceHash, sourceUrl: "https://schema.autobot.tf/schema",
          sourceItemCount: marketHashNames.length, filteredOutCount: 0, collapsedDuplicateCount: 0,
          metadata: { schemaTime }, items: marketHashNames.map(marketHashName => ({
            game, provider, locale, marketHashName, title: marketHashName, description, categoryName: "Tool",
            imageUrl: "https://cdn.example/key.png", tags: [], raw: {},
          })),
        }),
      } });
    };

    await putStock(1);
    await pool.query(`INSERT INTO catalog_metadata_snapshots
      (game, provider, locale, source_url, source_hash, observed_at, item_count, filtered_count, metadata)
      VALUES ('tf2','tf2_autobot','en','https://schema.autobot.tf/getItem/fromName','legacy','2026-01-01',1,0,'{}')`);
    const first = await publish(1, 5000, "current", "Current description");
    await expect(publish(2, 4000, "old-cache", "Stale description")).rejects.toThrow("CATALOG_METADATA_SYNC_STALE");
    expect((await pool.query("SELECT source_hash FROM catalog_metadata_snapshots ORDER BY observed_at")).rows)
      .toEqual([{ source_hash: "legacy" }, { source_hash: "current" }]);
    expect((await pool.query("SELECT description, snapshot_id FROM catalog_metadata_items WHERE game='tf2'")).rows)
      .toEqual([{ description: "Current description", snapshot_id: first.snapshotId }]);
    expect((await pool.query("SELECT description,public_enabled FROM catalog_products WHERE supplier_item_id=$1", [names[0]])).rows)
      .toEqual([{ description: "Current description", public_enabled: true }]);

    await putStock(2);
    const expanded = await publish(3, 5000, "same-schema-new-targets", "Current description");
    expect(expanded.promotedProductCount).toBe(2);
    expect((await pool.query("SELECT snapshot_id FROM catalog_metadata_items WHERE game='tf2'")).rows)
      .toEqual([{ snapshot_id: expanded.snapshotId }, { snapshot_id: expanded.snapshotId }]);
  });

  it("serializes stock, metadata and manual promotion while a different game publishes", async () => {
    const suppliers = app.get(CatalogSupplierSyncService);
    const sync = app.get(CatalogMetadataSyncService);
    const item = { game: "cs2" as const, marketHashName: "P250 | Sand Dune (Field-Tested)", availableQuantity: 4, priceMicrousd: 9n, imageUrl: null };
    const client = { getItems: () => Promise.resolve([item]) };
    await suppliers.syncSihGame({ game: "cs2", client });
    const holder = await pool.connect();
    const pending: Promise<unknown>[] = [];
    try {
      await holder.query("BEGIN");
      const lock = await holder.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid, pg_advisory_xact_lock(hashtextextended('catalog-publication:cs2', 0))",
      );
      pending.push(suppliers.syncSihGame({ game: "cs2", client }), suppliers.promoteActiveSihListings("cs2"));
      pending.push(sync.syncGame({ game: "cs2", provider: {
        provider: "csgo_api", game: "cs2", locale: "ru", fetch: () => Promise.resolve({
          provider: "csgo_api", game: "cs2", locale: "ru", observedAt: new Date(), sourceHash: "lock-test",
          sourceUrl: "https://example.test", sourceItemCount: 1, filteredOutCount: 0, collapsedDuplicateCount: 0, metadata: {},
          items: [{ provider: "csgo_api", game: "cs2", locale: "ru", marketHashName: item.marketHashName, title: item.marketHashName,
            description: "Fixture", imageUrl: "https://cdn.example/a", tags: [], raw: {} }],
        }),
      } }));
      await vi.waitFor(async () => {
        const waiters = await pool.query<{ total: number }>(
          "SELECT count(*)::int AS total FROM pg_locks JOIN pg_stat_activity USING (pid) WHERE locktype='advisory' AND NOT granted AND $1=ANY(pg_blocking_pids(pid))",
          [lock.rows[0]?.pid],
        );
        expect(waiters.rows[0]?.total).toBe(3);
      }, { timeout: 2000 });
      const rust = await suppliers.syncSihGame({ game: "rust", client: { getItems: () => Promise.resolve([{ ...item, game: "rust" as const }]) } });
      expect(rust.status).toBe("promoted");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await Promise.all(pending);
    }
  });

  it.each([["cs2","csgo_api","ru"],["rust","scmm","en"],["tf2","tf2_autobot","en"]] as const)("publishes %s only after metadata and keeps its categories", async (game,providerKey,locale) => {
    const suppliers = app.get(CatalogSupplierSyncService);
    await suppliers.syncSihGame({
      client: {
        getItems: () => Promise.resolve([
          {
            availableQuantity: 4,
            game,
            imageUrl: "https://community.cloudflare.steamstatic.com/economy/image/cs2-metal-facemask",
            marketHashName: "P250 | Sand Dune (Field-Tested)",
            priceMicrousd: 3_500_000n,
          },
        ]),
      },
      game,
      observedAt: new Date("2026-07-31T13:00:00.000Z"),
    });

    const providerCommands: Array<{ marketHashNames: readonly string[] }> = [];
    const provider: CatalogMetadataProvider = {
      game,
      locale,
      provider: providerKey,
      fetch: (command) => {
        providerCommands.push({ marketHashNames: command.marketHashNames });
        return Promise.resolve({
          collapsedDuplicateCount: 0,
          filteredOutCount: 0,
          game,
          items: [
            {
              provider: providerKey,
              game,
              locale,
              marketHashName: "P250 | Sand Dune (Field-Tested)",
              providerItemId: "123",
              title: "P250 | Sand Dune (Field-Tested)",
              description: "Protects the face.",
              categoryName: "Armor",
              productType: "Mask",
              rarityName: null,
              imageUrl: "https://cdn.example/cs2/metal-facemask.png",
              tags: ["Armor", "Mask"],
              raw: { itemShortName: "metal.facemask" },
            },
          ],
          locale,
          metadata: game === "tf2" ? { schemaTime: Date.UTC(2026, 6, 31) } : {},
          observedAt: new Date("2026-07-31T13:01:00.000Z"),
          provider: providerKey,
          sourceHash: "metadata-sync-cs2",
          sourceItemCount: 1,
          sourceUrl: "https://cs2.scmm.app/api/item",
        });
      },
    };

    const sync = app.get(CatalogMetadataSyncService);
    if (game === "tf2") {
      await expect(sync.syncGame({ game, provider: { ...provider, fetch: async cmd => ({
        ...await provider.fetch(cmd), sourceItemCount: 2,
      }) } })).rejects.toThrow("CATALOG_METADATA_SYNC_INCOMPLETE");
      providerCommands.length = 0;
    }
    const result = await sync.syncGame({
      game,
      observedAt: new Date("2026-07-31T13:02:00.000Z"),
      provider,
    });

    expect(providerCommands).toEqual([{ marketHashNames: ["P250 | Sand Dune (Field-Tested)"] }]);
    expect(result).toMatchObject({
      activeSihListingCount: 1,
      game,
      metadataItemCount: 1,
      promotedProductCount: 1,
      provider: providerKey,
      sourceHash: "metadata-sync-cs2",
      sourceItemCount: 1,
      status: "ok",
    });

    const product = await pool.query<{
      description: string;
      image: string | null;
      public_enabled: boolean;
      title: string;
    }>(
      `
        SELECT title, description, image, public_enabled, category_id
        FROM catalog_products
        WHERE supplier_provider = 'sih'
          AND supplier_item_id = 'P250 | Sand Dune (Field-Tested)'
      `,
    );
    expect(product.rows).toEqual([
      {
        category_id:game==="cs2"?"pistol":`${game}:Armor`,
        description: "Protects the face.",
        image: "https://cdn.example/cs2/metal-facemask.png",
        public_enabled: true,
        title: "P250 | Sand Dune (Field-Tested)",
      },
    ]);
  });
});
