import { Prisma } from "./generated/prisma/client";
import type { AccountId } from "./account-id";

/** How an Account-owned model is stored. */
export interface ScopedModel {
  /** Deleting a row keeps it with a `deletedAt` time (a tombstone). */
  tombstones: boolean;
}

/**
 * Every model whose rows belong to one Account (an `accountId` column).
 * A model missing here can't be queried through an Account's client at all,
 * so a new model fails closed until it is listed.
 */
export const ACCOUNT_SCOPED_MODELS: Partial<Record<Prisma.ModelName, ScopedModel>> = {
  Device: { tombstones: false },
  RefreshToken: { tombstones: false },
  ChangeCounter: { tombstones: false },
  ChangeLog: { tombstones: false },
  BookOnDevice: { tombstones: false },
  Book: { tombstones: false },
  ReadingPosition: { tombstones: false },
  Highlight: { tombstones: true },
  Bookmark: { tombstones: true },
  ReadingSetting: { tombstones: false },
};

const scopedModels = new Map<string, ScopedModel>(Object.entries(ACCOUNT_SCOPED_MODELS));

/** Whose rows a client sees, and whether it sees tombstones (Sync pulls do). */
export interface AccountScope {
  accountId: AccountId;
  tombstones: "hidden" | "included";
}

const OPERATIONS = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "create",
  "createMany",
  "createManyAndReturn",
  "upsert",
] as const;
type Operation = (typeof OPERATIONS)[number];

function isOperation(operation: string): operation is Operation {
  return OPERATIONS.some((known) => known === operation);
}

type Args = Record<string, unknown>;

function isArgs(value: unknown): value is Args {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function argsOf(value: unknown): Args {
  return isArgs(value) ? value : {};
}

/**
 * The query arguments `args` rewritten so the operation only reads or writes
 * the scope's Account (and, unless included, only rows that aren't
 * tombstones). Throws for an operation it doesn't know how to scope, such as
 * a raw query.
 *
 * Only the top-level model is scoped: nested reads (`include`, relation
 * `select`) and nested writes are not, so an Account's queries must not use
 * them across Account-owned relations until this handles them. An upsert
 * that matches a tombstone tries to create and fails on the unique key: a
 * deletion wins.
 */
export function scopedArgs({
  operation,
  args,
  model,
  scope,
}: {
  operation: string;
  args: unknown;
  model: ScopedModel;
  scope: AccountScope;
}): Args {
  if (!isOperation(operation)) throw new Error(`Can't scope ${operation} to an Account`);
  const given = argsOf(args);
  const owner = { accountId: scope.accountId };
  const filter =
    model.tombstones && scope.tombstones === "hidden" ? { ...owner, deletedAt: null } : owner;
  const where = { ...argsOf(given["where"]), ...filter };
  const owned = (data: unknown) => ({ ...argsOf(data), ...owner });

  switch (operation) {
    case "findUnique":
    case "findUniqueOrThrow":
    case "findFirst":
    case "findFirstOrThrow":
    case "findMany":
    case "count":
    case "aggregate":
    case "groupBy":
    case "delete":
    case "deleteMany":
      return { ...given, where };
    case "update":
    case "updateMany":
    case "updateManyAndReturn":
      // An update can't move a row to another Account.
      return { ...given, where, data: owned(given["data"]) };
    case "create":
      return { ...given, data: owned(given["data"]) };
    case "createMany":
    case "createManyAndReturn": {
      const data = given["data"];
      return { ...given, data: Array.isArray(data) ? data.map(owned) : owned(data) };
    }
    case "upsert":
      return {
        ...given,
        where,
        create: owned(given["create"]),
        update: owned(given["update"]),
      };
    default: {
      const _exhaustive: never = operation;
      return _exhaustive;
    }
  }
}

/**
 * A Prisma client extension that scopes every model query to one Account, and
 * refuses raw queries, which it can't scope.
 */
export function accountScope(scope: AccountScope) {
  return Prisma.defineExtension({
    name: "account-scope",
    query: {
      $allOperations({ model, operation, args, query }) {
        if (model === undefined) throw new Error(`Can't scope ${operation} to an Account`);
        const scoped = scopedModels.get(model);
        if (!scoped) throw new Error(`${model} is not owned by an Account`);
        return query(scopedArgs({ operation, args, model: scoped, scope }));
      },
    },
  });
}
