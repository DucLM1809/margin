import { createHash, randomUUID } from "node:crypto";
import {
  ApiError,
  ContentHash,
  DeviceId,
  EmailAddress,
  PullResponse,
  PushResponse,
  SessionResponse,
  type DeviceKind,
  type PushedBook,
  type PushedBookChange,
  type PushedBookmark,
  type PushedBookOnDevice,
  type PushedHighlight,
  type PushedHighlightChange,
  type PushedReadingPosition,
  type PushedReadingSetting,
  type PushRequest,
  type SyncedBook,
  type SyncedBookStatus,
  type SyncedHighlight,
  type SyncedReadingPosition,
  type SyncedReadingSetting,
} from "@margin/core/api";
import { describe, expect, it } from "vitest";
import { startTestApi, type TestApi } from "./support/api";

const MINUTE = 60 * 1000;
const TIME = Date.UTC(2026, 11, 1);

/** A signed-in Device of an Account. */
interface Device {
  api: TestApi;
  deviceId: string;
  kind: DeviceKind;
  accessToken: string;
  /** Its refresh cookie, `name=value`. */
  cookie: string;
}

function post({
  api,
  path,
  body,
  headers = {},
}: {
  api: TestApi;
  path: string;
  body: unknown;
  headers?: Record<string, string>;
}) {
  return api.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** Sign a new Device in to the Account of `email`. */
async function signIn(
  api: TestApi,
  {
    email = `reader-${randomUUID()}@example.com`,
    kind = "computer",
  }: { email?: string; kind?: DeviceKind } = {},
): Promise<Device> {
  const address = EmailAddress.parse(email);
  expect((await post({ api, path: "/auth/magic-link", body: { email: address } })).status).toBe(
    202,
  );
  const link = api.sink.lastLink(address);
  const token = link && new URLSearchParams(new URL(link).hash.slice(1)).get("token");
  if (!token) throw new Error(`No link for ${address}`);
  const response = await post({
    api,
    path: "/auth/verify",
    body: { token, device: { name: "A browser", kind } },
  });
  expect(response.status).toBe(200);
  const session = SessionResponse.parse(await response.json());
  const cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  return { api, deviceId: session.deviceId, kind, accessToken: session.accessToken, cookie };
}

/** Two Devices signed in to one Account: a computer and a phone. */
async function twoDevices(api: TestApi): Promise<[Device, Device]> {
  const email = `reader-${randomUUID()}@example.com`;
  return [
    await signIn(api, { email, kind: "computer" }),
    await signIn(api, { email, kind: "phone" }),
  ];
}

function bearer(device: Device) {
  return { authorization: `Bearer ${device.accessToken}` };
}

/** Push `body`, which may be one the API refuses, as a whole push or part of one. */
function push(device: Device, body: Partial<Record<keyof PushRequest, unknown[]>>) {
  return post({
    api: device.api,
    path: "/sync",
    body: {
      books: [],
      bookChanges: [],
      readingPositions: [],
      highlights: [],
      highlightChanges: [],
      bookmarks: [],
      booksOnDevice: [],
      ...body,
    },
    headers: bearer(device),
  });
}

async function pushed(device: Device, body: Partial<PushRequest>): Promise<PushResponse> {
  const response = await push(device, body);
  expect(response.status).toBe(200);
  return PushResponse.parse(await response.json());
}

function pull(device: Device, query: Record<string, string>) {
  return device.api.fetch(`/sync?${new URLSearchParams(query).toString()}`, {
    headers: bearer(device),
  });
}

async function pulled(
  device: Device,
  { since = 0, limit }: { since?: number; limit?: number } = {},
): Promise<PullResponse> {
  const response = await pull(device, {
    since: String(since),
    ...(limit === undefined ? {} : { limit: String(limit) }),
  });
  expect(response.status).toBe(200);
  return PullResponse.parse(await response.json());
}

/** Everything a Device pulling from the start gets, through every page. */
async function pulledAll(device: Device, limit: number): Promise<PullResponse[]> {
  const pages: PullResponse[] = [];
  let since = 0;
  for (;;) {
    const page = await pulled(device, { since, limit });
    pages.push(page);
    if (!page.more) return pages;
    since = page.cursor;
  }
}

/** A Book as a Device pushes it; a new file unless `file` names one. */
function book(file: string = randomUUID()): PushedBook {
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

/**
 * A Book as a pull answers with it, pushed by `by` and its Favorite and
 * status changed on no Device, its file held by no Device.
 */
function synced(pushedBook: PushedBook, by: Device): SyncedBook {
  return {
    ...pushedBook,
    favorite: { value: false, updatedAt: 0, deviceId: deviceIdOf(by) },
    status: { value: { status: "NEW" }, updatedAt: 0, deviceId: deviceIdOf(by) },
    heldOn: [],
  };
}

/** The ids of Devices holding a Book's file, as a pull lists them. */
function heldOn(...devices: Device[]): DeviceId[] {
  return devices.map(deviceIdOf).sort();
}

/** Whether the pushing Device holds a Book's file. */
function held(bookId: string, isHeld = true): PushedBookOnDevice {
  return { bookId, held: isHeld };
}

function deviceIdOf(device: Device): DeviceId {
  return DeviceId.parse(device.deviceId);
}

/** A Reading position as a pull answers with it, recorded on `on`. */
function recorded(pushedPosition: PushedReadingPosition, on: Device): SyncedReadingPosition {
  return { ...pushedPosition, deviceId: deviceIdOf(on), deviceKind: on.kind };
}

function favorite({
  bookId,
  value,
  updatedAt = TIME,
}: {
  bookId: string;
  value: boolean;
  updatedAt?: number;
}): PushedBookChange {
  return { bookId, field: "favorite", value, updatedAt };
}

function status({
  bookId,
  value,
  updatedAt = TIME,
}: {
  bookId: string;
  value: SyncedBookStatus;
  updatedAt?: number;
}): PushedBookChange {
  return { bookId, field: "status", value, updatedAt };
}

function position(
  bookId: string,
  { page = 4, updatedAt = TIME }: { page?: number; updatedAt?: number } = {},
): PushedReadingPosition {
  return {
    bookId,
    location: { kind: "epub", cfi: `epubcfi(/6/4!/4/2/1:${page * 1024})` },
    chapter: 2,
    page,
    fraction: page / 318,
    updatedAt,
  };
}

/** A Highlight with a Note, made on a Device at TIME, on Page 4 of chapter 2. */
function highlight(bookId: string): PushedHighlight {
  return {
    id: randomUUID(),
    bookId,
    location: { kind: "epub", cfi: "epubcfi(/6/4!/4/2,/1:10,/1:60)" },
    colour: "GREEN",
    text: "It was a dark and stormy night",
    note: "Too dark?",
    createdAt: TIME,
    place: { page: 4, chapter: 2 },
    deletedAt: null,
  };
}

/** A Highlight as a pull answers with it, pushed by `by` and its fields changed on no Device. */
function syncedHighlight(pushedHighlight: PushedHighlight, by: Device): SyncedHighlight {
  return {
    ...pushedHighlight,
    colour: { value: pushedHighlight.colour, updatedAt: 0, deviceId: deviceIdOf(by) },
    note: { value: pushedHighlight.note, updatedAt: 0, deviceId: deviceIdOf(by) },
  };
}

function colour({
  highlightId,
  value,
  updatedAt = TIME,
}: {
  highlightId: string;
  value: PushedHighlight["colour"];
  updatedAt?: number;
}): PushedHighlightChange {
  return { highlightId, field: "colour", value, updatedAt };
}

function note({
  highlightId,
  value,
  updatedAt = TIME,
}: {
  highlightId: string;
  value: string | null;
  updatedAt?: number;
}): PushedHighlightChange {
  return { highlightId, field: "note", value, updatedAt };
}

function bookmark(bookId: string): PushedBookmark {
  return {
    id: randomUUID(),
    bookId,
    location: { kind: "epub", cfi: "epubcfi(/6/4!/4/2/1:4096)" },
    page: 5,
    snippet: "It was a dark and stormy night…",
    createdAt: TIME,
    deletedAt: null,
  };
}

/** A change a Device made to its theme, at TIME unless given another time. */
function theme(
  value: Extract<PushedReadingSetting, { setting: "theme" }>["value"],
  updatedAt = TIME,
): PushedReadingSetting {
  return { setting: "theme", value, updatedAt };
}

/** A shared Reading setting as a pull answers with it, changed on `on`. */
function syncedSetting(pushedSetting: PushedReadingSetting, on: Device): SyncedReadingSetting {
  return { ...pushedSetting, deviceId: deviceIdOf(on) };
}

async function errorOf(response: Response) {
  return ApiError.parse(await response.json()).error;
}

describe("POST /sync and GET /sync", () => {
  it("refuse a request without a valid access token", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    const responses = await Promise.all([
      api.fetch("/sync?since=0"),
      push({ ...device, accessToken: "not-a-token" }, {}),
      pull({ ...device, accessToken: `${device.accessToken}x` }, { since: "0" }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await errorOf(response)).toBe("unauthorized");
    }
  });

  it("refuse an access token once it has expired", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    api.clock.advance(16 * MINUTE);

    expect((await pull(device, { since: "0" })).status).toBe(401);
  });

  it("refuse a Device that has been signed out, even with an access token that hasn't expired", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    await post({ api, path: "/auth/logout", body: {}, headers: { cookie: device.cookie } });

    expect((await pull(device, { since: "0" })).status).toBe(401);
    expect((await push(device, { books: [book()] })).status).toBe(401);
  });

  it("hand a Book and its Reading position pushed by one Device to the other", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const pushedBook = book();
    const pushedPosition = position(pushedBook.id);

    await pushed(laptop, { books: [pushedBook], readingPositions: [pushedPosition] });
    const page = await pulled(phone);

    expect(page.books).toEqual([synced(pushedBook, laptop)]);
    expect(page.readingPositions).toEqual([recorded(pushedPosition, laptop)]);
    expect(page.more).toBe(false);
  });

  it("answer a push with the cursor after it, which a pull from it starts after", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const first = book();
    const { cursor } = await pushed(laptop, {
      books: [first],
      readingPositions: [position(first.id)],
    });
    const second = book();

    await pushed(phone, { books: [second] });
    const page = await pulled(laptop, { since: cursor });

    expect(cursor).toBe(2);
    expect(page.books).toEqual([synced(second, phone)]);
    expect(page.readingPositions).toEqual([]);
    expect(page.cursor).toBe(3);
  });

  it("page through every change with the cursor", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const books = Array.from({ length: 5 }, () => book());
    await pushed(laptop, { books, readingPositions: books.map(({ id }) => position(id)) });

    const pages = await pulledAll(phone, 3);

    expect(pages.map(({ more }) => more)).toEqual([true, true, true, false]);
    expect(pages.flatMap((page) => page.books)).toEqual(
      expect.arrayContaining(books.map((each) => synced(each, laptop))),
    );
    expect(pages.flatMap((page) => page.books)).toHaveLength(5);
    expect(pages.flatMap((page) => page.readingPositions)).toHaveLength(5);
    expect(pages.at(-1)?.cursor).toBe(10);
  });

  it("answer a pull with nothing new from the latest cursor", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const { cursor } = await pushed(laptop, { books: [book()] });

    expect(await pulled(laptop, { since: cursor })).toEqual({
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
      cursor,
      more: false,
    });
  });

  it("refuse a pull without a cursor, or with one that isn't a number", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    for (const query of [{}, { since: "next" }, { since: "-1" }, { since: "0", limit: "0" }]) {
      expect((await pull(device, query)).status).toBe(400);
    }
  });
});

