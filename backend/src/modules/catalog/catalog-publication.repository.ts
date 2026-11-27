import type { DatabaseService } from "../../common/database/database.service";
import { getCatalogGameDefinition, type CatalogGame } from "./catalog-game";

export type CatalogTransaction = Parameters<Parameters<DatabaseService["transaction"]>[0]>[0];

export async function lockCatalogGame(tx: CatalogTransaction, game: CatalogGame): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`catalog-publication:${game}`]);
}

export async function readCatalogFreshness(db: CatalogTransaction, game: CatalogGame) {
  const { metadataProvider, metadataLocale } = getCatalogGameDefinition(game);
  const result = await db.query<{ supplier: Date | null; metadata: Date | null }>(
    `SELECT
       (SELECT max(observed_at) FROM catalog_sync_runs
        WHERE source = 'sih' AND game = $1 AND status = 'promoted') AS supplier,
       (SELECT max(observed_at) FROM catalog_metadata_snapshots
        WHERE game = $1 AND provider = $2 AND locale = $3) AS metadata`,
    [game, metadataProvider, metadataLocale],
  );
  return {
    supplierObservedAt: result.rows[0]?.supplier?.toISOString() ?? null,
    metadataObservedAt: result.rows[0]?.metadata?.toISOString() ?? null,
  };
}
