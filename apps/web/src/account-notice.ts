import { t } from "./i18n/t";

/**
 * Navigation state that has the next screen confirm an Account change in a
 * Toast: signed in as an address, or signed out.
 */
export type AccountNotice = { account: "signed-in"; email: string } | { account: "signed-out" };

export function signedInNotice(email: string): AccountNotice {
  return { account: "signed-in", email };
}

/** The Account change navigation state names, or null when it names none. */
export function accountNoticeIn(state: unknown): AccountNotice | null {
  if (typeof state !== "object" || state === null || !("account" in state)) return null;
  if (state.account === "signed-out") return { account: "signed-out" };
  if (state.account !== "signed-in" || !("email" in state)) return null;
  return typeof state.email === "string" ? { account: "signed-in", email: state.email } : null;
}

/** What a Toast says about an Account change. */
export function accountMessage(notice: AccountNotice): string {
  switch (notice.account) {
    case "signed-in":
      return t("account.signedIn", { email: notice.email });
    case "signed-out":
      return t("account.signedOut");
    default: {
      const _exhaustive: never = notice;
      return _exhaustive;
    }
  }
}

/** Navigation state that opens /sign-in at "Check your inbox", a link just sent to `email`. */
export interface SentLink {
  sentTo: string;
}

/** The address a link was just sent to, from navigation state, or null. */
export function sentToIn(state: unknown): string | null {
  if (typeof state !== "object" || state === null || !("sentTo" in state)) return null;
  return typeof state.sentTo === "string" ? state.sentTo : null;
}
