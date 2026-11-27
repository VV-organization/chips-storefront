import { createHash } from "node:crypto";
import type { CatalogGame } from "./catalog-game";
import type { CatalogTransaction } from "./catalog-publication.repository";

const maximumLookupsPerAttempt = 8;

type StockRun = {
  id: string;
  observed_at: Date;
  status: "promoted" | "verifying_delistings";
  metadata: { generation?: string; missingHash?: string; confirmedCount?: number };
};

async function latestRun(tx: CatalogTransaction, game: CatalogGame) {
  const result = await tx.query<StockRun>(
    `SELECT id, observed_at, status, metadata FROM catalog_sync_runs
     WHERE source = 'sih' AND game = $1 AND observed_at IS NOT NULL
       AND status IN ('promoted', 'verifying_delistings')
     ORDER BY observed_at DESC, started_at DESC LIMIT 1`, [game],
  );
  return result.rows[0];
}

function generation(run: StockRun | undefined) {
  return run?.status === "promoted" ? run.id : run?.metadata.generation ?? null;
}

async function missingInStock(tx: CatalogTransaction, game: CatalogGame, received: string[]) {
  const result = await tx.query<{ market_hash_name: string }>(
    `SELECT market_hash_name FROM supplier_listings
     WHERE supplier = 'sih' AND game = $1 AND active AND available_quantity > 0
       AND NOT (market_hash_name = ANY($2::text[]))
     ORDER BY market_hash_name COLLATE "C"`, [game, received],
  );
  return result.rows.map(row => row.market_hash_name);
}

type DelistingCheck = {
  generation: string | null;
  checkpointId: string | null;
  missing: string[];
  batch: string[];
  confirmedCount: number;
};

// Both preparation and completion run under the per-game publication lock.
// Point requests happen in between, without holding a PostgreSQL connection.
export async function prepareDelistingCheck(
  tx: CatalogTransaction, game: CatalogGame, observedAt: Date, received: string[],
): Promise<DelistingCheck> {
  const latest = await latestRun(tx, game);
  if (latest && latest.observed_at >= observedAt) throw new Error("CATALOG_SYNC_STALE");
  const baseline = generation(latest);
  const missing = await missingInStock(tx, game, received);
  const pending = latest?.status === "verifying_delistings" ? latest : undefined;
  if (missing.length <= maximumLookupsPerAttempt) {
    if (pending) await tx.query("UPDATE catalog_sync_runs SET status = 'superseded' WHERE id = $1", [pending.id]);
    return { generation: baseline, checkpointId: null, missing, batch: missing, confirmedCount: 0 };
  }

  const missingHash = createHash("sha256").update(JSON.stringify(missing)).digest("hex");
  const matches = pending?.metadata.missingHash === missingHash;
  const confirmedCount = matches ? pending.metadata.confirmedCount ?? 0 : 0;
  const evidence = { generation: baseline, missingHash, missingCount: missing.length, confirmedCount };
  const checkpoint = pending
    ? await tx.query<{ id: string }>(
      `UPDATE catalog_sync_runs SET observed_at = $2, row_count = $3, metadata = $4::jsonb, finished_at = NULL
       WHERE id = $1 RETURNING id`, [pending.id, observedAt, received.length, JSON.stringify(evidence)],
    )
    : await tx.query<{ id: string }>(
      `INSERT INTO catalog_sync_runs (source, game, status, observed_at, row_count, metadata)
       VALUES ('sih', $1, 'verifying_delistings', $2, $3, $4::jsonb) RETURNING id`,
      [game, observedAt, received.length, JSON.stringify(evidence)],
    );
  const checkpointId = checkpoint.rows[0]?.id;
  if (!checkpointId) throw new Error("CATALOG_SYNC_RUN_NOT_STORED");
  // Require another matching bulk observation before starting a large reconciliation.
  const batch = matches ? missing.slice(confirmedCount, confirmedCount + maximumLookupsPerAttempt) : [];
  return { generation: baseline, checkpointId, missing, batch, confirmedCount };
}

export async function finishDelistingCheck(
  tx: CatalogTransaction, game: CatalogGame, observedAt: Date, check: DelistingCheck,
): Promise<boolean> {
  const latest = await latestRun(tx, game);
  if (generation(latest) !== check.generation) throw new Error("CATALOG_SYNC_STALE");
  if (!check.checkpointId) {
    if (latest && latest.observed_at >= observedAt) throw new Error("CATALOG_SYNC_STALE");
    return true;
  }
  if (latest?.id !== check.checkpointId || latest.observed_at.getTime() !== observedAt.getTime()) {
    throw new Error("CATALOG_SYNC_STALE");
  }
  const confirmedCount = check.confirmedCount + check.batch.length;
  const complete = confirmedCount === check.missing.length;
  await tx.query(
    `UPDATE catalog_sync_runs SET status = $2, finished_at = clock_timestamp(),
       metadata = metadata || jsonb_build_object('confirmedCount', $3::integer) WHERE id = $1`,
    [check.checkpointId, complete ? "reconciled" : "verifying_delistings", confirmedCount],
  );
  return complete;
}
