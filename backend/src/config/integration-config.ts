import type { AppConfig } from "./app-config";

export type IntegrationSettings = {
  publicOrigin: string;
  adminOrigin: string;
  secretFile?: string;
};

const defaultOrigin = "https://chipsloot.com";

function endpoint(name: string, value: string, development: boolean): URL {
  const url = new URL(value);
  const localHttp =
    development &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (!localHttp && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${name} must be a public HTTPS URL`);
  }
  return url;
}

export function loadIntegrationSettings(
  env: NodeJS.ProcessEnv,
): IntegrationSettings {
  const publicUrl = endpoint(
    "PUBLIC_FRONTEND_ORIGIN",
    env.PUBLIC_FRONTEND_ORIGIN?.trim() || defaultOrigin,
    env.NODE_ENV !== "production",
  );
  if (publicUrl.pathname !== "/")
    throw new Error("PUBLIC_FRONTEND_ORIGIN must be an origin");
  const admin = endpoint(
    "PUBLIC_BASE_URL",
    env.PUBLIC_BASE_URL?.trim() || publicUrl.origin + "/api",
    env.NODE_ENV !== "production",
  );
  const secretFile = env.VV_ADMIN_INTEGRATION_SECRET_FILE?.trim();
  return {
    publicOrigin: publicUrl.origin,
    adminOrigin: admin.href.replace(/\/$/, ""),
    ...(secretFile ? { secretFile } : {}),
  };
}

export function integrationSettings(config: AppConfig): IntegrationSettings {
  return (
    config.integration ?? {
      publicOrigin: defaultOrigin,
      adminOrigin: defaultOrigin + "/api",
    }
  );
}
