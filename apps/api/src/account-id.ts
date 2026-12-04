import { z } from "zod";

/** The id of an Account: the key every Account-owned row is scoped by. */
export const AccountId = z.uuid().brand<"AccountId">();
export type AccountId = z.infer<typeof AccountId>;
