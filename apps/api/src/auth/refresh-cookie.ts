import { API_BASE_PATH } from "@margin/core/api";

/** The cookie the refresh token travels in. */
export const REFRESH_COOKIE = "margin_refresh";

/** Only the auth routes ever see the cookie. */
const COOKIE_PATH = `${API_BASE_PATH}/auth`;

/** How long a refresh token lasts unused (ms); each refresh starts it again. */
export const REFRESH_TOKEN_LIFETIME = 90 * 24 * 60 * 60 * 1000;

const ATTRIBUTES = `Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict`;

/** A Set-Cookie value giving the browser a refresh token. */
export function setRefreshCookie(token: string): string {
  return `${REFRESH_COOKIE}=${token}; ${ATTRIBUTES}; Max-Age=${REFRESH_TOKEN_LIFETIME / 1000}`;
}

/** A Set-Cookie value making the browser forget its refresh token. */
export function clearRefreshCookie(): string {
  return `${REFRESH_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;
}

/** The refresh token in a Cookie header, if there is one. */
export function refreshTokenIn(header: string | undefined): string | undefined {
  for (const part of header?.split(";") ?? []) {
    const [name, ...value] = part.trim().split("=");
    if (name === REFRESH_COOKIE) return value.join("=") || undefined;
  }
  return undefined;
}