describe("Accounts", () => {
  it("never read another Account's records", async () => {
    const api = await startTestApi();
    const mine = await signIn(api);
    const theirs = await signIn(api);
    const secret = book();
    await pushed(theirs, {
      books: [secret],
      readingPositions: [position(secret.id)],
      highlights: [highlight(secret.id)],
      bookmarks: [bookmark(secret.id)],
    });

    const page = await pulled(mine);

    expect(page).toEqual({
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
      cursor: 0,
      more: false,
    });
  });

  it("never write another Account's records", async () => {
    const api = await startTestApi();
    const mine = await signIn(api);
    const theirs = await signIn(api);
    const theirBook = book("one file");
    const theirPosition = position(theirBook.id, { page: 4 });
    const theirHighlight = highlight(theirBook.id);
    const theirBookmark = bookmark(theirBook.id);
    await pushed(theirs, {
      books: [theirBook],
      readingPositions: [theirPosition],
      highlights: [theirHighlight],
      bookmarks: [theirBookmark],
    });

    // Their Book's id and file, a newer position for it, and their
    // Highlight and Bookmark deleted and changed.
    await pushed(mine, {
      books: [theirBook],
      readingPositions: [position(theirBook.id, { page: 90, updatedAt: TIME + MINUTE })],
      highlights: [{ ...theirHighlight, deletedAt: TIME + MINUTE }],
      bookmarks: [{ ...theirBookmark, deletedAt: TIME + MINUTE }],
    });
    const response = await push(mine, {
      readingPositions: [position(randomUUID(), { updatedAt: TIME + MINUTE })],
    });

    expect(response.status).toBe(409);
    const theirPage = await pulled(theirs);
    expect(theirPage.readingPositions).toEqual([recorded(theirPosition, theirs)]);
    expect(theirPage.highlights).toEqual([syncedHighlight(theirHighlight, theirs)]);
    expect(theirPage.bookmarks).toEqual([theirBookmark]);
  });
});

