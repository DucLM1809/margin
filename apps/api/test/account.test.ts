import { createHash, randomUUID } from "node:crypto";
import {
  ACCOUNT_PATH,
  ApiError,
  ContentHash,
  EmailAddress,
  PullResponse,
  SessionResponse,
  type DeviceKind,
  type PushedBook,
  type PushRequest,
} from "@margin/core/api";
import pg from "pg";
import { describe, expect, inject, it, onTestFinished } from "vitest";
import { startTestApi, type TestApi } from "./support/api";

const TIME = Date.UTC(2026, 11, 1);

/** A signed-in Device of an Account. */
interface Device {
  api: TestApi;
  email: EmailAddress;
  accessToken: string;
  /** Its refresh cookie, `name=value`. */
  cookie: string;
}

function post({
  api,
  path,
  body = {},
  headers = {},
}: {
  api: TestApi;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}) {
  return api.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function newAddress(): EmailAddress {
  return EmailAddress.parse(`reader-${randomUUID()}@example.com`);
}

/** Sign a new Device in to the Account of `email`. */
async function signIn({
  api,
  email,
  kind = "computer",
}: {
  api: TestApi;
  email: EmailAddress;
  kind?: DeviceKind;
}): Promise<Device> {
  expect((await post({ api, path: "/auth/magic-link", body: { email } })).status).toBe(202);
  const link = api.sink.lastLink(email);
  const token = link && new URLSearchParams(new URL(link).hash.slice(1)).get("token");
  if (!token) throw new Error(`No link for ${email}`);
  const response = await post({
    api,
    path: "/auth/verify",
    body: { token, device: { name: "A browser", kind } },
  });
  expect(response.status).toBe(200);
  const session = SessionResponse.parse(await response.json());
  const cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  return { api, email, accessToken: session.accessToken, cookie };
}

function bearer(device: Device) {
  return { authorization: `Bearer ${device.accessToken}` };
}

function deleteAccount(device: Device) {
  return device.api.fetch(ACCOUNT_PATH, { method: "DELETE", headers: bearer(device) });
}

function pull(device: Device) {
  return device.api.fetch("/sync?since=0", { headers: bearer(device) });
}

function refresh(device: Device) {
  return post({ api: device.api, path: "/auth/refresh", headers: { cookie: device.cookie } });
}

/** A new Book as a Device pushes it. */
function book(): PushedBook {
  const file = randomUUID();
  return {
    id: randomUUID(),
    contentHash: ContentHash.parse(createHash("sha256").update(file).digest("hex")),
    kind: "epub",
    title: `Book ${file}`,
    author: "Ann Author",
    language: "en",
    chapterCount: 12,
    pageCount: 318,
    addedAt: TIME,
  };
}

/** Push one of every record that syncs, so the Account has rows in every table. */
async function pushEverything(device: Device): Promise<void> {
  const pushedBook = book();
  const bookId = pushedBook.id;
  const highlightId = randomUUID();
  const body: PushRequest = {
    books: [pushedBook],
    bookChanges: [{ bookId, field: "favorite", value: true, updatedAt: TIME }],
    readingPositions: [
      {
        bookId,
        location: { kind: "epub", cfi: "epubcfi(/6/4!/4/2/1:4096)" },
        chapter: 2,
        page: 4,
        fraction: 4 / 318,
        updatedAt: TIME,
      },
    ],
    highlights: [
      {
        id: highlightId,
        bookId,
        location: { kind: "epub", cfi: "epubcfi(/6/4!/4/2,/1:10,/1:60)" },
        colour: "GREEN",
        text: "It was a dark and stormy night",
        note: "Too dark?",
        createdAt: TIME,
        place: { page: 4, chapter: 2 },
        deletedAt: null,
      },
    ],
    highlightChanges: [{ highlightId, field: "colour", value: "PINK", updatedAt: TIME }],
    bookmarks: [
      {
        id: randomUUID(),
        bookId,
        location: { kind: "epub", cfi: "epubcfi(/6/4!/4/2/1:4096)" },
        page: 5,
        snippet: "It was a dark and stormy night…",
        createdAt: TIME,
        deletedAt: null,
      },
    ],
    booksOnDevice: [{ bookId, held: true }],
    readingSettings: [{ setting: "theme", value: "night", updatedAt: TIME }],
  };
  const response = await post({ api: device.api, path: "/sync", body, headers: bearer(device) });
  expect(response.status).toBe(200);
}

/** Queries straight to the run's database, closed when the test finishes. */
async function database() {
  const client = new pg.Client({ connectionString: inject("databaseUrl") });
  await client.connect();
  onTestFinished(() => client.end());
  return {
    async accountIdOf(email: EmailAddress): Promise<string | null> {
      const { rows } = await client.query<{ id: string }>(
        'SELECT id FROM "Account" WHERE email = $1',
        [email],
      );
      return rows[0]?.id ?? null;
    },
    /**
     * How many rows each table holds for an Account: every table with an
     * `accountId` column (so a table added later is counted too), the
     * Account itself, and the sign-in links sent to its address.
     */
    async rowsOf({ accountId, email }: { accountId: string; email: EmailAddress }) {
      const { rows: tables } = await client.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.columns
         WHERE table_schema = current_schema() AND column_name = 'accountId'`,
      );
      const counts: Record<string, number> = {};
      for (const { table_name: table } of tables) {
        const { rows } = await client.query<{ count: string }>(
          `SELECT count(*) FROM "${table}" WHERE "accountId" = $1`,
          [accountId],
        );
        counts[table] = Number(rows[0]?.count);
      }
      const [account, links] = await Promise.all([
        client.query<{ count: string }>('SELECT count(*) FROM "Account" WHERE id = $1', [
          accountId,
        ]),
        client.query<{ count: string }>('SELECT count(*) FROM "MagicLink" WHERE email = $1', [
          email,
        ]),
      ]);
      counts["Account"] = Number(account.rows[0]?.count);
      counts["MagicLink"] = Number(links.rows[0]?.count);
      return counts;
    },
  };
}

async function errorOf(response: Response) {
  return ApiError.parse(await response.json()).error;
}

describe("DELETE /account", () => {
  it("erases every row the Account has, in every table", async () => {
    const api = await startTestApi();
    const db = await database();
    const email = newAddress();
    const laptop = await signIn({ api, email });
    const phone = await signIn({ api, email, kind: "phone" });
    await pushEverything(laptop);
    await pushEverything(phone);
    const accountId = await db.accountIdOf(email);
    if (accountId === null) throw new Error("No Account made");
    const before = await db.rowsOf({ accountId, email });
    // Every table the Account has rows in is checked afterwards.
    expect(Object.values(before).every((count) => count > 0)).toBe(true);

    const response = await deleteAccount(laptop);

    expect(response.status).toBe(204);
    const after = await db.rowsOf({ accountId, email });
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    expect(Object.values(after).every((count) => count === 0)).toBe(true);
  });

  it("leaves other Accounts' rows alone", async () => {
    const api = await startTestApi();
    const db = await database();
    const mine = await signIn({ api, email: newAddress() });
    const theirs = await signIn({ api, email: newAddress() });
    await pushEverything(mine);
    await pushEverything(theirs);
    const theirId = await db.accountIdOf(theirs.email);
    if (theirId === null) throw new Error("No Account made");
    const before = await db.rowsOf({ accountId: theirId, email: theirs.email });

    expect((await deleteAccount(mine)).status).toBe(204);

    expect(await db.rowsOf({ accountId: theirId, email: theirs.email })).toEqual(before);
    expect((await pull(theirs)).status).toBe(200);
  });

  it("refuses every Device's tokens afterwards, the deleting Device's and the others'", async () => {
    const api = await startTestApi();
    const email = newAddress();
    const laptop = await signIn({ api, email });
    const phone = await signIn({ api, email, kind: "phone" });

    expect((await deleteAccount(laptop)).status).toBe(204);

    for (const device of [laptop, phone]) {
      const pulled = await pull(device);
      expect(pulled.status).toBe(401);
      expect(await errorOf(pulled)).toBe("unauthorized");
      const refreshed = await refresh(device);
      expect(refreshed.status).toBe(401);
      expect(await errorOf(refreshed)).toBe("signed-out");
    }
    expect((await deleteAccount(phone)).status).toBe(401);
  });

  it("has the browser forget its refresh cookie", async () => {
    const api = await startTestApi();
    const device = await signIn({ api, email: newAddress() });

    const response = await deleteAccount(device);

    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^margin_refresh=;.*Max-Age=0/),
    ]);
  });

  it("refuses a request without a valid access token, deleting nothing", async () => {
    const api = await startTestApi();
    const device = await signIn({ api, email: newAddress() });

    const responses = await Promise.all([
      api.fetch(ACCOUNT_PATH, { method: "DELETE" }),
      deleteAccount({ ...device, accessToken: `${device.accessToken}x` }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await errorOf(response)).toBe("unauthorized");
    }
    expect((await pull(device)).status).toBe(200);
  });

  it("lets the address sign in again to a new, empty Account", async () => {
    const api = await startTestApi();
    const db = await database();
    const email = newAddress();
    const first = await signIn({ api, email });
    await pushEverything(first);
    const firstId = await db.accountIdOf(email);
    await deleteAccount(first);

    const again = await signIn({ api, email });
    const response = await pull(again);

    expect(response.status).toBe(200);
    expect(PullResponse.parse(await response.json())).toEqual({
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
      cursor: 0,
      more: false,
    });
    expect(await db.accountIdOf(email)).not.toBe(firstId);
  });
});
