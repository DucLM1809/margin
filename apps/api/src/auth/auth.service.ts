import {
  SIGN_IN_LINK_LIFETIME,
  SIGN_IN_LINK_PATH,
  SIGN_IN_LINK_TOKEN,
  type DeviceDescription,
  DeviceId,
  EmailAddress,
  type SessionResponse,
} from "@margin/core/api";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { AccountId } from "../account-id";
import type { Clock } from "../clock";
import { Database } from "../database";
import type { Env } from "../env";
import type { Mailer } from "../mail";
import type { Prisma } from "../generated/prisma/client";
import { issueAccessToken, verifyAccessToken, type AccessClaims } from "./access-token";
import { refused } from "../http";
import { revokeDevice } from "../sync/change-log";
import { REFRESH_TOKEN_LIFETIME } from "./refresh-cookie";
import { hashOf, ipKeyOf, newSecret } from "./secrets";

const HOUR = 60 * 60 * 1000;

/**
 * How long a rotated refresh token is still taken back (ms): long enough for
 * a refresh whose answer the browser lost, too short to be worth stealing.
 */
const REUSE_GRACE = 60 * 1000;

/** A signed-in Device's session, with the refresh token its cookie carries. */
export type Session = SessionResponse & { refreshToken: string };

/** Whether a sign-in link was sent. */
export type LinkOutcome = { status: "sent" } | { status: "rate-limited" };

/** How completing sign-in with a link went. */
export type SignInOutcome =
  { status: "signed-in"; session: Session } | { status: "link-not-valid" };

/** How refreshing a session went. */
export type RefreshOutcome = { status: "refreshed"; session: Session } | { status: "signed-out" };

/** What sign-in needs besides the database. */
export interface AuthContext {
  env: Env;
  mailer: Mailer;
  clock: Clock;
}

/** Nest's injection token for the AuthContext. */
export const AUTH_CONTEXT = Symbol("AuthContext");

