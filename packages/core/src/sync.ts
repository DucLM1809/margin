import { z } from "zod";
import type { ApiSession, AuthorizedResponse } from "./account";
import {
  isNewerPosition,
  PullResponse,
  PushedReadingPosition,
  PushResponse,
  START_CURSOR,
  SYNC_PATH,
  SyncCursor,
  SyncedBook,
  type BookIdChange,
  type PushRequest,
  type SyncedReadingPosition,
} from "./api/sync";
import { generatedCover } from "./book";
import type { PendingChange } from "./pending-changes";
import type { BookRecord, MarginDatabase, OutboxRecord } from "./storage";

/** How a run of Sync ended. */
export type SyncOutcome =
  /** Every change made here was sent, and every change on the Account's other Devices received. */
  | { status: "synced" }
  /** This Device isn't signed in, or was signed out (elsewhere) during the run. */
  | { status: "signed-out" }
  /** The API couldn't be reached; changes made here wait until it can. */
  | { status: "offline" }
  /** The API answered with something it shouldn't have; Sync tries again later. */
  | { status: "failed" };

/** Something Sync changed on this Device, for views showing it to update. */
export type SyncedChange =
  /** A Book another Device has, now known here (Not on this Device until its file is imported). */
  | { kind: "book-added"; bookId: string }
  /** A Book here took the id the Account knows it by: the same file imported on another Device. */
  | { kind: "book-id-changed"; from: string; to: string }
  /** A Book's Reading position, recorded on another Device. */
  | { kind: "reading-position"; bookId: string; cfi: string };

/** How soon a change made here should be sent. */
export type Urgency =
  /** At once. */
  | "now"
  /** Within a second, together with the changes after it (Page turns come quickly). */
  | "soon";

/** The Sync part of the Library. */
export interface SyncEngine {
  /** Send the changes made here and receive the Account's others, after any run under way. */
  syncNow(): Promise<SyncOutcome>;
  /** A change that syncs was made here. */
  changed(urgency: Urgency): void;
  onSyncedChanges(listener: (changes: readonly SyncedChange[]) => void): () => void;
  stop(): void;
}

/** How far Sync has got for the Device signed in here: settings key "sync". */
const SyncState = z.object({ deviceId: z.uuid(), cursor: SyncCursor });
type SyncState = z.infer<typeof SyncState>;

/** How often a visible tab asks for the Account's changes (ms). */
const POLL_INTERVAL = 5_000;

/** Reading positions are sent at most this often (ms). */
const COALESCE = 1_000;

/** The most outbox entries one push sends. */
const PUSH_BATCH = 200;