describe("a push", () => {
  it("is all or nothing", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const kept = book();

    // A Reading position for a Book the Account doesn't know spoils the push.
    const response = await push(laptop, {
      books: [kept],
      readingPositions: [position(kept.id), position(randomUUID())],
    });

    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe("conflict");
    expect(await pulled(phone)).toEqual({
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
      cursor: 0,
      more: false,
    });
  });

  it("arriving with others from the Account's Devices takes its turn, so no change is skipped", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const books = Array.from({ length: 10 }, () => book());

    const responses = await Promise.all(
      books.map((each, index) => pushed(index % 2 ? laptop : phone, { books: [each] })),
    );
    const pages = await pulledAll(phone, 1);

    expect(responses.map(({ cursor }) => cursor).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(pages.flatMap((page) => page.books)).toHaveLength(10);
  });

  it("refuses records that aren't whole", async () => {
    const api = await startTestApi();
    const device = await signIn(api);
    const { title: _title, ...untitled } = book();

    expect((await push(device, { books: [{ ...untitled, title: "" }] })).status).toBe(400);
    expect((await push(device, { books: [{ ...book(), contentHash: "abc" }] })).status).toBe(400);
    expect(
      (await push(device, { readingPositions: [{ ...position(randomUUID()), page: 0 }] })).status,
    ).toBe(400);
  });

  it("refuses an id the Account already uses for another file", async () => {
    const api = await startTestApi();
    const device = await signIn(api);
    const first = book();
    await pushed(device, { books: [first] });

    const response = await push(device, { books: [{ ...book(), id: first.id }] });

    expect(response.status).toBe(409);
  });
});

