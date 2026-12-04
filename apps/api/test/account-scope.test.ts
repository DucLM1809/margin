import { describe, expect, it } from "vitest";
import { scopedArgs, type AccountScope } from "../src/account-scope";
import { parseAccountId } from "../src/account-id";

// No model is Account-owned yet (#88), so these check the rewrite every
// Account-owned model's queries go through. Later slices test it over HTTP:
// one Account never reads or writes another's rows.

const accountId = parseAccountId("8f7b0d0e-5a51-4d36-9d0f-0b9d8c1f2a3b");
const hidden: AccountScope = { accountId, tombstones: "hidden" };
const tombstoned = { tombstones: true };
const kept = { tombstones: false };

describe("scopedArgs", () => {
  it("limits reads to the Account and hides tombstones", () => {
    expect(
      scopedArgs({
        operation: "findMany",
        args: { where: { title: "Middlemarch" } },
        model: tombstoned,
        scope: hidden,
      }),
    ).toEqual({ where: { title: "Middlemarch", accountId, deletedAt: null } });
  });

  it("scopes a read with no filter", () => {
    expect(scopedArgs({ operation: "count", args: {}, model: kept, scope: hidden })).toEqual({
      where: { accountId },
    });
  });

  it("overrides an Account the caller asked for", () => {
    const other = parseAccountId("0d4f1c56-6a0e-4b8e-9a51-3b1f6f2f0c11");

    expect(
      scopedArgs({
        operation: "findFirst",
        args: { where: { accountId: other } },
        model: kept,
        scope: hidden,
      }),
    ).toEqual({ where: { accountId } });
  });

  it("shows tombstones when the scope includes them", () => {
    expect(
      scopedArgs({
        operation: "findMany",
        args: {},
        model: tombstoned,
        scope: { accountId, tombstones: "included" },
      }),
    ).toEqual({ where: { accountId } });
  });

  it("limits updates and deletes to the Account's live rows", () => {
    for (const operation of ["update", "updateMany", "delete", "deleteMany"] as const) {
      expect(
        scopedArgs({ operation, args: { where: { id: "h1" } }, model: tombstoned, scope: hidden }),
      ).toEqual({ where: { id: "h1", accountId, deletedAt: null } });
    }
  });

  it("creates rows owned by the Account", () => {
    expect(
      scopedArgs({ operation: "create", args: { data: { id: "b1" } }, model: kept, scope: hidden }),
    ).toEqual({ data: { id: "b1", accountId } });
    expect(
      scopedArgs({
        operation: "createMany",
        args: { data: [{ id: "b1" }, { id: "b2" }] },
        model: kept,
        scope: hidden,
      }),
    ).toEqual({
      data: [
        { id: "b1", accountId },
        { id: "b2", accountId },
      ],
    });
  });

  it("upserts within the Account", () => {
    expect(
      scopedArgs({
        operation: "upsert",
        args: { where: { id: "b1" }, create: { id: "b1" }, update: { title: "Emma" } },
        model: tombstoned,
        scope: hidden,
      }),
    ).toEqual({
      where: { id: "b1", accountId, deletedAt: null },
      create: { id: "b1", accountId },
      update: { title: "Emma" },
    });
  });

  it("refuses an operation it can't scope", () => {
    expect(() =>
      scopedArgs({ operation: "findRaw", args: {}, model: kept, scope: hidden }),
    ).toThrow(/findRaw/);
  });
});
