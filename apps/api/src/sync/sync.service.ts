import {
  ContentHash,
  DeviceId,
  DeviceKind,
  isNewerChange,
  SyncCursor,
  type BookIdChange,
  type ChangeStamp,
  type PullQuery,
  type PullResponse,
  type PushedBook,
  type PushedBookChange,
  type PushedBookmark,
  type PushedHighlight,
  type PushedHighlightChange,
  type PushRequest,
  type PushResponse,
  type SharedReadingSetting,
  type SyncedBook,
  type SyncedBookmark,
  type SyncedBookStatus,
  type SyncedHighlight,
  SyncedLocation,
  SyncedRange,
  type SyncedReadingPosition,
  SyncedReadingSetting,
} from "@margin/core/api";
import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AccessClaims } from "../auth/access-token";
import { AUTH_CONTEXT, type AuthContext } from "../auth/auth.service";
import type { Clock } from "../clock";
import { Database } from "../database";
import {
  Prisma,
  type Book,
  type Bookmark,
  type Highlight,
  type ReadingPosition,
  type ReadingSetting,
} from "../generated/prisma/client";
import { BookStatus, ChangeEntity } from "../generated/prisma/enums";
import { appendChanges, lockChangeLog, type LoggedChange } from "./change-log";

/** An Account's view of the database, or a transaction on it. */
type AccountDatabase = ReturnType<Database["forAccount"]>;

/** How a push went: stored whole, or refused whole. */
export type PushOutcome = { status: "pushed"; response: PushResponse } | { status: "conflict" };

/** Thrown inside a push's transaction to undo all of it. */
class PushConflict extends Error {}

