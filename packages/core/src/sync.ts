import { z } from "zod";
import type { ApiSession, AuthorizedResponse } from "./account";
import { DeviceId } from "./api/auth";
import {
  BOOK_TEXT_LIMIT,
  isNewerChange,
  PullResponse,
  PushedBook,
  PushedReadingPosition,
  PushResponse,
  START_CURSOR,
  SYNC_PATH,
  SyncCursor,
  type BookIdChange,
  type ChangeStamp,
  type PushedBookChange,
  type PushRequest,
  type SyncedBook,
  type SyncedBookStatus,
  type SyncedReadingPosition,
} from "./api/sync";
import { generatedCover } from "./book";
import type { Library } from "./library";
import { isSent, type PendingChange } from "./pending-changes";
import {
  changeBookId,
  tablesNamingBooks,
  type BookField,
  type BookRecord,
  type FieldChange,
  type MadeOn,
  type MarginDatabase,
  type ReadingPositionRecord,
  type WriteQueue,
} from "./storage";

/** How a run of Sync ended. */
export type SyncOutcome =
  /** Every change made here was sent, and every change on the Account's other Devices received. */
  | { status: "synced" }
  /** This Device isn't signed in, or was signed out (elsewhere) during the run. */
  | { status: "signed-out" }
  /** The API couldn't be reached; changes made here wait until it can. */
  | { status: "offline" }
  /** The API failed, or answered with something it shouldn't have; Sync tries again later. */
  | { status: "failed" };

/** Something Sync changed on this Device, for views showing it to update. */
export type SyncedChange =
  /** A Book another Device has, now known here (Not on this Device until its file is imported). */
  | { kind: "book-added"; bookId: string }
  /** A Book here took the id the Account knows it by: the same file imported on another Device. */
  | { kind: "book-id-changed"; from: string; to: string }
  /** A Book's Favorite or Book status, changed on another Device. */
  | { kind: "book-changed"; bookId: string }
  /** A Book's Reading position, recorded on another Device. */
  | { kind: "reading-position"; bookId: string; cfi: string };

/** How soon a change made here should be sent. */
export type Urgency =
  /** At once. */
  | "now"
  /** Within a second, together with the changes after it (Page turns come quickly). */
  | "soon";

/** The Sync part of the Library, and what the Library tells it. */
export type SyncEngine = Pick<Library, "syncNow" | "onSyncedChanges"> & {
  /** A change that syncs was made here. */
  changed(urgency: Urgency): void;
  stop(): void;
};

/** How far Sync has got for the Device signed in here: settings key "sync". */
const SyncState = z.object({ deviceId: DeviceId, cursor: SyncCursor });
type SyncState = z.infer<typeof SyncState>;

/** How often a visible tab asks for the Account's changes (ms). */
const POLL_INTERVAL = 5_000;

/** Reading positions are sent at most this often (ms): Page turns come quickly. */
const POSITION_PUSH_INTERVAL = 1_000;

/** The most outbox entries one push sends. */
const PUSH_BATCH = 200;

/** One outbox entry and the records that send it. */
interface PushUnit {
  seq: number;
  request: PushRequest;
}

/**
 * Sync for one library: pushes its outbox and pulls the Account's changes
 * since its cursor, each applied in one transaction. Runs when a change is
 * made here, every 5 s while the tab is visible, and when the window regains
 * focus or the network returns; never in a hidden tab.
 */