/** The changes this slice of Sync sends; the others wait in the outbox for theirs. */
function isSynced(change: PendingChange): boolean {
  switch (change.entity) {
    case "book":
    case "readingPosition":
      return change.kind === "put";
    case "bookmark":
    case "highlight":
      return false;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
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
  write: <T>(change: () => Promise<T>) => Promise<T>;
}): SyncEngine {
  const listeners = new Set<(changes: readonly SyncedChange[]) => void>();
  let stopped = false;
  let lastStarted = 0;
  let soon: ReturnType<typeof setTimeout> | undefined;
  // One run at a time, and at most one waiting: asking while one waits joins it.
  let running: Promise<unknown> = Promise.resolve();
  let waiting: Promise<SyncOutcome> | null = null;

  function tell(changes: readonly SyncedChange[]): void {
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
    const state = await write(() => prepare({ db, deviceId }));
    const pushed = await pushAll(deviceId);
    if (pushed.status !== "synced") return pushed;
    return pullAll({ deviceId, since: state.cursor });
  }

  /** Send the outbox's changes that sync, a batch at a time. */
  async function pushAll(deviceId: string): Promise<SyncOutcome> {
    for (;;) {
      const batch = await write(() => nextBatch(db));
      if (!batch) return { status: "synced" };
      const answer = await session.request({
        path: SYNC_PATH,
        method: "POST",
        body: batch.request,
      });
      const response = await parsed({ answer, schema: PushResponse });
      if (response.status !== "parsed") return response.outcome;
      const changes = await write(() =>
        db.transaction(
          "rw",
          [db.books, db.bookTexts, db.readingPositions, db.bookmarks, db.highlights, db.outbox],
          async () => {
            const applied = await applyBookIds({ db, changes: response.value.bookIds });
            for (const position of response.value.readingPositions) {
              applied.push(...(await applyPosition({ db, position, deviceId })));
            }
            await db.outbox.bulkDelete(batch.seqs);
            return applied;
          },
        ),
      );
      tell(changes);
    }
  }

  /** Receive the Account's changes after `since`, a page at a time. */
  async function pullAll({
    deviceId,
    since,
  }: {
    deviceId: string;
    since: SyncCursor;
  }): Promise<SyncOutcome> {
    for (let cursor = since; ;) {
      const answer = await session.request({ path: `${SYNC_PATH}?since=${cursor}`, method: "GET" });
      const page = await parsed({ answer, schema: PullResponse });
      if (page.status !== "parsed") return page.outcome;
      const changes = await write(() =>
        db.transaction(
          "rw",
          [
            db.settings,
            db.books,
            db.bookTexts,
            db.readingPositions,
            db.bookmarks,
            db.highlights,
            db.outbox,
          ],
          async () => {
            // Signed in again while this page was on its way: it is the old Device's.
            if ((await syncState(db))?.deviceId !== deviceId) return null;
            const applied: SyncedChange[] = [];
            for (const book of page.value.books) applied.push(...(await applyBook({ db, book })));
            for (const position of page.value.readingPositions) {
              applied.push(...(await applyPosition({ db, position, deviceId })));
            }
            await db.settings.put({
              key: "sync",
              value: { deviceId, cursor: page.value.cursor } satisfies SyncState,
            });
            return applied;
          },
        ),
      );
      if (changes === null) return { status: "signed-out" };
      tell(changes);
      if (!page.value.more) return { status: "synced" };
      cursor = page.value.cursor;
    }
  }

  const poll = setInterval(() => {
    if (document.visibilityState === "visible") syncLater();
  }, POLL_INTERVAL);
  const onVisible = () => {
    if (document.visibilityState === "visible") syncLater();
  };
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
      if (soon !== undefined) return;
      soon = setTimeout(
        () => {
          soon = undefined;
          syncLater();
        },
        Math.max(0, lastStarted + COALESCE - Date.now()),
      );
    },
    onSyncedChanges(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop() {
      stopped = true;
      clearInterval(poll);
      clearTimeout(soon);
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

/** An API answer parsed with `schema`, or how the run ends instead. */
async function parsed<Schema extends z.ZodType>({
  answer,
  schema,
}: {
  answer: AuthorizedResponse;
  schema: Schema;
}): Promise<
  { status: "parsed"; value: z.infer<Schema> } | { status: "ended"; outcome: SyncOutcome }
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
        ? { status: "parsed", value: value.data }
        : { status: "ended", outcome: { status: "failed" } };
    }
    default: {
      const _exhaustive: never = answer;
      return _exhaustive;
    }
  }
}

async function syncState(db: MarginDatabase): Promise<SyncState | null> {
  const parsedState = SyncState.safeParse((await db.settings.get("sync"))?.value);
  return parsedState.success ? parsedState.data : null;
}

/**
 * How far Sync has got for the Device signed in here. A Device new to Sync
 * (the first sign-in, or signed in again) starts pulling from the beginning,
 * and first sends every Book and Reading position already here, so a library
 * kept before signing in merges into the Account's.
 */
async function prepare({
  db,
  deviceId,
}: {
  db: MarginDatabase;
  deviceId: string;
}): Promise<SyncState> {
  return db.transaction("rw", [db.settings, db.books, db.readingPositions, db.outbox], async () => {
    const state = await syncState(db);
    if (state?.deviceId === deviceId) return state;
    const at = Date.now();
    const [bookIds, positionIds] = await Promise.all([
      db.books.toCollection().primaryKeys(),
      db.readingPositions.toCollection().primaryKeys(),
    ]);
    await db.outbox.bulkAdd([
      ...bookIds.map((id): PendingChange => ({ entity: "book", id, kind: "put", at })),
      ...positionIds.map((id): PendingChange => ({
        entity: "readingPosition",
        id,
        kind: "put",
        at,
      })),
    ]);
    const fresh: SyncState = { deviceId, cursor: START_CURSOR };
    await db.settings.put({ key: "sync", value: fresh });
    return fresh;
  });
}

