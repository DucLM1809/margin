import { ACCESS_TOKEN_LIFETIME } from "@margin/core/api";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { AccountId } from "../account-id";

/** Who an access token speaks for. */
export interface AccessClaims {
  accountId: string;
  deviceId: string;
}

/**
 * A signed access token (a JWT, HS256) for a Device, working for
 * ACCESS_TOKEN_LIFETIME from `now`, and when it stops working.
 */
export async function issueAccessToken({
  claims,
  secret,
  now,
}: {
  claims: AccessClaims;
  secret: string;
  now: Date;
}): Promise<{ accessToken: string; expiresAt: number }> {
  const expiresAt = now.getTime() + ACCESS_TOKEN_LIFETIME;
  const accessToken = await new SignJWT({ did: claims.deviceId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.accountId)
    .setIssuedAt(now)
    .setExpirationTime(new Date(expiresAt))
    .sign(new TextEncoder().encode(secret));
  return { accessToken, expiresAt };
}

/** What a valid access token's payload holds. */
const AccessPayload = z.object({ sub: AccountId, did: z.uuid() });

/**
 * Who a signed access token speaks for, or null when it isn't one this API
 * signed or it has stopped working at `now`. Whether its Device is still
 * signed in is for the caller to check.
 */
export async function verifyAccessToken({
  token,
  secret,
  now,
}: {
  token: string;
  secret: string;
  now: Date;
}): Promise<VerifiedClaims | null> {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"],
      currentDate: now,
    });
    const parsed = AccessPayload.safeParse(payload);
    return parsed.success ? { accountId: parsed.data.sub, deviceId: parsed.data.did } : null;
  } catch {
    return null;
  }
}

/** Who a verified access token speaks for. */
export interface VerifiedClaims {
  accountId: AccountId;
  deviceId: string;
}