describe("Book identity", () => {
  it("keeps the first id pushed for a file, and answers a later Device with it", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const onLaptop = book("the same file");
    const onPhone = { ...book("the same file"), id: randomUUID() };
    await pushed(laptop, { books: [onLaptop] });

    const response = await pushed(phone, {
      books: [onPhone],
      readingPositions: [position(onPhone.id, { updatedAt: TIME + MINUTE })],
    });
    const page = await pulled(laptop);

    expect(response.bookIds).toEqual([{ pushed: onPhone.id, kept: onLaptop.id }]);
    expect(page.books).toEqual([synced(onLaptop, laptop)]);
    expect(page.readingPositions).toEqual([
      recorded(position(onLaptop.id, { updatedAt: TIME + MINUTE }), phone),
    ]);
  });
});

describe("a Reading position", () => {
  it("keeps the newest, whatever order they are pushed in, answering an older push with it", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    await pushed(laptop, { books: [shared] });
    const newer = position(shared.id, { page: 40, updatedAt: TIME + 2 * MINUTE });
    const older = position(shared.id, { page: 30, updatedAt: TIME + MINUTE });

    await pushed(phone, { readingPositions: [newer] });
    const response = await pushed(laptop, { readingPositions: [older] });

    const kept = recorded(newer, phone);
    expect(response.readingPositions).toEqual([kept]);
    expect((await pulled(laptop)).readingPositions).toEqual([kept]);
  });

  it("recorded in the same millisecond on two Devices goes to the larger Device id", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    await pushed(laptop, { books: [shared] });
    const fromLaptop = position(shared.id, { page: 30 });
    const fromPhone = position(shared.id, { page: 40 });

    await pushed(laptop, { readingPositions: [fromLaptop] });
    await pushed(phone, { readingPositions: [fromPhone] });

    const winner =
      laptop.deviceId > phone.deviceId ? recorded(fromLaptop, laptop) : recorded(fromPhone, phone);
    expect((await pulled(laptop)).readingPositions).toEqual([winner]);
  });

  it("isn't logged again when the same one is pushed again", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const shared = book();
    const first = await pushed(laptop, {
      books: [shared],
      readingPositions: [position(shared.id)],
    });

    const again = await pushed(laptop, {
      books: [shared],
      readingPositions: [position(shared.id)],
    });

    expect(again).toEqual({
      cursor: first.cursor,
      bookIds: [],
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
    });
  });
});

