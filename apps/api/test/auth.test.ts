import {
  ApiError,
  MagicLinkResponse,
  SessionResponse,
  SIGN_IN_LINK_PATH,
  type EmailAddress,
  EmailAddress as Email,
} from "@margin/core/api";
import { describe, expect, it } from "vitest";
import { startTestApi, TEST_APP_URL, type TestApi } from "./support/api";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const DEVICE = { name: "Chrome on Mac", kind: "computer" } as const;
const REFRESH_COOKIE = "margin_refresh";

function newAddress(): EmailAddress {
  return Email.parse(`reader-${crypto.randomUUID()}@example.com`);
}

function post({
  api,
  path,
  body = {},
  cookie,
}: {
  api: TestApi;
  path: string;
  body?: unknown;
  cookie?: string;
}) {
  return api.fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie === undefined ? {} : { cookie }),
    },
    body: JSON.stringify(body),
  });
}

function requestLink(api: TestApi, email: string) {
  return post({ api, path: "/auth/magic-link", body: { email } });
}

/** The token in the last link sent to `email`. */
function lastToken(api: TestApi, email: EmailAddress): string {
  const link = api.sink.lastLink(email);
  if (link === undefined) throw new Error(`No link sent to ${email}`);
  const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
  if (!token) throw new Error(`No token in ${link}`);
  return token;
}

function verify(api: TestApi, token: string) {
  return post({ api, path: "/auth/verify", body: { token, device: DEVICE } });
}

/** The refresh cookie a response sets, with its attributes. */
function refreshCookie(response: Response): { pair: string; attributes: string[] } {
  const header = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${REFRESH_COOKIE}=`));
  if (header === undefined) throw new Error("No refresh cookie set");
  const [pair = "", ...attributes] = header.split(";").map((part) => part.trim());
  return { pair, attributes };
}

/** Sign `email` in from a new Device: its session and refresh cookie (`name=value`). */
async function signIn(api: TestApi, email: EmailAddress) {
  expect((await requestLink(api, email)).status).toBe(202);
  const response = await verify(api, lastToken(api, email));
  expect(response.status).toBe(200);
  return {
    session: SessionResponse.parse(await response.json()),
    cookie: refreshCookie(response).pair,
  };
}

async function errorOf(response: Response) {
  return ApiError.parse(await response.json()).error;
}

describe("POST /auth/magic-link", () => {
  it("sends the address a link that opens the web app", async () => {
    const api = await startTestApi();
    const email = newAddress();

    const response = await requestLink(api, email);

    expect(response.status).toBe(202);
    expect(MagicLinkResponse.parse(await response.json())).toEqual({ status: "sent" });
    expect(api.sink.lastLink(email)).toMatch(
      new RegExp(`^${TEST_APP_URL}${SIGN_IN_LINK_PATH}#token=[\\w-]{43}$`),
    );
  });

  it("answers an address with an Account exactly as one without", async () => {
    const api = await startTestApi();
    const known = newAddress();
    await signIn(api, known);

    const [forKnown, forUnknown] = await Promise.all([
      requestLink(api, known),
      requestLink(api, newAddress()),
    ]);

    expect(forKnown.status).toBe(forUnknown.status);
    expect(forKnown.headers.get("content-type")).toBe(forUnknown.headers.get("content-type"));
    expect(await forKnown.text()).toBe(await forUnknown.text());
  });

  it("takes an address however it is capitalised or spaced", async () => {
    const api = await startTestApi();
    const email = newAddress();

    await requestLink(api, `  ${email.toUpperCase()} `);

    expect(api.sink.lastLink(email)).toBeDefined();
  });

  it("refuses something that isn't an email address", async () => {
    const api = await startTestApi();

    const response = await requestLink(api, "not an address");

    expect(response.status).toBe(400);
  });

  it("limits how many links one address is sent in an hour", async () => {
    const api = await startTestApi({ MAGIC_LINKS_PER_ADDRESS: 3 });
    const email = newAddress();
    for (let sent = 0; sent < 3; sent++) expect((await requestLink(api, email)).status).toBe(202);

    const over = await requestLink(api, email);

    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe("rate-limited");
    expect((await requestLink(api, newAddress())).status).toBe(202);
    api.clock.advance(HOUR);
    expect((await requestLink(api, email)).status).toBe(202);
  });

  it("behind a proxy, limits by the address the proxy saw, whatever the client claims", async () => {
    const api = await startTestApi({ MAGIC_LINKS_PER_IP: 2 }, { trustedProxies: 1 });
    const fromBehind = (claimed: string) =>
      api.fetch("/auth/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // The client wrote the first address; the proxy added the last.
          "x-forwarded-for": `${claimed}, 203.0.113.7`,
        },
        body: JSON.stringify({ email: newAddress() }),
      });

    expect((await fromBehind("198.51.100.1")).status).toBe(202);
    expect((await fromBehind("198.51.100.2")).status).toBe(202);
    expect((await fromBehind("198.51.100.3")).status).toBe(429);
  });

  it("holds to the limits when the requests come all at once", async () => {
    const api = await startTestApi({ MAGIC_LINKS_PER_ADDRESS: 3 });
    const email = newAddress();

    const responses = await Promise.all(Array.from({ length: 12 }, () => requestLink(api, email)));

    expect(responses.filter((response) => response.status === 202)).toHaveLength(3);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(9);
  });

  it("limits how many links one IP address asks for in an hour", async () => {
    const api = await startTestApi({ MAGIC_LINKS_PER_IP: 4 });
    for (let sent = 0; sent < 4; sent++) {
      expect((await requestLink(api, newAddress())).status).toBe(202);
    }

    const over = await requestLink(api, newAddress());

    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe("rate-limited");
    api.clock.advance(HOUR);
    expect((await requestLink(api, newAddress())).status).toBe(202);
  });
});

