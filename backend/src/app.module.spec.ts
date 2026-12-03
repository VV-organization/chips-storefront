import { loadAppConfig } from "./config/app-config";
import { APP_CONFIG } from "./config/app-config.module";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, it } from "vitest";

import { AppModule } from "./app.module";

describe("AppModule", () => {
  let app: INestApplication;
  let httpServer: Parameters<typeof request>[0];

  beforeAll(async () => {
    const config = loadAppConfig({ NODE_ENV: "test", CATALOG_PUBLIC_GAMES: "cs2,rust,tf2" });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).overrideProvider(APP_CONFIG).useValue(config).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await app.close();
  });

  it("mounts the public health boundary", async () => {
    await request(httpServer)
      .get("/health/live")
      .set("x-request-id", "chips:test_request")
      .expect(200, {
        status: "ok",
        service: "chips-api",
      })
      .expect("x-request-id", "chips:test_request");
  });

  it("generates a request id when the caller does not provide one", async () => {
    await request(httpServer)
      .get("/health/live")
      .expect(200)
      .expect("x-request-id", /^[0-9a-f-]{36}$/);
  });

  it("does not mount excluded customer or admin APIs", async () => {
    for (const path of ["/digital-goods/me", "/admin/integration/health/apple-gift-cards"])
      await request(httpServer).get(path).expect(404);
    await request(httpServer).get("/admin/integration/catalog/products").expect(401);
    await request(httpServer).post("/admin/integration/catalog/products").send({}).expect(404);
    await request(httpServer).patch("/admin/integration/store-orders/orders/1/processing").send({isProcessed:true}).expect(404);
  });
});
