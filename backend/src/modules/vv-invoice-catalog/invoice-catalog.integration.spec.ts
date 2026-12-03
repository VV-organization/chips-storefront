import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { requireSafeTestDatabase } from "../../common/database/test-database";
import { DatabaseService } from "../../common/database/database.service";
import { chipsToRubReferenceMinor } from "../../common/money/chips";
import { loadAppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import { CatalogService } from "../catalog/catalog.service";
import { VvInvoiceCatalogModule } from "./vv-invoice-catalog.module";

const route = "/admin/integration/catalog";
const origin = "https://chips.example";
const secret = randomBytes(32).toString("hex");

type Product = { id: string; attributes: { game: string; publicUrl: string }; isActive: boolean };
type Page<T> = { items: T[]; nextCursor: string | null };

function headers(path: string, timestamp = new Date().toISOString()) {
  const requestId = randomUUID();
  const canonical = [
    "vv-admin",
    timestamp,
    requestId,
    "GET",
    path,
    createHash("sha256").update("").digest("hex"),
  ].join(".");
  return {
    "x-vv-site-key": "chips",
    "x-vv-actor-id": "invoice-test",
    "x-vv-timestamp": timestamp,
    "x-vv-request-id": requestId,
    "x-vv-signature": "sha256=" + createHmac("sha256", secret).update(canonical).digest("hex"),
  };
}

describe("VV Admin invoice catalog", () => {
  let app: INestApplication | undefined;
  let database: DatabaseService;
  let catalog: CatalogService;
  let http: Parameters<typeof request>[0];
  const pool = new Pool({ connectionString: requireSafeTestDatabase(process.env.CHIPS_TEST_DATABASE_URL) });
  let dir: string;
  beforeAll(async () => {
    const source = new URL(requireSafeTestDatabase(process.env.CHIPS_TEST_DATABASE_URL));
    await pool.query(`
      INSERT INTO catalog_products (id,slug,kind,category,game,category_id,product_type,title,description,price_coin_minor,
        availability,fulfillment_mode,popularity,image,meta,keywords,details,public_enabled,ever_published,supplier_provider,supplier_item_id)
      SELECT 'skin-'||lpad(n::text,3,'0'), 'slug-'||n, 'skins','Skins',(ARRAY['cs2','rust','tf2'])[(n-1)%3+1],
        'test-category','Item','Предмет '||n,'',17000,'available','steam-trade',n,
        'https://cdn.example/'||repeat('x',80)||'.png','{}','{}','{}',n<=205,true,'sih','Test '||n
      FROM generate_series(1,206) AS n;
      WITH run AS (INSERT INTO catalog_sync_runs (source,game,status) VALUES ('sih','cs2','promoted') RETURNING id)
      INSERT INTO supplier_listings (supplier,game,market_hash_name,available_quantity,price_microusd,last_sync_run_id)
      SELECT 'sih', game, supplier_item_id, CASE WHEN slug='slug-2' THEN 0 ELSE 1 END, 1011000,run.id
      FROM catalog_products CROSS JOIN run WHERE catalog_products.id LIKE 'skin-%';
    `);
    dir = await mkdtemp(join(tmpdir(), "chips-vv-invoice-"));
    await writeFile(join(dir, "secret"), secret, { mode: 0o600 });
    source.searchParams.set("options", "-c default_transaction_read_only=on");
    const config = loadAppConfig({
      NODE_ENV: "test",
      DATABASE_URL: source.href,
      PUBLIC_FRONTEND_ORIGIN: origin,
      VV_ADMIN_INTEGRATION_SECRET_FILE: join(dir, "secret"),
    });
    const moduleRef = await Test.createTestingModule({ imports: [VvInvoiceCatalogModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    http = app.getHttpServer() as Parameters<typeof request>[0];
    database = app.get(DatabaseService);
    catalog = app.get(CatalogService);
  });

  afterAll(async () => {
    await app?.close();
    await pool.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  function read(path: string) {
    return request(http)
      .get(route + path)
      .set(headers(path))
      .expect(200)
      .expect("cache-control", "no-store");
  }

  it("authenticates the exact signed resource/query and exposes only reads", async () => {
    const server = request(http);
    await server.get(route + "/products").expect(401);
    await server
      .get(route + "/products?limit=1")
      .set(headers("/products?limit=2"))
      .expect(401);
    await server
      .get(route + "/products")
      .set(headers("/offers"))
      .expect(401);
    await server
      .get(route + "/offers")
      .set(headers("/offers", new Date(Date.now() - 600000).toISOString()))
      .expect(401);
    await server.post(route + "/products").expect(404);
    for (const path of ["/products?limit=201", "/offers?cursor=%00"]) {
      await server
        .get(route + path)
        .set(headers(path))
        .expect(400);
    }
  });

  it("reads every published game with stable cursors and reports the supplier stock", async () => {
    const ro = await database.query("SHOW default_transaction_read_only");
    expect(ro.rows[0]?.default_transaction_read_only).toBe("on");
    const first = await read("/products?limit=200");
    const firstPage = first.body as Page<Product>;
    const firstItems = firstPage.items;
    expect(firstItems).toHaveLength(200);
    expect(Buffer.byteLength(first.text)).toBeLessThan(256 * 1024);
    expect(new Set(firstItems.map((item) => item.attributes.game))).toEqual(new Set(["cs2", "rust", "tf2"]));
    expect(firstItems[1]).toMatchObject({
      id: "skin-002",
      isActive: false,
      attributes: { publicUrl: origin + "/catalog/slug-2" },
    });
    expect(firstItems[2]?.isActive).toBe(true);
    // Publication changes before the previous page boundary must not repeat or skip later IDs.
    await pool.query("UPDATE catalog_products SET public_enabled=false WHERE id='skin-199'");
    try {
      if (!firstPage.nextCursor) throw new Error("Missing continuation");
      const second = await read("/products?limit=200&cursor=" + encodeURIComponent(firstPage.nextCursor));
      const secondPage = second.body as Page<Product>;
      expect(secondPage.nextCursor).toBeNull();
      const ids = [...firstItems, ...secondPage.items].map((item) => item.id);
      expect(ids).toEqual(Array.from({ length: 205 }, (_, n) => "skin-" + String(n + 1).padStart(3, "0")));
    } finally {
      await pool.query("UPDATE catalog_products SET public_enabled=true WHERE id='skin-199'");
    }
  });

  it("continues a large UTF-8 product page at the last returned ID within the connector byte limit", async () => {
    await pool.query("UPDATE catalog_products SET description=repeat('ю',1200) WHERE public_enabled");
    try {
      const first = await read("/products?limit=200");
      const page = first.body as Page<Product>;
      expect(page.items.length).toBeGreaterThan(0);
      expect(page.items.length).toBeLessThan(200);
      expect(Buffer.byteLength(first.text)).toBeLessThanOrEqual(256 * 1024);
      if (!page.nextCursor) throw new Error("Missing byte-limited continuation");
      const second = await read("/products?limit=1&cursor=" + encodeURIComponent(page.nextCursor));
      expect((second.body as Page<Product>).items[0]?.id).toBe(
        "skin-" + String(page.items.length + 1).padStart(3, "0"),
      );
    } finally {
      await pool.query("UPDATE catalog_products SET description='' WHERE public_enabled");
    }
  });

  it("uses the current storefront quote and its displayed RUB equivalent for supplier price changes", async () => {
    const getPrice = async () => {
      const response = await read("/offers?limit=2");
      const page = response.body as Page<unknown>;
      const publicProduct = await catalog.getBySlug("slug-1");
      expect(page.items[0]).toMatchObject({
        productId: publicProduct.id,
        isActive: true,
        price: {
          currency: "RUB",
          amountMinor: chipsToRubReferenceMinor(publicProduct.price.amountMinor),
          scale: 100,
        },
      });
      expect(page.items[1]).toMatchObject({ productId: "skin-002", isActive: false, price: null });
      return publicProduct.price.amountMinor;
    };
    const before = await getPrice();
    await pool.query("UPDATE supplier_listings SET price_microusd=2022000 WHERE market_hash_name='Test 1'");
    expect(await getPrice()).toBeGreaterThan(before);
  });
});