describe("a Book's Favorite and Book status", () => {
  it("keep each Device's change to a different field, whatever order they are pushed in", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    await pushed(laptop, { books: [shared] });
    const finished = { status: "FINISHED", finishedAt: TIME + 2 * MINUTE } as const;

    // The phone's change is the newer, but arrives first.
    await pushed(phone, {
      bookChanges: [status({ bookId: shared.id, value: finished, updatedAt: TIME + 2 * MINUTE })],
    });
    await pushed(laptop, {
      bookChanges: [favorite({ bookId: shared.id, value: true, updatedAt: TIME + MINUTE })],
    });

    expect((await pulled(phone)).books).toEqual([
      {
        ...shared,
        favorite: { value: true, updatedAt: TIME + MINUTE, deviceId: deviceIdOf(laptop) },
        status: { value: finished, updatedAt: TIME + 2 * MINUTE, deviceId: deviceIdOf(phone) },
        heldOn: [],
      },
    ]);
  });

  it("keep the newest change to one field, answering an older push with the Book as kept", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    await pushed(laptop, { books: [shared] });

    await pushed(phone, {
      bookChanges: [
        status({ bookId: shared.id, value: { status: "READING" }, updatedAt: TIME + 2 * MINUTE }),
      ],
    });
    const response = await pushed(laptop, {
      bookChanges: [
        status({
          bookId: shared.id,
          value: { status: "FINISHED", finishedAt: TIME },
          updatedAt: TIME + MINUTE,
        }),
      ],
    });

    const kept: SyncedBook = {
      ...synced(shared, laptop),
      status: {
        value: { status: "READING" },
        updatedAt: TIME + 2 * MINUTE,
        deviceId: deviceIdOf(phone),
      },
    };
    expect(response.books).toEqual([kept]);
    expect((await pulled(laptop)).books).toEqual([kept]);
  });

  it("changed in the same millisecond on two Devices go to the larger Device id", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    await pushed(laptop, { books: [shared] });

    await pushed(laptop, { bookChanges: [favorite({ bookId: shared.id, value: true })] });
    await pushed(phone, { bookChanges: [favorite({ bookId: shared.id, value: false })] });

    const [winner, value] = laptop.deviceId > phone.deviceId ? [laptop, true] : [phone, false];
    expect((await pulled(laptop)).books[0]?.favorite).toEqual({
      value,
      updatedAt: TIME,
      deviceId: deviceIdOf(winner),
    });
  });

  it("answer a push whose change to one field lost with the Book, though another field's won", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    await pushed(laptop, { books: [shared] });
    await pushed(phone, {
      bookChanges: [favorite({ bookId: shared.id, value: true, updatedAt: TIME + 2 * MINUTE })],
    });

    const response = await pushed(laptop, {
      bookChanges: [
        favorite({ bookId: shared.id, value: false, updatedAt: TIME + MINUTE }),
        status({ bookId: shared.id, value: { status: "READING" }, updatedAt: TIME + MINUTE }),
      ],
    });

    expect(response.books).toEqual([
      {
        ...shared,
        favorite: { value: true, updatedAt: TIME + 2 * MINUTE, deviceId: deviceIdOf(phone) },
        status: {
          value: { status: "READING" },
          updatedAt: TIME + MINUTE,
          deviceId: deviceIdOf(laptop),
        },
        heldOn: [],
      },
    ]);
  });

  it("follow a Book to the id the Account keeps it by", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const onLaptop = book("the same file");
    const onPhone = { ...book("the same file"), id: randomUUID() };
    await pushed(laptop, { books: [onLaptop] });

    await pushed(phone, {
      books: [onPhone],
      bookChanges: [favorite({ bookId: onPhone.id, value: true })],
    });

    expect((await pulled(laptop)).books).toEqual([
      {
        ...synced(onLaptop, laptop),
        favorite: { value: true, updatedAt: TIME, deviceId: deviceIdOf(phone) },
      },
    ]);
  });

  it("are refused for a Book the Account doesn't know", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    const response = await push(device, {
      bookChanges: [favorite({ bookId: randomUUID(), value: true })],
    });

    expect(response.status).toBe(409);
  });

  it("aren't logged again when the same change is pushed again", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const shared = book();
    const first = await pushed(laptop, {
      books: [shared],
      bookChanges: [favorite({ bookId: shared.id, value: true })],
    });

    const again = await pushed(laptop, {
      bookChanges: [favorite({ bookId: shared.id, value: true })],
    });

    expect(again).toEqual({
      cursor: first.cursor,
      bookIds: [],
      books: [],
      readingPositions: [],
      highlights: [],
      bookmarks: [],
      readingSettings: [],
    });
  });

  it("refuse a Finished status without its finished time", async () => {
    const api = await startTestApi();
    const device = await signIn(api);
    const shared = book();
    await pushed(device, { books: [shared] });

    const response = await push(device, {
      bookChanges: [
        { bookId: shared.id, field: "status", value: { status: "FINISHED" }, updatedAt: TIME },
      ],
    });

    expect(response.status).toBe(400);
  });
});

