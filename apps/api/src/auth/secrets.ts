import { createHash, randomBytes } from "node:crypto";

/**
 * A new secret for a sign-in link or a refresh token: 256 random bits,
 * base64url (43 characters).
 */
export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * What is stored for a secret: its SHA-256. The secrets are 256 random bits,
 * so a fast hash is as safe to keep as a slow one (a slow hash protects
 * guessable secrets such as passwords), and it can be looked up by value.
 * Also hides the IP addresses kept for rate limits.
 */
export function hashOf(secret: string): string {
  return createHash("sha256").update(secret).digest("base64url");
}
