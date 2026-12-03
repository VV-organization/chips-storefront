import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import type { IntegrationSettings } from "../../config/integration-config";
import { optionalStringFromFile } from "../../config/secret-file";

type SignedRequest = Pick<Request, "method" | "originalUrl" | "headers"> & {
  rawBody?: Buffer;
};

export function integrationSecret(
  settings: IntegrationSettings,
): string | undefined {
  try {
    return optionalStringFromFile(settings.secretFile);
  } catch {
    return undefined;
  }
}

function timestamp(request: SignedRequest, header: string): string {
  const value = request.headers[header];
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    throw new UnauthorizedException();
  const ms = Date.parse(value);
  if (
    !Number.isFinite(ms) ||
    Math.abs(Date.now() - ms) > 300_000 ||
    new Date(ms).toISOString() !== value
  )
    throw new UnauthorizedException();
  return value;
}

function verify(
  canonical: string,
  header: unknown,
  secret: string | undefined,
  prefix = "",
): void {
  if (!secret || typeof header !== "string") throw new UnauthorizedException();
  const expected = Buffer.from(
    prefix + createHmac("sha256", secret).update(canonical).digest("hex"),
  );
  const actual = Buffer.from(header);
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual))
    throw new UnauthorizedException();
}

export function verifyCatalogRead(
  request: SignedRequest,
  settings: IntegrationSettings,
): void {
  const base = "/admin/integration/catalog";
  const requestId = request.headers["x-vv-request-id"];
  const actor = request.headers["x-vv-actor-id"];
  if (
    request.method !== "GET" ||
    !request.originalUrl.startsWith(base + "/") ||
    request.headers["x-vv-site-key"] !== "chips" ||
    typeof actor !== "string" ||
    !actor.trim() ||
    typeof requestId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      requestId,
    )
  )
    throw new UnauthorizedException();
  const path = request.originalUrl.slice(base.length);
  const digest = createHash("sha256")
    .update(request.rawBody ?? "")
    .digest("hex");
  const signed = [
    "vv-admin",
    timestamp(request, "x-vv-timestamp"),
    requestId,
    "GET",
    path,
    digest,
  ].join(".");
  verify(
    signed,
    request.headers["x-vv-signature"],
    integrationSecret(settings),
    "sha256=",
  );
}

export function verifyScenario(
  request: SignedRequest,
  settings: IntegrationSettings,
): void {
  if (request.method !== "POST" || !request.rawBody)
    throw new UnauthorizedException();
  const digest = createHash("sha256").update(request.rawBody).digest("hex");
  const path =
    new URL(settings.adminOrigin).pathname.replace(/\/$/, "") +
    request.originalUrl;
  const signed = [
    "POST",
    path,
    timestamp(request, "x-vv-admin-timestamp"),
    digest,
  ].join("\n");
  verify(
    signed,
    request.headers["x-vv-admin-signature"],
    integrationSecret(settings),
  );
}