describe("a Highlight", () => {
  it("pushed by one Device is pulled by the other with its colour, text, Note, Page and chapter", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const made = highlight(shared.id);

    await pushed(laptop, { books: [shared], highlights: [made] });

    expect((await pulled(phone)).highlights).toEqual([syncedHighlight(made, laptop)]);
  });

  it("keeps each Device's change to a different field, whatever order they are pushed in", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const made = highlight(shared.id);
    await pushed(laptop, { books: [shared], highlights: [made] });

    // The phone's Note is the newer change, but arrives first.
    await pushed(phone, {
      highlightChanges: [
        note({ highlightId: made.id, value: "Stormy, then", updatedAt: TIME + 2 * MINUTE }),
      ],
    });
    await pushed(laptop, {
      highlightChanges: [colour({ highlightId: made.id, value: "PINK", updatedAt: TIME + MINUTE })],
    });

    expect((await pulled(phone)).highlights).toEqual([
      {
        ...made,
        colour: { value: "PINK", updatedAt: TIME + MINUTE, deviceId: deviceIdOf(laptop) },
        note: { value: "Stormy, then", updatedAt: TIME + 2 * MINUTE, deviceId: deviceIdOf(phone) },
      },
    ]);
  });

  it("keeps the later of two edits to its Note, answering the older push with the Highlight as kept", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const made = highlight(shared.id);
    await pushed(laptop, { books: [shared], highlights: [made] });

    await pushed(phone, {
      highlightChanges: [
        note({ highlightId: made.id, value: "Later", updatedAt: TIME + 2 * MINUTE }),
      ],
    });
    const response = await pushed(laptop, {
      highlightChanges: [
        note({ highlightId: made.id, value: "Earlier", updatedAt: TIME + MINUTE }),
      ],
    });

    const kept: SyncedHighlight = {
      ...syncedHighlight(made, laptop),
      note: { value: "Later", updatedAt: TIME + 2 * MINUTE, deviceId: deviceIdOf(phone) },
    };
    expect(response.highlights).toEqual([kept]);
    expect((await pulled(laptop)).highlights).toEqual([kept]);
  });

  it("stays deleted when another Device edits it later, answering that push with the deletion", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const made = highlight(shared.id);
    await pushed(laptop, { books: [shared], highlights: [made] });
    const deleted = { ...made, deletedAt: TIME + MINUTE };
    await pushed(laptop, { highlights: [deleted] });

    // The phone, offline, edited the Note after the laptop deleted it.
    const response = await pushed(phone, {
      highlights: [made],
      highlightChanges: [
        note({ highlightId: made.id, value: "Still here?", updatedAt: TIME + 2 * MINUTE }),
        colour({ highlightId: made.id, value: "YELLOW", updatedAt: TIME + 2 * MINUTE }),
      ],
    });

    const tombstone = syncedHighlight(deleted, laptop);
    expect(response.highlights).toEqual([tombstone]);
    expect((await pulled(phone)).highlights).toEqual([tombstone]);
  });

  it("follows its Book to the id the Account keeps it by", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const onLaptop = book("the same file");
    const onPhone = { ...book("the same file"), id: randomUUID() };
    await pushed(laptop, { books: [onLaptop] });
    const made = highlight(onPhone.id);

    await pushed(phone, { books: [onPhone], highlights: [made] });

    expect((await pulled(laptop)).highlights).toEqual([
      syncedHighlight({ ...made, bookId: onLaptop.id }, phone),
    ]);
  });

  it("is refused for a Book the Account doesn't know, and a change to it when the Account doesn't know it", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    expect((await push(device, { highlights: [highlight(randomUUID())] })).status).toBe(409);
    expect(
      (
        await push(device, {
          highlightChanges: [colour({ highlightId: randomUUID(), value: "PINK" })],
        })
      ).status,
    ).toBe(409);
  });

  it("is refused with a CFI that isn't a range, or a blank Note", async () => {
    const api = await startTestApi();
    const device = await signIn(api);
    const shared = book();
    await pushed(device, { books: [shared] });

    const notARange = {
      ...highlight(shared.id),
      location: { kind: "epub", cfi: "epubcfi(/6/4!/4/2/1:10)" },
    };
    const blank = { ...highlight(shared.id), note: "  " };

    expect((await push(device, { highlights: [notARange] })).status).toBe(400);
    expect((await push(device, { highlights: [blank] })).status).toBe(400);
  });

  it("isn't logged again when it, or the same change, is pushed again", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const shared = book();
    const made = highlight(shared.id);
    const change = colour({ highlightId: made.id, value: "PINK" });
    const first = await pushed(laptop, {
      books: [shared],
      highlights: [made],
      highlightChanges: [change],
    });

    const again = await pushed(laptop, { highlights: [made], highlightChanges: [change] });

    expect(again).toMatchObject({ cursor: first.cursor, highlights: [] });
  });
});

describe("a Bookmark", () => {
  it("pushed by one Device is pulled by the other", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const made = bookmark(shared.id);

    await pushed(laptop, { books: [shared], bookmarks: [made] });

    expect((await pulled(phone)).bookmarks).toEqual([made]);
  });

  it("stays deleted once deleted on any Device, answering a push of it with the deletion", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const made = bookmark(shared.id);
    await pushed(laptop, { books: [shared], bookmarks: [made] });
    const deleted = { ...made, deletedAt: TIME + MINUTE };

    await pushed(phone, { bookmarks: [deleted] });
    const response = await pushed(laptop, { bookmarks: [made] });

    expect(response.bookmarks).toEqual([deleted]);
    expect((await pulled(laptop)).bookmarks).toEqual([deleted]);
  });

  it("is refused for a Book the Account doesn't know", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    expect((await push(device, { bookmarks: [bookmark(randomUUID())] })).status).toBe(409);
  });

  it("isn't logged again when pushed again", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const shared = book();
    const made = bookmark(shared.id);
    const first = await pushed(laptop, { books: [shared], bookmarks: [made] });

    const again = await pushed(laptop, { bookmarks: [made] });

    expect(again).toMatchObject({ cursor: first.cursor, bookmarks: [] });
  });
});