/** Pushing and pulling an Account's records between its Devices. */
@Injectable()
export class SyncService {
  private readonly clock: Clock;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(AUTH_CONTEXT) { clock }: AuthContext,
  ) {
    this.clock = clock;
  }

  /**
   * Store what a Device pushed, in one transaction: every record or none.
   * A Book whose content hash the Account knows keeps the id it is known by;
   * a change to a Book's or Highlight's field, a Reading position, or a
   * change to a shared Reading setting, is kept only when it is newer than
   * the one stored; a Highlight or Bookmark once deleted stays deleted,
   * whatever is pushed after. Every record that changes is appended to the
   * change log (the shared Reading settings as one, by the Account's id).
   */
  async push({
    claims,
    request,
  }: {
    claims: AccessClaims;
    request: PushRequest;
  }): Promise<PushOutcome> {
    const now = this.clock.now();
    const db = this.database.forAccount({ accountId: claims.accountId, tombstones: "included" });
    try {
      const response = await db.$transaction(async (tx) => {
        // Locks the Account's counter until this push commits, so its pushes
        // take turns and sequence numbers follow the order they commit in.
        const { accountId } = claims;
        const before = await lockChangeLog({ tx, accountId });
        const changes: LoggedChange[] = [];

        const bookIds: BookIdChange[] = [];
        const keptId = new Map<string, string>();
        for (const book of request.books) {
          const known = await tx.book.findFirst({ where: { contentHash: book.contentHash } });
          if (known) {
            if (known.id !== book.id) bookIds.push({ pushed: book.id, kept: known.id });
            keptId.set(book.id, known.id);
            continue;
          }
          // An id the Account already uses for another file.
          if (await tx.book.findFirst({ where: { id: book.id } })) throw new PushConflict();
          await tx.book.create({
            data: {
              ...newBookData({ book, deviceId: claims.deviceId }),
              accountId,
              createdAt: now,
            },
          });
          keptId.set(book.id, book.id);
          changes.push({ entity: ChangeEntity.book, entityId: book.id });
        }

        // Books with a stored field that won over a change pushed to it.
        const keptBooks = new Set<string>();
        for (const pushed of request.bookChanges) {
          const bookId = keptId.get(pushed.bookId) ?? pushed.bookId;
          const stored = await tx.book.findFirst({ where: { id: bookId } });
          if (!stored) throw new PushConflict();
          const change = { updatedAt: pushed.updatedAt, deviceId: claims.deviceId };
          const storedChange = fieldStamp({ book: stored, field: pushed.field });
          if (!isNewerChange({ change, than: storedChange })) {
            if (!isSameChange({ change, as: storedChange })) keptBooks.add(bookId);
            continue;
          }
          await tx.book.updateMany({ where: { id: bookId }, data: fieldData({ pushed, change }) });
          changes.push({ entity: ChangeEntity.book, entityId: bookId });
        }

        const kept: ReadingPosition[] = [];
        for (const pushed of request.readingPositions) {
          const bookId = keptId.get(pushed.bookId) ?? pushed.bookId;
          if (!(await tx.book.findFirst({ where: { id: bookId } }))) throw new PushConflict();
          const position = { ...pushed, bookId, deviceId: claims.deviceId };
          const stored = await tx.readingPosition.findFirst({ where: { bookId } });
          if (stored && !isNewerChange({ change: position, than: stampOf(stored) })) {
            if (!isStored({ position, as: stored })) kept.push(stored);
            continue;
          }
          const { location, ...fields } = position;
          const data = {
            ...fields,
            ...locationColumns(location),
            accountId,
            updatedAt: new Date(position.updatedAt),
          };
          if (stored) await tx.readingPosition.updateMany({ where: { bookId }, data });
          else await tx.readingPosition.create({ data });
          changes.push({ entity: ChangeEntity.readingPosition, entityId: bookId });
        }

        // Highlights and Bookmarks deleted here, though pushed alive, or with a field that won.
        const keptHighlights = new Set<string>();
        for (const pushed of request.highlights) {
          const bookId = keptId.get(pushed.bookId) ?? pushed.bookId;
          if (!(await tx.book.findFirst({ where: { id: bookId } }))) throw new PushConflict();
          const stored = await tx.highlight.findFirst({ where: { id: pushed.id } });
          const outcome = tombstonedPush({ stored, pushed });
          switch (outcome.kind) {
            case "create":
              await tx.highlight.create({
                data: {
                  ...newHighlightData({ pushed, bookId, deviceId: claims.deviceId }),
                  accountId,
                },
              });
              break;
            case "delete":
              await tx.highlight.updateMany({
                where: { id: pushed.id },
                data: { deletedAt: outcome.at },
              });
              break;
            case "answer-with-stored":
              keptHighlights.add(pushed.id);
              continue;
            case "unchanged":
              continue;
            default: {
              const _exhaustive: never = outcome;
              return _exhaustive;
            }
          }
          changes.push({ entity: ChangeEntity.highlight, entityId: pushed.id });
        }

        for (const pushed of request.highlightChanges) {
          const stored = await tx.highlight.findFirst({ where: { id: pushed.highlightId } });
          if (!stored) throw new PushConflict();
          // A deletion wins over any change, whatever the times.
          if (stored.deletedAt !== null) {
            keptHighlights.add(stored.id);
            continue;
          }
          const change = { updatedAt: pushed.updatedAt, deviceId: claims.deviceId };
          const storedChange = highlightFieldStamp({ highlight: stored, field: pushed.field });
          if (!isNewerChange({ change, than: storedChange })) {
            if (!isSameChange({ change, as: storedChange })) keptHighlights.add(stored.id);
            continue;
          }
          await tx.highlight.updateMany({
            where: { id: stored.id },
            data: highlightFieldData({ pushed, change }),
          });
          changes.push({ entity: ChangeEntity.highlight, entityId: stored.id });
        }

        const keptBookmarks = new Set<string>();
        for (const pushed of request.bookmarks) {
          const bookId = keptId.get(pushed.bookId) ?? pushed.bookId;
          if (!(await tx.book.findFirst({ where: { id: bookId } }))) throw new PushConflict();
          const stored = await tx.bookmark.findFirst({ where: { id: pushed.id } });
          const outcome = tombstonedPush({ stored, pushed });
          switch (outcome.kind) {
            case "create":
              await tx.bookmark.create({
                data: { ...bookmarkData({ pushed, bookId }), accountId },
              });
              break;
            case "delete":
              await tx.bookmark.updateMany({
                where: { id: pushed.id },
                data: { deletedAt: outcome.at },
              });
              break;
            case "answer-with-stored":
              keptBookmarks.add(pushed.id);
              continue;
            case "unchanged":
              continue;
            default: {
              const _exhaustive: never = outcome;
              return _exhaustive;
            }
          }
          changes.push({ entity: ChangeEntity.bookmark, entityId: pushed.id });
        }

        // Only the pushing Device says whether it holds a Book's file.
        for (const pushed of request.booksOnDevice) {
          const bookId = keptId.get(pushed.bookId) ?? pushed.bookId;
          if (!(await tx.book.findFirst({ where: { id: bookId } }))) throw new PushConflict();
          const row = { bookId, deviceId: claims.deviceId };
          const stored = await tx.bookOnDevice.findFirst({ where: row });
          if (pushed.held === (stored !== null)) continue;
          if (pushed.held) {
            await tx.bookOnDevice.create({ data: { ...row, accountId, createdAt: now } });
          } else {
            await tx.bookOnDevice.deleteMany({ where: row });
          }
          changes.push({ entity: ChangeEntity.book, entityId: bookId });
        }

        // Settings with a stored change that won over the one pushed.
        const keptSettings = new Set<SharedReadingSetting>();
        for (const pushed of request.readingSettings) {
          const { setting } = pushed;
          const change = { updatedAt: pushed.updatedAt, deviceId: claims.deviceId };
          const stored = await tx.readingSetting.findFirst({ where: { setting } });
          if (stored && !isNewerChange({ change, than: stampOf(stored) })) {
            if (!isSameChange({ change, as: stampOf(stored) })) keptSettings.add(setting);
            continue;
          }
          const data = {
            value: pushed.value,
            updatedAt: new Date(change.updatedAt),
            deviceId: change.deviceId,
          };
          if (stored) await tx.readingSetting.updateMany({ where: { setting }, data });
          else await tx.readingSetting.create({ data: { ...data, setting, accountId } });
          changes.push({ entity: ChangeEntity.readingSettings, entityId: accountId });
        }

        const after = await appendChanges({ tx, accountId, before, changes, now });
        // Positions superseded later in this same push aren't worth sending back.
        const latest = new Map(kept.map((position) => [position.bookId, position]));
        const [books, positions, highlights, bookmarks, settings] = await Promise.all([
          withHolders({ db: tx, ids: [...keptBooks] }),
          withDeviceKinds({ db: tx, positions: [...latest.values()] }),
          tx.highlight.findMany({ where: { id: { in: [...keptHighlights] } } }),
          tx.bookmark.findMany({ where: { id: { in: [...keptBookmarks] } } }),
          tx.readingSetting.findMany({ where: { setting: { in: [...keptSettings] } } }),
        ]);
        return {
          cursor: SyncCursor.parse(after),
          bookIds,
          books,
          readingPositions: positions,
          highlights: highlights.map(toSyncedHighlight),
          bookmarks: bookmarks.map(toSyncedBookmark),
          readingSettings: settings.flatMap(toSyncedSetting),
        } satisfies PushResponse;
      });
      await markSynced({ db, deviceId: claims.deviceId, now });
      return { status: "pushed", response };
    } catch (error) {
      if (error instanceof PushConflict) return { status: "conflict" };
      throw error;
    }
  }

  /** The Account's records changed after `since`, as they are now, `limit` changes at a time. */
  async pull({ claims, query }: { claims: AccessClaims; query: PullQuery }): Promise<PullResponse> {
    const db = this.database.forAccount({ accountId: claims.accountId, tombstones: "included" });
    const logged = await db.changeLog.findMany({
      where: { seq: { gt: query.since } },
      orderBy: { seq: "asc" },
      take: query.limit + 1,
    });
    await markSynced({ db, deviceId: claims.deviceId, now: this.clock.now() });
    const page = logged.slice(0, query.limit);
    const idsOf = (entity: ChangeEntity) => [
      ...new Set(page.flatMap((change) => (change.entity === entity ? [change.entityId] : []))),
    ];
    const settingsChanged = idsOf(ChangeEntity.readingSettings).length > 0;
    const [books, positions, highlights, bookmarks, settings] = await Promise.all([
      withHolders({ db, ids: idsOf(ChangeEntity.book) }),
      db.readingPosition.findMany({
        where: { bookId: { in: idsOf(ChangeEntity.readingPosition) } },
      }),
      db.highlight.findMany({ where: { id: { in: idsOf(ChangeEntity.highlight) } } }),
      db.bookmark.findMany({ where: { id: { in: idsOf(ChangeEntity.bookmark) } } }),
      settingsChanged ? db.readingSetting.findMany() : [],
    ]);
    return {
      books,
      readingPositions: await withDeviceKinds({ db, positions }),
      highlights: highlights.map(toSyncedHighlight),
      bookmarks: bookmarks.map(toSyncedBookmark),
      readingSettings: settings.flatMap(toSyncedSetting),
      cursor: SyncCursor.parse(page.at(-1)?.seq ?? query.since),
      more: logged.length > query.limit,
    };
  }
}

