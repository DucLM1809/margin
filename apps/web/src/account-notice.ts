import { EmailAddress } from "@margin/core/api";
import { z } from "zod";

/** Navigation state that has the library confirm a sign-in in a Toast, naming the address. */
const SignedInNotice = z.object({ signedIn: EmailAddress });
export type SignedInNotice = z.infer<typeof SignedInNotice>;

/** The address just signed in as, from navigation state, or null when it names none. */
export function signedInIn(state: unknown): EmailAddress | null {
  const parsed = SignedInNotice.safeParse(state);
  return parsed.success ? parsed.data.signedIn : null;
}

/** Navigation state that opens /sign-in at "Check your inbox", a link just sent to the address. */
const SentLink = z.object({ sentTo: EmailAddress });
export type SentLink = z.infer<typeof SentLink>;

/** The address a link was just sent to, from navigation state, or null. */
export function sentToIn(state: unknown): EmailAddress | null {
  const parsed = SentLink.safeParse(state);
  return parsed.success ? parsed.data.sentTo : null;
}