describe("a Book on a Device", () => {
  it("names every Device holding its file, as each Device says", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();

    await pushed(laptop, { books: [shared], booksOnDevice: [held(shared.id)] });
    expect((await pulled(phone)).books).toEqual([
      { ...synced(shared, laptop), heldOn: heldOn(laptop) },
    ]);

    const { cursor } = await pushed(phone, { books: [shared], booksOnDevice: [held(shared.id)] });
    expect((await pulled(laptop)).books).toEqual([
      { ...synced(shared, laptop), heldOn: heldOn(laptop, phone) },
    ]);

    // Removed on the laptop: only the phone holds it.
    await pushed(laptop, { books: [shared], booksOnDevice: [held(shared.id, false)] });
    expect((await pulled(phone, { since: cursor })).books).toEqual([
      { ...synced(shared, laptop), heldOn: heldOn(phone) },
    ]);
  });

  it("follows a Book to the id the Account keeps it by", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const onLaptop = book("the same file");
    const onPhone = { ...book("the same file"), id: randomUUID() };
    await pushed(laptop, { books: [onLaptop] });

    await pushed(phone, { books: [onPhone], booksOnDevice: [held(onPhone.id)] });

    expect((await pulled(laptop)).books).toEqual([
      { ...synced(onLaptop, laptop), heldOn: heldOn(phone) },
    ]);
  });

  it("is refused for a Book the Account doesn't know", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    const response = await push(device, { booksOnDevice: [held(randomUUID())] });

    expect(response.status).toBe(409);
  });

  it("isn't logged again when the Device says the same again", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const shared = book();
    const first = await pushed(laptop, { books: [shared], booksOnDevice: [held(shared.id)] });

    const again = await pushed(laptop, { books: [shared], booksOnDevice: [held(shared.id)] });

    expect(again.cursor).toBe(first.cursor);
  });

  it("is no longer held by a Device once it signs out", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const shared = book();
    const { cursor } = await pushed(laptop, {
      books: [shared],
      booksOnDevice: [held(shared.id)],
    });

    await post({ api, path: "/auth/logout", body: {}, headers: { cookie: laptop.cookie } });

    expect((await pulled(phone, { since: cursor })).books).toEqual([synced(shared, laptop)]);
  });
});

describe("a shared Reading setting", () => {
  it("pushed by one Device is pulled by the other", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const typeface: PushedReadingSetting = {
      setting: "typeface",
      value: "source-serif",
      updatedAt: TIME,
    };
    const pageTurn: PushedReadingSetting = { setting: "pageTurn", value: "none", updatedAt: TIME };

    await pushed(laptop, { readingSettings: [theme("night"), typeface, pageTurn] });

    expect((await pulled(phone)).readingSettings).toEqual(
      expect.arrayContaining([
        syncedSetting(theme("night"), laptop),
        syncedSetting(typeface, laptop),
        syncedSetting(pageTurn, laptop),
      ]),
    );
  });

  it("can be the Curl page-turn style, and reaches the other Device as pushed", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const curl = { setting: "pageTurn", value: "curl", updatedAt: TIME } as const;

    await pushed(laptop, { readingSettings: [curl] });

    expect((await pulled(phone)).readingSettings).toEqual([syncedSetting(curl, laptop)]);
  });

  it("keeps each Device's change to a different setting, whatever order they are pushed in", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const typeface: PushedReadingSetting = {
      setting: "typeface",
      value: "atkinson",
      updatedAt: TIME + 2 * MINUTE,
    };

    await pushed(phone, { readingSettings: [typeface] });
    await pushed(laptop, { readingSettings: [theme("day", TIME + MINUTE)] });

    const { readingSettings } = await pulled(phone);
    expect(readingSettings).toHaveLength(2);
    expect(readingSettings).toEqual(
      expect.arrayContaining([
        syncedSetting(typeface, phone),
        syncedSetting(theme("day", TIME + MINUTE), laptop),
      ]),
    );
  });

  it("keeps the newest change, answering an older push with the setting as kept", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);

    await pushed(phone, { readingSettings: [theme("night", TIME + 2 * MINUTE)] });
    const response = await pushed(laptop, { readingSettings: [theme("day", TIME + MINUTE)] });

    const kept = syncedSetting(theme("night", TIME + 2 * MINUTE), phone);
    expect(response.readingSettings).toEqual([kept]);
    expect((await pulled(laptop)).readingSettings).toEqual([kept]);
  });

  it("changed in the same millisecond on two Devices goes to the larger Device id", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);

    await pushed(laptop, { readingSettings: [theme("day")] });
    await pushed(phone, { readingSettings: [theme("night")] });

    const [winner, value] = laptop.deviceId > phone.deviceId ? [laptop, "day"] : [phone, "night"];
    expect((await pulled(laptop)).readingSettings).toEqual([
      { setting: "theme", value, updatedAt: TIME, deviceId: deviceIdOf(winner) },
    ]);
  });

  it("isn't logged again when the same change is pushed again", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const first = await pushed(laptop, { readingSettings: [theme("night")] });

    const again = await pushed(laptop, { readingSettings: [theme("night")] });

    expect(again.cursor).toBe(first.cursor);
    expect(again.readingSettings).toEqual([]);
  });

  it("is refused with a value Margin doesn't offer", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);

    const response = await push(laptop, {
      readingSettings: [{ setting: "theme", value: "sepia", updatedAt: TIME }],
    });

    expect(response.status).toBe(400);
  });

  it("belongs to its Account alone", async () => {
    const api = await startTestApi();
    const [laptop] = await twoDevices(api);
    const stranger = await signIn(api);

    await pushed(laptop, { readingSettings: [theme("night")] });

    expect((await pulled(stranger)).readingSettings).toEqual([]);
  });
});