/** How stale a Device's last-synced time may get before a push or pull renews it (ms). */
const SYNCED_PRECISION = 30 * 1000;

/**
 * Record that a Device pushed or pulled at `now`, for the Devices list. Kept
 * to within half a minute, so a Device polling every few seconds doesn't
 * write its row each time.
 */
async function markSynced({
  db,
  deviceId,
  now,
}: {
  db: AccountDatabase;
  deviceId: DeviceId;
  now: Date;
}): Promise<void> {
  await db.device.updateMany({
    where: {
      id: deviceId,
      OR: [
        { lastSyncedAt: null },
        { lastSyncedAt: { lt: new Date(now.getTime() - SYNCED_PRECISION) } },
      ],
    },
    data: { lastSyncedAt: now },
  });
}

/** The columns of a Book first pushed by `deviceId`, its Favorite and status changed on no Device. */
function newBookData({ book, deviceId }: { book: PushedBook; deviceId: DeviceId }) {
  const never = new Date(0);
  return {
    ...book,
    addedAt: new Date(book.addedAt),
    favorite: false,
    favoriteUpdatedAt: never,
    favoriteDeviceId: deviceId,
    status: BookStatus.NEW,
    finishedAt: null,
    statusUpdatedAt: never,
    statusDeviceId: deviceId,
  };
}

