import { ACCESS_TOKEN_LIFETIME } from "@margin/core/api";
import { SignJWT } from "jose";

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
