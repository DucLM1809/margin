import type { Prisma } from "../generated/prisma/client";
import { ChangeEntity } from "../generated/prisma/enums";

/** One record of an Account that changed, as the change log names it. */
export interface LoggedChange {
  entity: ChangeEntity;
  /** The changed record's id (a Reading position's is its Book's). */
  entityId: string;
}

/**
 * What these helpers use of a transaction's change log tables: an Account's
 * client (scoped) or the sign-in one, whose Prisma types don't unify.
 */
interface ChangeLogTables {
  changeCounter: {
    createMany(args: {
      data: { accountId: string }[];
      skipDuplicates: boolean;
    }): PromiseLike<unknown>;
    update(args: {
      where: { accountId: string };
      data: { seq: number | { increment: number } };
    }): PromiseLike<{ seq: number }>;
  };
  changeLog: {
    createMany(args: { data: Prisma.ChangeLogCreateManyInput[] }): PromiseLike<unknown>;
  };
}

/**
 * Lock the Account's change counter until the transaction commits, so writes
 * to its records take turns and sequence numbers follow the order they commit
 * in. Returns the sequence number of the Account's last change.
 */
export async function lockChangeLog({
  tx,
  accountId,
}: {
  tx: ChangeLogTables;
  accountId: string;
}): Promise<number> {
  await tx.changeCounter.createMany({ data: [{ accountId }], skipDuplicates: true });
  const { seq } = await tx.changeCounter.update({
    where: { accountId },
    data: { seq: { increment: 0 } },
  });
  return seq;
}

/**
 * Append changes after `before` (from `lockChangeLog` in the same
 * transaction). Returns the sequence number of the last: the cursor after them.
 */
export async function appendChanges({
  tx,
  accountId,
  before,
  changes,
  now,
}: {
  tx: ChangeLogTables;
  accountId: string;
  before: number;
  changes: readonly LoggedChange[];
  now: Date;
}): Promise<number> {
  const { seq } = await tx.changeCounter.update({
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
  return seq;
}

/**
 * What `revokeDevice` uses of a transaction's Device tables, besides the
 * change log's: an Account's client (scoped) or the sign-in one, whose Prisma
 * types don't unify.
 */
interface DeviceTables {
  device: {
    updateMany(args: {
      where: { id: string; accountId: string; revokedAt: null };
      data: { revokedAt: Date };
    }): PromiseLike<{ count: number }>;
  };
  bookOnDevice: {
    findMany(args: {
      where: { accountId: string; deviceId: string };
    }): PromiseLike<{ bookId: string }[]>;
    deleteMany(args: { where: { accountId: string; deviceId: string } }): PromiseLike<unknown>;
  };
}

/**
 * Sign a Device out for good, in `tx`, unless it is already. The Books it
 * held are no longer on any of the Account's Devices through it, logged as
 * changes to those Books so the other Devices hear.
 */
export async function revokeDevice({
  tx,
  accountId,
  deviceId,
  now,
}: {
  tx: ChangeLogTables & DeviceTables;
  accountId: string;
  deviceId: string;
  now: Date;
}): Promise<void> {
  const before = await lockChangeLog({ tx, accountId });
  const revoked = await tx.device.updateMany({
    where: { id: deviceId, accountId, revokedAt: null },
    data: { revokedAt: now },
  });
  if (revoked.count === 0) return;
  const held = await tx.bookOnDevice.findMany({ where: { accountId, deviceId } });
  if (held.length === 0) return;
  await tx.bookOnDevice.deleteMany({ where: { accountId, deviceId } });
  await appendChanges({
    tx,
    accountId,
    before,
    changes: held.map(({ bookId }) => ({ entity: ChangeEntity.book, entityId: bookId })),
    now,
  });
}
