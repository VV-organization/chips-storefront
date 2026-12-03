import { Module } from "@nestjs/common";
import { AppConfigModule } from "../../config/app-config.module";
import { CatalogProtocolGuard } from "./catalog-protocol.guard";

@Module({
  imports: [AppConfigModule],
  providers: [CatalogProtocolGuard],
  exports: [CatalogProtocolGuard],
})
export class IntegrationAuthModule {}