describe("a Book's kind", () => {
  it("can be a PDF, and reaches the other Device as pushed", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const pdf = { ...book(), kind: "pdf" } as const;

    await pushed(laptop, { books: [pdf] });

    expect((await pulled(phone)).books).toEqual([synced(pdf, laptop)]);
  });

  it("is EPUB when a Device before kinds pushes a Book without one", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const epub = book();
    const { kind: _kind, ...withoutKind } = epub;

    expect((await push(laptop, { books: [withoutKind] })).status).toBe(200);

    expect((await pulled(phone)).books).toEqual([synced(epub, laptop)]);
  });

  it("is refused when it isn't one Margin knows", async () => {
    const api = await startTestApi();
    const device = await signIn(api);

    expect((await push(device, { books: [{ ...book(), kind: "djvu" }] })).status).toBe(400);
  });
});

describe("a location", () => {
  const AT = { kind: "pdf", page: 7, offset: 120 } as const;
  const SPAN = {
    kind: "pdf",
    start: { page: 7, offset: 120 },
    end: { page: 8, offset: 40 },
  } as const;

  function inPdf() {
    const pdf = book();
    return {
      pdf,
      atPage: { ...position(pdf.id), location: AT },
      marked: { ...highlight(pdf.id), location: SPAN },
      saved: { ...bookmark(pdf.id), location: AT },
    };
  }

  it("can be in a PDF, and reaches the other Device as pushed", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const { pdf, atPage, marked, saved } = inPdf();

    await pushed(laptop, {
      books: [pdf],
      readingPositions: [atPage],
      highlights: [marked],
      bookmarks: [saved],
    });
    const page = await pulled(phone);

    expect(page.readingPositions).toEqual([recorded(atPage, laptop)]);
    expect(page.highlights).toEqual([syncedHighlight(marked, laptop)]);
    expect(page.bookmarks).toEqual([saved]);
  });

  it("can be a bare CFI, as Devices before locations push it, and is pulled as an EPUB one with its CFI", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const epub = book();
    const atPage = position(epub.id);
    const marked = highlight(epub.id);
    const saved = bookmark(epub.id);
    const [atCfi, spanCfi] = ["epubcfi(/6/4!/4/2/1:4096)", "epubcfi(/6/4!/4/2,/1:10,/1:60)"];
    const bare = <T extends { location: unknown }>(record: T, cfi: string) => {
      const { location: _location, ...fields } = record;
      return { ...fields, cfi };
    };

    const response = await push(laptop, {
      books: [epub],
      readingPositions: [bare(atPage, atCfi)],
      highlights: [bare(marked, spanCfi)],
      bookmarks: [bare(saved, atCfi)],
    });
    const raw = await pull(phone, { since: "0" });
    const json: unknown = await raw.json();
    const page = PullResponse.parse(json);

    expect(response.status).toBe(200);
    expect(page.readingPositions).toEqual([recorded(atPage, laptop)]);
    expect(page.highlights).toEqual([syncedHighlight(marked, laptop)]);
    expect(page.bookmarks).toEqual([saved]);
    // Devices before locations read only the bare CFI.
    expect(json).toMatchObject({
      readingPositions: [{ cfi: atCfi }],
      highlights: [{ cfi: spanCfi }],
      bookmarks: [{ cfi: atCfi }],
    });
  });

  it("is refused when it isn't one Margin knows, or isn't whole", async () => {
    const api = await startTestApi();
    const device = await signIn(api);
    const { pdf, atPage, marked, saved } = inPdf();
    await pushed(device, { books: [pdf] });

    const refused = [
      { readingPositions: [{ ...atPage, location: { kind: "djvu", page: 7 } }] },
      { readingPositions: [{ ...atPage, location: { ...AT, page: 0 } }] },
      { highlights: [{ ...marked, location: AT }] },
      { bookmarks: [{ ...saved, location: { ...AT, offset: -1 } }] },
      { bookmarks: [{ ...saved, location: { kind: "epub", cfi: "" } }] },
    ];
    for (const body of refused) expect((await push(device, body)).status).toBe(400);
  });

  it("in a PDF stays as pushed when a Device later pushes other changes to its Book", async () => {
    const api = await startTestApi();
    const [laptop, phone] = await twoDevices(api);
    const { pdf, atPage, marked, saved } = inPdf();
    await pushed(laptop, {
      books: [pdf],
      readingPositions: [atPage],
      highlights: [marked],
      bookmarks: [saved],
    });

    await pushed(phone, {
      bookChanges: [favorite({ bookId: pdf.id, value: true, updatedAt: TIME + MINUTE })],
      highlightChanges: [
        colour({ highlightId: marked.id, value: "PINK", updatedAt: TIME + MINUTE }),
      ],
    });
    const page = await pulled(laptop);

    expect(page.readingPositions).toEqual([recorded(atPage, laptop)]);
    expect(page.highlights.map(({ location }) => location)).toEqual([SPAN]);
    expect(page.bookmarks).toEqual([saved]);
  });
});
