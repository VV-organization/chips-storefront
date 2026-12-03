import { Module } from "@nestjs/common";

import { CatalogModule } from "../catalog/catalog.module";
import { IntegrationAuthModule } from "../integration/integration-auth.module";
import { InvoiceCatalogController } from "./invoice-catalog.controller";
import { InvoiceCatalogService } from "./invoice-catalog.service";

@Module({
  imports: [CatalogModule, IntegrationAuthModule],
  controllers: [InvoiceCatalogController],
  providers: [InvoiceCatalogService],
})
export class VvInvoiceCatalogModule {}