describe("POST /auth/verify", () => {
  it("signs in with a link: an access token for 15 minutes, and a refresh cookie", async () => {
    const api = await startTestApi();
    const email = newAddress();
    await requestLink(api, email);

    const response = await verify(api, lastToken(api, email));

    expect(response.status).toBe(200);
    const session = SessionResponse.parse(await response.json());
    expect(session.account).toEqual({ email });
    expect(session.expiresAt).toBe(api.clock.now().getTime() + 15 * MINUTE);
    expect(session.accessToken.split(".")).toHaveLength(3);
  });

  it("keeps the refresh token in an httpOnly, Secure, SameSite=Strict cookie on the auth path", async () => {
    const api = await startTestApi();
    const email = newAddress();
    await requestLink(api, email);

    const { pair, attributes } = refreshCookie(await verify(api, lastToken(api, email)));

    expect(pair).toMatch(new RegExp(`^${REFRESH_COOKIE}=[\\w-]{43}$`));
    expect(attributes).toEqual(
      expect.arrayContaining(["HttpOnly", "Secure", "SameSite=Strict", "Path=/api/v1/auth"]),
    );
  });

  it("takes a link once", async () => {
    const api = await startTestApi();
    const email = newAddress();
    await requestLink(api, email);
    const token = lastToken(api, email);
    expect((await verify(api, token)).status).toBe(200);

    const again = await verify(api, token);

    expect(again.status).toBe(401);
    expect(await errorOf(again)).toBe("link-not-valid");
  });

  it("takes a link for 15 minutes", async () => {
    const api = await startTestApi();
    const [early, late] = [newAddress(), newAddress()];
    await requestLink(api, early);
    await requestLink(api, late);

    api.clock.advance(15 * MINUTE - 1);
    expect((await verify(api, lastToken(api, early))).status).toBe(200);
    api.clock.advance(1);
    const expired = await verify(api, lastToken(api, late));

    expect(expired.status).toBe(401);
    expect(await errorOf(expired)).toBe("link-not-valid");
  });

  it("refuses a token it never sent", async () => {
    const api = await startTestApi();

    const response = await verify(api, "made-up-token-made-up-token-made-up-token-1");

    expect(response.status).toBe(401);
    expect(await errorOf(response)).toBe("link-not-valid");
  });

  it("ends an address's other links once one signs in", async () => {
    const api = await startTestApi();
    const email = newAddress();
    await requestLink(api, email);
    const earlier = lastToken(api, email);
    await requestLink(api, email);
    expect((await verify(api, lastToken(api, email))).status).toBe(200);

    expect((await verify(api, earlier)).status).toBe(401);
  });

  it("signs an address in to its one Account from each new Device", async () => {
    const api = await startTestApi();
    const email = newAddress();

    const first = await signIn(api, email);
    const second = await signIn(api, email);

    expect(second.session.account).toEqual(first.session.account);
    expect(second.session.deviceId).not.toBe(first.session.deviceId);
  });

  it("signs out the Device it replaces when a signed-in browser signs in again", async () => {
    const api = await startTestApi();
    const { cookie: earlier } = await signIn(api, newAddress());
    const email = newAddress();
    await requestLink(api, email);

    const response = await post({
      api,
      path: "/auth/verify",
      body: { token: lastToken(api, email), device: DEVICE },
      cookie: earlier,
    });

    expect(response.status).toBe(200);
    expect((await post({ api, path: "/auth/refresh", cookie: earlier })).status).toBe(401);
    const current = refreshCookie(response).pair;
    expect((await post({ api, path: "/auth/refresh", cookie: current })).status).toBe(200);
  });

  it("keeps a signed-in browser's session when the link it opens no longer works", async () => {
    const api = await startTestApi();
    const { cookie } = await signIn(api, newAddress());

    const response = await post({
      api,
      path: "/auth/verify",
      body: { token: "made-up-token-made-up-token-made-up-token-1", device: DEVICE },
      cookie,
    });

    expect(response.status).toBe(401);
    expect((await post({ api, path: "/auth/refresh", cookie })).status).toBe(200);
  });

  it("refuses a Device without a name", async () => {
    const api = await startTestApi();
    const email = newAddress();
    await requestLink(api, email);

    const response = await post({
      api,
      path: "/auth/verify",
      body: { token: lastToken(api, email), device: { name: " ", kind: "computer" } },
    });

    expect(response.status).toBe(400);
  });
});

