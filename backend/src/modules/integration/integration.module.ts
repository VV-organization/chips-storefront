import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../common/database/database.module";
import { AppConfigModule } from "../../config/app-config.module";
import { HealthModule } from "../health/health.module";
import { PaymentsModule } from "../payments/payments.module";
import { IntegrationController } from "./integration.controller";
import { MonitoringHealthService } from "./monitoring-health.service";
import { MonitoringScenariosService } from "./monitoring-scenarios.service";

@Module({
  imports: [AppConfigModule, DatabaseModule, HealthModule, PaymentsModule],
  controllers: [IntegrationController],
  providers: [MonitoringHealthService, MonitoringScenariosService],
})
export class IntegrationModule {}
