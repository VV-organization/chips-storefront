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
      [command.externalId.replace(/^vv-probe-/, "")],
    );
    expect(rows[0]?.state).toBe("provider_creation_pending");
    expect(rows[0]?.owner).toMatch(/^synthetic:vv-admin:/);
    expect(rows[0]?.run).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(command.idempotencyKey).toBe(
      command.externalId.replace(/^vv-probe-/, ""),
    );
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
      expect(create.mock.calls.length - before).toBe(1);
      expect(create.mock.calls.at(-1)?.[0]).toMatchObject({
        amountMinor: 29412,
        externalId: `vv-probe-${topUpId}`,
      });
      expect(create.mock.calls.at(-1)?.[0]?.buyerEmail).toBeUndefined();
      await call(method, "cleanup", randomUUID(), topUpId).expect(409);
      const acknowledgements = await Promise.all([
        call(method, "cleanup", runId, topUpId).expect(200),
        call(method, "cleanup", runId, topUpId).expect(200),
      ]);
      for (const ack of acknowledgements)
        expect(ack.body).toEqual({ topUpId, localCleanupStatus: "cancelled" });

      const previous = await pool.query<{
        provider_session_id: string;
        provider_checkout_url: string | null;
      }>(
        "UPDATE top_up_payments SET expires_at=now()-interval '1 hour' WHERE id=$1 RETURNING provider_session_id,provider_checkout_url",
        [topUpId],
      );
      expect(previous.rows[0]?.provider_checkout_url).toBeNull();
      expect(
        await app
          .get(PaymentsService)
          .reconcilePendingTopUps({ paymentId: topUpId }),
      ).toMatchObject({ checked: 0, manualReview: 0 });
      expect(
        (
          await pool.query("SELECT status FROM top_up_payments WHERE id=$1", [
            topUpId,
          ])
        ).rows[0],
      ).toEqual({ status: "checkout_pending" });

      const next = responseBody<Handoff>(
        await call(method, "run", randomUUID()).expect(200),
      );
      expect(next.error).toBe("BROWSER_PAYMENT_REQUIRED");
      expect(next.browserPayment.topUpId).not.toBe(topUpId);
      await call(method, "cleanup", runId, topUpId).expect(200);
      const priorPayment = previous.rows[0];
      if (!priorPayment) throw new Error("Missing test provider session");
      const callback = JSON.stringify({
        Response: { Success: true },
        Order: {
          OrderId: priorPayment.provider_session_id,
          MerchantOrderId: `vv-probe-${topUpId}`,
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
        .set("Payment-Sign", "invalid")
        .send(callback)
        .expect(401);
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
      for (const table of [
        "payment_webhook_events",
        "wallet_transactions",
        "notification_outbox",
      ]) {
        expect(
          (
            await pool.query<{ n: number }>(
              `SELECT count(*)::int AS n FROM ${table}`,
            )
          ).rows[0]?.n,
        ).toBe(0);
      }
      expect((await pool.query("SELECT id FROM top_up_payments")).rows).toEqual(
        [{ id: next.browserPayment.topUpId }],
      );
      expect(
        (
          await pool.query(
            "SELECT top_up_payment_id FROM payment_provider_attempts",
          )
        ).rows,
      ).toEqual([{ top_up_payment_id: next.browserPayment.topUpId }]);
      expect(getPayment).not.toHaveBeenCalled();
    },
  );

  it("removes all previous technical payments, attempts and events across methods, preserving customer data", async () => {
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    for (const [i, owner] of [
      "synthetic:vv-admin:card",
      "synthetic:vv-admin:sbp",
      "customer",
    ].entries()) {
      await pool.query(
        `INSERT INTO top_up_payments (id,user_id,idempotency_key,request_hash,provider,status,coin_amount_minor,fiat_amount_minor,fiat_currency,rate_fiat_minor,rate_coin_minor,metadata)
        VALUES ($1,$2,'prior','hash','arco_pay','manual_review',50000,29412,'RUB',100,170,'{"vvAdminRunId":"prior"}')`,
        [ids[i], owner],
      );
      await pool.query(
        `INSERT INTO payment_provider_attempts(top_up_payment_id,provider,idempotency_key,status,request_hash)
        VALUES($1,'arco_pay',$2,'failed','hash'),($1,'arco_pay',$3,'failed','hash')`,
        [ids[i], `create:${i}`, `reconcile:${i}`],
      );
      await pool.query(
        `INSERT INTO payment_webhook_events(provider,provider_event_id,status,signature_status,payload_snapshot)
        VALUES('arco_pay',$1,'processed','verified',jsonb_build_object('merchantOrderId',$2::text))`,
        [`event-${i}`, ids[i]],
      );
    }
    const next = responseBody<Handoff>(
      await call("card", "run", randomUUID()).expect(200),
    );
    expect(next.error).toBe("BROWSER_PAYMENT_REQUIRED");
    expect(
      (
        await pool.query(
          "SELECT id FROM top_up_payments WHERE id=ANY($1::uuid[])",
          [ids],
        )
      ).rows,
    ).toEqual([{ id: ids[2] }]);
    expect(
      (
        await pool.query(
          "SELECT top_up_payment_id FROM payment_provider_attempts WHERE top_up_payment_id=ANY($1::uuid[])",
          [ids],
        )
      ).rows,
    ).toEqual([{ top_up_payment_id: ids[2] }, { top_up_payment_id: ids[2] }]);
    expect(
      (await pool.query("SELECT provider_event_id FROM payment_webhook_events"))
        .rows,
    ).toEqual([{ provider_event_id: "event-2" }]);
  });

  it("starts a fresh run after an ambiguous provider response", async () => {
    create.mockRejectedValueOnce(new Error("Uncertain provider response"));
    expect(
      responseBody<Handoff>(await call("card", "run", randomUUID()).expect(200))
        .error,
    ).toBe("SCENARIO_PAYMENT_PREPARATION_FAILED");
    expect(
      (await pool.query("SELECT status FROM top_up_payments")).rows,
    ).toEqual([{ status: "failed" }]);
    expect(
      responseBody<Handoff>(await call("sbp", "run", randomUUID()).expect(200))
        .error,
    ).toBe("BROWSER_PAYMENT_REQUIRED");
    expect(
      (await pool.query("SELECT user_id FROM top_up_payments")).rows,
    ).toEqual([{ user_id: "synthetic:vv-admin:sbp" }]);
  });

  it("lets overlapping browsers finish while retaining only the latest local attempt", async () => {
    let dispatch!: () => void;
    let release!: () => void;
    const dispatched = new Promise<void>((resolve) => {
      dispatch = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    create.mockImplementationOnce(async () => {
      dispatch();
      await resume;
      const id = randomUUID();
      return {
        providerSessionId: id,
        checkoutUrl: `https://payment.clickit.team/${id}`,
      };
    });
    const firstId = randomUUID();
    const first = call("card", "run", firstId).then((result) =>
      responseBody<Handoff>(result),
    );
    await dispatched;
    let latest: Handoff;
    try {
      expect(
        responseBody<Partial<Handoff>>(await call("card", "run", firstId))
          .browserPayment,
      ).toBeUndefined();
      latest = responseBody<Handoff>(
        await call("sbp", "run", randomUUID()).expect(200),
      );
    } finally {
      release();
    }
    const old = await first;
    expect(old.error).toBe("BROWSER_PAYMENT_REQUIRED");
    expect(latest.error).toBe("BROWSER_PAYMENT_REQUIRED");
    await call("card", "cleanup", firstId, old.browserPayment.topUpId).expect(
      200,
    );
    expect((await pool.query("SELECT id FROM top_up_payments")).rows).toEqual([
      { id: latest.browserPayment.topUpId },
    ]);
  });
});
