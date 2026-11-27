import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { AppModule } from "./app.module";
import { createCatalogMetadataProviderRegistry } from "./catalog-metadata-providers";
import type { AppConfig } from "./config/app-config";
import { APP_CONFIG } from "./config/app-config.module";
import type { CatalogGame } from "./modules/catalog/catalog-game";
import {
  CatalogMetadataSyncService,
  type CatalogMetadataSyncResult,
} from "./modules/catalog/catalog-metadata-sync.service";
import {
  CatalogSupplierSyncService,
  type CatalogSupplierSyncResult,
  type SihCatalogClient,
} from "./modules/catalog/catalog-supplier-sync.service";
import type { CatalogMetadataProvider } from "./modules/catalog/providers/metadata/catalog-metadata-provider";
import { SihClient } from "./modules/providers/sih/sih.client";

export type CatalogSyncWorkerOptions = {
  help: boolean;
  intervalMs: number;
  once: boolean;
  mode: "all"|"supplier"|"metadata";
};

type MetadataProviderRegistry = {
  require(game: CatalogGame): CatalogMetadataProvider;
};

type CatalogSyncWorkerDependencies = {
  games: readonly CatalogGame[];
  metadataProviders: MetadataProviderRegistry;
  metadataSync: Pick<CatalogMetadataSyncService, "syncGame">;
  sihClient: SihCatalogClient;
  supplierSync: Pick<CatalogSupplierSyncService, "syncSihGame" | "getPublicationFreshness">;
};

export type CatalogSyncWorkerCycleResult = {
  failures: Array<{
    error: string;
    lastGood: Awaited<ReturnType<CatalogSupplierSyncService["getPublicationFreshness"]>> | null;
    game: CatalogGame;
  }>;
  games: Array<{
    activeSihListingCount: number|null;
    game: CatalogGame;
    metadataItemCount: number|null;
    promotedProductCount: number|null;
    provider: string|null;
    sihPromotedProductCount: number|null;
    sihRowCount: number|null;
    sihRunId: string|null;
    supplierObservedAt: string | null;
    metadataObservedAt: string | null;
    snapshotId: string|null;
  }>;
  status: "completed" | "partial";
};

function parseIntervalMs(value: string | undefined,metadataOnly=false): number {
  const normalized = value?.trim() || (metadataOnly?"86400000":"300000");
  if (!/^\d+$/.test(normalized)) throw new Error("CATALOG_SYNC_WORKER_INTERVAL_MS_INVALID");
  const intervalMs = Number(normalized);
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 60_000 || intervalMs > (metadataOnly?604_800_000:600_000)) {
    throw new Error("CATALOG_SYNC_WORKER_INTERVAL_MS_INVALID");
  }
  return intervalMs;
}

export function parseCatalogSyncWorkerOptions(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): CatalogSyncWorkerOptions {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true, intervalMs: 0, once: true, mode:"all" };
  if (argv.includes("--watch") && argv.includes("--once")) throw new Error("CATALOG_SYNC_WORKER_MODE_INVALID");
  if(argv.includes("--supplier-only")&&argv.includes("--metadata-only"))throw new Error("CATALOG_SYNC_WORKER_MODE_INVALID");
  const mode=argv.includes("--supplier-only")?"supplier":argv.includes("--metadata-only")?"metadata":"all";
  return {
    help: false,
    mode,
    intervalMs: parseIntervalMs(mode==="metadata"?env.CATALOG_METADATA_WORKER_INTERVAL_MS:env.CATALOG_SYNC_WORKER_INTERVAL_MS,mode==="metadata"),
    once: !argv.includes("--watch"),
  };
}

export async function runCatalogSyncWorkerCycle(
  dependencies: CatalogSyncWorkerDependencies,
  mode:"all"|"supplier"|"metadata"="all",
): Promise<CatalogSyncWorkerCycleResult> {
  const games: CatalogSyncWorkerCycleResult["games"] = [];
  const failures: CatalogSyncWorkerCycleResult["failures"] = [];
  for (const game of dependencies.games) {
    try {
      const supplier = mode==="metadata"?undefined:await dependencies.supplierSync.syncSihGame({
        client: dependencies.sihClient,
        game,
      });
      const metadata = mode==="supplier"?undefined:await dependencies.metadataSync.syncGame({
        game,
        provider: dependencies.metadataProviders.require(game),
      });
      const freshness = supplier && metadata
        ? { supplierObservedAt: supplier.observedAt, metadataObservedAt: metadata.observedAt }
        : await dependencies.supplierSync.getPublicationFreshness(game);
      games.push(cycleGameResult(game, supplier, metadata, freshness));
    } catch (error) {
      const lastGood = await dependencies.supplierSync.getPublicationFreshness(game).catch(() => null);
      failures.push({
        lastGood,
        error: error instanceof Error ? error.message : "CATALOG_SYNC_GAME_FAILED",
        game,
      });
    }
  }
  return { failures, games, status: failures.length === 0 ? "completed" : "partial" };
}

function cycleGameResult(
  game: CatalogGame,
  supplier: CatalogSupplierSyncResult|undefined,
  metadata: CatalogMetadataSyncResult|undefined,
  freshness: Awaited<ReturnType<CatalogSupplierSyncService["getPublicationFreshness"]>>,
): CatalogSyncWorkerCycleResult["games"][number] {
  return {
    activeSihListingCount: metadata?.activeSihListingCount??null,
    game,
    metadataItemCount: metadata?.metadataItemCount??null,
    promotedProductCount: metadata?.promotedProductCount??null,
    provider: metadata?.provider??null,
    sihPromotedProductCount: supplier?.promotedProductCount??null,
    sihRowCount: supplier?.rowCount??null,
    sihRunId: supplier?.runId??null,
    ...freshness,
    snapshotId: metadata?.snapshotId??null,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function catalogSyncDelayMs(intervalMs: number, elapsedMs: number, retry: boolean): number {
  return Math.max(1_000, (retry ? Math.min(intervalMs, 60_000) : intervalMs) - elapsedMs);
}

async function main(): Promise<void> {
  const options = parseCatalogSyncWorkerOptions(process.argv.slice(2));
  if (options.help) {
    process.stdout.write("Usage: catalog-sync-worker [--watch] [--supplier-only | --metadata-only]\nRuns SIH and metadata catalog sync for configured public games.\n");
    return;
  }

  const metadataProviders = createCatalogMetadataProviderRegistry();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error", "warn"] });
  const state = { stopped: false };
  const stop = (): void => {
    state.stopped = true;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  try {
    const config = app.get<AppConfig>(APP_CONFIG);
    const dependencies: CatalogSyncWorkerDependencies = {
      games: config.catalog.publicGames,
      metadataProviders,
      metadataSync: app.get(CatalogMetadataSyncService),
      sihClient: app.get(SihClient, { strict: false }),
      supplierSync: app.get(CatalogSupplierSyncService),
    };
    for (;;) {
      const started=Date.now();
      let retry = true;
      try {
        const result = await runCatalogSyncWorkerCycle(dependencies,options.mode);
        retry = result.status !== "completed";
        process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), result })}\n`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "CATALOG_SYNC_WORKER_CYCLE_FAILED";
        process.stderr.write(`${JSON.stringify({ at: new Date().toISOString(), error: message, status: "cycle_failed" })}\n`);
      }
      if (options.once || state.stopped) break;
      await sleep(catalogSyncDelayMs(options.intervalMs, Date.now() - started, retry));
    }
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    await app.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : "CATALOG_SYNC_WORKER_FAILED"}\n`);
    process.exitCode = 1;
  });
}
