import { CATALOG_GAMES } from "../catalog/catalog-game";

export const catalogPageSize = 200;
export const catalogRoute = "/admin/integration/catalog";

export function invoiceCatalogCapability(apiBaseUrl: string) {
  const write = { version: 1, create: false, update: false, delete: false } as const;
  return {
    managementEnabled: false,
    pagination: { pageSize: catalogPageSize },
    baseUrl: apiBaseUrl.replace(/\/$/, "") + catalogRoute,
    auth: { scheme: "vv_hmac" },
    locales: ["ru-RU"],
    categories: {
      enabled: false,
      maxDepth: 1,
      fields: ["name"],
      deletion: { mode: "blocked_by_references", dryRun: false },
    },
    resources: {
      products: {
        enabled: true,
        categoryRequired: false,
        write,
        schema: {
          type: "object",
          properties: {
            game: { type: "string", enum: CATALOG_GAMES },
            publicUrl: { type: "string", format: "uri" },
          },
          required: ["game", "publicUrl"],
          additionalProperties: false,
        },
      },
      offers: {
        enabled: true,
        requiredForPurchasableProduct: true,
        write,
        schema: { type: "object", properties: {}, additionalProperties: false },
      },
      destinations: { enabled: false, orderedProductMembership: false },
      sellers: { enabled: false, mode: "none" },
      collections: { enabled: false },
    },
    media: { mode: "url", maxBytes: 0, mimeTypes: ["image/png", "image/jpeg", "image/webp"] },
  };
}