export function startSync({
  db,
  name,
  session,
  onAccountChange,
  write,
}: {
  db: MarginDatabase;
  /** The library's storage name: tabs of one library take turns syncing. */
  name: string;
  session: ApiSession;
  onAccountChange: (listener: (signedIn: boolean) => void) => () => void;
  write: WriteQueue;
}): SyncEngine {
  const listeners = new Set<(changes: readonly SyncedChange[]) => void>();
  let stopped = false;
  let lastStarted = 0;
  let positionPush: ReturnType<typeof setTimeout> | undefined;
  // One run at a time, and at most one waiting: asking while one waits joins it.
  let running: Promise<unknown> = Promise.resolve();
  let waiting: Promise<SyncOutcome> | null = null;

  function notify(changes: readonly SyncedChange[]): void {
    if (changes.length === 0) return;
    for (const listener of listeners) listener(changes);
  }

  function syncNow(): Promise<SyncOutcome> {
    if (waiting) return waiting;
    const run = running.then(() => {
      waiting = null;
      if (stopped) return { status: "signed-out" } satisfies SyncOutcome;
      lastStarted = Date.now();
      return inTurn({ name, task: runOnce }).catch((): SyncOutcome => ({ status: "failed" }));
    });
    waiting = run;
    running = run;
    return run;
  }

  /** Sync in the background, when signed in; the outcome shows next time. */
  function syncLater(): void {
    if (stopped || session.deviceId() === null) return;
    void syncNow();
  }

  async function runOnce(): Promise<SyncOutcome> {
    const deviceId = session.deviceId();
    if (deviceId === null) return { status: "signed-out" };
    const state = await write(() => syncStateFor({ db, deviceId }));
    const pushed = await pushAll(deviceId);
    // Changes from other Devices still arrive when the API fails a push.
    if (pushed.status === "signed-out" || pushed.status === "offline") return pushed;
    const pulled = await pullAll({ deviceId, since: state.cursor });
    return pulled.status === "synced" ? pushed : pulled;
  }

  /** Send the outbox's changes that sync, a batch at a time. */
  async function pushAll(deviceId: DeviceId): Promise<SyncOutcome> {
    for (;;) {
      const units = await write(() => nextUnits(db));
      if (units.length === 0) return { status: "synced" };
      const sent = await push({ deviceId, units });
      if (sent.status !== "synced") return sent;
    }
  }

  /**
   * Push outbox entries in one request. When the API refuses it (a record it
   * will never take), each entry is pushed on its own, and one the API
   * refuses alone leaves the outbox: its record stays on this Device, unsent,
   * and the rest sync.
   */
  async function push({
    deviceId,
    units,
  }: {
    deviceId: DeviceId;
    units: readonly PushUnit[];
  }): Promise<SyncOutcome> {
    const answer = await session.request({
      method: "POST",
      path: SYNC_PATH,
      body: mergedRequest(units),
    });
    if (isRefusal(answer)) {
      if (units.length === 1) {
        await write(() => db.outbox.bulkDelete(units.map(({ seq }) => seq)));
        return { status: "synced" };
      }
      for (const unit of units) {
        const sent = await push({ deviceId, units: [unit] });
        if (sent.status !== "synced") return sent;
      }
      return { status: "synced" };
    }
    const response = await readAnswer({ answer, schema: PushResponse });
    if (response.status !== "read") return response.outcome;
    const changes = await write(() =>
      db.transaction("rw", tablesNamingBooks(db), async () => {
        const applied = await applyFromServer({
          db,
          deviceId,
          bookIds: response.value.bookIds,
          books: response.value.books,
          positions: response.value.readingPositions,
        });
        await db.outbox.bulkDelete(units.map(({ seq }) => seq));
        return applied;
      }),
    );
    notify(changes);
    return { status: "synced" };
  }

  /** Receive the Account's changes after `since`, a page at a time. */
  async function pullAll({
    deviceId,
    since,
  }: {
    deviceId: DeviceId;
    since: SyncCursor;
  }): Promise<SyncOutcome> {
    for (let cursor = since; ;) {
      const answer = await session.request({ method: "GET", path: `${SYNC_PATH}?since=${cursor}` });
      const page = await readAnswer({ answer, schema: PullResponse });
      if (page.status !== "read") return page.outcome;
      const changes = await write(() =>
        db.transaction("rw", [db.settings, ...tablesNamingBooks(db)], async () => {
          // Signed in again while this page was on its way: it is the old Device's.
          if ((await storedSyncState(db))?.deviceId !== deviceId) return null;
          const applied = await applyFromServer({
            db,
            deviceId,
            bookIds: [],
            books: page.value.books,
            positions: page.value.readingPositions,
          });
          await db.settings.put({
            key: "sync",
            value: { deviceId, cursor: page.value.cursor } satisfies SyncState,
          });
          return applied;
        }),
      );
      if (changes === null) return { status: "signed-out" };
      notify(changes);
      if (!page.value.more) return { status: "synced" };
      cursor = page.value.cursor;
    }
  }

  const onVisible = () => {
    if (document.visibilityState === "visible") syncLater();
  };
  const poll = setInterval(onVisible, POLL_INTERVAL);
  window.addEventListener("focus", syncLater);
  window.addEventListener("online", syncLater);
  document.addEventListener("visibilitychange", onVisible);
  const stopFollowing = onAccountChange((signedIn) => {
    if (signedIn) syncLater();
  });

  return {
    syncNow,
    changed(urgency) {
      if (urgency === "now") return syncLater();
      if (positionPush !== undefined) return;
      positionPush = setTimeout(
        () => {
          positionPush = undefined;
          syncLater();
        },
        Math.max(0, lastStarted + POSITION_PUSH_INTERVAL - Date.now()),
      );
    },
    onSyncedChanges(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      stopped = true;
      clearInterval(poll);
      clearTimeout(positionPush);
      window.removeEventListener("focus", syncLater);
      window.removeEventListener("online", syncLater);
      document.removeEventListener("visibilitychange", onVisible);
      stopFollowing();
      listeners.clear();
    },
  };
}