/** The change a stored Book's field holds. */
function fieldStamp({
  book,
  field,
}: {
  book: Book;
  field: PushedBookChange["field"];
}): ChangeStamp {
  switch (field) {
    case "favorite":
      return stampOf({ updatedAt: book.favoriteUpdatedAt, deviceId: book.favoriteDeviceId });
    case "status":
      return stampOf({ updatedAt: book.statusUpdatedAt, deviceId: book.statusDeviceId });
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
}

/** A stored change's time and Device, as changes are compared. */
function stampOf({ updatedAt, deviceId }: { updatedAt: Date; deviceId: string }): ChangeStamp {
  return { updatedAt: updatedAt.getTime(), deviceId: DeviceId.parse(deviceId) };
}

/** The columns a change to one of a Book's fields writes. */
function fieldData({ pushed, change }: { pushed: PushedBookChange; change: ChangeStamp }) {
  const updatedAt = new Date(change.updatedAt);
  switch (pushed.field) {
    case "favorite":
      return {
        favorite: pushed.value,
        favoriteUpdatedAt: updatedAt,
        favoriteDeviceId: change.deviceId,
      };
    case "status":
      return {
        status: pushed.value.status,
        finishedAt: pushed.value.status === "FINISHED" ? new Date(pushed.value.finishedAt) : null,
        statusUpdatedAt: updatedAt,
        statusDeviceId: change.deviceId,
      };
    default: {
      const _exhaustive: never = pushed;
      return _exhaustive;
    }
  }
}

/** Whether two changes are one: made in the same millisecond on the same Device. */
function isSameChange({ change, as }: { change: ChangeStamp; as: ChangeStamp }): boolean {
  return change.updatedAt === as.updatedAt && change.deviceId === as.deviceId;
}

/** The Books with these ids, as they sync, each with the Devices holding its file. */
async function withHolders({
  db,
  ids,
}: {
  db: Pick<AccountDatabase, "book" | "bookOnDevice">;
  ids: string[];
}): Promise<SyncedBook[]> {
  if (ids.length === 0) return [];
  const [stored, held] = await Promise.all([
    db.book.findMany({ where: { id: { in: ids } } }),
    db.bookOnDevice.findMany({ where: { bookId: { in: ids } } }),
  ]);
  const heldOn = new Map<string, DeviceId[]>();
  for (const { bookId, deviceId } of held) {
    heldOn.set(bookId, [...(heldOn.get(bookId) ?? []), DeviceId.parse(deviceId)]);
  }
  return stored.map((book) => toSyncedBook({ book, heldOn: (heldOn.get(book.id) ?? []).sort() }));
}

function toSyncedBook({ book, heldOn }: { book: Book; heldOn: DeviceId[] }): SyncedBook {
  const { id, contentHash, title, author, language, chapterCount, pageCount, addedAt } = book;
  return {
    id,
    contentHash: ContentHash.parse(contentHash),
    title,
    author,
    language,
    chapterCount,
    pageCount,
    addedAt: addedAt.getTime(),
    favorite: { value: book.favorite, ...fieldStamp({ book, field: "favorite" }) },
    status: { value: syncedStatus(book), ...fieldStamp({ book, field: "status" }) },
    heldOn,
  };
}

/** A stored Book's status as it syncs; a Finished one stored without its time was finished at 0. */
function syncedStatus({ status, finishedAt }: Book): SyncedBookStatus {
  switch (status) {
    case BookStatus.NEW:
    case BookStatus.READING:
      return { status };
    case BookStatus.FINISHED:
      return { status, finishedAt: finishedAt?.getTime() ?? 0 };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

/** Stored Reading positions as they sync, each with its Device's kind. */
async function withDeviceKinds({
  db,
  positions,
}: {
  db: Pick<AccountDatabase, "device">;
  positions: readonly ReadingPosition[];
}): Promise<SyncedReadingPosition[]> {
  if (positions.length === 0) return [];
  const devices = await db.device.findMany({
    where: { id: { in: [...new Set(positions.map(({ deviceId }) => deviceId))] } },
  });
  const kindOf = new Map(devices.map(({ id, kind }) => [id, DeviceKind.parse(kind)]));
  return positions.flatMap((position) => {
    const deviceKind = kindOf.get(position.deviceId);
    // Every Device that records a position is the Account's, and kept with it.
    return deviceKind ? [toSyncedPosition({ position, deviceKind })] : [];
  });
}

/**
 * A record as it syncs: Devices before locations (#154) read only a bare
 * `cfi`, so one in an EPUB carries its CFI beside its location too.
 */
type WithBareCfi<Synced> = Synced & { cfi?: string };

/** A location as it is stored: an EPUB one's CFI in `cfi`, any other kind whole in `location`. */
function locationColumns(location: SyncedLocation | SyncedRange) {
  return location.kind === "epub"
    ? { cfi: location.cfi, location: Prisma.DbNull }
    : { cfi: null, location };
}

/** Any location the API takes (each was checked when pushed). */
const StoredLocation = z.union([SyncedLocation, SyncedRange]);

/** A stored location as it syncs, with an EPUB one's CFI bare beside it. */
function syncedLocation(stored: { cfi: string | null; location: Prisma.JsonValue }): {
  location: SyncedLocation | SyncedRange;
  cfi?: string;
} {
  return stored.cfi === null
    ? { location: StoredLocation.parse(stored.location) }
    : { location: { kind: "epub", cfi: stored.cfi }, cfi: stored.cfi };
}

function toSyncedPosition({
  position,
  deviceKind,
}: {
  position: ReadingPosition;
  deviceKind: DeviceKind;
}): WithBareCfi<SyncedReadingPosition> {
  const { bookId, chapter, page, fraction, updatedAt, deviceId } = position;
  return {
    ...syncedLocation(position),
    bookId,
    chapter,
    page,
    fraction,
    updatedAt: updatedAt.getTime(),
    deviceId: DeviceId.parse(deviceId),
    deviceKind,
  };
}

/** Whether a pushed Reading position is the one stored already. */
function isStored({
  position,
  as,
}: {
  position: Omit<SyncedReadingPosition, "deviceKind">;
  as: ReadingPosition;
}): boolean {
  return (
    position.updatedAt === as.updatedAt.getTime() &&
    position.deviceId === as.deviceId &&
    // Both parsed by one schema, so their keys come in one order.
    JSON.stringify(position.location) === JSON.stringify(syncedLocation(as).location)
  );
}

/**
 * The columns of a Highlight first pushed by `deviceId` for the Book the
 * Account keeps as `bookId`: its colour and Note as pushed, changed on no
 * Device.
 */
function newHighlightData({
  pushed,
  bookId,
  deviceId,
}: {
  pushed: PushedHighlight;
  bookId: string;
  deviceId: DeviceId;
}) {
  const never = new Date(0);
  const { id, location, text, colour, note, createdAt, place, deletedAt } = pushed;
  return {
    id,
    bookId,
    ...locationColumns(location),
    text,
    createdAt: new Date(createdAt),
    page: place?.page ?? null,
    chapter: place?.chapter ?? null,
    colour,
    colourUpdatedAt: never,
    colourDeviceId: deviceId,
    note,
    noteUpdatedAt: never,
    noteDeviceId: deviceId,
    deletedAt: deletedAt === null ? null : new Date(deletedAt),
  };
}

/** The change a stored Highlight's field holds. */
function highlightFieldStamp({
  highlight,
  field,
}: {
  highlight: Highlight;
  field: PushedHighlightChange["field"];
}): ChangeStamp {
  switch (field) {
    case "colour":
      return stampOf({
        updatedAt: highlight.colourUpdatedAt,
        deviceId: highlight.colourDeviceId,
      });
    case "note":
      return stampOf({ updatedAt: highlight.noteUpdatedAt, deviceId: highlight.noteDeviceId });
    default: {
      const _exhaustive: never = field;
      return _exhaustive;
    }
  }
}

/** The columns a change to one of a Highlight's fields writes. */
function highlightFieldData({
  pushed,
  change,
}: {
  pushed: PushedHighlightChange;
  change: ChangeStamp;
}) {
  const updatedAt = new Date(change.updatedAt);
  switch (pushed.field) {
    case "colour":
      return {
        colour: pushed.value,
        colourUpdatedAt: updatedAt,
        colourDeviceId: change.deviceId,
      };
    case "note":
      return { note: pushed.value, noteUpdatedAt: updatedAt, noteDeviceId: change.deviceId };
    default: {
      const _exhaustive: never = pushed;
      return _exhaustive;
    }
  }
}

function toSyncedHighlight(highlight: Highlight): WithBareCfi<SyncedHighlight> {
  const { id, bookId, text, createdAt, page, chapter, deletedAt } = highlight;
  return {
    ...syncedLocation(highlight),
    id,
    bookId,
    text,
    createdAt: createdAt.getTime(),
    place: page === null ? null : { page, chapter },
    deletedAt: deletedAt?.getTime() ?? null,
    colour: {
      value: highlight.colour,
      ...highlightFieldStamp({ highlight, field: "colour" }),
    },
    note: { value: highlight.note, ...highlightFieldStamp({ highlight, field: "note" }) },
  };
}

/** The columns of a pushed Bookmark, for the Book the Account keeps as `bookId`. */
function bookmarkData({ pushed, bookId }: { pushed: PushedBookmark; bookId: string }) {
  const { location, createdAt, deletedAt, ...fields } = pushed;
  return {
    ...fields,
    ...locationColumns(location),
    bookId,
    createdAt: new Date(createdAt),
    deletedAt: deletedAt === null ? null : new Date(deletedAt),
  };
}

/** What a pushed Highlight or Bookmark does to the one stored (if any). */
type TombstonedPush =
  /** The Account doesn't know it: store it as pushed. */
  | { kind: "create" }
  /** Deleted on the pushing Device: the stored one is deleted, at `at`. */
  | { kind: "delete"; at: Date }
  /** Deleted on another Device though pushed alive: the deletion wins, and goes back to the Device. */
  | { kind: "answer-with-stored" }
  /** Nothing to change. */
  | { kind: "unchanged" };

/** A deletion wins over anything pushed after it, whatever the times. */
function tombstonedPush({
  stored,
  pushed,
}: {
  stored: { deletedAt: Date | null } | null;
  pushed: { deletedAt: number | null };
}): TombstonedPush {
  if (!stored) return { kind: "create" };
  if (stored.deletedAt !== null) {
    return pushed.deletedAt === null ? { kind: "answer-with-stored" } : { kind: "unchanged" };
  }
  return pushed.deletedAt === null
    ? { kind: "unchanged" }
    : { kind: "delete", at: new Date(pushed.deletedAt) };
}

function toSyncedBookmark(bookmark: Bookmark): WithBareCfi<SyncedBookmark> {
  const { id, bookId, page, snippet, createdAt, deletedAt } = bookmark;
  return {
    ...syncedLocation(bookmark),
    id,
    bookId,
    page,
    snippet,
    createdAt: createdAt.getTime(),
    deletedAt: deletedAt?.getTime() ?? null,
  };
}

/**
 * A stored shared Reading setting as it syncs; none for a value this API no
 * longer offers (every stored value was checked when pushed).
 */
function toSyncedSetting(stored: ReadingSetting): SyncedReadingSetting[] {
  const { setting, value } = stored;
  const synced = SyncedReadingSetting.safeParse({ setting, value, ...stampOf(stored) });
  return synced.success ? [synced.data] : [];
}
