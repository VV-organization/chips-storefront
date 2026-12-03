import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import type { AppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import { integrationSettings } from "../../config/integration-config";
import { isCatalogGame } from "../catalog/catalog-game";
import { invoiceCatalogCapability } from "../vv-invoice-catalog/invoice-catalog.manifest";
import { verifyScenario } from "./integration-signatures";
import { MonitoringHealthService } from "./monitoring-health.service";
import {
  MonitoringScenariosService,
  scenarioDescriptors,
  scenarioKeys,
} from "./monitoring-scenarios.service";

function assertHealthy<T extends { status: string }>(result: T): T {
  if (result.status !== "ok") throw new ServiceUnavailableException(result);
  return result;
}

function readRun(route: string, value: unknown) {
  const method =
    route === "checkout-payment-reached"
      ? "sbp"
      : route === "checkout-payment-reached-card"
        ? "card"
        : null;
  if (!method) throw new NotFoundException();
  const body = value as Record<string, unknown> | null;
  if (
    !body ||
    body.scenarioKey !== scenarioKeys[method] ||
    typeof body.runId !== "string" ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(body.runId)
  )
    throw new BadRequestException("INVALID_SCENARIO_RUN");
  return { method, runId: body.runId, topUpId: body.topUpId } as const;
}

@ApiTags("VV Admin Integration")
@Controller()
export class IntegrationController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MonitoringHealthService)
    private readonly health: MonitoringHealthService,
    @Inject(MonitoringScenariosService)
    private readonly scenarios: MonitoringScenariosService,
  ) {}

  @Get(".well-known/vv-admin/manifest.json")
  manifest() {
    const { publicOrigin, adminOrigin } = integrationSettings(this.config);
    const healthBase = adminOrigin + "/admin/integration/health";
    const check = (key: string, label: string, url: string) => ({
      key,
      label,
      url,
      method: "GET",
      kind: "http_status",
      intervalSeconds: 300,
      timeoutMs: 10000,
    });
    return {
      site: {
        key: "chips",
        displayName: "Chips",
        publicOrigin,
        adminOrigin,
        adminAllowedHosts: [new URL(adminOrigin).hostname],
      },
      browserScenarios: { enabled: false },
      healthChecks: [
        check("frontend_http", "Витрина", publicOrigin + "/"),
        check("backend_http", "API", adminOrigin + "/health/live"),
        check("postgres", "PostgreSQL", healthBase + "/postgres"),
        check("redis", "Redis", healthBase + "/redis"),
        ...this.config.catalog.publicGames.map((game) =>
          check(
            "catalog_" + game,
            "Каталог " + game.toUpperCase(),
            healthBase + "/catalog/" + game,
          ),
        ),
        check(
          "checkout",
          "Доступность оформления скинов",
          healthBase + "/checkout",
        ),
        check(
          "top_up",
          "Доступность пополнения Chips",
          healthBase + "/wallet-top-up",
        ),
        check(
          "skin_fulfillment",
          "Готовность выдачи скинов",
          healthBase + "/skin-fulfillment",
        ),
        check(
          "steam_refill",
          "Доступность пополнения Steam",
          healthBase + "/steam-refill",
        ),
        check(
          "guest_steam_refill",
          "Доступность гостевого пополнения Steam",
          healthBase + "/guest-steam-refill",
        ),
        check(
          "catalog_pricing",
          "Настройки цены Chips",
          healthBase + "/pricing",
        ),
      ],
      syntheticScenarios: scenarioDescriptors(this.config),
      actions: [],
      catalog: invoiceCatalogCapability(adminOrigin),
    };
  }

  @Get("admin/integration/health/:name")
  async dependency(@Param("name") name: string) {
    if (name === "pricing") return assertHealthy(await this.health.pricing());
    if (
      name === "checkout" ||
      name === "wallet-top-up" ||
      name === "skin-fulfillment" ||
      name === "steam-refill" ||
      name === "guest-steam-refill"
    ) {
      return assertHealthy(await this.health.capability(name));
    }
    if (name !== "postgres" && name !== "redis") throw new NotFoundException();
    return assertHealthy(await this.health.dependency(name));
  }

  @Get("admin/integration/health/catalog/:game")
  async catalogHealth(@Param("game") game: string) {
    if (!isCatalogGame(game) || !this.config.catalog.publicGames.includes(game))
      throw new NotFoundException();
    return assertHealthy(await this.health.catalog(game));
  }

  @HttpCode(200)
  @Post("admin/integration/scenarios/:scenario/run")
  run(
    @Param("scenario") scenario: string,
    @Req() request: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ) {
    verifyScenario(request, integrationSettings(this.config));
    const { method, runId } = readRun(scenario, body);
    return this.scenarios.run(method, runId);
  }

  @HttpCode(200)
  @Post("admin/integration/scenarios/:scenario/cleanup")
  cleanup(
    @Param("scenario") scenario: string,
    @Req() request: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ) {
    verifyScenario(request, integrationSettings(this.config));
    const { method, runId, topUpId } = readRun(scenario, body);
    if (
      typeof topUpId !== "string" ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(topUpId)
    ) {
      throw new BadRequestException("INVALID_SCENARIO_PAYMENT");
    }
    return this.scenarios.cleanup(method, runId, topUpId);
  }
}
