import { lockCatalogGame, readCatalogFreshness, type CatalogTransaction } from "./catalog-publication.repository";
import { normalizeSkin } from "./catalog-normalization";
import { Inject, Injectable } from "@nestjs/common";

import { DatabaseService } from "../../common/database/database.service";
import type { AppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import type { SihCatalogGame, SihSupplierItem } from "../providers/sih/sih.types";
import { getCatalogGameDefinition, isCatalogGame, type CatalogGame } from "./catalog-game";
import type { CatalogMetadataItem } from "./catalog-metadata.types";
import { createSihCatalogProjection } from "./catalog-product-projection";

export type SihCatalogClient = {
  getMinimumItem?(command: { game: SihCatalogGame; marketHashName: string }): Promise<SihSupplierItem | null>;
  getItems(command: { game: SihCatalogGame }): Promise<SihSupplierItem[]>;
};

export type CatalogSupplierSyncResult = {
  game: SihCatalogGame;
  runId: string;
  observedAt: string;
  rowCount: number;
  promotedProductCount: number;
  source: "sih";
  status: "promoted";
};

export type SyncSihGameCommand = {
  client: SihCatalogClient;
  game: SihCatalogGame;
  observedAt?: Date;
};

// Limit point checks per feed. A large omission retries from the next bulk feed.
const maxDelistingLookups = 8;

async function missingInStock(db: CatalogTransaction, game: CatalogGame, received: string[]) {
  const result = await db.query<{ market_hash_name: string }>(
    `SELECT market_hash_name FROM supplier_listings
     WHERE supplier = 'sih' AND game = $1 AND active AND available_quantity > 0
       AND NOT (market_hash_name = ANY($2::text[]))
     ORDER BY market_hash_name LIMIT $3`,
    [game, received, maxDelistingLookups + 1],
  );
  if (result.rows.length > maxDelistingLookups) throw new Error("CATALOG_SYNC_INCOMPLETE");
  return result.rows.map(row => row.market_hash_name);
}

function assertObservedAt(value: Date): Date {
  if (!Number.isFinite(value.getTime())) throw new Error("CATALOG_SYNC_OBSERVED_AT_INVALID");
  return value;
}

function snapshot(item: SihSupplierItem): Record<string, unknown> {
  return {
    availableQuantity: item.availableQuantity,
    game: item.game,
    imageUrl: item.imageUrl,
    marketHashName: item.marketHashName,
    priceMicrousd: item.priceMicrousd.toString(),
  };
}

@Injectable()
export class CatalogSupplierSyncService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async syncSihGame(command: SyncSihGameCommand): Promise<CatalogSupplierSyncResult> {
    if (!isCatalogGame(command.game)) throw new Error("CATALOG_GAME_UNSUPPORTED");
    const observedAt = assertObservedAt(command.observedAt ?? new Date());
    const items = await command.client.getItems({ game: command.game });
    if (items.length === 0 || items.some(item => !item.marketHashName.trim() || item.priceMicrousd <= 0n || !Number.isSafeInteger(item.availableQuantity) || item.availableQuantity < 0)) throw new Error("CATALOG_SYNC_INVALID_SNAPSHOT");
    if (items.some((item) => item.game !== command.game)) throw new Error("CATALOG_SYNC_GAME_MISMATCH");

    const received = [...new Set(items.map(item => item.marketHashName))];
    const confirmed = new Set<string>();
    if (command.client.getMinimumItem) {
      // Network requests run outside the game lock. Check coverage again under the lock.
      for (const marketHashName of await missingInStock(this.database, command.game, received)) {
        const detail = await command.client.getMinimumItem({ game: command.game, marketHashName });
        if (detail !== null && (detail.game !== command.game || detail.marketHashName !== marketHashName || detail.availableQuantity !== 0)) {
          throw new Error("CATALOG_SYNC_INCOMPLETE");
        }
        confirmed.add(marketHashName);
      }
    }
    return this.database.transaction(async (tx) => {
      await lockCatalogGame(tx, command.game);
      const freshness = await readCatalogFreshness(tx, command.game);
      if (freshness.supplierObservedAt && new Date(freshness.supplierObservedAt) >= observedAt) {
        throw new Error("CATALOG_SYNC_STALE");
      }
      const missing = await missingInStock(tx, command.game, received);
      if (missing.some(name => !confirmed.has(name))) throw new Error("CATALOG_SYNC_INCOMPLETE");
      const run = await tx.query<{ id: string }>(
        `
          INSERT INTO catalog_sync_runs (
            source,
            game,
            status,
            observed_at,
            finished_at,
            row_count, metadata
          )
          VALUES ('sih', $1, 'promoted', $2, clock_timestamp(), $3, $4::jsonb)
          RETURNING id
        `,
        [command.game, observedAt, items.length, JSON.stringify({ previousObservedAt: freshness.supplierObservedAt, distinctListingCount: received.length, confirmedDelistings: missing })],
      );
      const runId = run.rows[0]?.id;
      if (runId === undefined) throw new Error("CATALOG_SYNC_RUN_NOT_STORED");

      // Keep the snapshot atomic while avoiding tens of thousands of network round trips.
      for (let offset = 0; offset < items.length; offset += 500) {
        const batch = [...new Map(items.slice(offset, offset + 500).map(item => [item.marketHashName, item])).values()];
        await tx.query(
          `
            INSERT INTO supplier_listings (
              supplier, game, market_hash_name, active, available_quantity,
              price_microusd, image_url, snapshot, first_seen_at, last_seen_at, last_sync_run_id
            )
            SELECT 'sih', $1, item.market_hash_name, true, item.available_quantity,
              item.price_microusd::bigint, item.image_url, item.snapshot, $3, $3, $4
            FROM jsonb_to_recordset($2::jsonb) AS item(
              market_hash_name text, available_quantity integer, price_microusd text,
              image_url text, snapshot jsonb
            )
            ON CONFLICT (supplier, game, market_hash_name) DO UPDATE
            SET active = true,
                available_quantity = EXCLUDED.available_quantity,
                price_microusd = EXCLUDED.price_microusd,
                image_url = EXCLUDED.image_url,
                snapshot = EXCLUDED.snapshot,
                last_seen_at = EXCLUDED.last_seen_at,
                last_sync_run_id = EXCLUDED.last_sync_run_id
          `,
          [command.game, JSON.stringify(batch.map(item => ({
            market_hash_name: item.marketHashName,
            available_quantity: item.availableQuantity,
            price_microusd: item.priceMicrousd.toString(),
            image_url: item.imageUrl,
            snapshot: snapshot(item),
          }))), observedAt, runId],
        );
      }

      await tx.query(
        `
          UPDATE supplier_listings
          SET active = false,
              last_sync_run_id = $1
          WHERE supplier = 'sih'
            AND game = $2
            AND last_sync_run_id <> $1
            AND active = true
        `,
        [runId, command.game],
      );
      const promotedProductCount = await this.promoteSihGameListingsInTransaction(tx, command.game);
      await tx.query("UPDATE catalog_sync_runs SET finished_at=clock_timestamp() WHERE id=$1", [runId]);

      return {
        game: command.game,
        promotedProductCount,
        runId,
        observedAt: observedAt.toISOString(),
        rowCount: items.length,
        source: "sih",
        status: "promoted",
      };
    });
  }

  getPublicationFreshness(game: CatalogGame) {
    return readCatalogFreshness(this.database, game);
  }

  async promoteActiveSihListings(game: SihCatalogGame): Promise<{ game: SihCatalogGame; promotedProductCount: number }> {
    if (!isCatalogGame(game)) throw new Error("CATALOG_GAME_UNSUPPORTED");
    const promotedProductCount = await this.database.transaction(async tx => {
      await lockCatalogGame(tx, game);
      return this.promoteSihGameListingsInTransaction(tx, game);
    });
    return { game, promotedProductCount };
  }

  async promoteSihGameListingsInTransaction(
    tx: CatalogTransaction,
    game: SihCatalogGame,
  ): Promise<number> {
    const listings = await tx.query<{
      available_quantity: number;
      image_url: string | null;
      market_hash_name: string;
      price_microusd: string;
      snapshot: Record<string, unknown>;
      last_seen_at: Date;
    }>(
      `
        SELECT market_hash_name, available_quantity, price_microusd::text, image_url, snapshot, last_seen_at
        FROM supplier_listings
        WHERE supplier = 'sih'
          AND game = $1
          AND active = true
          AND available_quantity > 0
          AND price_microusd > 0
        ORDER BY market_hash_name ASC
      `,
      [game],
    );
    const definition = getCatalogGameDefinition(game);
    const publicGame = this.config.catalog.publicGames.includes(game);
    const metadataByMarketHashName = await this.metadataByMarketHashName(
      tx,
      game,
      definition.metadataProvider,
      definition.metadataLocale,
      listings.rows.map((listing) => listing.market_hash_name),
    );

    await tx.query(
      `
        UPDATE catalog_products
        SET public_enabled = false,
            updated_at = clock_timestamp()
        WHERE supplier_provider = 'sih'
          AND kind = 'skins'
          AND lower(game) = $1
          AND public_enabled = true
          AND supplier_item_id NOT IN (
            SELECT market_hash_name
            FROM supplier_listings
            WHERE supplier = 'sih'
              AND game = $1
              AND active = true
              AND available_quantity > 0
              AND price_microusd > 0
          )
      `,
      [game],
    );

    let promotedProductCount = 0;
    for (const listing of listings.rows) {
      const metadata = metadataByMarketHashName.get(listing.market_hash_name);
      const projection = createSihCatalogProjection({
        availableQuantity: listing.available_quantity,
        game,
        imageUrl: listing.image_url,
        marketHashName: listing.market_hash_name,
        ...(metadata === undefined ? {} : { metadata }),
      });
      const normalized = normalizeSkin(listing.market_hash_name, metadata, game);
      const publicEnabled = normalized.categoryId !== null && publicGame
        && metadata !== undefined
        && Boolean(metadata.imageUrl?.trim())
        && Boolean(metadata.description?.trim());
      const updated = await tx.query(
        `
          UPDATE catalog_products
          SET kind = 'skins',
              category = $2,
              game = $3,
              product_type = $4,
              title = $5,
              description = $6,
              price_coin_minor = 1,
              availability = 'available',
              fulfillment_mode = 'steam-trade',
              popularity = $7,
              image = COALESCE($8, catalog_products.image),
              image_alt = $9,
              meta = $10,
              keywords = $11,
              details = $12::jsonb,
              supplier_provider = 'sih',
              supplier_item_id = $13,
              supplier_snapshot = $14::jsonb,
              supplier_fresh_at = $15,
              public_enabled = $16,
              category_id = $18,
              condition_code = $19,
              weapon = $20,
              stattrak = $21,
              ever_published = ever_published OR $16,
              updated_at = clock_timestamp()
          WHERE supplier_provider = 'sih'
            AND supplier_item_id = $1
            AND lower(game) = $17
        `,
        [
          listing.market_hash_name,
          projection.category,
          projection.game,
          projection.productType,
          projection.title,
          projection.description,
          projection.popularity,
          projection.image,
          projection.imageAlt,
          projection.meta,
          projection.keywords,
          JSON.stringify(projection.details),
          listing.market_hash_name,
          JSON.stringify(listing.snapshot),
          listing.last_seen_at,
          publicEnabled,
          game,
          normalized.categoryId, normalized.condition, normalized.weapon, normalized.stattrak,
        ],
      );

      if ((updated.rowCount ?? 0) === 0) {
        await tx.query(
          `
            INSERT INTO catalog_products (
              id,
              slug,
              kind,
              category,
              game,
              product_type,
              title,
              description,
              price_coin_minor,
              availability,
              fulfillment_mode,
              popularity,
              image,
              image_alt,
              meta,
              keywords,
              details,
              supplier_provider,
              supplier_item_id,
              supplier_snapshot,
              supplier_fresh_at,
              public_enabled,
              category_id, condition_code, weapon, stattrak, ever_published,
              created_at,
              updated_at
            )
            VALUES ($1, $2, 'skins', $3, $4, $5, $6, $7, 1, 'available', 'steam-trade', $8, $9, $10, $11, $12, $13::jsonb, 'sih', $14, $15::jsonb, $16, $17, $18, $19, $20, $21, $17, clock_timestamp(), clock_timestamp())
            ON CONFLICT (id) DO UPDATE
            SET category = EXCLUDED.category,
                game = EXCLUDED.game,
                product_type = EXCLUDED.product_type,
                title = EXCLUDED.title,
                description = EXCLUDED.description,
                popularity = EXCLUDED.popularity,
                image = COALESCE(EXCLUDED.image, catalog_products.image),
                image_alt = EXCLUDED.image_alt,
                meta = EXCLUDED.meta,
                keywords = EXCLUDED.keywords,
                details = EXCLUDED.details,
                supplier_provider = EXCLUDED.supplier_provider,
                supplier_item_id = EXCLUDED.supplier_item_id,
                supplier_snapshot = EXCLUDED.supplier_snapshot,
                supplier_fresh_at = EXCLUDED.supplier_fresh_at,
                public_enabled = EXCLUDED.public_enabled,
                category_id = EXCLUDED.category_id,
                condition_code = EXCLUDED.condition_code,
                weapon = EXCLUDED.weapon,
                stattrak = EXCLUDED.stattrak,
                ever_published = catalog_products.ever_published OR EXCLUDED.ever_published,
                updated_at = clock_timestamp()
          `,
          [
            projection.id,
            projection.slug,
            projection.category,
            projection.game,
            projection.productType,
            projection.title,
            projection.description,
            projection.popularity,
            projection.image,
            projection.imageAlt,
            projection.meta,
            projection.keywords,
            JSON.stringify(projection.details),
            listing.market_hash_name,
            JSON.stringify(listing.snapshot),
            listing.last_seen_at,
            publicEnabled,
            normalized.categoryId, normalized.condition, normalized.weapon, normalized.stattrak,
          ],
        );
      }
      if (publicEnabled) promotedProductCount += 1;
    }

    return promotedProductCount;
  }

  private async metadataByMarketHashName(
    tx: CatalogTransaction,
    game: CatalogGame,
    provider: string,
    locale: string,
    marketHashNames: readonly string[],
  ): Promise<Map<string, CatalogMetadataItem>> {
    if (marketHashNames.length === 0) return new Map();
    const result = await tx.query<{
      provider: CatalogMetadataItem["provider"];
      game: CatalogMetadataItem["game"];
      locale: CatalogMetadataItem["locale"];
      market_hash_name: string;
      provider_item_id: string | null;
      title: string;
      description: string | null;
      category_name: string | null;
      product_type: string | null;
      rarity_name: string | null;
      image_url: string | null;
      tags: string[];
      raw: Record<string, unknown>;
      snapshot_id: string;
      updated_at: Date;
    }>(
      `
        SELECT provider, game, locale, market_hash_name, provider_item_id, title, description, category_name, product_type, rarity_name, image_url, tags, raw, snapshot_id, updated_at
        FROM catalog_metadata_items
        WHERE provider = $1
          AND game = $2
          AND locale = $3
          AND market_hash_name = ANY($4::text[])
      `,
      [provider, game, locale, marketHashNames],
    );
    return new Map(result.rows.map((row) => [
      row.market_hash_name,
      {
        provider: row.provider,
        game: row.game,
        locale: row.locale,
        marketHashName: row.market_hash_name,
        providerItemId: row.provider_item_id,
        title: row.title,
        description: row.description,
        categoryName: row.category_name,
        productType: row.product_type,
        rarityName: row.rarity_name,
        imageUrl: row.image_url,
        tags: row.tags,
        raw: row.raw,
        snapshotId: row.snapshot_id,
        updatedAt: row.updated_at,
      },
    ]));
  }
}
