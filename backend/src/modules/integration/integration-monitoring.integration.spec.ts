import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PaymentsService } from "../payments/payments.service";
import { beforeEach } from "vitest";
import { responseBody } from "../../test-support/commerce-fixture";
import { requireSafeTestDatabase } from "../../common/database/test-database";
import { IntegrationController } from "./integration.controller";
import { DatabaseService } from "../../common/database/database.service";
import { configureSkinPricing } from "../catalog/pricing-policy";
import { AppModule } from "../../app.module";
import { loadAppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import {
  ArcoPayClient,
  type CreateHostedCheckoutCommand,
} from "../providers/arco-pay/arco-pay.client";

type Manifest = ReturnType<IntegrationController["manifest"]> & {
  commerceEvents?: unknown;
};
type Handoff = {
  error: string;
  payment: { reached: boolean };
  browserPayment: { topUpId: string; method: string; paymentMethod: string };
  cleanup: { url: string };
};

describe("VV Admin monitoring over the Chips HTTP API", () => {
  const pool = new Pool({
    connectionString: requireSafeTestDatabase(
      process.env.CHIPS_TEST_DATABASE_URL,
    ),
  });
  const secret = randomBytes(32).toString("hex");
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const create = vi.fn(async (command: CreateHostedCheckoutCommand) => {
    const { rows } = await pool.query<{
      owner: string;
      run: string;
      state: string;
    }>(
      "SELECT user_id AS owner, metadata->>'vvAdminRunId' AS run, status AS state FROM top_up_payments WHERE id=$1",
      [command.externalId],
    );
    expect(rows[0]?.state).toBe("provider_creation_pending");
    expect(rows[0]?.owner).toMatch(/^synthetic:vv-admin:/);
    expect(rows[0]?.run).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(command.idempotencyKey).toBe(command.externalId);
    const id = randomUUID();
    return {
      providerSessionId: id,
      checkoutUrl: `https://payment.clickit.team/${id}`,
    };
  });
  const getPayment = vi.fn();
  const base = "/admin/integration/scenarios/";
  let app: INestApplication;
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "chips-vv-monitor-"));
    await writeFile(join(directory, "secret"), secret, { mode: 0o600 });
    await writeFile(
      join(directory, "public-key"),
      keys.publicKey.export({ type: "spki", format: "pem" }),
    );
    const config = loadAppConfig({
      NODE_ENV: "test",
      DATABASE_URL: process.env.CHIPS_TEST_DATABASE_URL,
      VV_ADMIN_INTEGRATION_SECRET_FILE: join(directory, "secret"),
      REDIS_URL: "redis://127.0.0.1:1",
      CHIPS_CHECKOUT_ENABLED: "true",
      CHIPS_FULFILLMENT_ENABLED: "true",
      GUEST_STEAM_REFILL_ENABLED: "true",
      SIH_API_KEY_FILE: join(directory, "secret"),
      SIH_STEAM_REFILL_API_KEY_FILE: join(directory, "secret"),
      CHIPS_PAYMENTS_ENABLED: "true",
      ARCO_PAY_PROVIDER_MODE: "real",
      ARCO_PAY_API_KEY_FILE: join(directory, "secret"),
      ARCO_PAY_BEARER_TOKEN_FILE: join(directory, "secret"),
      ARCO_PAY_PUBLIC_KEY_FILE: join(directory, "public-key"),
      ARCO_PAY_SHOP_ID: "23",
      ARCO_PAY_PAYMENT_METHODS: "card,sbp",
      ARCO_PAY_PUBLIC_ORIGIN: "https://chipsloot.com",
      ARCO_PAY_CALLBACK_URL:
        "https://chipsloot.com/api/payments/webhooks/arco-pay",
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(ArcoPayClient)
      .useValue({ createHostedCheckout: create, getPayment })
      .compile();
    app = module.createNestApplication({ rawBody: true });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await pool.query(
      "DELETE FROM payment_provider_attempts; DELETE FROM top_up_payments; DELETE FROM payment_webhook_events",
    );
  });

  function http() {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }
  function call(
    method: "sbp" | "card",
    operation: "run" | "cleanup",
    runId: string,
    topUpId?: string,
    signaturePath?: string,
  ) {
    const key =
      method === "sbp"
        ? "checkout_payment_reached"
        : "checkout_payment_reached_card";
    const path = base + key.replaceAll("_", "-") + "/" + operation;
    const timestamp = new Date().toISOString();
    const body = JSON.stringify({
      siteId: "chips-fixture-id",
      scenarioKey: key,
      runId,
      requestedAt: timestamp,
      topUpId,
    });
    const digest = createHash("sha256").update(body).digest("hex");
    const signature = createHmac("sha256", secret)
      .update(
        ["POST", signaturePath ?? "/api" + path, timestamp, digest].join("\n"),
      )
      .digest("hex");
    return http()
      .post(path)
      .set({
        "content-type": "application/json",
        "x-vv-admin-signature": signature,
        "x-vv-admin-timestamp": timestamp,
      })
      .send(body);
  }

  it("advertises both configured worker probes and exposes genuine readiness", async () => {
    const body = responseBody<Manifest>(
      await http().get("/.well-known/vv-admin/manifest.json").expect(200),
    );
    expect(body.site).toMatchObject({
      key: "chips",
      publicOrigin: "https://chipsloot.com",
      adminOrigin: "https://chipsloot.com/api",
    });
    expect(
      body.syntheticScenarios
        .map((scenario: { key: string }) => scenario.key)
        .sort(),
    ).toEqual(["checkout_payment_reached", "checkout_payment_reached_card"]);
    expect(body.commerceEvents).toBeUndefined();
    await http().get("/admin/integration/health/postgres").expect(200);
    await http().get("/admin/integration/health/redis").expect(503);
    await http().get("/admin/integration/health/catalog/cs2").expect(503);
    await http().get("/admin/integration/health/pricing").expect(503);
    for (const name of [
      "checkout",
      "wallet-top-up",
      "skin-fulfillment",
      "steam-refill",
      "guest-steam-refill",
    ]) {
      await http()
        .get("/admin/integration/health/" + name)
        .expect(200, { status: "ok", enabled: true });
    }
  });

  it("observes published stock and confirmed Chips pricing in the active site database", async () => {
    await configureSkinPricing(app.get(DatabaseService), 8765, 1200);
    await http().get("/admin/integration/health/pricing").expect(200);
    await pool.query(`
      WITH run AS (INSERT INTO catalog_sync_runs(source,game,status,observed_at,finished_at) VALUES ('sih','cs2','promoted',now()-interval '1 hour',now()) RETURNING id)
      INSERT INTO supplier_listings(supplier,game,market_hash_name,available_quantity,price_microusd,last_sync_run_id) SELECT 'sih','cs2','test-item',1,100000,id FROM run;
      INSERT INTO catalog_products(id,slug,kind,category,game,product_type,title,description,price_coin_minor,availability,
        fulfillment_mode,popularity,meta,keywords,details,supplier_provider,supplier_item_id,category_id)
      VALUES ('test-item','test-item','skins','Skins','cs2','item','Fixture','',1700,'available','steam-trade',1,'{}','{}','{}','sih','test-item','test-category');
    `);
    const url = "/admin/integration/health/catalog/cs2";
    const catalogHealth = responseBody<{
      status: string;
      available: number;
      supplierObservedAt: string;
    }>(await http().get(url).expect(200));
    expect(catalogHealth).toMatchObject({ status: "ok", available: 1 });
    expect(Date.parse(catalogHealth.supplierObservedAt)).toBeLessThan(
      Date.now(),
    );
    await pool.query(
      "UPDATE supplier_listings SET active=false WHERE market_hash_name='test-item'",
    );
    await http().get(url).expect(503);
  });

  it.each(["sbp", "card"] as const)(
    "authenticates, isolates, replays and cleans up the %s run",
    async (method) => {
      const runId = randomUUID();
      await call(method, "run", runId, undefined, "/incorrect").expect(401);
      const before = create.mock.calls.length;
      const body = responseBody<Handoff>(
        await call(method, "run", runId).expect(200),
      );
      expect(body.payment).toEqual({ reached: false });
      expect(body.error).toBe("BROWSER_PAYMENT_REQUIRED");
      expect(body.browserPayment).toMatchObject({
        paymentMethod: method,
        method: "POST",
      });
      const topUpId = body.browserPayment.topUpId;
      expect(body.cleanup).toEqual({
        method: "POST",
        url: body.cleanup.url,
        topUpId,
      });
      expect(body.cleanup.url).toMatch(
        /^https:\/\/chipsloot\.com\/api\/admin\/integration\/scenarios\/.+\/cleanup$/,
      );
      expect(
        responseBody<Handoff>(await call(method, "run", runId)).browserPayment
          .topUpId,
      ).toBe(topUpId);
      expect(
        responseBody<Partial<Handoff>>(await call(method, "run", randomUUID()))
          .browserPayment,
      ).toBeUndefined();
      expect(create.mock.calls.length - before).toBe(1);
      expect(create.mock.calls.at(-1)?.[0]).toMatchObject({
        amountMinor: 29412,
        externalId: topUpId,
      });
      expect(create.mock.calls.at(-1)?.[0]?.buyerEmail).toBeUndefined();
      await call(method, "cleanup", randomUUID(), topUpId).expect(409);
      const acknowledgements = await Promise.all([
        call(method, "cleanup", runId, topUpId).expect(200),
        call(method, "cleanup", runId, topUpId).expect(200),
      ]);
      for (const ack of acknowledgements)
        expect(ack.body).toEqual({ topUpId, localCleanupStatus: "cancelled" });
      expect(
        (
          await pool.query<{
            status: string;
            provider_checkout_url: string | null;
          }>(
            "SELECT status,provider_checkout_url FROM top_up_payments WHERE id=$1",
            [topUpId],
          )
        ).rows[0],
      ).toEqual({ status: "checkout_pending", provider_checkout_url: null });
      expect(
        responseBody<Handoff>(await call(method, "run", randomUUID())).error,
      ).toBe("SCENARIO_PREVIOUS_ATTEMPT_UNRESOLVED");
      expect(
        responseBody<Partial<Handoff>>(await call(method, "run", runId))
          .browserPayment,
      ).toBeUndefined();
      const row = (
        await pool.query<{ provider_session_id: string }>(
          "SELECT provider_session_id FROM top_up_payments WHERE id=$1",
          [topUpId],
        )
      ).rows[0];
      if (!row) throw new Error("Missing synthetic top-up");
      getPayment.mockResolvedValueOnce({
        id: row.provider_session_id,
        externalId: topUpId,
        amount: 29412,
        currency: "RUB",
        shopId: "23",
        status: "captured",
        metadata: { providerPaymentMethod: "sbp" },
      });
      if (method === "card") {
        const result = await app
          .get(PaymentsService)
          .reconcilePendingTopUps({ paymentId: topUpId });
        expect(result).toMatchObject({
          checked: 1,
          credited: 0,
          manualReview: 1,
          errors: 0,
        });
      } else {
        const callback = JSON.stringify({
          Response: { Success: true },
          Order: {
            OrderId: row.provider_session_id,
            MerchantOrderId: topUpId,
            ShopId: 23,
            Amount: 29412,
            Currency: "RUB",
            Status: "IPS_ACCEPTED",
            PaymentType: "IPS",
          },
        });
        await http()
          .post("/payments/webhooks/arco-pay")
          .set("content-type", "application/json")
          .set(
            "Payment-Sign",
            sign("RSA-SHA1", Buffer.from(callback), keys.privateKey).toString(
              "base64",
            ),
          )
          .send(callback)
          .expect(200);
      }
      expect(
        (
          await pool.query<{ status: string }>(
            "SELECT status FROM top_up_payments WHERE id=$1",
            [topUpId],
          )
        ).rows[0]?.status,
      ).toBe("manual_review");
      expect(
        (
          await pool.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM wallet_transactions",
          )
        ).rows[0]?.n,
      ).toBe(0);
      expect(
        (
          await pool.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM notification_outbox",
          )
        ).rows[0]?.n,
      ).toBe(0);
      await call(method, "cleanup", runId, topUpId).expect(409);
    },
  );

  it("allows another check only after reconciliation confirms the prior provider invoice expired", async () => {
    const runId = randomUUID();
    const response = responseBody<Handoff>(
      await call("card", "run", runId).expect(200),
    );
    const { topUpId } = response.browserPayment;
    await call("card", "cleanup", runId, topUpId).expect(200);
    const previous = await pool.query<{ provider_session_id: string }>(
      "SELECT provider_session_id FROM top_up_payments WHERE id=$1",
      [topUpId],
    );
    const providerId = previous.rows[0]?.provider_session_id;
    expect(providerId).toBeTruthy();
    getPayment.mockResolvedValueOnce({
      id: providerId,
      externalId: topUpId,
      amount: 29412,
      currency: "RUB",
      shopId: "23",
      status: "expired",
      metadata: {},
    });
    expect(
      await app
        .get(PaymentsService)
        .reconcilePendingTopUps({ paymentId: topUpId }),
    ).toMatchObject({ checked: 1, failed: 1, credited: 0 });
    const next = responseBody<Handoff>(
      await call("card", "run", randomUUID()).expect(200),
    );
    expect(next.error).toBe("BROWSER_PAYMENT_REQUIRED");
    expect(next.browserPayment.topUpId).not.toBe(topUpId);
  });

  it("admits a single concurrent provider attempt and blocks an ambiguous result", async () => {
    let dispatch!: () => void;
    let release!: () => void;
    const dispatched = new Promise<void>((resolve) => {
      dispatch = resolve;
    });
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    create.mockImplementationOnce(async () => {
      dispatch();
      await response;
      throw new Error("Uncertain provider response");
    });
    const run = randomUUID();
    const first = call("card", "run", run).then((result) => result);
    await dispatched;
    try {
      expect(
        responseBody<Partial<Handoff>>(await call("card", "run", run))
          .browserPayment,
      ).toBeUndefined();
      expect(
        responseBody<Handoff>(await call("card", "run", randomUUID())).error,
      ).toBe("SCENARIO_PREVIOUS_ATTEMPT_UNRESOLVED");
    } finally {
      release();
    }
    expect(responseBody<Handoff>(await first).error).toBe(
      "SCENARIO_PAYMENT_PREPARATION_FAILED",
    );
    const saved = await pool.query<{ id: string; status: string }>(
      "SELECT id,status FROM top_up_payments WHERE metadata->>'vvAdminRunId'=$1",
      [run],
    );
    expect(saved.rows[0]?.status).toBe("manual_review");
    const retry = responseBody<Handoff>(
      await call("card", "run", randomUUID()).expect(200),
    );
    expect(retry).toMatchObject({
      error: "SCENARIO_PREVIOUS_ATTEMPT_UNRESOLVED",
      syntheticEntities: [{ externalId: saved.rows[0]?.id }],
    });
  });
});
