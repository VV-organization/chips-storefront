import { BadRequestException, Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";

import { MAX_MONEY_MINOR, chipsToRubReferenceMinor } from "../../common/money/chips";
import type { AppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import { integrationSettings } from "../../config/integration-config";
import { parseCatalogGame } from "../catalog/catalog-game";
import { CatalogService } from "../catalog/catalog.service";
import type { CatalogProductDto } from "../catalog/catalog.types";
import { catalogPageSize } from "./invoice-catalog.manifest";

const responseByteLimit = 256 * 1024;

function parseLimit(value: unknown): number {
  if (value === undefined) return catalogPageSize;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value) || Number(value) > catalogPageSize) {
    throw new BadRequestException("CATALOG_LIMIT_INVALID");
  }
  return Number(value);
}

function decodeCursor(cursor: unknown): string | null {
  if (cursor === undefined) return null;
  if (typeof cursor === "string" && cursor.length > 0 && cursor.length <= 2048) {
    const id = Buffer.from(cursor, "base64url").toString("utf8");
    if (!id.includes("\0") && Buffer.from(id).toString("base64url") === cursor) return id;
  }
  throw new BadRequestException("CATALOG_CURSOR_INVALID");
}

function isPurchasable(product: CatalogProductDto) {
  return (
    product.availability === "available" &&
    Boolean(product.slug) &&
    Number.isSafeInteger(product.price.amountMinor) &&
    product.price.amountMinor > 0 &&
    product.price.amountMinor <= MAX_MONEY_MINOR
  );
}

function readMedia(product: CatalogProductDto, origin: string) {
  if (!product.image || !/^(?:https:\/\/|\/(?!\/))/.test(product.image)) return [];
  return [
    {
      id: product.id + ":image",
      url: new URL(product.image, origin).href,
      alt: product.imageAlt ?? product.title,
    },
  ];
}

@Injectable()
export class InvoiceCatalogService {
  private readonly origin: string;

  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.origin = integrationSettings(config).publicOrigin;
  }

  products(cursor: unknown, limit: unknown) {
    return this.page(cursor, limit, (product) => {
      const game = parseCatalogGame(product.game);
      if (!game) throw new ServiceUnavailableException("CATALOG_GAME_INVALID");
      return {
        id: product.id,
        revision: product.priceRevision,
        title: product.title,
        slug: product.slug,
        categoryId: null,
        sortOrder: 0,
        description: product.description,
        isActive: isPurchasable(product),
        media: readMedia(product, this.origin),
        attributes: {
          game,
          publicUrl: new URL("/catalog/" + encodeURIComponent(product.slug), this.origin).href,
        },
      };
    });
  }

  offers(cursor: unknown, limit: unknown) {
    return this.page(cursor, limit, (product) => {
      const active = isPurchasable(product);
      return {
        id: product.id + ":offer",
        productId: product.id,
        revision: product.priceRevision,
        isActive: active,
        sellerId: null,
        delivery: null,
        minimumQuantity: null,
        packageQuantity: null,
        availability: null,
        attributes: {},
        price: active
          ? { currency: "RUB", amountMinor: chipsToRubReferenceMinor(product.price.amountMinor), scale: 100 }
          : null,
      };
    });
  }

  private async page<T>(rawCursor: unknown, rawLimit: unknown, project: (product: CatalogProductDto) => T) {
    const afterId = decodeCursor(rawCursor);
    const limit = parseLimit(rawLimit);
    const rows = await this.catalog.listPublishedById(afterId, limit + 1);
    const items: T[] = [];
    let itemBytes = 0;
    let nextCursor: string | null = null;
    for (const product of rows.slice(0, limit)) {
      const item = project(product);
      const bytes = Buffer.byteLength(JSON.stringify(item)) + (items.length ? 1 : 0);
      const continuation =
        items.length + 1 < rows.length ? Buffer.from(product.id).toString("base64url") : null;
      const envelopeBytes = Buffer.byteLength(JSON.stringify({ items: [], nextCursor: continuation }));
      if (itemBytes + bytes + envelopeBytes > responseByteLimit) {
        if (!items.length) throw new ServiceUnavailableException("CATALOG_ITEM_TOO_LARGE");
        break;
      }
      items.push(item);
      itemBytes += bytes;
      nextCursor = continuation;
    }
    return { items, nextCursor };
  }
}
