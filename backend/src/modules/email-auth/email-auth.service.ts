import { createHmac, randomInt, randomUUID } from "node:crypto";

import { BadRequestException, Inject, Injectable, ForbiddenException, UnauthorizedException } from "@nestjs/common";

import { DatabaseService } from "../../common/database/database.service";
import { NotificationOutboxService } from "../notifications/notification-outbox.service";
import { digestToken } from "../sessions/session-cookies";
import { SessionsService } from "../sessions/sessions.service";
import { UsersService } from "../users/users.service";

const OTP_TTL_MILLISECONDS = 10 * 60 * 1_000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RETRY_COOLDOWN_MILLISECONDS = 60 * 1_000;

export type EmailAuthRuntime = {
  createCode: () => string;
  now: () => Date;
};

export type EmailVerificationChallenge = {
  id: string;
  resendAvailableAt: string;
};

export type VerifiedEmailAuth = {
  email: string;
  sessionMaximumAgeSeconds: number;
  sessionToken: string;
  userId: string;
};

type TransactionClient = Pick<DatabaseService, "query">;

type StoredChallenge = {
  id: string;
  email: string;
  codeDigest: string;
  resendAvailableAt: Date;
  expiresAt: Date;
  targetUserId: string;
  targetSessionDigest: string;
  attemptCount: number;
  consumedAt: Date | null;
  cancelledAt: Date | null;
};

function normalizeEmail(value: string): string {
  const email = value.trim().toLocaleLowerCase("ru-RU");
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException("Email is invalid");
  return email;
}

function otpSecret(): string {
  return process.env.EMAIL_OTP_PEPPER ?? process.env.COOKIE_HMAC_SECRET ?? "chips-development-email-otp-secret";
}

function digestOtp(challengeId: string, code: string): string {
  return createHmac("sha256", otpSecret()).update(`${challengeId}:${code}`, "utf8").digest("hex");
}

@Injectable()
export class EmailAuthRuntimeProvider implements EmailAuthRuntime {
  createCode(): string {
    return String(randomInt(100_000, 1_000_000));
  }

  now(): Date {
    return new Date();
  }
}

