import { z } from "zod";

/** The id of an Account: the key every Account-owned row is scoped by. */
export type AccountId = string & { readonly __brand: "AccountId" };

const uuid = z.uuid();

export function isAccountId(value: unknown): value is AccountId {
  return uuid.safeParse(value).success;
}

export function parseAccountId(value: unknown): AccountId {
  if (!isAccountId(value)) throw new Error("Not an Account id");
  return value;
}
