import { describe, expect, it } from "vitest";

import { DatabaseService } from "../../common/database/database.service";
import { NotificationOutboxService } from "../notifications/notification-outbox.service";
import { SessionsService } from "../sessions/sessions.service";
import { UsersService } from "../users/users.service";
import { EmailAuthService } from "./email-auth.service";

async function fixture() {
  const database = new DatabaseService({ enabled: false, reason: "DATABASE_URL_MISSING" });
  const users = new UsersService(database);
  const sessions = new SessionsService(database);
  const notifications = new NotificationOutboxService(database);
  let now = new Date();
  const service = new EmailAuthService(database, users, sessions, { createCode: () => "123456", now: () => now }, notifications);
  const steam = await users.upsertSteamUser({
    steamId64: "76561198000000001", claimedIdentifier: "https://steamcommunity.com/openid/id/76561198000000001",
    providerEndpoint: "https://steamcommunity.com/openid/login", responseNonce: "fixture",
  });
  const session = await sessions.createSession(steam.id, null);
  const request = (email = " Buyer@Example.com ") => service.requestChallenge(email, { purpose: "link_email", presentedSessionToken: session.token });
  const verify = (id: string, token = session.token, code = "123456") => service.verifyChallenge({ challengeId: id, code, presentedSessionToken: token });
  return { users, sessions, service, steam, session, request, verify, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

describe("EmailAuthService", () => {
  it("requires a Steam session to request email verification", async () => {
    const { service, sessions, users } = await fixture();
    await expect(service.requestChallenge("guest@example.test")).rejects.toMatchObject({ status: 400 });
    await expect(service.requestChallenge("guest@example.test", { purpose: "link_email", presentedSessionToken: null })).rejects.toMatchObject({ status: 401 });
    const guest = await users.upsertEmailUser("guest@example.test");
    const guestSession = await sessions.createSession(guest.id, null);
    await expect(service.requestChallenge("guest@example.test", { purpose: "link_email", presentedSessionToken: guestSession.token })).rejects.toMatchObject({ status: 403 });
  });

  it("links a normalized email once and rotates the bound Steam session", async () => {
    const { request, verify, sessions, steam, session, users } = await fixture();
    const [first, second] = await Promise.all([request(), request()]);
    expect(first).toEqual(second);
    const results = await Promise.allSettled([verify(first.id), verify(first.id)]);
    expect(results.filter(row => row.status === "fulfilled")).toHaveLength(1);
    await expect(sessions.authenticate(session.token)).resolves.toBeNull();
    await expect(users.requireUser(steam.id)).resolves.toMatchObject({
      email: { address: "buyer@example.com", verified: true }, steam: { connected: true },
    });
  });

  it("rejects an expired OTP", async () => {
    const { advance, request, verify } = await fixture();
    const challenge = await request();
    advance(10 * 60 * 1000);
    await expect(verify(challenge.id)).rejects.toMatchObject({ status: 401 });
  });

  it("rejects a correct code after five failures", async () => {
    const { session, request, verify } = await fixture();
    const challenge = await request();
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(verify(challenge.id, session.token, "000000")).rejects.toMatchObject({ status: 401 });
    }
    await expect(verify(challenge.id)).rejects.toMatchObject({ status: 401 });
  });

  it("keeps existing owners and sessions intact on an email conflict", async () => {
    const { request, verify, users, sessions, steam, session } = await fixture();
    const owner = await users.upsertEmailUser("taken@example.com");
    const challenge = await request("taken@example.com");
    await expect(verify(challenge.id)).rejects.toMatchObject({ status: 409 });
    expect((await sessions.authenticate(session.token))?.userId).toBe(steam.id);
    expect((await users.requireUser(owner.id)).email?.address).toBe("taken@example.com");
  });

  it("rejects both the old and replacement token after session rotation", async () => {
    const { request, verify, sessions, steam, session } = await fixture();
    const challenge = await request();
    const replacement = await sessions.createSession(steam.id, session.token);
    await expect(verify(challenge.id)).rejects.toMatchObject({ status: 401 });
    await expect(verify(challenge.id, replacement.token)).rejects.toMatchObject({ status: 401 });
  });
});
