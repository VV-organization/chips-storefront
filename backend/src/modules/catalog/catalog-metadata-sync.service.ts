import { Inject, Injectable } from "@nestjs/common";

import { DatabaseService } from "../../common/database/database.service";
import { getCatalogGameDefinition, isCatalogGame, type CatalogGame } from "./catalog-game";
import type { CatalogMetadataItemInput } from "./catalog-metadata.types";
import { CatalogMetadataRepository } from "./catalog-metadata.repository";
import { lockCatalogGame, type CatalogTransaction } from "./catalog-publication.repository";
import { normalizeSkin } from "./catalog-normalization";
import { CatalogSupplierSyncService } from "./catalog-supplier-sync.service";
import type { CatalogMetadataProvider, CatalogMetadataProviderResult } from "./providers/metadata/catalog-metadata-provider";

export type CatalogMetadataSyncCommand = {
  game: CatalogGame;
  observedAt?: Date;
  provider: CatalogMetadataProvider;
};

export type CatalogMetadataSyncResult = {
  activeSihListingCount: number;
  collapsedDuplicateCount: number;
  filteredOutCount: number;
  game: CatalogGame;
  metadataItemCount: number;
  observedAt: string;
  promotedProductCount: number;
  provider: string;
  snapshotId: string;
  sourceHash: string;
  sourceItemCount: number;
  sourceUrl: string;
  status: "ok";
};

function assertObservedAt(value: Date): Date {
  if (!Number.isFinite(value.getTime())) throw new Error("CATALOG_METADATA_SYNC_OBSERVED_AT_INVALID");
  return value;
}

function validateProviderResult(result: CatalogMetadataProviderResult, command: CatalogMetadataSyncCommand): void {
  const definition = getCatalogGameDefinition(command.game);
  if (
    command.provider.game !== command.game ||
    command.provider.provider !== definition.metadataProvider ||
    command.provider.locale !== definition.metadataLocale ||
    result.game !== command.game ||
    result.provider !== definition.metadataProvider ||
    result.locale !== definition.metadataLocale ||
    !Array.isArray(result.items) ||
    result.items.some(item => item.game !== command.game || item.provider !== result.provider || item.locale !== result.locale)
  ) {
    throw new Error("CATALOG_METADATA_SYNC_PROVIDER_MISMATCH");
  }
}

function isPublishable(item: CatalogMetadataItemInput): boolean {
  return Boolean(item.imageUrl?.trim() && item.description?.trim() && normalizeSkin(item.marketHashName, item, item.game).categoryId);
}

function candidateMetadata(result: CatalogMetadataProviderResult, targets: ReadonlySet<string>) {
  const candidates = new Map(result.items.map(item => [item.marketHashName, item]));
  const counts = [result.sourceItemCount, result.filteredOutCount, result.collapsedDuplicateCount];
  const accounted = candidates.size + result.filteredOutCount + result.collapsedDuplicateCount;
  // CS2 reports the full parsed document count before matching the requested names.
  // SCMM accounts for every paginated row. TF2 accounts for every exact-name request.
  if (!result.items.some(isPublishable) || candidates.size !== result.items.length ||
      counts.some(count => !Number.isSafeInteger(count) || count < 0) ||
      result.items.some(item => !targets.has(item.marketHashName)) ||
      accounted > result.sourceItemCount ||
      (result.provider !== "csgo_api" && accounted !== result.sourceItemCount) ||
      (result.provider === "tf2_autobot" && result.sourceItemCount !== targets.size)) {
    throw new Error("CATALOG_METADATA_SYNC_INCOMPLETE");
  }
  return candidates;
}

