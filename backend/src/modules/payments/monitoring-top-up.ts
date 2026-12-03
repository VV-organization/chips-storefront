import { ConflictException } from "@nestjs/common";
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

export class MonitoringAttemptNeedsReview extends Error {
  constructor(readonly topUpId: string) {
    super("SCENARIO_PREVIOUS_ATTEMPT_UNRESOLVED");
  }
}

// Called inside the same per-owner lock as storefront top-up admission.
export async function admitMonitoringAttempt(
  client: Connection,
  userId: string,
): Promise<void> {
  const prior = await client.query<{ id: string }>(
    `
    SELECT id FROM top_up_payments WHERE user_id = $1
      AND status IN ('checkout_pending','provider_creation_pending','manual_review','paid')
    ORDER BY created_at LIMIT 1`,
    [userId],
  );
  if (prior.rows[0]) throw new MonitoringAttemptNeedsReview(prior.rows[0].id);
}

export async function cleanupMonitoringAttempt(
  client: Connection,
  method: ScenarioMethod,
  runId: string,
  topUpId: string,
) {
  // End the local browser handoff; the provider reference and financial status
  // must remain available to the ordinary reconciliation worker.
  const updated = await client.query(
    `
    UPDATE top_up_payments SET provider_checkout_url=NULL,
      metadata=metadata || '{"localCleanupStatus":"cancelled"}'::jsonb, updated_at=now()
    WHERE id=$1 AND user_id=$2 AND metadata->>'vvAdminRunId'=$3
      AND provider_session_id IS NOT NULL AND (
        status='checkout_pending' OR (status='failed' AND (
          metadata->>'localCleanupStatus'='cancelled' OR provider_status IN ('expired','declined','failed','charge_declined','voided')
        ))
      ) RETURNING id`,
    [topUpId, scenarioOwners[method], runId],
  );
  if (!updated.rowCount)
    throw new ConflictException("SCENARIO_CLEANUP_UNAVAILABLE");
  return { topUpId, localCleanupStatus: "cancelled" as const };
}

export async function recordMonitoringProviderStatus(
  client: Connection,
  topUpId: string,
  providerStatus: string,
  requiresReview: boolean,
  failed: boolean,
): Promise<"manual_review" | "failed" | "ignored"> {
  // A capture, refund or dispute on a technical owner is operational evidence only.
  // Keep the review sticky across duplicate, delayed, or out-of-order notifications.
  const row = await client.query<{ status: string }>(
    `
    UPDATE top_up_payments SET
      status=CASE WHEN $3 OR metadata @> '{"syntheticFinancialReview":true}' THEN 'manual_review'
                  WHEN $4 THEN 'failed' ELSE status END,
      metadata=CASE WHEN $3 THEN metadata || '{"syntheticFinancialReview":true}'::jsonb ELSE metadata END,
      provider_status=$2, updated_at=now()
    WHERE id=$1 RETURNING status`,
    [topUpId, providerStatus, requiresReview, failed],
  );
  const status = row.rows[0]?.status;
  return status === "manual_review" || status === "failed" ? status : "ignored";
}
