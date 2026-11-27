import { afterAll, describe, expect, it } from "vitest";
import { requireSafeTestDatabase } from "../../common/database/test-database";
import { DatabaseService } from "../../common/database/database.service";
import { NotificationOutboxService } from "../notifications/notification-outbox.service";
import { SessionsService } from "../sessions/sessions.service";
import { UsersService } from "../users/users.service";
import { EmailAuthService } from "./email-auth.service";

const url = process.env.CHIPS_TEST_DATABASE_URL;
describe.skipIf(!url)("transactional Steam email challenges", () => {
  const database = new DatabaseService(url ? { enabled: true, databaseUrl: requireSafeTestDatabase(url) } : { enabled: false, reason: "DATABASE_URL_MISSING" });
  const users = new UsersService(database);
  const sessions = new SessionsService(database);
  const notifications = new NotificationOutboxService(database);
  let now = new Date();
  let nextCode = 120000;
  const service = new EmailAuthService(database, users, sessions, {
    now: () => now,
    createCode: () => String(++nextCode),
  }, notifications);

  afterAll(() => database.onModuleDestroy());

  async function fixture(steamId64: string, email: string) {
    const user = await users.upsertSteamUser({
      steamId64, claimedIdentifier: `https://steamcommunity.com/openid/id/${steamId64}`,
      providerEndpoint: "https://steamcommunity.com/openid/login", responseNonce: "fixture",
    });
    const session = await sessions.createSession(user.id, null);
    const request = () => service.requestChallenge(email, { purpose: "link_email", presentedSessionToken: session.token });
    const verify = (challengeId: string, code: string, token = session.token) =>
      service.verifyChallenge({ challengeId, code, presentedSessionToken: token });
    return { user, session, request, verify };
  }

  async function queuedCode(id: string) {
    const result = await database.query<{ otp: string }>(
      "SELECT payload->>'otp' AS otp FROM notification_outbox WHERE event_type='email.verification' AND entity_id=$1", [id],
    );
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    if (!row) throw new Error("Missing queued message");
    return row.otp;
  }

  it("scrubs the accepted OTP while retaining the cooldown and usable code", async () => {
    const { request, verify } = await fixture("76561198000000300", "delivered@example.test");
    const first = await request();
    const code = await queuedCode(first.id);
    const claimed = await notifications.claimNext();
    if (!claimed) throw new Error("Expected a queued notification");
    expect(claimed.entityId).toBe(first.id);
    await notifications.markAccepted(claimed.id, "fixture", claimed.attemptCount);
    const accepted = await database.query<{ status: string; has_otp: boolean }>(
      "SELECT status, payload ? 'otp' AS has_otp FROM notification_outbox WHERE id=$1", [claimed.id],
    );
    expect(accepted.rows).toEqual([{ status: "accepted", has_otp: false }]);
    expect(await request()).toEqual(first);
    await expect(verify(first.id, code)).resolves.toMatchObject({ email: "delivered@example.test" });
  });

  it("rejects sign-in requests and outstanding sign-in challenges from older versions", async () => {
    const { session, request, verify } = await fixture("76561198000000306", "legacy@example.test");
    await expect(service.requestChallenge("legacy@example.test", { purpose: "sign_in", presentedSessionToken: null })).rejects.toMatchObject({ status: 400 });
    const { id } = await request();
    const code = await queuedCode(id);
    await database.query("UPDATE email_verification_challenges SET purpose='sign_in', target_user_id=NULL, target_session_digest=NULL WHERE id=$1", [id]);
    await expect(verify(id, code)).rejects.toMatchObject({ status: 401 });
    await expect(service.verifyChallenge({ challengeId: id, code, presentedSessionToken: null })).rejects.toMatchObject({ status: 401 });
    await expect(sessions.authenticate(session.token)).resolves.toBeTruthy();
  });

  it("replaces a legacy challenge missing its delivery even inside the cooldown", async () => {
    const { request, verify } = await fixture("76561198000000307", "orphan@example.test");
    const first = await request();
    const code = await queuedCode(first.id);
    await database.query("DELETE FROM notification_outbox WHERE entity_id=$1", [first.id]);
    const replacement = await request();
    expect(replacement.id).not.toBe(first.id);
    await expect(verify(first.id, code)).rejects.toMatchObject({ status: 401 });
    await expect(verify(replacement.id, await queuedCode(replacement.id))).resolves.toMatchObject({ email: "orphan@example.test" });
  });

  it("coalesces simultaneous first requests and resends, invalidating every superseded code", async () => {
    const { request, verify } = await fixture("76561198000000301", "resend@example.test");
    async function burst() {
      const results = await Promise.all(Array.from({ length: 12 }, request));
      expect(new Set(results.map(row => row.id)).size).toBe(1);
      const first = results[0];
      if (!first) throw new Error("Missing challenge");
      return first.id;
    }
    const first = await burst();
    now = new Date(now.getTime() + 60_000);
    const second = await burst();
    expect(second).not.toBe(first);
    const rows = await database.query<{ id: string; cancelled_at: Date | null }>("SELECT id, cancelled_at FROM email_verification_challenges WHERE email=$1", ["resend@example.test"]);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.filter(row => row.cancelled_at === null).map(row => row.id)).toEqual([second]);
    await expect(verify(first, await queuedCode(first))).rejects.toMatchObject({ status: 401 });
    await expect(verify(second, await queuedCode(second))).resolves.toMatchObject({ email: "resend@example.test" });
  });

  it("keeps the previous code usable if the replacement outbox insert fails", async () => {
    const { request, verify } = await fixture("76561198000000302", "rollback@example.test");
    const first = await request();
    now = new Date(now.getTime() + 60_000);
    await database.query("ALTER TABLE notification_outbox ADD CONSTRAINT reject_fixture_mail CHECK ((payload->>'email') <> 'rollback@example.test') NOT VALID");
    try {
      await expect(request()).rejects.toMatchObject({ code: "23514" });
    } finally {
      await database.query("ALTER TABLE notification_outbox DROP CONSTRAINT reject_fixture_mail");
    }
    const rows = await database.query<{ id: string; cancelled_at: Date | null }>("SELECT id, cancelled_at FROM email_verification_challenges WHERE email=$1", ["rollback@example.test"]);
    expect(rows.rows).toEqual([{ id: first.id, cancelled_at: null }]);
    await expect(verify(first.id, await queuedCode(first.id))).resolves.toMatchObject({ email: "rollback@example.test" });
  });

  it("charges only the bound session and caps concurrent failed attempts at five", async () => {
    const { user, request, verify } = await fixture("76561198000000303", "attempts@example.test");
    const otherSession = await sessions.createSession(user.id, null);
    const { id } = await request();
    const code = await queuedCode(id);
    for (const value of ["000000", code]) {
      await expect(verify(id, value, otherSession.token)).rejects.toMatchObject({ status: 401 });
    }
    const attempts = () => database.query<{ attempt_count: number; cancelled_at: Date | null }>("SELECT attempt_count, cancelled_at FROM email_verification_challenges WHERE id=$1", [id]);
    expect((await attempts()).rows).toEqual([{ attempt_count: 0, cancelled_at: null }]);
    await Promise.all(Array.from({ length: 8 }, () => expect(verify(id, "000000")).rejects.toMatchObject({ status: 401 })));
    const locked = (await attempts()).rows[0];
    expect(locked?.attempt_count).toBe(5);
    expect(locked?.cancelled_at).toBeInstanceOf(Date);
    await expect(verify(id, code)).rejects.toMatchObject({ status: 401 });
  });

  it("consumes once and creates exactly one replacement session under parallel verification", async () => {
    const { user, session, request, verify } = await fixture("76561198000000304", "once@example.test");
    const { id } = await request();
    const code = await queuedCode(id);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => verify(id, code)));
    const completed = results.filter(row => row.status === "fulfilled");
    expect(completed).toHaveLength(1);
    const rejected = results.filter(row => row.status === "rejected");
    for (const row of rejected) expect(row.reason).toMatchObject({ status: 401 });
    await expect(sessions.authenticate(session.token)).resolves.toBeNull();
    const winner = completed[0];
    if (!winner) throw new Error("Missing successful verification");
    await expect(sessions.authenticate(winner.value.sessionToken)).resolves.toMatchObject({ userId: user.id });
    const counts = await database.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE revoked_at IS NULL)::int AS active FROM user_sessions WHERE user_id=$1", [user.id]);
    expect(counts.rows).toEqual([{ total: 2, active: 1 }]);
  });

  it("rolls back consumption, identity binding and revocation if session creation fails", async () => {
    const { user, session, request, verify } = await fixture("76561198000000305", "rotation@example.test");
    const { id } = await request();
    const code = await queuedCode(id);
    const original = await sessions.authenticate(session.token);
    await database.query("CREATE UNIQUE INDEX reject_fixture_session ON user_sessions (user_id) WHERE user_id='user_76561198000000305'");
    try {
      await expect(verify(id, code)).rejects.toMatchObject({ code: "23505" });
    } finally {
      await database.query("DROP INDEX reject_fixture_session");
    }
    expect((await users.requireUser(user.id)).email).toBeUndefined();
    await expect(sessions.authenticate(session.token)).resolves.toEqual(original);
    await expect(verify(id, code)).resolves.toMatchObject({ userId: user.id });
  });
});
