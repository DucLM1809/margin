import { API_BASE_PATH, SIGN_IN_LINK_TOKEN } from "../../src/api";
import type { AccountState, Library } from "../../src/index";

/** A new address, so each test signs in to its own Account. */
export function newAddress(): string {
  return `reader-${crypto.randomUUID()}@example.com`;
}

/** The token of the last sign-in link the test API's mail sink got for `email`. */
export async function lastSignInToken(email: string): Promise<string> {
  const response = await fetch(
    `${API_BASE_PATH}/test/sign-in-links?${new URLSearchParams({ email }).toString()}`,
  );
  if (!response.ok) throw new Error(`No sign-in link for ${email} (${response.status})`);
  const body: unknown = await response.json();
  const link =
    typeof body === "object" && body !== null && "link" in body && typeof body.link === "string"
      ? body.link
      : null;
  const token = link && new URLSearchParams(new URL(link).hash.slice(1)).get(SIGN_IN_LINK_TOKEN);
  if (!token) throw new Error(`No token in the link for ${email}`);
  return token;
}

/** Sign a Library in as `email` through the mail sink, as a reader would. */
export async function signIn(library: Library, email = newAddress()): Promise<string> {
  const sent = await library.requestSignInLink(email);
  if (sent.status !== "sent") throw new Error(`No link sent: ${sent.status}`);
  const signedIn = await library.completeSignIn(await lastSignInToken(email));
  if (signedIn.status !== "signed-in") throw new Error(`Not signed in: ${signedIn.status}`);
  return email;
}

/** Every Account state a Library tells `listener` from now on, starting with the current one. */
export function accountStates(library: Library): AccountState[] {
  const states: AccountState[] = [];
  library.onAccountChange((state) => states.push(state));
  return states;
}
