import { Controller, Get, Header, Inject, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiQuery, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";

import { CatalogProtocolGuard } from "../integration/catalog-protocol.guard";
import { catalogRoute } from "./invoice-catalog.manifest";
import { InvoiceCatalogService } from "./invoice-catalog.service";

const schema = {
  type: "object",
  required: ["items", "nextCursor"],
  properties: {
    items: { type: "array", items: { type: "object", additionalProperties: true } },
    nextCursor: { type: "string", nullable: true },
  },
};

@ApiTags("VV Admin invoice catalog")
@ApiUnauthorizedResponse({ description: "A current VV Admin catalog signature is required." })
@UseGuards(CatalogProtocolGuard)
@Controller(catalogRoute)
export class InvoiceCatalogController {
  constructor(@Inject(InvoiceCatalogService) private readonly catalog: InvoiceCatalogService) {}

  @Get("products")
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "cursor", required: false, type: String })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ schema, description: "Published CS2, Rust and TF2 products." })
  products(@Query("cursor") cursor?: unknown, @Query("limit") limit?: unknown) {
    return this.catalog.products(cursor, limit);
  }

  @Get("offers")
  @Header("Cache-Control", "no-store")
  @ApiQuery({ name: "cursor", required: false, type: String })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ schema, description: "Current supplier availability and storefront RUB prices." })
  offers(@Query("cursor") cursor?: unknown, @Query("limit") limit?: unknown) {
    return this.catalog.offers(cursor, limit);
  }
}