/** Run `task` when no other tab of this library is syncing. */
async function inTurn<T>({ name, task }: { name: string; task: () => Promise<T> }): Promise<T> {
  // Without Web Locks (older browsers), tabs sync as they please: every step is safe to repeat.
  if (typeof navigator.locks === "undefined") return task();
  return navigator.locks.request(`margin-sync:${name}`, task);
}

/** Whether the API refused a push as one it will never take, however often it is sent. */
function isRefusal(answer: AuthorizedResponse): boolean {
  return (
    answer.status === "answered" &&
    (answer.response.status === 400 || answer.response.status === 409)
  );
}

/** An API answer read with `schema`, or how the run ends instead. */
async function readAnswer<Schema extends z.ZodType>({
  answer,
  schema,
}: {
  answer: AuthorizedResponse;
  schema: Schema;
}): Promise<
  { status: "read"; value: z.infer<Schema> } | { status: "ended"; outcome: SyncOutcome }
> {
  switch (answer.status) {
    case "signed-out":
      return { status: "ended", outcome: { status: "signed-out" } };
    case "unreachable":
      return { status: "ended", outcome: { status: "offline" } };
    case "answered": {
      if (!answer.response.ok) return { status: "ended", outcome: { status: "failed" } };
      const value = schema.safeParse(await answer.response.json().catch(() => null));
      return value.success
        ? { status: "read", value: value.data }
        : { status: "ended", outcome: { status: "failed" } };
    }
    default: {
      const _exhaustive: never = answer;
      return _exhaustive;
    }
  }
}

async function storedSyncState(db: MarginDatabase): Promise<SyncState | null> {
  const stored = SyncState.safeParse((await db.settings.get("sync"))?.value);
  return stored.success ? stored.data : null;
}

/**
 * How far Sync has got for the Device signed in here. A Device new to Sync
 * (the first sign-in, or signed in again) starts pulling from the beginning,
 * and first sends what was made here: every Book imported here with the
 * changes made here to its Favorite and Book status, and every Reading
 * position recorded here, so a library kept before signing in merges into
 * the Account's. What came from another Device (perhaps on another Account)
 * isn't sent.
 */
