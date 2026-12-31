import { z } from "zod";
import { isSignedInAs, type ApiSession, type AuthorizedResponse } from "./account";
import { DeviceId } from "./api/auth";
import {
  BOOK_TEXT_LIMIT,
  isNewerChange,
  PullResponse,
  PushedBookmark,
  PushedBook,
  type PushedBookOnDevice,
  PushedHighlight,
  PushedReadingPosition,
  PushedReadingSetting,
  PushResponse,
  type SharedReadingSetting,
  START_CURSOR,
  SYNC_PATH,
  SyncCursor,
  type BookIdChange,
  type ChangeStamp,
  type PushedBookChange,
  type PushedHighlightChange,
  type PushRequest,
  type SyncedBook,
  type SyncedBookmark,
  type SyncedBookStatus,
  type SyncedHighlight,
  SyncedLocation,
  SyncedRange,
  type SyncedReadingPosition,
  type SyncedReadingSetting,
} from "./api/sync";
import { generatedCover } from "./book";
import { isHighlightId } from "./highlights";
import type { Library } from "./library";
import { isStoredEpub, locationOf, storedKind, storedRange, type BookLocation } from "./locations";
import type { PendingChange } from "./pending-changes";
import {
  parseSharedReadingSettings,
  SHARED_READING_SETTINGS,
  withoutOtherDevicesChanges,
  type SharedReadingSettings,
} from "./settings";
import {
  changeBookId,
  isDeleted,
  isHere,
  isSupportedKind,
  readablePosition,
  tablesNamingBooks,
  type BookField,
  type BookmarkRecord,
  type BookRecord,
  type FieldChange,
  type HighlightField,
  type HighlightRecord,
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
  | { status: "failed" }
  /** The Sync switch is off on this Device: nothing was sent or received. */
  | { status: "off" };

/**
 * What Sync is doing on this Device, for the reader to see. `lastSyncedAt`
 * is when a run last sent and received everything (ms since the epoch), null
 * before the first since signing in.
 */
export type SyncStatus =
  /** This Device isn't signed in: there is nothing to sync with. */
  | { kind: "signed-out" }
  /** The Sync switch is off on this Device: changes made here wait until it is on. */
  | { kind: "off" }
  | { kind: "syncing"; lastSyncedAt: number | null }
  /** Waiting for something to change, or for the next look at the Account's changes. */
  | { kind: "idle"; lastSyncedAt: number | null }
  /** The API couldn't be reached: Sync tries again when the network returns. */
  | { kind: "waiting-for-network"; lastSyncedAt: number | null }
  /** The API failed: Sync tries again on its own, or when asked. */
  | { kind: "failed"; lastSyncedAt: number | null };

/** Something Sync changed on this Device, for views showing it to update. */
export type SyncedChange =
  /** A Book another Device has, now known here (Not on this Device until its file is imported). */
  | { kind: "book-added"; bookId: string }
  /** A Book here took the id the Account knows it by: the same file imported on another Device. */
  | { kind: "book-id-changed"; from: string; to: string }
  /**
   * A Book's Favorite or Book status, changed on another Device, or which
   * other Devices hold its file.
   */
  | { kind: "book-changed"; bookId: string }
  /** A Book's Reading position, recorded on another Device. */
  | { kind: "reading-position"; bookId: string; location: BookLocation }
  /** A Highlight in a Book (or its Note) made, changed or deleted on another Device. */
  | { kind: "highlight"; bookId: string }
  /** A Bookmark in a Book made or deleted on another Device. */
  | { kind: "bookmark"; bookId: string }
  /** The theme, typeface or page-turn style, changed on another Device. */
  | { kind: "reading-settings" };

/** How soon a change made here should be sent. */
export type Urgency =
  /** At once. */
  | "now"
  /** Within a second, together with the changes after it (Page turns come quickly). */
  | "soon";

/** The Sync part of the Library, and what the Library tells it. */
export type SyncEngine = Pick<
  Library,
  "syncNow" | "onSyncedChanges" | "syncStatus" | "onSyncStatusChange" | "setSyncSwitch"
> & {
  /** A change that syncs was made here. */
  changed(urgency: Urgency): void;
  stop(): void;
};

/**
 * How far Sync has got for the Device signed in here: settings key "sync".
 * `highlightsAndBookmarksSent` once the Highlights and Bookmarks made here
 * before they synced have been put in the outbox, and `booksOnDeviceSent`
 * once the Books whose files are here, before Books on Devices synced (a
 * Device signed in before then has not). `lastSyncedAt` is when a run last
 * sent and received everything, for the Sync status.
 */
const SyncState = z.object({
  deviceId: DeviceId,
  cursor: SyncCursor,
  highlightsAndBookmarksSent: z.boolean().default(false),
  booksOnDeviceSent: z.boolean().default(false),
  lastSyncedAt: z.number().int().nonnegative().nullable().default(null),
});
type SyncState = z.infer<typeof SyncState>;

/**
 * Whether the Sync switch is on on this Device (settings key "syncSwitch"):
 * on unless turned off, whichever Account the Device is signed in to.
 */
const SyncSwitch = z.boolean().catch(true);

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
 * focus or the network returns; never in a hidden tab, nor while the Sync
 * switch is off. Tells subscribers its status as it changes.
 */
export async function startSync({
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
}): Promise<SyncEngine> {
  const [storedSwitch, stored] = await Promise.all([
    db.settings.get("syncSwitch"),
    storedSyncState(db),
  ]);
  let switchedOn = SyncSwitch.parse(storedSwitch?.value);
  const listeners = new Set<(changes: readonly SyncedChange[]) => void>();
  const statusListeners = new Set<(status: SyncStatus) => void>();
  let stopped = false;
  let lastStarted = 0;
  let positionPush: ReturnType<typeof setTimeout> | undefined;
  // One run at a time, and at most one waiting: asking while one waits joins it.
  let running: Promise<unknown> = Promise.resolve();
  let waiting: Promise<SyncOutcome> | null = null;
  // What the last run did, and when one last synced everything, for the status.
  let lastRun: "none" | "running" | Exclude<SyncOutcome["status"], "signed-out" | "off"> = "none";
  let lastSyncedAt =
    stored !== null && stored.deviceId === session.deviceId() ? stored.lastSyncedAt : null;
  let status = currentStatus();

  /** The status as it stands. */
  function currentStatus(): SyncStatus {
    if (session.deviceId() === null) return { kind: "signed-out" };
    if (!switchedOn) return { kind: "off" };
    switch (lastRun) {
      case "none":
      case "synced":
        return { kind: "idle", lastSyncedAt };
      case "running":
        return { kind: "syncing", lastSyncedAt };
      case "offline":
        return { kind: "waiting-for-network", lastSyncedAt };
      case "failed":
        return { kind: "failed", lastSyncedAt };
      default: {
        const _exhaustive: never = lastRun;
        return _exhaustive;
      }
    }
  }

  /** Work out the status again, and tell subscribers when it changed. */
  function updateStatus(): void {
    const next = currentStatus();
    if (isSameStatus({ status: next, as: status })) return;
    status = next;
    for (const listener of statusListeners) listener(status);
  }

  function notify(changes: readonly SyncedChange[]): void {
    if (changes.length === 0) return;
    for (const listener of listeners) listener(changes);
  }

  function syncNow(): Promise<SyncOutcome> {
    if (waiting) return waiting;
    const run = running.then(async () => {
      waiting = null;
      if (stopped) return { status: "signed-out" } satisfies SyncOutcome;
      // Read each time: another tab of this library may have turned it.
      await followSwitch();
      if (!switchedOn) return { status: "off" } satisfies SyncOutcome;
      lastStarted = Date.now();
      return inTurn({ name, task: runOnce }).catch((): SyncOutcome => ({ status: "failed" }));
    });
    waiting = run;
    running = run;
    return run;
  }

  /** Take the Sync switch as stored, which another tab may have turned. */
  async function followSwitch(): Promise<void> {
    const stored = await db.settings.get("syncSwitch").catch(() => undefined);
    switchedOn = SyncSwitch.parse(stored?.value ?? switchedOn);
    updateStatus();
  }

  /**
   * Sync in the background, when signed in; the outcome shows next time.
   * With the switch off, a run only looks at the switch again.
   */
  function syncLater(): void {
    if (stopped || session.deviceId() === null) return;
    void syncNow();
  }

  async function runOnce(): Promise<SyncOutcome> {
    const deviceId = session.deviceId();
    if (deviceId === null) return { status: "signed-out" };
    lastRun = "running";
    updateStatus();
    const outcome = await syncOnce(deviceId).catch((): SyncOutcome => ({ status: "failed" }));
    // Signed in again (a new Device) during the run: this run was the old one's.
    if (session.deviceId() !== deviceId) return outcome;
    if (outcome.status === "synced") {
      const at = Date.now();
      lastSyncedAt = at;
      await write(() => recordSynced({ db, deviceId, at }));
    }
    switch (outcome.status) {
      case "synced":
      case "offline":
      case "failed":
        lastRun = outcome.status;
        break;
      case "signed-out":
      case "off":
        lastRun = "none";
        break;
      default: {
        const _exhaustive: never = outcome;
        return _exhaustive;
      }
    }
    updateStatus();
    return outcome;
  }

  async function syncOnce(deviceId: DeviceId): Promise<SyncOutcome> {
    const state = await write(() => syncStateFor({ db, deviceId }));
    if (state === null) {
      // Another tab left this Account. Once the API has signed this Device out, asking it tells
      // this tab; `pullAll` drops any page that comes instead.
      const since = (await storedSyncState(db))?.cursor ?? START_CURSOR;
      return pullAll({ deviceId, since });
    }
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
    const answer = await session.request(
      { method: "POST", path: SYNC_PATH, body: mergedRequest(units) },
      { as: deviceId },
    );
    if (isRefusal(answer)) {
      if (units.length === 1) {
        return write(() =>
          db.transaction("rw", [db.settings, db.outbox], async (): Promise<SyncOutcome> => {
            if (!(await isSignedInAs({ db, deviceId }))) return { status: "signed-out" };
            await db.outbox.bulkDelete(units.map(({ seq }) => seq));
            return { status: "synced" };
          }),
        );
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
      db.transaction(
        "rw",
        [db.settings, db.unknownLocations, ...tablesNamingBooks(db)],
        async () => {
          // Signed in again while the answer was on its way: it is the old Device's.
          if (!(await isSignedInAs({ db, deviceId }))) return null;
          const applied = await applyFromServer({
            db,
            deviceId,
            bookIds: response.value.bookIds,
            records: response.value,
          });
          await db.outbox.bulkDelete(units.map(({ seq }) => seq));
          return applied;
        },
      ),
    );
    if (changes === null) return { status: "signed-out" };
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
      const answer = await session.request(
        { method: "GET", path: `${SYNC_PATH}?since=${cursor}` },
        { as: deviceId },
      );
      const page = await readAnswer({ answer, schema: PullResponse });
      if (page.status !== "read") return page.outcome;
      const changes = await write(() =>
        db.transaction(
          "rw",
          [db.settings, db.unknownLocations, ...tablesNamingBooks(db)],
          async () => {
            // Signed in again while this page was on its way: it is the old Device's.
            const stored = await storedSyncState(db);
            if (stored?.deviceId !== deviceId || !(await isSignedInAs({ db, deviceId })))
              return null;
            const applied = await applyFromServer({
              db,
              deviceId,
              bookIds: [],
              records: page.value,
            });
            await db.settings.put({
              key: "sync",
              value: {
                ...stored,
                cursor: page.value.cursor,
                highlightsAndBookmarksSent: true,
                booksOnDeviceSent: true,
              } satisfies SyncState,
            });
            return applied;
          },
        ),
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
  // A Device signed in again is a new Device, which hasn't synced yet.
  let statusDevice = session.deviceId();
  const stopFollowing = onAccountChange((signedIn) => {
    if (session.deviceId() !== statusDevice) {
      statusDevice = session.deviceId();
      lastRun = "none";
      lastSyncedAt = null;
    }
    updateStatus();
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
    syncStatus: () => status,
    onSyncStatusChange(listener) {
      statusListeners.add(listener);
      listener(status);
      return () => statusListeners.delete(listener);
    },
    async setSyncSwitch(on) {
      await write(() => db.settings.put({ key: "syncSwitch", value: on }));
      switchedOn = on;
      // A run under way finishes; what it did shows once the switch is on again.
      if (!on) lastRun = "none";
      updateStatus();
      syncLater();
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
      statusListeners.clear();
    },
  };
}

/** Whether two statuses say the same. */
function isSameStatus({ status, as }: { status: SyncStatus; as: SyncStatus }): boolean {
  if (status.kind !== as.kind) return false;
  const lastSynced = (of: SyncStatus) => ("lastSyncedAt" in of ? of.lastSyncedAt : null);
  return lastSynced(status) === lastSynced(as);
}

/** Record when the Device signed in as `deviceId` last synced everything. */
async function recordSynced({
  db,
  deviceId,
  at,
}: {
  db: MarginDatabase;
  deviceId: DeviceId;
  at: number;
}): Promise<void> {
  await db.transaction("rw", db.settings, async () => {
    const stored = await storedSyncState(db);
    if (stored?.deviceId !== deviceId) return;
    await db.settings.put({ key: "sync", value: { ...stored, lastSyncedAt: at } });
  });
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
 * changes made here to its Favorite and Book status and whether its file is
 * still here, every Reading position recorded here, and every Highlight and
 * Bookmark made here and not deleted, and each shared Reading setting
 * changed here, so a library kept before signing in
 * merges into the Account's. What came from another Device (perhaps on
 * another Account) isn't sent, nor are changes made to it since, and no Book
 * is on another Device until the Account says so. A Device signed in before
 * Highlights and Bookmarks synced sends its own once, and one signed in
 * before Books on Devices synced says once which Books' files are here.
 * Null, with nothing written, when another Device is signed in here now.
 */
async function syncStateFor({
  db,
  deviceId,
}: {
  db: MarginDatabase;
  deviceId: DeviceId;
}): Promise<SyncState | null> {
  return db.transaction(
    "rw",
    [
      db.settings,
      db.books,
      db.readingPositions,
      db.highlights,
      db.bookmarks,
      db.unknownLocations,
      db.outbox,
    ],
    async () => {
      if (!(await isSignedInAs({ db, deviceId }))) return null;
      const state = await storedSyncState(db);
      const at = Date.now();
      if (state?.deviceId === deviceId) {
        if (state.highlightsAndBookmarksSent && state.booksOnDeviceSent) return state;
        await db.outbox.bulkAdd([
          ...(state.highlightsAndBookmarksSent
            ? []
            : await highlightsAndBookmarksMadeHere({ db, at })),
          ...(state.booksOnDeviceSent ? [] : await booksHeldHere({ db, at })),
        ]);
        const sent: SyncState = {
          ...state,
          highlightsAndBookmarksSent: true,
          booksOnDeviceSent: true,
        };
        await db.settings.put({ key: "sync", value: sent });
        return sent;
      }
      const madeHere = [
        ...(await highlightsAndBookmarksMadeHere({ db, at })),
        ...(await readingSettingsChangedHere({ db, at })),
      ];
      await leaveToEarlierAccount(db);
      await forgetSettingsFromOtherDevices(db);
      // The Account joined now hands over its own from the start.
      await db.unknownLocations.clear();
      await db.books.toCollection().modify({ onOtherDevices: false });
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
        ...positions.map((id): PendingChange => ({
          entity: "readingPosition",
          id,
          kind: "put",
          at,
        })),
        ...madeHere,
      ]);
      const fresh: SyncState = {
        deviceId,
        cursor: START_CURSOR,
        highlightsAndBookmarksSent: true,
        booksOnDeviceSent: true,
        lastSyncedAt: null,
      };
      await db.settings.put({ key: "sync", value: fresh });
      return fresh;
    },
  );
}

/** What came from another Device belongs to the Account signed in to then, perhaps not this one. */
async function leaveToEarlierAccount(db: MarginDatabase): Promise<void> {
  const highlights = db.highlights.filter(({ origin }) => origin === "synced");
  const bookmarks = db.bookmarks.filter(({ origin }) => origin === "synced");
  const synced = {
    highlight: new Set<string>(await highlights.primaryKeys()),
    bookmark: new Set(await bookmarks.primaryKeys()),
  };
  await db.outbox
    .filter(
      (change) =>
        (change.entity === "highlight" && synced.highlight.has(change.id)) ||
        (change.entity === "bookmark" && synced.bookmark.has(change.id)),
    )
    .delete();
  await highlights.modify({ origin: "earlier-account" });
  await bookmarks.modify({ origin: "earlier-account" });
}

/**
 * Take the shared Reading settings brought from another Device as changed on
 * no Device, so the Account joined now wins over them.
 */
async function forgetSettingsFromOtherDevices(db: MarginDatabase): Promise<void> {
  const stored = await db.settings.get("sharedReading");
  if (!stored) return;
  const shared = withoutOtherDevicesChanges(parseSharedReadingSettings(stored.value));
  await db.settings.put({ key: "sharedReading", value: shared });
}

/** A change sending each Highlight and Bookmark made here and not deleted. */
async function highlightsAndBookmarksMadeHere({
  db,
  at,
}: {
  db: MarginDatabase;
  at: number;
}): Promise<PendingChange[]> {
  const isMadeHere = (record: HighlightRecord | BookmarkRecord) =>
    record.origin === "made-here" && !isDeleted(record);
  const [highlights, bookmarks] = await Promise.all([
    db.highlights.filter(isMadeHere).toArray(),
    db.bookmarks.filter(isMadeHere).primaryKeys(),
  ]);
  return [
    ...highlights.map(({ id }): PendingChange => ({ entity: "highlight", id, kind: "put", at })),
    ...bookmarks.map((id): PendingChange => ({ entity: "bookmark", id, kind: "put", at })),
  ];
}

/** A change sending each shared Reading setting last changed here. */
async function readingSettingsChangedHere({
  db,
  at,
}: {
  db: MarginDatabase;
  at: number;
}): Promise<PendingChange[]> {
  const shared = parseSharedReadingSettings((await db.settings.get("sharedReading"))?.value);
  return SHARED_READING_SETTINGS.flatMap((id): PendingChange[] =>
    isChangedHere(shared[id].change) ? [{ entity: "readingSetting", id, kind: "put", at }] : [],
  );
}

/** A change saying, for each Book whose file is here, that it is. */
async function booksHeldHere({
  db,
  at,
}: {
  db: MarginDatabase;
  at: number;
}): Promise<PendingChange[]> {
  const ids = await db.books.filter((book) => isHere(book)).primaryKeys();
  return ids.map((id): PendingChange => ({ entity: "book", id, kind: "held", at }));
}

/** The next outbox entries, each with the records that send it. */
async function nextUnits(db: MarginDatabase): Promise<PushUnit[]> {
  return db.transaction(
    "r",
    [db.outbox, db.books, db.readingPositions, db.highlights, db.bookmarks, db.settings],
    async () => {
      const entries = await db.outbox.orderBy("seq").limit(PUSH_BATCH).toArray();
      return Promise.all(
        entries.map(async (entry) => ({ seq: entry.seq, request: await requestOf({ db, entry }) })),
      );
    },
  );
}

/** A push with no records. */
function emptyRequest(): PushRequest {
  return {
    books: [],
    bookChanges: [],
    readingPositions: [],
    highlights: [],
    highlightChanges: [],
    bookmarks: [],
    booksOnDevice: [],
    readingSettings: [],
  };
}

/**
 * The records that send one outbox entry; none when its record is gone, or
 * is one this Library never makes, which can't sync. Call inside a
 * transaction over the tables holding them.
 */
async function requestOf({
  db,
  entry,
}: {
  db: MarginDatabase;
  entry: PendingChange;
}): Promise<PushRequest> {
  const request = emptyRequest();
  /**
   * Put a record's Book in the push, so the API always knows which Book it is
   * for, and whether its file is here: only this Device says so of itself, so
   * saying it again is never stale.
   */
  const withBook = async (bookId: string) => {
    const book = await db.books.get(bookId);
    const pushedBook = book ? pushedBookOf(book) : null;
    if (!book || !pushedBook) return null;
    request.books.push(pushedBook);
    request.booksOnDevice.push({ bookId: book.id, held: isHere(book) });
    return book;
  };
  switch (entry.entity) {
    case "book": {
      const stored = await db.books.get(entry.id);
      // A Book this version can't open came from the Account's API, which knows it:
      // only its change goes, so it never reaches another Account.
      const book = stored && !isSupportedKind(stored.kind) ? stored : await withBook(entry.id);
      if (!book || entry.kind === "put" || entry.kind === "held") return request;
      const change = bookChangeOf({ book, field: entry.kind });
      if (change) request.bookChanges.push(change);
      return request;
    }
    case "readingPosition": {
      if (!(await withBook(entry.id))) return request;
      const position = readablePosition(await db.readingPositions.get(entry.id));
      const pushed = position
        ? PushedReadingPosition.safeParse({ ...position, location: locationOf(position) })
        : null;
      if (pushed?.success) request.readingPositions.push(pushed.data);
      return request;
    }
    case "highlight": {
      const highlight = await db.highlights.get(entry.id);
      const pushed = highlight ? pushedHighlightOf(highlight) : null;
      if (!highlight || !pushed || !(await withBook(highlight.bookId))) return emptyRequest();
      request.highlights.push(pushed);
      for (const field of fieldsOf(entry.kind)) {
        const change = highlightChangeOf({ highlight, field });
        if (change) request.highlightChanges.push(change);
      }
      return request;
    }
    case "bookmark": {
      const bookmark = await db.bookmarks.get(entry.id);
      const pushed =
        bookmark && storedKind(bookmark) !== null
          ? PushedBookmark.safeParse({ ...bookmark, location: locationOf(bookmark) })
          : null;
      if (!bookmark || !pushed?.success || !(await withBook(bookmark.bookId))) {
        return emptyRequest();
      }
      request.bookmarks.push(pushed.data);
      return request;
    }
    case "readingSetting": {
      const shared = parseSharedReadingSettings((await db.settings.get("sharedReading"))?.value);
      const pushed = pushedSettingOf({ shared, setting: entry.id });
      if (pushed) request.readingSettings.push(pushed);
      return request;
    }
    default: {
      const _exhaustive: never = entry;
      return _exhaustive;
    }
  }
}

/**
 * A shared Reading setting as it is pushed; null when it is unchanged, was
 * changed on another Device, which sent it, or has a value the API refuses.
 */
function pushedSettingOf({
  shared,
  setting,
}: {
  shared: SharedReadingSettings;
  setting: SharedReadingSetting;
}): PushedReadingSetting | null {
  const { change } = shared[setting];
  if (!isChangedHere(change)) return null;
  const updatedAt = change.at;
  switch (setting) {
    case "theme":
      return { setting, value: shared.theme.value, updatedAt };
    case "typeface":
      return { setting, value: shared.typeface.value, updatedAt };
    case "pageTurn": {
      const pushed = PushedReadingSetting.safeParse({
        setting,
        value: shared.pageTurn.value,
        updatedAt,
      });
      return pushed.success ? pushed.data : null;
    }
    default: {
      const _exhaustive: never = setting;
      return _exhaustive;
    }
  }
}

/** The fields of a Highlight a change to it sends: both for the Highlight made, else the one changed. */
function fieldsOf(kind: Extract<PendingChange, { entity: "highlight" }>["kind"]): HighlightField[] {
  switch (kind) {
    case "put":
      return ["colour", "note"];
    case "colour":
    case "note":
      return [kind];
    case "delete":
      return [];
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/** A Highlight as it is pushed; null for one this Library never makes, which can't sync. */
function pushedHighlightOf(highlight: HighlightRecord): PushedHighlight | null {
  const { id, bookId, text, colour, note, createdAt, place, deletedAt } = highlight;
  const pushed = PushedHighlight.safeParse({
    id,
    bookId,
    location: isStoredEpub(highlight)
      ? { kind: "epub", cfi: highlight.cfi }
      : { kind: highlight.kind, start: highlight.start, end: highlight.end },
    text,
    colour,
    note,
    createdAt,
    place: place ?? null,
    deletedAt,
  });
  return pushed.success ? pushed.data : null;
}

/** The change a Highlight's field holds, as it is pushed; null when it was changed on another Device, which sent it. */
function highlightChangeOf({
  highlight,
  field,
}: {
  highlight: HighlightRecord;
  field: HighlightField;
}): PushedHighlightChange | null {
  const change = highlight.fieldChanges[field];
  if (!isChangedHere(change)) return null;
  const { id: highlightId } = highlight;
  switch (field) {
    case "colour":
      return { highlightId, field, value: highlight.colour, updatedAt: change.at };
    case "note":
      return { highlightId, field, value: highlight.note, updatedAt: change.at };
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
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

/**
 * One push of several units' records, each record (and each Book's or
 * Highlight's field, whether each Book's file is here, and each shared
 * Reading setting) once.
 */
function mergedRequest(units: readonly PushUnit[]): PushRequest {
  const books = new Map<string, PushedBook>();
  const changes = new Map<string, PushedBookChange>();
  const positions = new Map<string, PushRequest["readingPositions"][number]>();
  const highlights = new Map<string, PushedHighlight>();
  const highlightChanges = new Map<string, PushedHighlightChange>();
  const bookmarks = new Map<string, PushedBookmark>();
  const booksOnDevice = new Map<string, PushedBookOnDevice>();
  const settings = new Map<SharedReadingSetting, PushedReadingSetting>();
  for (const { request } of units) {
    for (const book of request.books) books.set(book.id, book);
    for (const change of request.bookChanges)
      changes.set(`${change.bookId}/${change.field}`, change);
    for (const position of request.readingPositions) positions.set(position.bookId, position);
    for (const highlight of request.highlights) highlights.set(highlight.id, highlight);
    for (const change of request.highlightChanges)
      highlightChanges.set(`${change.highlightId}/${change.field}`, change);
    for (const bookmark of request.bookmarks) bookmarks.set(bookmark.id, bookmark);
    for (const held of request.booksOnDevice) booksOnDevice.set(held.bookId, held);
    for (const setting of request.readingSettings) settings.set(setting.setting, setting);
  }
  return {
    books: [...books.values()],
    bookChanges: [...changes.values()],
    readingPositions: [...positions.values()],
    highlights: [...highlights.values()],
    highlightChanges: [...highlightChanges.values()],
    bookmarks: [...bookmarks.values()],
    booksOnDevice: [...booksOnDevice.values()],
    readingSettings: [...settings.values()],
  };
}

/** The records an answer of the API (a push's or a pull's) carries. */
type ServerRecords = Pick<
  PullResponse,
  "books" | "readingPositions" | "highlights" | "bookmarks" | "readingSettings"
>;

/**
 * Apply what the API answered: Books taking the ids the Account keeps them
 * by, Books and Highlights from other Devices with their fields newer than
 * the ones here, Reading positions newer than the ones here, and Highlights
 * and Bookmarks made or deleted on other Devices, and shared Reading
 * settings newer than the ones here. Call inside one transaction over the
 * settings and the tables naming Books.
 */
async function applyFromServer({
  db,
  deviceId,
  bookIds,
  records,
}: {
  db: MarginDatabase;
  deviceId: DeviceId;
  bookIds: readonly BookIdChange[];
  records: ServerRecords;
}): Promise<SyncedChange[]> {
  const applied: SyncedChange[] = [];
  for (const { pushed, kept } of bookIds) {
    applied.push(...(await renameBook({ db, from: pushed, to: kept })));
  }
  for (const book of records.books) applied.push(...(await applyBook({ db, book, deviceId })));
  for (const position of records.readingPositions) {
    applied.push(...(await applyPosition({ db, position, deviceId })));
  }
  for (const highlight of records.highlights) {
    applied.push(...(await applyHighlight({ db, highlight, deviceId })));
  }
  for (const bookmark of records.bookmarks) {
    applied.push(...(await applyBookmark({ db, bookmark })));
  }
  applied.push(...(await applySettings({ db, settings: records.readingSettings, deviceId })));
  return applied;
}

/** Keep each shared Reading setting from the API that is newer than the one here. */
async function applySettings({
  db,
  settings,
  deviceId,
}: {
  db: MarginDatabase;
  settings: readonly SyncedReadingSetting[];
  /** This Device's id, for changes made here. */
  deviceId: DeviceId;
}): Promise<SyncedChange[]> {
  if (settings.length === 0) return [];
  const local = parseSharedReadingSettings((await db.settings.get("sharedReading"))?.value);
  const updated = settings.reduce<SharedReadingSettings>(
    (shared, synced) => withNewerSetting({ shared, synced, deviceId }),
    local,
  );
  if (SHARED_READING_SETTINGS.every((setting) => updated[setting] === local[setting])) return [];
  await db.settings.put({ key: "sharedReading", value: updated });
  return [{ kind: "reading-settings" }];
}

/** Shared Reading settings with one from the API, when it is newer than the one here. */
function withNewerSetting({
  shared,
  synced,
  deviceId,
}: {
  shared: SharedReadingSettings;
  synced: SyncedReadingSetting;
  deviceId: DeviceId;
}): SharedReadingSettings {
  const { change } = shared[synced.setting];
  if (!isNewerChange({ change: synced, than: stampOf({ change, deviceId }) })) return shared;
  const kept = fieldChangeOf({ stamp: synced, deviceId });
  switch (synced.setting) {
    case "theme":
      return { ...shared, theme: { value: synced.value, change: kept } };
    case "typeface":
      return { ...shared, typeface: { value: synced.value, change: kept } };
    case "pageTurn":
      return { ...shared, pageTurn: { value: synced.value, change: kept } };
    default: {
      const _exhaustive: never = synced;
      return _exhaustive;
    }
  }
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
 * the one here replaces it, and it is on another Device when the Account
 * says another holds its file; else it is Not on this Device until its file
 * is imported here.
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
  const onOtherDevices = isOnOtherDevices({ book, deviceId });
  if (!updated && local.onOtherDevices === onOtherDevices) return applied;
  await db.books.put({ ...(updated ?? local), onOtherDevices });
  return [...applied, { kind: "book-changed", bookId: book.id }];
}

/** Whether a Device of the Account besides this one (`deviceId`) holds a Book's file. */
function isOnOtherDevices({ book, deviceId }: { book: SyncedBook; deviceId: DeviceId }): boolean {
  return book.heldOn.some((holder) => holder !== deviceId);
}

/** A Book from another Device as it is kept here: Not on this Device. */
function newBookRecord({ book, deviceId }: { book: SyncedBook; deviceId: DeviceId }): BookRecord {
  const { favorite, status, heldOn: _heldOn, ...facts } = book;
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
    onOtherDevices: isOnOtherDevices({ book, deviceId }),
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
  const location = SyncedLocation.safeParse(position.location).data;
  if (!location) {
    await db.unknownLocations.put({
      entity: "readingPosition",
      id: position.bookId,
      record: position,
    });
    return [];
  }
  await db.unknownLocations.delete(["readingPosition", position.bookId]);
  const local = await db.readingPositions.get(position.bookId);
  if (local && !isNewerChange({ change: position, than: positionStampOf({ local, deviceId }) })) {
    return [];
  }
  const { bookId, chapter, page, fraction, updatedAt } = position;
  await db.readingPositions.put({
    bookId,
    chapter,
    page,
    fraction,
    ...location,
    updatedAt,
    recordedOn:
      position.deviceId === deviceId
        ? { kind: "this-device" }
        : { kind: "other-device", deviceId: position.deviceId, deviceKind: position.deviceKind },
  });
  return [{ kind: "reading-position", bookId, location }];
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

/**
 * Keep a Highlight as the API has it: one not here, unless deleted, is added;
 * one here takes a deletion (a deletion wins over any change, whatever the
 * times), else each of its fields newer than the one here. An earlier
 * Account's becomes this Account's, so changes to it sync again.
 */
async function applyHighlight({
  db,
  highlight,
  deviceId,
}: {
  db: MarginDatabase;
  highlight: SyncedHighlight;
  /** This Device's id, for changes made here. */
  deviceId: DeviceId;
}): Promise<SyncedChange[]> {
  const changed: SyncedChange[] = [{ kind: "highlight", bookId: highlight.bookId }];
  // Ids this Library never makes name no Highlight here, and can't be kept.
  if (!isHighlightId(highlight.id)) return [];
  const location = SyncedRange.safeParse(highlight.location).data;
  if (!location) {
    await db.unknownLocations.put({ entity: "highlight", id: highlight.id, record: highlight });
    return [];
  }
  await db.unknownLocations.delete(["highlight", highlight.id]);
  const local = await db.highlights.get(highlight.id);
  if (!local) {
    const record = newHighlightRecord({ highlight, location, deviceId });
    if (!record) return [];
    await db.highlights.add(record);
    return changed;
  }
  if (local.origin === "earlier-account") {
    // On `local` too: the newer fields below are put over it.
    local.origin = "synced";
    await db.highlights.put(local);
  }
  if (isDeleted(local)) return [];
  if (highlight.deletedAt !== null) {
    await db.highlights.update(local.id, { deletedAt: highlight.deletedAt });
    return changed;
  }
  const updated = withNewerHighlightFields({ local, highlight, deviceId });
  if (!updated) return [];
  await db.highlights.put(updated);
  return changed;
}

/**
 * A Highlight from another Device as it is kept here; null when deleted
 * (never shown here, nothing to keep) or not one this Library can show.
 */
function newHighlightRecord({
  highlight,
  location,
  deviceId,
}: {
  highlight: SyncedHighlight;
  location: SyncedRange;
  deviceId: DeviceId;
}): HighlightRecord | null {
  const { id, bookId, text, createdAt, place, colour, note, deletedAt } = highlight;
  const range = storedRange(location);
  if (deletedAt !== null || !isHighlightId(id) || !range) return null;
  return {
    id,
    bookId,
    ...range,
    text,
    colour: colour.value,
    note: note.value,
    createdAt,
    updatedAt: Math.max(createdAt, colour.updatedAt, note.updatedAt),
    deletedAt: null,
    fieldChanges: {
      colour: fieldChangeOf({ stamp: colour, deviceId }),
      note: fieldChangeOf({ stamp: note, deviceId }),
    },
    origin: "synced",
    ...(place ? { place } : {}),
  };
}

/** A Highlight here with each of the API's fields that is newer, or null when none is. */
function withNewerHighlightFields({
  local,
  highlight,
  deviceId,
}: {
  local: HighlightRecord;
  highlight: SyncedHighlight;
  deviceId: DeviceId;
}): HighlightRecord | null {
  const isNewer = (field: HighlightField) =>
    isNewerChange({
      change: highlight[field],
      than: stampOf({ change: local.fieldChanges[field], deviceId }),
    });
  const colour = isNewer("colour");
  const note = isNewer("note");
  if (!colour && !note) return null;
  const changedAt = Math.max(
    colour ? highlight.colour.updatedAt : 0,
    note ? highlight.note.updatedAt : 0,
  );
  return {
    ...local,
    ...(colour ? { colour: highlight.colour.value } : {}),
    ...(note ? { note: highlight.note.value } : {}),
    updatedAt: Math.max(local.updatedAt, changedAt),
    fieldChanges: {
      colour: colour
        ? fieldChangeOf({ stamp: highlight.colour, deviceId })
        : local.fieldChanges.colour,
      note: note ? fieldChangeOf({ stamp: highlight.note, deviceId }) : local.fieldChanges.note,
    },
  };
}

/**
 * Keep a Bookmark as the API has it: one not here, unless deleted, is added;
 * one here takes a deletion. An earlier Account's becomes this Account's, so
 * changes to it sync again.
 */
async function applyBookmark({
  db,
  bookmark,
}: {
  db: MarginDatabase;
  bookmark: SyncedBookmark;
}): Promise<SyncedChange[]> {
  const changed: SyncedChange[] = [{ kind: "bookmark", bookId: bookmark.bookId }];
  const location = SyncedLocation.safeParse(bookmark.location).data;
  if (!location) {
    await db.unknownLocations.put({ entity: "bookmark", id: bookmark.id, record: bookmark });
    return [];
  }
  await db.unknownLocations.delete(["bookmark", bookmark.id]);
  const local = await db.bookmarks.get(bookmark.id);
  if (!local) {
    if (bookmark.deletedAt !== null) return [];
    const { location: _location, ...fields } = bookmark;
    await db.bookmarks.add({ ...fields, ...location, origin: "synced" });
    return changed;
  }
  if (local.origin === "earlier-account") {
    await db.bookmarks.update(local.id, { origin: "synced" });
  }
  if (isDeleted(local) || bookmark.deletedAt === null) return [];
  await db.bookmarks.update(local.id, { deletedAt: bookmark.deletedAt });
  return changed;
}
