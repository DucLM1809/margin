import { z } from "zod";

/**
 * An email address as an Account is known by: trimmed and lower-cased, so
 * "Ada@Example.com " and "ada@example.com" are one Account.
 */
export const EmailAddress = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254))
  .brand<"EmailAddress">();
export type EmailAddress = z.infer<typeof EmailAddress>;

/** How long a sign-in link works after it is sent (ms). */
export const SIGN_IN_LINK_LIFETIME = 15 * 60 * 1000;

/** How long an access token works after it is issued (ms). */
export const ACCESS_TOKEN_LIFETIME = 15 * 60 * 1000;

/** Where the API is asked for a sign-in link, below its base path. */
export const AUTH_PATHS = {
  magicLink: "/auth/magic-link",
  verify: "/auth/verify",
  refresh: "/auth/refresh",
  logout: "/auth/logout",
} as const;

/**
 * `DELETE /account`: erase the Account of the access token's Device, every
 * record of it on the server, and sign out every one of its Devices (204).
 * Its address can sign in again, to a new, empty Account.
 */
export const ACCOUNT_PATH = "/account";

/**
 * Where a sign-in link opens the web app. The token travels in the fragment,
 * which browsers never send to a server or in a Referer.
 */
export const SIGN_IN_LINK_PATH = "/sign-in/link";

/** The fragment parameter a sign-in link carries its token in. */
export const SIGN_IN_LINK_TOKEN = "token";

/**
 * `POST /auth/magic-link`: send a sign-in link to the address. The answer is
 * the same whether or not the address has an Account (202).
 */
export const MagicLinkRequest = z.object({ email: EmailAddress });
export type MagicLinkRequest = z.infer<typeof MagicLinkRequest>;

export const MagicLinkResponse = z.object({ status: z.literal("sent") });
export type MagicLinkResponse = z.infer<typeof MagicLinkResponse>;

/** The id of a Device on its Account, given when it signs in. */
export const DeviceId = z.uuid().brand<"DeviceId">();
export type DeviceId = z.infer<typeof DeviceId>;

/** The kinds of Device, by the shape of their screen. */
export const DEVICE_KINDS = ["phone", "tablet", "computer"] as const;
export const DeviceKind = z.enum(DEVICE_KINDS);
export type DeviceKind = z.infer<typeof DeviceKind>;

/** A Device as it introduces itself when it signs in, such as "Chrome on Mac". */
export const DeviceDescription = z.object({
  name: z.string().trim().min(1).max(80),
  kind: DeviceKind,
});
export type DeviceDescription = z.infer<typeof DeviceDescription>;

/**
 * `POST /auth/verify`: complete sign-in with a link's token. Makes the Account
 * on its first sign-in and registers the Device.
 */
export const VerifyRequest = z.object({
  token: z.string().min(1).max(200),
  device: DeviceDescription,
});
export type VerifyRequest = z.infer<typeof VerifyRequest>;

/**
 * A signed-in Device's session: a short-lived access token (sent as a Bearer
 * token) and when it stops working (ms since the epoch). The refresh token
 * travels only in an httpOnly cookie. Answered by verify and refresh.
 */
export const SessionResponse = z.object({
  accessToken: z.string().min(1),
  expiresAt: z.number().int(),
  account: z.object({ email: EmailAddress }),
  deviceId: DeviceId,
});
export type SessionResponse = z.infer<typeof SessionResponse>;

/** Why a request was refused. */
export const API_ERRORS = [
  /** The sign-in link expired, was used already, or never existed. */
  "link-not-valid",
  /** Too many sign-in links asked for; try again later. */
  "rate-limited",
  /** No session: the refresh cookie is missing, expired or revoked. */
  "signed-out",
  /**
   * The access token is missing, expired or not valid, or its Device was
   * signed out: refresh, and sign in again if that fails.
   */
  "unauthorized",
  /** A Reading position pushed for a Book the Account doesn't know, or an id already used by another Book. */
  "conflict",
  /** No such Device signed in on the Account. */
  "not-found",
] as const;
export const ApiError = z.object({ error: z.enum(API_ERRORS) });
export type ApiError = z.infer<typeof ApiError>;