async function syncStateFor({
  db,
  deviceId,
}: {
  db: MarginDatabase;
  deviceId: DeviceId;
}): Promise<SyncState> {
  return db.transaction("rw", [db.settings, db.books, db.readingPositions, db.outbox], async () => {
    const state = await storedSyncState(db);
    if (state?.deviceId === deviceId) return state;
    const at = Date.now();
    const [books, positions] = await Promise.all([
      db.books.filter((book) => book.presence.kind !== "elsewhere").toArray(),
      db.readingPositions
        .filter((position) => position.recordedOn.kind === "this-device")
        .primaryKeys(),
    ]);
    await db.outbox.bulkAdd([
      ...books.flatMap(({ id, fieldChanges }): PendingChange[] => [
        { entity: "book", id, kind: "put", at },
        ...BOOK_FIELDS.flatMap((field): PendingChange[] =>
          isChangedHere(fieldChanges[field]) ? [{ entity: "book", id, kind: field, at }] : [],
        ),
      ]),
      ...positions.map((id): PendingChange => ({ entity: "readingPosition", id, kind: "put", at })),
    ]);
    const fresh: SyncState = { deviceId, cursor: START_CURSOR };
    await db.settings.put({ key: "sync", value: fresh });
    return fresh;
  });
}

/** The next outbox entries that sync, each with the records that send it. */
async function nextUnits(db: MarginDatabase): Promise<PushUnit[]> {
  return db.transaction("r", [db.outbox, db.books, db.readingPositions], async () => {
    const entries = await db.outbox.orderBy("seq").filter(isSent).limit(PUSH_BATCH).toArray();
    return Promise.all(
      entries.map(async (entry): Promise<PushUnit> => {
        const request: PushRequest = { books: [], bookChanges: [], readingPositions: [] };
        // A change goes with its Book, so the API always knows which Book it is for.
        const book = await db.books.get(entry.id);
        const pushedBook = book ? pushedBookOf(book) : null;
        if (!book || !pushedBook) return { seq: entry.seq, request };
        request.books.push(pushedBook);
        if (entry.entity === "readingPosition") {
          const position = await db.readingPositions.get(entry.id);
          const pushed = position ? PushedReadingPosition.safeParse(position) : null;
          if (pushed?.success) request.readingPositions.push(pushed.data);
        } else if (entry.entity === "book" && entry.kind !== "put") {
          const change = bookChangeOf({ book, field: entry.kind });
          if (change) request.bookChanges.push(change);
        }
        return { seq: entry.seq, request };
      }),
    );
  });
}

/**
 * A Book as it is pushed: titles, authors and languages longer than the API
 * takes cut short. Null only for a record this Library never makes (an id
 * that isn't a UUID, a content hash that isn't SHA-256), which can't sync.
 */
function pushedBookOf(book: BookRecord): PushedBook | null {
  const cut = (text: string) => text.slice(0, BOOK_TEXT_LIMIT);
  const synced = PushedBook.safeParse({
    ...book,
    title: cut(book.title),
    author: book.author === null ? null : cut(book.author),
    language: book.language === null ? null : cut(book.language),
  });
  return synced.success ? synced.data : null;
}

/** The fields of a Book that sync field by field. */
const BOOK_FIELDS = ["favorite", "status"] as const satisfies readonly BookField[];

/** Whether a field was changed here since import, so it is this Device's to send. */
function isChangedHere(change: FieldChange): boolean {
  return change.madeOn.kind === "this-device" && change.at > 0;
}

/**
 * The change a Book's field holds, as it is pushed; null when it is
 * unchanged since import, or was changed on another Device, which sent it.
 */
