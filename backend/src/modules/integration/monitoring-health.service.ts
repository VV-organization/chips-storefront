import { Inject, Injectable } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { DatabaseService } from "../../common/database/database.service";
import { type CatalogGame } from "../catalog/catalog-game";
import { hasConfirmedPricing } from "../catalog/pricing-policy";
import { HealthService } from "../health/health.service";

@Injectable()
export class MonitoringHealthService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(HealthService) private readonly health: HealthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async dependency(name: "postgres" | "redis") {
    const state = await (name === "postgres"
      ? this.health.checkPostgres()
      : this.health.checkRedis());
    return { status: state === "ok" ? "ok" : "down", dependency: state };
  }

  async capability(
    name:
      | "checkout"
      | "wallet-top-up"
      | "skin-fulfillment"
      | "steam-refill"
      | "guest-steam-refill",
  ) {
    const capabilities = await this.health.capabilities();
    const enabled = {
      checkout: capabilities.checkoutEnabled,
      "wallet-top-up": capabilities.coinsTopUpEnabled,
      "skin-fulfillment": capabilities.skinFulfillmentEnabled,
      "steam-refill": capabilities.steamRefillEnabled,
      "guest-steam-refill":
        capabilities.steamRefillEnabled &&
        this.config.commerce?.guestSteamRefillEnabled,
    }[name];
    return { status: enabled ? "ok" : "down", enabled: Boolean(enabled) };
  }

  async pricing() {
    return {
      status: (await hasConfirmedPricing(this.database)) ? "ok" : "down",
    };
  }

  async catalog(game: CatalogGame) {
    // SIH's promoted snapshot and current sellable stock are independent signals.
    try {
      const row = (
        await this.database.query<{
          available: number;
          observed_at: Date | null;
        }>(
          `
        SELECT count(*)::int AS available,
          (SELECT max(observed_at) FROM catalog_sync_runs
            WHERE source='sih' AND game=$1 AND status='promoted' AND finished_at IS NOT NULL) AS observed_at
        FROM catalog_products AS p JOIN supplier_listings AS l
          ON l.supplier=p.supplier_provider AND l.game=lower(p.game) AND l.market_hash_name=p.supplier_item_id
        WHERE lower(p.game)=$1 AND p.kind='skins' AND p.public_enabled AND p.category_id IS NOT NULL
          AND l.supplier='sih' AND l.active AND l.available_quantity>0 AND l.price_microusd>0`,
          [game],
        )
      ).rows[0];
      return {
        status: row?.observed_at && row.available > 0 ? "ok" : "down",
        available: row?.available ?? 0,
        supplierObservedAt: row?.observed_at?.toISOString() ?? null,
      };
    } catch {
      return { status: "down", reason: "CATALOG_QUERY_UNAVAILABLE" };
    }
  }
}