/** Sign-in by emailed link, and the sessions of signed-in Devices. */
@Injectable()
export class AuthService {
  private readonly env: Env;
  private readonly mailer: Mailer;
  private readonly clock: Clock;
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(AUTH_CONTEXT) { env, mailer, clock }: AuthContext,
  ) {
    this.env = env;
    this.mailer = mailer;
    this.clock = clock;
  }

  /**
   * Send `email` a single-use link that signs in within 15 minutes, whether
   * or not it has an Account yet (signing in makes one). Refused when the
   * address, or the IP address asking, has been sent too many in the last hour.
   */
  async sendLink({ email, ip }: { email: EmailAddress; ip: string }): Promise<LinkOutcome> {
    const now = this.clock.now();
    const since = new Date(now.getTime() - HOUR);
    const ipHash = ipKeyOf({ ip, secret: this.env.AUTH_SECRET });
    const token = newSecret();
    const allowed = await this.database.forSignIn().$transaction(async (db) => {
      // Requests for one address, or from one IP address, take turns, so
      // requests arriving together can't all pass the count. Always the
      // address first, then the IP address, so two never wait on each other.
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`address:${email}`}, 0))`;
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ip:${ipHash}`}, 0))`;
      const [toAddress, fromIp] = await Promise.all([
        db.magicLink.count({ where: { email, createdAt: { gt: since, lte: now } } }),
        db.magicLink.count({ where: { ipHash, createdAt: { gt: since, lte: now } } }),
      ]);
      if (toAddress >= this.env.MAGIC_LINKS_PER_ADDRESS || fromIp >= this.env.MAGIC_LINKS_PER_IP) {
        return false;
      }
      await db.magicLink.create({
        data: {
          email,
          tokenHash: hashOf(token),
          ipHash,
          createdAt: now,
          expiresAt: new Date(now.getTime() + SIGN_IN_LINK_LIFETIME),
        },
      });
      return true;
    });
    if (!allowed) return { status: "rate-limited" };
    const fragment = new URLSearchParams({ [SIGN_IN_LINK_TOKEN]: token });
    await this.mailer.sendSignInLink({
      to: email,
      link: `${this.env.APP_URL}${SIGN_IN_LINK_PATH}#${fragment.toString()}`,
    });
    return { status: "sent" };
  }

  /**
   * Use a link's token, once, before it expires: the Account is made on its
   * first sign-in, and the Device is registered. The address's other links
   * stop working. A browser already signed in (`replacing`, its refresh
   * token) has its earlier Device signed out, but only once the new sign-in
   * has worked, so a link that no longer works signs no one out.
   */
  async signIn({
    token,
    device,
    replacing,
  }: {
    token: string;
    device: DeviceDescription;
    replacing?: string;
  }): Promise<SignInOutcome> {
    const now = this.clock.now();
    const signedIn = await this.database.forSignIn().$transaction(async (db) => {
      const tokenHash = hashOf(token);
      const used = await db.magicLink.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (used.count === 0) return null;
      const { email } = await db.magicLink.findUniqueOrThrow({ where: { tokenHash } });
      await db.magicLink.updateMany({ where: { email, usedAt: null }, data: { usedAt: now } });
      const account = await db.account.upsert({
        where: { email },
        create: { email, createdAt: now },
        update: {},
      });
      const { id: deviceId } = await db.device.create({
        data: { accountId: account.id, ...device, createdAt: now, lastSeenAt: now },
      });
      const claims = { accountId: AccountId.parse(account.id), deviceId: DeviceId.parse(deviceId) };
      const refreshToken = await issueRefreshToken({ db, claims, now });
      return { claims, email, refreshToken };
    });
    if (!signedIn) return { status: "link-not-valid" };
    if (replacing !== undefined) await this.signOut(replacing);
    return { status: "signed-in", session: await this.session({ ...signedIn, now }) };
  }

  /**
   * Swap a refresh token for a new one and a new access token. A refresh
   * token is taken once: one that comes back more than a minute after it was
   * swapped has been copied, so the Device it belongs to is signed out for good
   * (ADR-0008).
   */
  async refresh(token: string): Promise<RefreshOutcome> {
    const now = this.clock.now();
    const refreshed = await this.database.forSignIn().$transaction(async (db) => {
      const stored = await db.refreshToken.findUnique({
        where: { tokenHash: hashOf(token) },
        include: { device: true, account: true },
      });
      if (!stored || stored.device.revokedAt !== null || stored.expiresAt <= now) return null;
      const rotated = await db.refreshToken.updateMany({
        where: { id: stored.id, rotatedAt: null },
        data: { rotatedAt: now },
      });
      if (rotated.count === 0) {
        const { rotatedAt } = await db.refreshToken.findUniqueOrThrow({ where: { id: stored.id } });
        if (rotatedAt === null || now.getTime() - rotatedAt.getTime() > REUSE_GRACE) {
          await revokeDevice({
            tx: db,
            accountId: stored.accountId,
            deviceId: stored.deviceId,
            now,
          });
          this.logger.warn({
            message: "a rotated refresh token came back; Device revoked",
            deviceId: stored.deviceId,
          });
          return null;
        }
        // The browser lost the answer (a reload mid-refresh) and kept the old
        // cookie: the tokens issued since stop working, and it gets a new one.
        await db.refreshToken.updateMany({
          where: { deviceId: stored.deviceId, rotatedAt: null },
          data: { rotatedAt: now },
        });
      }
      const claims = {
        accountId: AccountId.parse(stored.accountId),
        deviceId: DeviceId.parse(stored.deviceId),
      };
      const refreshToken = await issueRefreshToken({ db, claims, now });
      await db.device.update({ where: { id: stored.deviceId }, data: { lastSeenAt: now } });
      return { claims, email: stored.account.email, refreshToken };
    });
    if (!refreshed) return { status: "signed-out" };
    return {
      status: "refreshed",
      session: await this.session({ ...refreshed, now }),
    };
  }

  /** Sign out the Device a refresh token belongs to, if it belongs to one. */
  async signOut(token: string): Promise<void> {
    const now = this.clock.now();
    await this.database.forSignIn().$transaction(async (db) => {
      const stored = await db.refreshToken.findUnique({ where: { tokenHash: hashOf(token) } });
      if (!stored) return;
      await revokeDevice({ tx: db, accountId: stored.accountId, deviceId: stored.deviceId, now });
    });
  }

  /**
   * Erase an Account: every row it has in every table (they go with the
   * Account), and the sign-in links sent to its address. Its Devices go too,
   * so every one of their tokens is refused from now on. The address can sign
   * in again, to a new, empty Account.
   */
  async deleteAccount(accountId: AccountId): Promise<void> {
    await this.database.forSignIn().$transaction(async (db) => {
      const account = await db.account.findUnique({ where: { id: accountId } });
      if (!account) return;
      await db.account.delete({ where: { id: accountId } });
      await db.magicLink.deleteMany({ where: { email: account.email } });
    });
    this.logger.log({ message: "Account deleted", accountId });
  }

  /**
   * The Account and Device an `Authorization: Bearer` header's access token
   * speaks for, or null when there is none, it isn't valid (or has expired),
   * or its Device has been signed out.
   */
  async authorize(header: string | undefined): Promise<AccessClaims | null> {
    const token = /^Bearer ([\w.-]+)$/.exec(header ?? "")?.[1];
    if (token === undefined) return null;
    const claims = await verifyAccessToken({
      token,
      secret: this.env.AUTH_SECRET,
      now: this.clock.now(),
    });
    if (!claims) return null;
    const device = await this.database
      .forAccount({ accountId: claims.accountId, tombstones: "hidden" })
      .device.findFirst({ where: { id: claims.deviceId, revokedAt: null }, select: { id: true } });
    return device ? claims : null;
  }

  /**
   * Who a request's `Authorization` header speaks for (see `authorize`), or
   * a 401 that tells the Device to refresh, and sign in again if that fails.
   */
  async signedIn(header: string | undefined): Promise<AccessClaims> {
    const claims = await this.authorize(header);
    if (!claims) throw refused({ error: "unauthorized", status: HttpStatus.UNAUTHORIZED });
    return claims;
  }

  private async session({
    claims,
    email,
    refreshToken,
    now,
  }: {
    claims: AccessClaims;
    email: string;
    refreshToken: string;
    now: Date;
  }): Promise<Session> {
    const { accessToken, expiresAt } = await issueAccessToken({
      claims,
      secret: this.env.AUTH_SECRET,
      now,
    });
    // Stored as an EmailAddress, so it parses as one.
    const account = { email: EmailAddress.parse(email) };
    return { accessToken, expiresAt, account, deviceId: claims.deviceId, refreshToken };
  }
}

/** Issue a Device a new refresh token, valid for REFRESH_TOKEN_LIFETIME; only its hash is kept. */
async function issueRefreshToken({
  db,
  claims,
  now,
}: {
  db: Prisma.TransactionClient;
  claims: AccessClaims;
  now: Date;
}): Promise<string> {
  const token = newSecret();
  await db.refreshToken.create({
    data: {
      ...claims,
      tokenHash: hashOf(token),
      createdAt: now,
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_LIFETIME),
    },
  });
  return token;
}