function bookChangeOf({
  book,
  field,
}: {
  book: BookRecord;
  field: BookField;
}): PushedBookChange | null {
  const change = book.fieldChanges[field];
  if (!isChangedHere(change)) return null;
  const { at } = change;
  switch (field) {
    case "favorite":
      return { bookId: book.id, field, value: book.favorite, updatedAt: at };
    case "status":
      return { bookId: book.id, field, value: syncedStatusOf({ book, at }), updatedAt: at };
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
}

/** A Book's status as it syncs; Finished without a finished time was finished when it changed. */
function syncedStatusOf({ book, at }: { book: BookRecord; at: number }): SyncedBookStatus {
  switch (book.status) {
    case "NEW":
    case "READING":
      return { status: book.status };
    case "FINISHED":
      return { status: book.status, finishedAt: book.finishedAt ?? at };
    default: {
      const _exhaustive: never = book.status;
      return _exhaustive;
    }
  }
}

/** One push of several units' records, each record (and each Book's field) once. */
function mergedRequest(units: readonly PushUnit[]): PushRequest {
  const books = new Map<string, PushedBook>();
  const changes = new Map<string, PushedBookChange>();
  const positions = new Map<string, PushRequest["readingPositions"][number]>();
  for (const { request } of units) {
    for (const book of request.books) books.set(book.id, book);
    for (const change of request.bookChanges)
      changes.set(`${change.bookId}/${change.field}`, change);
    for (const position of request.readingPositions) positions.set(position.bookId, position);
  }
  return {
    books: [...books.values()],
    bookChanges: [...changes.values()],
    readingPositions: [...positions.values()],
  };
}

/**
 * Apply what the API answered: Books taking the ids the Account keeps them
 * by, Books from other Devices with their fields newer than the ones here,
 * and Reading positions newer than the ones here. Call inside one
 * transaction over the tables naming Books.
 */
async function applyFromServer({
  db,
  deviceId,
  bookIds,
  books,
  positions,
}: {
  db: MarginDatabase;
  deviceId: DeviceId;
  bookIds: readonly BookIdChange[];
  books: readonly SyncedBook[];
  positions: readonly SyncedReadingPosition[];
}): Promise<SyncedChange[]> {
  const applied: SyncedChange[] = [];
  for (const { pushed, kept } of bookIds) {
    applied.push(...(await renameBook({ db, from: pushed, to: kept })));
  }
  for (const book of books) applied.push(...(await applyBook({ db, book, deviceId })));
  for (const position of positions) {
    applied.push(...(await applyPosition({ db, position, deviceId })));
  }
  return applied;
}

async function renameBook({
  db,
  from,
  to,
}: {
  db: MarginDatabase;
  from: string;
  to: string;
}): Promise<SyncedChange[]> {
  return (await changeBookId({ db, from, to })) ? [{ kind: "book-id-changed", from, to }] : [];
}

/**
 * Keep a Book as the API has it: known here by its file under another id, it
 * first takes the Account's id; known here, each of its fields newer than
 * the one here replaces it; else it is Not on this Device until its file is
 * imported here.
 */
async function applyBook({
  db,
  book,
  deviceId,
}: {
  db: MarginDatabase;
  book: SyncedBook;
  /** This Device's id, for changes made here. */
  deviceId: DeviceId;
}): Promise<SyncedChange[]> {
  const applied: SyncedChange[] = [];
  if (!(await db.books.get(book.id))) {
    const byFile = await db.books.where("contentHash").equals(book.contentHash).first();
    if (byFile) applied.push(...(await renameBook({ db, from: byFile.id, to: book.id })));
  }
  const local = await db.books.get(book.id);
  if (!local) {
    await db.books.add(newBookRecord({ book, deviceId }));
    return [...applied, { kind: "book-added", bookId: book.id }];
  }
  const updated = withNewerFields({ local, book, deviceId });
  if (!updated) return applied;
  await db.books.put(updated);
  return [...applied, { kind: "book-changed", bookId: book.id }];
}

/** A Book from another Device as it is kept here: Not on this Device. */
function newBookRecord({ book, deviceId }: { book: SyncedBook; deviceId: DeviceId }): BookRecord {
  const { favorite, status, ...facts } = book;
  return {
    ...facts,
    cover: generatedCover(book.contentHash),
    coverType: null,
    ...statusFields(status.value),
    favorite: favorite.value,
    lastOpenedAt: null,
    updatedAt: Date.now(),
    fieldChanges: {
      favorite: fieldChangeOf({ stamp: favorite, deviceId }),
      status: fieldChangeOf({ stamp: status, deviceId }),
    },
    presence: { kind: "elsewhere" },
  };
}

/** A Book here with each of the API's fields that is newer, or null when none is. */
function withNewerFields({
  local,
  book,
  deviceId,
}: {
  local: BookRecord;
  book: SyncedBook;
  deviceId: DeviceId;
}): BookRecord | null {
  const isNewer = (field: BookField) =>
    isNewerChange({
      change: book[field],
      than: stampOf({ change: local.fieldChanges[field], deviceId }),
    });
  const favorite = isNewer("favorite");
  const status = isNewer("status");
  if (!favorite && !status) return null;
  return {
    ...local,
    ...(favorite ? { favorite: book.favorite.value } : {}),
    ...(status ? statusFields(book.status.value) : {}),
    updatedAt: Date.now(),
    fieldChanges: {
      favorite: favorite
        ? fieldChangeOf({ stamp: book.favorite, deviceId })
        : local.fieldChanges.favorite,
      status: status ? fieldChangeOf({ stamp: book.status, deviceId }) : local.fieldChanges.status,
    },
  };
}

/** A synced Book status as a Book record keeps it. */
function statusFields(value: SyncedBookStatus): Pick<BookRecord, "status" | "finishedAt"> {
  switch (value.status) {
    case "NEW":
    case "READING":
      return { status: value.status, finishedAt: null };
    case "FINISHED":
      return { status: value.status, finishedAt: value.finishedAt };
    default: {
      const _exhaustive: never = value;
      return _exhaustive;
    }
  }
}

/** A change from the API as a Book record keeps it. */
function fieldChangeOf({
  stamp,
  deviceId,
}: {
  stamp: ChangeStamp;
  deviceId: DeviceId;
}): FieldChange {
  return { at: stamp.updatedAt, madeOn: madeOnOf({ madeBy: stamp.deviceId, deviceId }) };
}

/** Which Device a change was made on, as this Device (`deviceId`) keeps it. */
function madeOnOf({ madeBy, deviceId }: { madeBy: DeviceId; deviceId: DeviceId }): MadeOn {
  return madeBy === deviceId ? { kind: "this-device" } : { kind: "other-device", deviceId: madeBy };
}

/** When, and on which Device, a change to a Book here was made. */
function stampOf({ change, deviceId }: { change: FieldChange; deviceId: DeviceId }): ChangeStamp {
  const { madeOn } = change;
  switch (madeOn.kind) {
    case "this-device":
      return { updatedAt: change.at, deviceId };
    case "other-device":
      return { updatedAt: change.at, deviceId: madeOn.deviceId };
    default: {
      const _exhaustive: never = madeOn;
      return _exhaustive;
    }
  }
}

/** Keep a Reading position from the API when it is newer than the one here. */
async function applyPosition({
  db,
  position,
  deviceId,
}: {
  db: MarginDatabase;
  position: SyncedReadingPosition;
  /** This Device's id, for positions recorded here. */
  deviceId: DeviceId;
}): Promise<SyncedChange[]> {
  const local = await db.readingPositions.get(position.bookId);
  if (local && !isNewerChange({ change: position, than: positionStampOf({ local, deviceId }) })) {
    return [];
  }
  const { bookId, cfi, chapter, page, fraction, updatedAt } = position;
  await db.readingPositions.put({
    bookId,
    cfi,
    chapter,
    page,
    fraction,
    updatedAt,
    recordedOn:
      position.deviceId === deviceId
        ? { kind: "this-device" }
        : { kind: "other-device", deviceId: position.deviceId, deviceKind: position.deviceKind },
  });
  return [{ kind: "reading-position", bookId, cfi }];
}

/** When, and on which Device, a Reading position here was recorded. */
function positionStampOf({
  local,
  deviceId,
}: {
  local: ReadingPositionRecord;
  /** This Device's id. */
  deviceId: DeviceId;
}): ChangeStamp {
  const { recordedOn } = local;
  switch (recordedOn.kind) {
    case "this-device":
      return { updatedAt: local.updatedAt, deviceId };
    case "other-device":
      return { updatedAt: local.updatedAt, deviceId: recordedOn.deviceId };
    default: {
      const _exhaustive: never = recordedOn;
      return _exhaustive;
    }
  }
}
