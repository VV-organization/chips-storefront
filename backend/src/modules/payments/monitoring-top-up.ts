import { ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { DatabaseService } from "../../common/database/database.service";

export type ScenarioMethod = "card" | "sbp";
export const scenarioOwners = {
  card: "synthetic:vv-admin:card",
  sbp: "synthetic:vv-admin:sbp",
} as const;

export function isMonitoringOwner(userId: string): boolean {
  return userId === scenarioOwners.card || userId === scenarioOwners.sbp;
}

type Connection = Pick<DatabaseService, "query">;

// A run has a stable UUID for provider idempotency and for authenticating a
// delayed cleanup after the next browser has already replaced the local row.
export function monitoringTopUpId(owner: string, runId: string): string {
  const hex = createHash("sha256")
    .update(owner)
    .update("\0")
    .update(runId)
    .digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const monitoringMerchantPrefix = "vv-probe-";

export function isMonitoringMerchantOrder(id: string): boolean {
  return (
    id.startsWith(monitoringMerchantPrefix) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/.test(
      id.slice(monitoringMerchantPrefix.length),
    )
  );
}

// The caller holds one transaction lock shared by both synthetic methods.
// Old releases stored a bare UUID in merchantOrderId.
export async function purgeMonitoringAttempts(
  client: Connection,
): Promise<void> {
  const previous = await client.query<{ id: string }>(
    `SELECT id FROM top_up_payments WHERE user_id = ANY($1::text[])
       AND metadata->>'vvAdminRunId' = idempotency_key FOR UPDATE`,
    [Object.values(scenarioOwners)],
  );
  const ids = previous.rows.map((row) => row.id);
  if (!ids.length) return;
  await client.query(
    `DELETE FROM payment_webhook_events WHERE provider='arco_pay'
       AND payload_snapshot->>'merchantOrderId' = ANY($1::text[])`,
    [ids.flatMap((id) => [id, monitoringMerchantPrefix + id])],
  );
  await client.query(
    "DELETE FROM payment_provider_attempts WHERE top_up_payment_id = ANY($1::uuid[])",
    [ids],
  );
  await client.query("DELETE FROM top_up_payments WHERE id = ANY($1::uuid[])", [
    ids,
  ]);
}

export async function cleanupMonitoringAttempt(
  client: Connection,
  method: ScenarioMethod,
  runId: string,
  topUpId: string,
) {
  const owner = scenarioOwners[method];
  const updated = await client.query(
    `UPDATE top_up_payments SET provider_checkout_url=NULL,
       metadata=metadata || '{"localCleanupStatus":"cancelled"}'::jsonb, updated_at=now()
     WHERE id=$1 AND user_id=$2 AND metadata->>'vvAdminRunId'=$3`,
    [topUpId, owner, runId],
  );
  if (!updated.rowCount && topUpId !== monitoringTopUpId(owner, runId))
    throw new ConflictException("SCENARIO_CLEANUP_UNAVAILABLE");
  return { topUpId, localCleanupStatus: "cancelled" as const };
}