describe("POST /auth/refresh", () => {
  it("rotates the refresh token, keeping the Device signed in", async () => {
    const api = await startTestApi();
    const email = newAddress();
    const { session, cookie } = await signIn(api, email);
    api.clock.advance(20 * MINUTE);

    const response = await post({ api, path: "/auth/refresh", cookie });

    expect(response.status).toBe(200);
    const refreshed = SessionResponse.parse(await response.json());
    expect(refreshed.deviceId).toBe(session.deviceId);
    expect(refreshed.account).toEqual({ email });
    expect(refreshed.expiresAt).toBe(api.clock.now().getTime() + 15 * MINUTE);
    expect(refreshed.accessToken).not.toBe(session.accessToken);
    const rotated = refreshCookie(response);
    expect(rotated.pair).not.toBe(cookie);
    expect(rotated.attributes).toEqual(
      expect.arrayContaining(["HttpOnly", "Secure", "SameSite=Strict", "Path=/api/v1/auth"]),
    );
  });

  it("revokes the Device when a rotated refresh token comes back", async () => {
    const api = await startTestApi();
    const { cookie: first } = await signIn(api, newAddress());
    const second = refreshCookie(await post({ api, path: "/auth/refresh", cookie: first })).pair;
    api.clock.advance(MINUTE + 1);

    const reused = await post({ api, path: "/auth/refresh", cookie: first });

    expect(reused.status).toBe(401);
    expect(await errorOf(reused)).toBe("signed-out");
    expect((await post({ api, path: "/auth/refresh", cookie: second })).status).toBe(401);
  });

  it("takes a rotated refresh token back for a minute, as when the browser lost the answer", async () => {
    const api = await startTestApi();
    const { session, cookie: first } = await signIn(api, newAddress());
    const lost = refreshCookie(await post({ api, path: "/auth/refresh", cookie: first })).pair;
    api.clock.advance(MINUTE);

    const again = await post({ api, path: "/auth/refresh", cookie: first });

    expect(again.status).toBe(200);
    expect(SessionResponse.parse(await again.json()).deviceId).toBe(session.deviceId);
    const kept = refreshCookie(again).pair;
    expect((await post({ api, path: "/auth/refresh", cookie: kept })).status).toBe(200);
    // The answer that was lost no longer works, but within its minute it is
    // taken back the same way rather than revoking the Device.
    api.clock.advance(MINUTE + 1);
    expect((await post({ api, path: "/auth/refresh", cookie: lost })).status).toBe(401);
  });

  it("leaves the Account's other Devices signed in when one is revoked", async () => {
    const api = await startTestApi();
    const email = newAddress();
    const stolen = await signIn(api, email);
    const other = await signIn(api, email);
    await post({ api, path: "/auth/refresh", cookie: stolen.cookie });
    api.clock.advance(MINUTE + 1);
    await post({ api, path: "/auth/refresh", cookie: stolen.cookie });

    expect((await post({ api, path: "/auth/refresh", cookie: other.cookie })).status).toBe(200);
  });

  it("refuses a request without the cookie", async () => {
    const api = await startTestApi();

    const response = await post({ api, path: "/auth/refresh" });

    expect(response.status).toBe(401);
    expect(await errorOf(response)).toBe("signed-out");
  });

  it("refuses a refresh token unused for 90 days", async () => {
    const api = await startTestApi();
    const { cookie } = await signIn(api, newAddress());

    api.clock.advance(90 * DAY);

    expect((await post({ api, path: "/auth/refresh", cookie })).status).toBe(401);
  });
});

describe("POST /auth/logout", () => {
  it("signs the Device out and clears its cookie", async () => {
    const api = await startTestApi();
    const { cookie } = await signIn(api, newAddress());

    const response = await post({ api, path: "/auth/logout", cookie });

    expect(response.status).toBe(204);
    const cleared = refreshCookie(response);
    expect(cleared.pair).toBe(`${REFRESH_COOKIE}=`);
    expect(cleared.attributes).toEqual(expect.arrayContaining(["Max-Age=0", "Path=/api/v1/auth"]));
    expect((await post({ api, path: "/auth/refresh", cookie })).status).toBe(401);
  });

  it("signs out only that Device", async () => {
    const api = await startTestApi();
    const email = newAddress();
    const leaving = await signIn(api, email);
    const staying = await signIn(api, email);

    await post({ api, path: "/auth/logout", cookie: leaving.cookie });

    expect((await post({ api, path: "/auth/refresh", cookie: staying.cookie })).status).toBe(200);
  });

  it("answers a Device already signed out the same way", async () => {
    const api = await startTestApi();

    const response = await post({ api, path: "/auth/logout" });

    expect(response.status).toBe(204);
  });
});