@Injectable()
export class EmailAuthService {
  private readonly challenges = new Map<string, StoredChallenge>();
  private memoryQueue: Promise<void> = Promise.resolve();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(EmailAuthRuntimeProvider) private readonly runtime: EmailAuthRuntime,
    @Inject(NotificationOutboxService) private readonly notifications: NotificationOutboxService,
  ) {}

  private async withSteamSession<T>(
    token: string | null,
    work: (userId: string, sessionDigest: string, client?: TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!token) throw new UnauthorizedException("Session is required for linking email");
    const digest = digestToken(token);
    if (this.database.isConfigured()) {
      return this.database.transaction(async client => {
        // A stable lock exists even for the first challenge. Resends, verification
        // and session revocation all contend on the same presented session row.
        const result = await client.query<{ user_id: string; steam_id64: string | null }>(`
          SELECT s.user_id, u.steam_id64
          FROM user_sessions s JOIN users u ON u.id = s.user_id
          WHERE s.token_digest = $1 AND s.revoked_at IS NULL AND NOT u.disabled
            AND s.idle_expires_at > clock_timestamp() AND s.absolute_expires_at > clock_timestamp()
          FOR UPDATE OF s
        `, [digest]);
        const session = result.rows[0];
        if (!session) throw new UnauthorizedException("Session is required for linking email");
        if (!session.steam_id64) throw new ForbiddenException("Steam identity required");
        return work(session.user_id, digest, client);
      });
    }

    const pending = this.memoryQueue.then(async () => {
      const session = await this.sessions.authenticate(token);
      if (!session) throw new UnauthorizedException("Session is required for linking email");
      const user = await this.users.requireUser(session.userId);
      if (!user.steam.connected) throw new ForbiddenException("Steam identity required");
      return work(user.id, digest);
    });
    this.memoryQueue = pending.then(() => {}, () => {});
    return pending;
  }

  async requestChallenge(
    emailInput: string,
    options?: { purpose: "link_email" | "sign_in"; presentedSessionToken: string | null },
  ): Promise<EmailVerificationChallenge> {
    if (options?.purpose !== "link_email") throw new BadRequestException("Email is only supported for linking");
    const email = normalizeEmail(emailInput);
    return this.withSteamSession(options.presentedSessionToken, async (userId, digest, client) => {
      const now = this.runtime.now();
      const active = client ? (await client.query<{ id: string; resendAvailableAt: Date; queued: boolean }>(`
        SELECT c.id, c.resend_available_at AS "resendAvailableAt",
               EXISTS (SELECT 1 FROM notification_outbox n
                       WHERE n.channel = 'email' AND n.idempotency_key = 'email-verification/' || c.id) AS queued
        FROM email_verification_challenges c
        WHERE c.email = $1 AND c.purpose = 'link_email' AND c.target_session_digest = $2 AND c.target_user_id = $3
          AND c.consumed_at IS NULL AND c.cancelled_at IS NULL AND c.expires_at > $4
        ORDER BY c.created_at DESC, c.id DESC
      `, [email, digest, userId, now])).rows : [...this.challenges.values()].filter(c =>
        c.email === email && c.targetSessionDigest === digest && !c.consumedAt && !c.cancelledAt && c.expiresAt > now,
      ).map(c => ({ ...c, queued: true }));

      // Older deployments could leave multiple active codes or a code without a delivery.
      const latest = active[0];
      const reusable = latest?.queued && latest.resendAvailableAt > now ? latest : undefined;
      const superseded = active.filter(row => row.id !== reusable?.id).map(row => row.id);
      if (client && superseded.length) {
        await client.query("UPDATE email_verification_challenges SET cancelled_at=$2 WHERE id=ANY($1::uuid[])", [superseded, now]);
      }
      if (reusable) return { id: reusable.id, resendAvailableAt: reusable.resendAvailableAt.toISOString() };

      const id = randomUUID();
      const code = this.runtime.createCode();
      if (!/^\d{6}$/.test(code)) throw new Error("EMAIL_OTP_GENERATOR_INVALID");
      const codeDigest = digestOtp(id, code);
      const expiresAt = new Date(now.getTime() + OTP_TTL_MILLISECONDS);
      const resendAvailableAt = new Date(now.getTime() + OTP_RETRY_COOLDOWN_MILLISECONDS);
      if (client) {
        await client.query(`
          INSERT INTO email_verification_challenges
            (id, email, purpose, code_digest, expires_at, resend_available_at, target_user_id, target_session_digest)
          VALUES ($1, $2, 'link_email', $3, $4, $5, $6, $7)
        `, [id, email, codeDigest, expiresAt, resendAvailableAt, userId, digest]);
      }
      await this.notifications.enqueue({
        channel: "email", eventType: "email.verification", entityId: id, idempotencyKey: `email-verification/${id}`,
        payload: { challengeId: id, email, expireMinutes: OTP_TTL_MILLISECONDS / 60_000, otp: code },
      }, client);
      if (!client) {
        for (const previous of superseded) this.requireMemoryChallenge(previous).cancelledAt = now;
        this.challenges.set(id, {
          id, email, codeDigest, expiresAt, resendAvailableAt, targetUserId: userId, targetSessionDigest: digest,
          attemptCount: 0, consumedAt: null, cancelledAt: null,
        });
      }
      return { id, resendAvailableAt: resendAvailableAt.toISOString() };
    });
  }

  async verifyChallenge(command: {
    challengeId: string;
    code: string;
    presentedSessionToken: string | null;
  }): Promise<VerifiedEmailAuth> {
    const result = await this.withSteamSession(command.presentedSessionToken, async (userId, digest, client) => {
      const id = command.challengeId.toLowerCase();
      if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return null;
      const now = this.runtime.now();
      const active = client ? (await client.query<{ email: string; codeDigest: string }>(`
        SELECT email, code_digest AS "codeDigest" FROM email_verification_challenges
        WHERE id = $1 AND purpose = 'link_email' AND target_user_id = $2 AND target_session_digest = $3
          AND consumed_at IS NULL AND cancelled_at IS NULL AND expires_at > $4 AND attempt_count < $5
        FOR UPDATE
      `, [id, userId, digest, now, OTP_MAX_ATTEMPTS])).rows[0] : this.activeMemoryChallenge(id, userId, digest, now);
      if (!active) return null;
      if (!/^\d{6}$/.test(command.code) || digestOtp(id, command.code) !== active.codeDigest) {
        if (client) {
          await client.query(`
            UPDATE email_verification_challenges SET attempt_count = attempt_count + 1,
              cancelled_at = CASE WHEN attempt_count + 1 >= $2 THEN $3::timestamptz ELSE NULL END
            WHERE id = $1
          `, [id, OTP_MAX_ATTEMPTS, now]);
        } else {
          const challenge = this.requireMemoryChallenge(id);
          if (++challenge.attemptCount >= OTP_MAX_ATTEMPTS) challenge.cancelledAt = now;
        }
        // Commit the failed attempt before returning an authentication error.
        return null;
      }
      await this.users.upsertEmailUser(active.email, userId, client);
      const session = await this.sessions.createSession(userId, command.presentedSessionToken, client);
      if (client) {
        await client.query("UPDATE email_verification_challenges SET consumed_at=$2 WHERE id=$1", [id, now]);
      } else {
        this.requireMemoryChallenge(id).consumedAt = now;
      }
      return { email: active.email, userId, sessionMaximumAgeSeconds: session.maximumAgeSeconds, sessionToken: session.token };
    });
    if (!result) throw new UnauthorizedException("Email verification code is invalid or expired");
    return result;
  }

  private requireMemoryChallenge(id: string): StoredChallenge {
    const challenge = this.challenges.get(id);
    if (!challenge) throw new Error("EMAIL_CHALLENGE_NOT_FOUND");
    return challenge;
  }

  private activeMemoryChallenge(id: string, userId: string, digest: string, now: Date): StoredChallenge | undefined {
    const c = this.challenges.get(id);
    if (c && c.targetUserId === userId && c.targetSessionDigest === digest && !c.consumedAt && !c.cancelledAt &&
        c.expiresAt > now && c.attemptCount < OTP_MAX_ATTEMPTS) return c;
    return undefined;
  }
}
