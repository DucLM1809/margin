import {
  ContentHash,
  DeviceId,
  isNewerPosition,
  SyncCursor,
  type BookIdChange,
  type PullQuery,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type SyncedBook,
  type SyncedReadingPosition,
} from "@margin/core/api";
import { Inject, Injectable } from "@nestjs/common";
import type { AccessClaims } from "../auth/access-token";
import { AUTH_CONTEXT, type AuthContext } from "../auth/auth.service";
import type { Clock } from "../clock";
import { Database } from "../database";
import type { Book, ReadingPosition } from "../generated/prisma/client";
import { ChangeEntity } from "../generated/prisma/enums";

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
   * a Reading position is kept only when it is newer than the one stored.
   * Every record that changes is appended to the change log.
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
        await tx.changeCounter.createMany({ data: [{ accountId }], skipDuplicates: true });
        const { seq: before } = await tx.changeCounter.update({
          where: { accountId },
          data: { seq: { increment: 0 } },
        });
        const changes: { entity: ChangeEntity; entityId: string }[] = [];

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
          await tx.book.create({ data: { ...bookData(book), accountId, createdAt: now } });
          keptId.set(book.id, book.id);
          changes.push({ entity: ChangeEntity.book, entityId: book.id });
        }

        const kept: SyncedReadingPosition[] = [];
        for (const pushed of request.readingPositions) {
          const bookId = keptId.get(pushed.bookId) ?? pushed.bookId;
          if (!(await tx.book.findFirst({ where: { id: bookId } }))) throw new PushConflict();
          const position = { ...pushed, bookId, deviceId: claims.deviceId };
          const stored = await tx.readingPosition.findFirst({ where: { bookId } });
          if (stored && !isNewerPosition({ position, than: toSyncedPosition(stored) })) {
            if (!isStored({ position, as: stored })) kept.push(toSyncedPosition(stored));
            continue;
          }
          const data = { ...position, accountId, updatedAt: new Date(position.updatedAt) };
          if (stored) await tx.readingPosition.updateMany({ where: { bookId }, data });
          else await tx.readingPosition.create({ data });
          changes.push({ entity: ChangeEntity.readingPosition, entityId: bookId });
        }

        const { seq: after } = await tx.changeCounter.update({
          where: { accountId },
          data: { seq: before + changes.length },
        });
        await tx.changeLog.createMany({
          data: changes.map((change, index) => ({
            ...change,
            accountId,
            seq: before + index + 1,
            createdAt: now,
          })),
        });
        // Positions superseded later in this same push aren't worth sending back.
        const latest = new Map(kept.map((position) => [position.bookId, position]));
        return {
          cursor: SyncCursor.parse(after),
          bookIds,
          readingPositions: [...latest.values()],
        } satisfies PushResponse;
      });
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
    const page = logged.slice(0, query.limit);
    const idsOf = (entity: ChangeEntity) => [
      ...new Set(page.flatMap((change) => (change.entity === entity ? [change.entityId] : []))),
    ];
    const [books, positions] = await Promise.all([
      db.book.findMany({ where: { id: { in: idsOf(ChangeEntity.book) } } }),
      db.readingPosition.findMany({
        where: { bookId: { in: idsOf(ChangeEntity.readingPosition) } },
      }),
    ]);
    return {
      books: books.map(toSyncedBook),
      readingPositions: positions.map(toSyncedPosition),
      cursor: SyncCursor.parse(page.at(-1)?.seq ?? query.since),
      more: logged.length > query.limit,
    };
  }
}

function bookData(book: SyncedBook) {
  return { ...book, addedAt: new Date(book.addedAt) };
}

function toSyncedBook(book: Book): SyncedBook {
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
  };
}

function toSyncedPosition(position: ReadingPosition): SyncedReadingPosition {
  const { bookId, cfi, chapter, page, fraction, updatedAt, deviceId } = position;
  return {
    bookId,
    cfi,
    chapter,
    page,
    fraction,
    updatedAt: updatedAt.getTime(),
    deviceId: DeviceId.parse(deviceId),
  };
}

/** Whether a pushed Reading position is the one stored already. */
function isStored({
  position,
  as,
}: {
  position: SyncedReadingPosition;
  as: ReadingPosition;
}): boolean {
  return (
    position.updatedAt === as.updatedAt.getTime() &&
    position.deviceId === as.deviceId &&
    position.cfi === as.cfi
  );
}