/** The next outbox entries that sync, as a push, and which entries it sends; null when none wait. */
async function nextBatch(
  db: MarginDatabase,
): Promise<{ request: PushRequest; seqs: number[] } | null> {
  const entries: OutboxRecord[] = await db.transaction("r", db.outbox, () =>
    db.outbox.orderBy("seq").filter(isSynced).limit(PUSH_BATCH).toArray(),
  );
  if (entries.length === 0) return null;
  const positionIds = unique(
    entries.flatMap((entry) => (entry.entity === "readingPosition" ? [entry.id] : [])),
  );
  // A Reading position goes with its Book, so the API always knows which Book it is for.
  const bookIds = unique([
    ...entries.flatMap((entry) => (entry.entity === "book" ? [entry.id] : [])),
    ...positionIds,
  ]);
  const [books, positions] = await db.transaction("r", db.books, db.readingPositions, () =>
    Promise.all([db.books.bulkGet(bookIds), db.readingPositions.bulkGet(positionIds)]),
  );
  // Records that aren't whole can't be sent; their entries go all the same.
  const pushedBooks = books.flatMap((book) => {
    const synced = book ? SyncedBook.safeParse(book) : null;
    return synced?.success ? [synced.data] : [];
  });
  const sendable = new Set(pushedBooks.map(({ id }) => id));
  const pushedPositions = positions.flatMap((position) => {
    const synced = position ? PushedReadingPosition.safeParse(position) : null;
    return synced?.success && sendable.has(synced.data.bookId) ? [synced.data] : [];
  });
  return {
    request: { books: pushedBooks, readingPositions: pushedPositions },
    seqs: entries.map(({ seq }) => seq),
  };
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/** Give each Book pushed under one id the id the Account keeps it by. */
async function applyBookIds({
  db,
  changes,
}: {
  db: MarginDatabase;
  changes: readonly BookIdChange[];
}): Promise<SyncedChange[]> {
  const applied: SyncedChange[] = [];
  for (const { pushed, kept } of changes) {
    if (await changeBookId({ db, from: pushed, to: kept })) {
      applied.push({ kind: "book-id-changed", from: pushed, to: kept });
    }
  }
  return applied;
}

/**
 * Keep a Book another Device pushed: known here already by its id, nothing
 * changes; known by its file under another id, it takes the Account's id; else
 * it is Not on this Device until its file is imported here.
 */
async function applyBook({
  db,
  book,
}: {
  db: MarginDatabase;
  book: SyncedBook;
}): Promise<SyncedChange[]> {
  if (await db.books.get(book.id)) return [];
  const local = await db.books.where("contentHash").equals(book.contentHash).first();
  if (local) {
    return (await changeBookId({ db, from: local.id, to: book.id }))
      ? [{ kind: "book-id-changed", from: local.id, to: book.id }]
      : [];
  }
  const now = Date.now();
  const record: BookRecord = {
    ...book,
    cover: generatedCover(book.contentHash),
    coverType: null,
    status: "NEW",
    favorite: false,
    lastOpenedAt: null,
    finishedAt: null,
    updatedAt: now,
    // Older than any change made here, until Book status and Favorites sync.
    fieldTimes: { favorite: 0, status: 0 },
    // Not on this Device: there is no file here; importing it brings the Book back.
    removedAt: now,
  };
  await db.books.add(record);
  return [{ kind: "book-added", bookId: book.id }];
}

/** Keep a Reading position from another Device (or the API's answer) when it is newer than the one here. */
async function applyPosition({
  db,
  position,
  deviceId,
}: {
  db: MarginDatabase;
  position: SyncedReadingPosition;
  /** This Device's id, for positions recorded here. */
  deviceId: string;
}): Promise<SyncedChange[]> {
  const local = await db.readingPositions.get(position.bookId);
  if (
    local &&
    !isNewerPosition({ position, than: { ...local, deviceId: local.deviceId ?? deviceId } })
  ) {
    return [];
  }
  const { bookId, cfi, chapter, page, fraction, updatedAt } = position;
  // Recorded here before: kept as recorded here.
  const by = position.deviceId === deviceId ? null : position.deviceId;
  await db.readingPositions.put({ bookId, cfi, chapter, page, fraction, updatedAt, deviceId: by });
  return [{ kind: "reading-position", bookId, cfi }];
}

/**
 * Give a Book a new id in every record that names it (its text, Reading
 * position, Bookmarks, Highlights and changes waiting to sync); call inside
 * one transaction over them all. False when there is no Book `from`, or a
 * Book `to` is here already.
 */
async function changeBookId({
  db,
  from,
  to,
}: {
  db: MarginDatabase;
  from: string;
  to: string;
}): Promise<boolean> {
  const [book, taken] = await Promise.all([db.books.get(from), db.books.get(to)]);
  if (!book || taken) return false;
  await db.books.delete(from);
  await db.books.add({ ...book, id: to });
  const text = await db.bookTexts.get(from);
  if (text) {
    await db.bookTexts.delete(from);
    await db.bookTexts.put({ ...text, bookId: to });
  }
  const position = await db.readingPositions.get(from);
  if (position) {
    await db.readingPositions.delete(from);
    await db.readingPositions.put({ ...position, bookId: to });
  }
  await db.bookmarks.where("bookId").equals(from).modify({ bookId: to });
  await db.highlights.where("bookId").equals(from).modify({ bookId: to });
  await db.outbox
    .filter(
      (change) =>
        (change.entity === "book" || change.entity === "readingPosition") && change.id === from,
    )
    .modify({ id: to });
  return true;
}
