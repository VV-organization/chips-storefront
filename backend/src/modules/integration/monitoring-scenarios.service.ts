import { Inject, Injectable } from "@nestjs/common";
import { DatabaseService } from "../../common/database/database.service";
import type { AppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import { commerceCapabilities } from "../../config/commerce-capabilities";
import { integrationSettings } from "../../config/integration-config";
import {
  cleanupMonitoringAttempt,
  MonitoringAttemptNeedsReview,
  scenarioOwners,
  type ScenarioMethod,
} from "../payments/monitoring-top-up";
import { PaymentsService, topUpReturnUrls } from "../payments/payments.service";
import { integrationSecret } from "./integration-signatures";

export const scenarioKeys = {
  sbp: "checkout_payment_reached",
  card: "checkout_payment_reached_card",
} as const;

function scenarioBase(config: AppConfig, method: ScenarioMethod): string {
  return (
    integrationSettings(config).adminOrigin +
    "/admin/integration/scenarios/" +
    scenarioKeys[method].replaceAll("_", "-")
  );
}

function configuredMethods(config: AppConfig): ScenarioMethod[] {
  const settings = integrationSettings(config);
  if (
    !integrationSecret(settings) ||
    config.arcoPay.providerMode !== "real" ||
    !commerceCapabilities(config).walletTopUpEnabled ||
    config.arcoPay.publicOrigin !== settings.publicOrigin ||
    !["https://payment.clickit.team", "https://payment.paidlayer.com"].includes(
      config.arcoPay.paymentOrigin,
    )
  )
    return [];
  return config.arcoPay.paymentMethods ?? ["sbp"];
}

export function scenarioDescriptors(config: AppConfig) {
  return configuredMethods(config).map((method) => ({
    key: scenarioKeys[method],
    label:
      method === "sbp"
        ? "Пополнение Chips · СБП QR"
        : "Пополнение Chips · карточная форма",
    execution: "worker",
    kind: "synthetic_transaction",
    effect: "creates_synthetic_entities",
    productionSafe: true,
    requiresCleanup: true,
    intervalSeconds: 21600,
    timeoutMs: 60000,
    run: { method: "POST", url: scenarioBase(config, method) + "/run" },
  }));
}

function down(error: string, summary: string, topUpId?: string) {
  return {
    status: "down",
    error,
    summary,
    payment: { reached: false },
    steps: [],
    artifacts: [],
    syntheticEntities: topUpId
      ? [{ type: "top_up", externalId: topUpId, cleanupStatus: "retained" }]
      : [],
    metadata: topUpId ? { merchantOrderId: topUpId } : null,
  };
}

@Injectable()
export class MonitoringScenariosService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  async run(method: ScenarioMethod, runId: string) {
    if (!configuredMethods(this.config).includes(method))
      return down("SCENARIO_DISABLED", "Проверка оплаты недоступна");
    try {
      // The first storefront preset is 500 Chips. PaymentsService calculates its normal RUB price.
      const payment = await this.payments.createTopUpSession({
        userId: scenarioOwners[method],
        idempotencyKey: runId,
        coinAmountMinor: 50000,
      });
      if (payment.status !== "checkout_pending" || !payment.checkoutUrl) {
        return down(
          "SCENARIO_PAYMENT_NOT_PENDING",
          "Тестовый счёт не готов к открытию",
          payment.id,
        );
      }
      const action = URL.canParse(payment.checkoutUrl)
        ? new URL(payment.checkoutUrl)
        : null;
      if (
        !action ||
        action.origin !== this.config.arcoPay.paymentOrigin ||
        action.username ||
        action.password ||
        action.search ||
        action.hash ||
        !/^\/[A-Za-z0-9_-]{1,128}$/.test(action.pathname)
      ) {
        return down(
          "SCENARIO_INVALID_PAYMENT_URL",
          "Некорректная ссылка на платёжную форму",
          payment.id,
        );
      }
      const { successUrl, failUrl } = topUpReturnUrls(
        integrationSettings(this.config).publicOrigin,
        payment.id,
      );
      return {
        ...down(
          "BROWSER_PAYMENT_REQUIRED",
          "Ожидается проверка платёжной формы",
          payment.id,
        ),
        browserPayment: {
          method: "POST",
          paymentMethod: method,
          topUpId: payment.id,
          action: action.href,
          successUrl,
          failUrl,
        },
        cleanup: {
          method: "POST",
          url: scenarioBase(this.config, method) + "/cleanup",
          topUpId: payment.id,
        },
      };
    } catch (error) {
      if (error instanceof MonitoringAttemptNeedsReview) {
        return down(
          "SCENARIO_PREVIOUS_ATTEMPT_UNRESOLVED",
          "Предыдущий тестовый счёт требует сверки",
          error.topUpId,
        );
      }
      const retained = await this.database
        .query<{ id: string }>(
          `
        SELECT id FROM top_up_payments WHERE user_id=$1 AND idempotency_key=$2 AND metadata->>'vvAdminRunId'=$2`,
          [scenarioOwners[method], runId],
        )
        .catch(() => undefined);
      return down(
        "SCENARIO_PAYMENT_PREPARATION_FAILED",
        "Не удалось подготовить тестовый счёт",
        retained?.rows[0]?.id,
      );
    }
  }

  cleanup(method: ScenarioMethod, runId: string, topUpId: string) {
    return cleanupMonitoringAttempt(this.database, method, runId, topUpId);
  }
}