@Injectable()
export class CatalogMetadataSyncService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(CatalogMetadataRepository) private readonly metadata: CatalogMetadataRepository,
    @Inject(CatalogSupplierSyncService) private readonly suppliers: CatalogSupplierSyncService,
  ) {}

  async syncGame(command: CatalogMetadataSyncCommand): Promise<CatalogMetadataSyncResult> {
    if (!isCatalogGame(command.game)) throw new Error("CATALOG_GAME_UNSUPPORTED");
    const observedAt = assertObservedAt(command.observedAt ?? new Date());
    const definition = getCatalogGameDefinition(command.game);
    const activeMarketHashNames = await this.activeSihMarketHashNames(this.database, command.game);
    if (!activeMarketHashNames.length) throw new Error("CATALOG_METADATA_SYNC_NO_ACTIVE_LISTINGS");
    const providerResult = await command.provider.fetch({
      game: command.game,
      locale: definition.metadataLocale,
      marketHashNames: activeMarketHashNames,
    });
    validateProviderResult(providerResult, command);
    const targets = new Set(activeMarketHashNames);
    const candidates = candidateMetadata(providerResult, targets);

    return this.database.transaction(async tx => {
      await lockCatalogGame(tx, command.game);
      const latest = await this.metadata.getLatestMetadataSnapshot(providerResult.provider, command.game, definition.metadataLocale, tx);
      if (latest && latest.observedAt >= observedAt) throw new Error("CATALOG_METADATA_SYNC_STALE");
      if (providerResult.provider === "tf2_autobot") {
        const schemaTime = providerResult.metadata.schemaTime;
        if (typeof schemaTime !== "number" || !Number.isSafeInteger(schemaTime) || schemaTime <= 0) {
          throw new Error("CATALOG_METADATA_SYNC_INVALID_SCHEMA_TIME");
        }
        const lastSchemaTime = latest?.metadata.schemaTime;
        if (typeof lastSchemaTime === "number" && schemaTime < lastSchemaTime) throw new Error("CATALOG_METADATA_SYNC_STALE");
      }
      const currentTargets = await this.activeSihMarketHashNames(tx, command.game);
      if (currentTargets.length !== targets.size || currentTargets.some(name => !targets.has(name))) {
        throw new Error("CATALOG_METADATA_SYNC_STALE_TARGETS");
      }
      const previous = await tx.query<{ name: string; published: boolean }>(
        `SELECT s.market_hash_name AS name, coalesce(p.public_enabled, false) AS published
         FROM supplier_listings s
         LEFT JOIN catalog_metadata_items m ON m.game = s.game AND m.provider = $2
           AND m.locale = $3 AND m.market_hash_name = s.market_hash_name
         LEFT JOIN catalog_products p ON lower(p.game) = s.game AND p.supplier_provider = s.supplier
           AND p.supplier_item_id = s.market_hash_name
         WHERE s.supplier = 'sih' AND s.game = $1 AND s.active AND s.available_quantity > 0
           AND (m.market_hash_name IS NOT NULL OR p.public_enabled)`,
        [command.game, definition.metadataProvider, definition.metadataLocale],
      );
      for (const row of previous.rows) {
        const candidate = candidates.get(row.name);
        if (!candidate || (row.published && !isPublishable(candidate))) {
          throw new Error("CATALOG_METADATA_SYNC_INCOMPLETE");
        }
      }
      const snapshot = await this.metadata.createMetadataSnapshot({
        provider: providerResult.provider,
        game: providerResult.game,
        locale: providerResult.locale,
        sourceUrl: providerResult.sourceUrl,
        sourceHash: providerResult.sourceHash,
        observedAt,
        itemCount: providerResult.sourceItemCount,
        filteredCount: providerResult.filteredOutCount,
        metadata: {
          ...providerResult.metadata,
          activeSihListingCount: activeMarketHashNames.length,
          matchedListingCount: candidates.size,
          collapsedDuplicateCount: providerResult.collapsedDuplicateCount,
        },
      }, tx);
      await this.metadata.replaceMetadataItemsInTransaction(tx, snapshot.id, providerResult.items);
      const promotedProductCount = await this.suppliers.promoteSihGameListingsInTransaction(tx, command.game);
      return {
        activeSihListingCount: activeMarketHashNames.length,
        collapsedDuplicateCount: providerResult.collapsedDuplicateCount,
        filteredOutCount: providerResult.filteredOutCount,
        game: command.game,
        metadataItemCount: providerResult.items.length,
        observedAt: observedAt.toISOString(),
        promotedProductCount,
        provider: providerResult.provider,
        snapshotId: snapshot.id,
        sourceHash: providerResult.sourceHash,
        sourceItemCount: providerResult.sourceItemCount,
        sourceUrl: providerResult.sourceUrl,
        status: "ok",
      };
    });
  }

  private async activeSihMarketHashNames(db: CatalogTransaction, game: CatalogGame): Promise<string[]> {
    const result = await db.query<{ market_hash_name: string }>(
      `
        SELECT market_hash_name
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
    return result.rows.map((row) => row.market_hash_name);
  }
}
