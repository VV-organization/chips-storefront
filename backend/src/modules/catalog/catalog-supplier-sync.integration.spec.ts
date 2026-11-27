import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AppModule } from "../../app.module";
import type { SihSupplierItem } from "../providers/sih/sih.types";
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

describe.skipIf(!databaseUrl)("catalog supplier sync persistence", () => {
  let app: INestApplication;
  let pool: Pool;

  beforeAll(() => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.CATALOG_PUBLIC_GAMES = "cs2";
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
    await pool.query(
      `
        DELETE FROM catalog_products
        WHERE supplier_provider = 'sih'
          AND supplier_item_id IN (
            'AK-47 | Redline (Field-Tested)',
            'Desert Eagle | Printstream (Minimal Wear)',
            'Metal Facemask',
            'Shared Market Item'
          )
      `,
    );
  });

  it("keeps the last good stock until an omitted in-stock listing is independently confirmed unavailable", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    const firstItems: SihSupplierItem[] = [
      {
        availableQuantity: 4,
        game: "cs2",
        imageUrl: "https://community.cloudflare.steamstatic.com/economy/image/ak",
        marketHashName: "AK-47 | Redline (Field-Tested)",
        priceMicrousd: 1_011_000n,
      },
      {
        availableQuantity: 1,
        game: "cs2",
        imageUrl: null,
        marketHashName: "Desert Eagle | Printstream (Minimal Wear)",
        priceMicrousd: 2_050_000n,
      },
    ];
    const secondItems: SihSupplierItem[] = [
      {
        availableQuantity: 2,
        game: "cs2",
        imageUrl: "https://community.cloudflare.steamstatic.com/economy/image/ak",
        marketHashName: "AK-47 | Redline (Field-Tested)",
        priceMicrousd: 1_100_000n,
      },
    ];
    const client = {
      getItems: () => Promise.resolve(firstItems),
    };

    const firstRun = await sync.syncSihGame({
      client,
      game: "cs2",
      observedAt: new Date("2026-07-27T12:00:00.000Z"),
    });

    expect(firstRun).toMatchObject({
      game: "cs2",
      promotedProductCount: 0,
      source: "sih",
      status: "promoted",
      rowCount: 2,
    });

    client.getItems = () => Promise.resolve(secondItems);
    const next = { client, game: "cs2" as const, observedAt: new Date("2026-07-27T12:01:00.000Z") };
    await expect(sync.syncSihGame(next)).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    await expect(sync.syncSihGame({ ...next, client: { ...client,
      getMinimumItem: () => Promise.resolve(firstItems[1] ?? null),
    } })).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    await expect(sync.syncSihGame({ ...next, client: { ...client,
      getMinimumItem: () => Promise.reject(new Error("retryable")),
    } })).rejects.toThrow("retryable");
    const afterPartial = await pool.query("SELECT available_quantity, last_seen_at FROM supplier_listings ORDER BY market_hash_name");
    expect(afterPartial.rows).toEqual([
      { available_quantity: 4, last_seen_at: new Date("2026-07-27T12:00:00Z") },
      { available_quantity: 1, last_seen_at: new Date("2026-07-27T12:00:00Z") },
    ]);
    const lookedUp: string[] = [];
    await sync.syncSihGame({ ...next, client: { ...client,
      getMinimumItem: ({ game, marketHashName }) => {
        lookedUp.push(game + "/" + marketHashName);
        return Promise.resolve(null);
      },
    } });
    expect(lookedUp).toEqual(["cs2/Desert Eagle | Printstream (Minimal Wear)"]);

    const runs = await pool.query<{ status: string; row_count: number }>(
      "SELECT status, row_count FROM catalog_sync_runs WHERE source = 'sih' AND game = 'cs2' ORDER BY started_at ASC",
    );
    expect(runs.rows).toEqual([
      { status: "promoted", row_count: 2 },
      { status: "promoted", row_count: 1 },
    ]);

    const listings = await pool.query<{
      active: boolean;
      available_quantity: number;
      market_hash_name: string;
      price_microusd: string;
    }>(
      `
        SELECT market_hash_name, active, available_quantity, price_microusd::text
        FROM supplier_listings
        WHERE supplier = 'sih' AND game = 'cs2'
        ORDER BY market_hash_name ASC
      `,
    );
    expect(listings.rows).toEqual([
      {
        active: true,
        available_quantity: 2,
        market_hash_name: "AK-47 | Redline (Field-Tested)",
        price_microusd: "1100000",
      },
      {
        active: false,
        available_quantity: 1,
        market_hash_name: "Desert Eagle | Printstream (Minimal Wear)",
        price_microusd: "2050000",
      },
    ]);

    const products = await pool.query<{
      game: string;
      public_enabled: boolean;
      slug: string;
      supplier_item_id: string;
      supplier_provider: string;
    }>(
      `
        SELECT slug, game, supplier_provider, supplier_item_id, public_enabled
        FROM catalog_products
        WHERE supplier_provider = 'sih'
          AND supplier_item_id IN ('AK-47 | Redline (Field-Tested)', 'Desert Eagle | Printstream (Minimal Wear)')
        ORDER BY supplier_item_id ASC
      `,
    );
    expect(products.rows).toEqual([
      {
        game: "cs2",
        public_enabled: false,
        slug: "ak-47-redline-field-tested-d1830255",
        supplier_item_id: "AK-47 | Redline (Field-Tested)",
        supplier_provider: "sih",
      },
      {
        game: "cs2",
        public_enabled: false,
        slug: "desert-eagle-printstream-minimal-wear-b26c34c3",
        supplier_item_id: "Desert Eagle | Printstream (Minimal Wear)",
        supplier_provider: "sih",
      },
    ]);
  });

  it("keeps batch boundaries, duplicate last-write semantics and exact bigint prices", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    const observedAt = new Date("2026-11-06T00:00:00Z");
    const items: SihSupplierItem[] = Array.from({length:501},(_,index)=>({
      game:"cs2",marketHashName:`Sync Batch ${index}`,availableQuantity:0,
      priceMicrousd:1000000n,imageUrl:null,
    }));
    const first = items[0];
    if (!first) throw new Error("Missing batch fixture");
    await sync.syncSihGame({game:"cs2",observedAt,client:{getItems:()=>Promise.resolve([
      first,...items,{...first,priceMicrousd:9007199254740993n},
    ])}});
    const result = await pool.query<{total:string}>("SELECT count(*)::text AS total FROM supplier_listings WHERE game='cs2'");
    expect(result.rows[0]?.total).toBe("501");
    const row = await pool.query<{price:string;last_seen_at:Date;active:boolean}>(
      "SELECT price_microusd::text AS price,last_seen_at,active FROM supplier_listings WHERE market_hash_name=$1",[first.marketHashName],
    );
    expect(row.rows[0]).toEqual({price:"9007199254740993",last_seen_at:observedAt,active:true});
  });

  it("updates normalized fields without replacing a legacy product identity or publication history", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    const item:SihSupplierItem={game:"cs2",marketHashName:"AK-47 | Redline (Field-Tested)",availableQuantity:1,priceMicrousd:1000000n,imageUrl:null};
    const client={getItems:()=>Promise.resolve([item])};
    await sync.syncSihGame({game:"cs2",client});
    await pool.query("UPDATE catalog_products SET id='test-sync-legacy-id',slug='test-sync-legacy-slug',category_id=NULL,condition_code=NULL,weapon=NULL,ever_published=true WHERE supplier_provider='sih' AND supplier_item_id=$1",[item.marketHashName]);
    await sync.syncSihGame({game:"cs2",client});
    const result=await pool.query<{id:string;slug:string;category_id:string;condition_code:string;weapon:string;ever_published:boolean;public_enabled:boolean}>(
      "SELECT id,slug,category_id,condition_code,weapon,ever_published,public_enabled FROM catalog_products WHERE supplier_provider='sih' AND supplier_item_id=$1",[item.marketHashName],
    );
    expect(result.rows).toEqual([{id:"test-sync-legacy-id",slug:"test-sync-legacy-slug",category_id:"rifle",condition_code:"FT",weapon:"AK-47",ever_published:true,public_enabled:false}]);
  });

  it("rejects a slow older stock fetch after another writer commits, independently per game", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    const old = new Date("2026-01-01T00:00:00Z");
    const newer = new Date("2026-01-01T01:00:00Z");
    const item = { availableQuantity: 1, game: "cs2" as const, imageUrl: null, marketHashName: "Shared Market Item", priceMicrousd: 10n };
    let release!: (rows: SihSupplierItem[]) => void;
    const delayed = new Promise<SihSupplierItem[]>(resolve => { release = resolve; });
    const pending = sync.syncSihGame({ game: "cs2", observedAt: old, client: { getItems: () => delayed } });
    await sync.syncSihGame({ game: "cs2", observedAt: newer, client: { getItems: () => Promise.resolve([{ ...item, availableQuantity: 4 }]) } });
    await sync.syncSihGame({ game: "rust", observedAt: old, client: { getItems: () => Promise.resolve([{ ...item, game: "rust" as const }]) } });
    release([item]);
    await expect(pending).rejects.toThrow("CATALOG_SYNC_STALE");
    const rows = await pool.query("SELECT game, available_quantity FROM supplier_listings ORDER BY game");
    expect(rows.rows).toEqual([{ game: "cs2", available_quantity: 4 }, { game: "rust", available_quantity: 1 }]);
  });

  it("rejects large omissions before any individual supplier lookups", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    const item = { availableQuantity: 1, game: "cs2" as const, imageUrl: null, marketHashName: "Shared Market Item", priceMicrousd: 10n };
    const rows = Array.from({ length: 100 }, (_, i) => ({ ...item, marketHashName: `Fixture ${i}` }));
    await sync.syncSihGame({ game: "cs2", client: { getItems: () => Promise.resolve(rows) } });
    let calls = 0;
    await expect(sync.syncSihGame({ game: "cs2", client: {
      getItems: () => Promise.resolve([item]), getMinimumItem: () => { calls++; return Promise.resolve(null); },
    } })).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    expect(calls).toBe(0);
    const result = await pool.query<{ count: number }>("SELECT count(*)::int AS count FROM supplier_listings WHERE active");
    expect(result.rows[0]?.count).toBe(100);
  });

  it("resumes nine independently verified delistings across retries and a worker restart", async () => {
    const stock = Array.from({ length: 100 }, (_, i) => ({
      game: "cs2" as const, marketHashName: `Reconcile ${i}`, availableQuantity: 1, imageUrl: null, priceMicrousd: 10n,
    }));
    let feed = stock;
    const lookups: string[] = [];
    const client = {
      getItems: () => Promise.resolve(feed),
      getMinimumItem: ({ marketHashName }: { marketHashName: string }) => {
        lookups.push(marketHashName);
        return Promise.resolve(null);
      },
    };
    const sync = () => app.get(CatalogSupplierSyncService).syncSihGame({ game: "cs2", client });
    const first = await sync();
    feed = stock.slice(0, 91);
    await expect(sync()).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    expect(lookups).toHaveLength(0);
    await expect(sync()).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    expect(lookups).toHaveLength(8);
    const before = await pool.query<{ active: number }>("SELECT count(*)::int AS active FROM supplier_listings WHERE active");
    expect(before.rows[0]?.active).toBe(100);
    expect((await app.get(CatalogSupplierSyncService).getPublicationFreshness("cs2")).supplierObservedAt).toBe(first.observedAt);
    await app.close();
    app = await createApp();
    feed = feed.map(item => ({ ...item, priceMicrousd: 12n }));
    const final = await sync();
    expect(final.rowCount).toBe(91);
    expect(lookups).toEqual(stock.slice(91).map(item => item.marketHashName));
    const after = await pool.query<{ active: number; unavailable: number }>(
      "SELECT count(*) FILTER (WHERE active AND price_microusd=12)::int AS active, count(*) FILTER (WHERE NOT active)::int AS unavailable FROM supplier_listings",
    );
    expect(after.rows[0]).toEqual({ active: 91, unavailable: 9 });
  });

  it("discards in-flight confirmations when a different set of the same size disappears", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    const rows = Array.from({ length: 12 }, (_, index) => ({
      game: "cs2" as const, marketHashName: `Shifting ${index}`, availableQuantity: 1, imageUrl: null, priceMicrousd: 10n,
    }));
    const original = rows.slice(0, 3);
    const changed = rows.slice(1, 4);
    const run = (day: number, feed: typeof rows, lookup: () => Promise<null>) =>
      sync.syncSihGame({
        game: "cs2", observedAt: new Date(Date.UTC(2026, 1, day)),
        client: { getItems: () => Promise.resolve(feed), getMinimumItem: lookup },
      });
    const absent = () => Promise.resolve(null);
    const initial = await run(1, rows, absent);
    await expect(run(2, original, absent)).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>(resolve => { started = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const slow = run(3, original, async () => { started(); await gate; return null; });
    await waiting;
    let calls = 0;
    const verify = () => { calls++; return Promise.resolve(null); };
    await expect(run(4, changed, verify)).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    expect(calls).toBe(0);
    release();
    await expect(slow).rejects.toThrow("CATALOG_SYNC_STALE");
    await expect(run(5, changed, verify)).rejects.toThrow("CATALOG_SYNC_INCOMPLETE");
    expect(calls).toBe(8);
    expect((await sync.getPublicationFreshness("cs2")).supplierObservedAt).toBe(initial.observedAt);
    expect((await run(6, changed, verify)).rowCount).toBe(3);
    expect(calls).toBe(9);
  });

  it("rejects unsupported games before contacting SIH", async () => {
    const sync = app.get(CatalogSupplierSyncService);
    await expect(sync.syncSihGame({game: "dota2" as never, client: {getItems: () => Promise.reject(new Error("unexpected supplier call"))}})).rejects.toThrow("CATALOG_GAME_UNSUPPORTED");
  });
  it("rejects an empty or malformed snapshot before replacing the last good catalog", async()=>{
    const sync=app.get(CatalogSupplierSyncService);
    const item:SihSupplierItem={availableQuantity:1,game:"cs2",imageUrl:null,marketHashName:"AK-47 | Redline (Field-Tested)",priceMicrousd:1000000n};
    await sync.syncSihGame({game:"cs2",client:{getItems:()=>Promise.resolve([item])}});
    await expect(sync.syncSihGame({game:"cs2",client:{getItems:()=>Promise.resolve([])}})).rejects.toThrow();
    await expect(sync.syncSihGame({game:"cs2",client:{getItems:()=>Promise.resolve([{...item,priceMicrousd:-1n}])}})).rejects.toThrow();
    const result=await pool.query<{active:boolean}>("SELECT active FROM supplier_listings WHERE market_hash_name=$1",[item.marketHashName]);
    expect(result.rows[0]?.active).toBe(true);
  });

});
