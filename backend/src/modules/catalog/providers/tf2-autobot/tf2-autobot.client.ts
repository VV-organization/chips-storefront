import { createHash } from "node:crypto";
import type { ReadableStreamReadResult } from "node:stream/web";
import SchemaManager from "@tf2autobot/tf2-schema";

import type { CatalogMetadataItemInput } from "../../catalog-metadata.types";
import { CatalogMetadataProviderUnavailableError, type CatalogMetadataFetchCommand, type CatalogMetadataProvider, type CatalogMetadataProviderResult } from "../metadata/catalog-metadata-provider";
import { createTf2AutobotSnapshot, parseTf2AutobotItem, TF2_AUTOBOT_SOURCE_URL } from "./tf2-autobot.contract";

export type Tf2AutobotClientOptions = {
  maximumBodyBytes: number;
  requestTimeoutMs: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readSchema(response: Response, limit: number) {
  const contentLength = response.headers.get("content-length");
  if (!response.body || (contentLength !== null && (!/^\d+$/.test(contentLength) || BigInt(contentLength) > limit))) {
    await response.body?.cancel();
    throw new Error("CATALOG_METADATA_TF2_AUTOBOT_BODY_INVALID");
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read() as ReadableStreamReadResult<Uint8Array>;
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error("CATALOG_METADATA_TF2_AUTOBOT_BODY_INVALID");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = Buffer.concat(chunks, bytes);
  const document: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  if (!isRecord(document) || typeof document.version !== "string" || !/^4\.\d+\.\d+$/.test(document.version) ||
      typeof document.time !== "number" || !Number.isSafeInteger(document.time) || document.time <= 0 ||
      !isRecord(document.raw) || !isRecord(document.raw.schema) || !Array.isArray(document.raw.schema.items) ||
      !document.raw.schema.items.length || !isRecord(document.raw.items_game) || !isRecord(document.raw.items_game.items)) {
    throw new Error("CATALOG_METADATA_TF2_AUTOBOT_BODY_INVALID");
  }
  return {
    schema: new SchemaManager.Schema({ version: document.version, raw: document.raw, time: document.time }),
    metadata: { schemaVersion: document.version, schemaTime: document.time, schemaItemCount: document.raw.schema.items.length,
      schemaSha256: createHash("sha256").update(body).digest("hex") },
  };
}

function resolveItem(schema: SchemaManager.Schema, target: string): CatalogMetadataItemInput | null {
  // Use the same resolver as the upstream /getItem/fromName route. Only market
  // names that round-trip or exactly identify the base row can use its metadata.
  const parsed = schema.getItemObjectFromName(target);
  if (!Number.isSafeInteger(parsed.defindex)) return null;
  const item = schema.getItemByDefindex(parsed.defindex);
  if (!item) return null;
  if (target !== item.item_name && schema.getName(parsed, true, false, true)?.toLowerCase() !== target.toLowerCase()) return null;
  try {
    return parseTf2AutobotItem({ success: true, schemaItems: item }, target);
  } catch (error) {
    if (error instanceof Error && error.message === "CATALOG_METADATA_TF2_AUTOBOT_ITEM_INVALID") return null;
    throw error;
  }
}

export class Tf2AutobotClient implements CatalogMetadataProvider {
  readonly game = "tf2" as const;
  readonly locale = "en" as const;
  readonly provider = "tf2_autobot" as const;

  constructor(private readonly options: Tf2AutobotClientOptions) {
    if (!Number.isSafeInteger(options.maximumBodyBytes) || options.maximumBodyBytes < 1_024 || options.maximumBodyBytes > 128 * 1024 * 1024 ||
        !Number.isSafeInteger(options.requestTimeoutMs) || options.requestTimeoutMs < 500 || options.requestTimeoutMs > 120_000) {
      throw new Error("TF2_AUTOBOT_CLIENT_OPTIONS_INVALID");
    }
  }

  async fetch(command: CatalogMetadataFetchCommand): Promise<CatalogMetadataProviderResult> {
    const names = command.marketHashNames;
    if (command.game !== this.game || command.locale !== this.locale || !Array.isArray(names) || !names.length || names.length > 100_000 ||
        names.some(name => typeof name !== "string" || !name.length || name.length > 512 || name.trim() !== name)) {
      throw new Error("CATALOG_METADATA_PROVIDER_REQUEST_INVALID");
    }
    const timeoutMs = Math.min(this.options.requestTimeoutMs, (command.deadlineAtMs ?? Infinity) - Date.now());
    if (timeoutMs <= 0) throw new CatalogMetadataProviderUnavailableError();
    const response = await fetch(TF2_AUTOBOT_SOURCE_URL, {
      headers: { accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => { throw new CatalogMetadataProviderUnavailableError(); });
    if (!response.ok || response.status !== 200 || response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
      await response.body?.cancel();
      throw new CatalogMetadataProviderUnavailableError();
    }
    const { schema, metadata } = await readSchema(response, this.options.maximumBodyBytes);
    const targets = [...new Set<string>(names)];
    const items: CatalogMetadataItemInput[] = [];
    for (const name of targets) {
      const item = resolveItem(schema, name);
      if (item) items.push(item);
    }
    if (!items.length) throw new CatalogMetadataProviderUnavailableError();
    return { ...createTf2AutobotSnapshot(targets, items, new Date()), metadata };
  }
}
