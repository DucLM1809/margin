import { z } from "zod";
import {
  ACCOUNT_PATH,
  AUTH_PATHS,
  DeviceId,
  EmailAddress,
  SessionResponse,
  type DeviceDescription,
  type EmailAddress as Email,
} from "./api/auth";
import type { Library } from "./library";
import type { MarginDatabase, WriteQueue } from "./storage";

/** Whether this Device is signed in to an Account, and as which address. */
export type AccountState =
  /** Never signed in, or signed out here. */
  | { status: "signed-out" }
  /**
   * Signed out from another Device (or its session ended there), learned on
   * a request to the API since the library opened. Everything here stays.
   */
  | { status: "signed-out-elsewhere" }
  | { status: "signed-in"; email: Email };

/** How asking for a sign-in link went. */
export type SignInLinkOutcome =
  /** Sent to the address as the Account knows it (trimmed, lower-cased). */
  | { status: "sent"; email: Email }
  /** Too many links were asked for that address, or from this network, in the last hour. */
  | { status: "rate-limited" }
  | { status: "not-an-address" }
  /** The API couldn't be reached, or failed. */
  | { status: "failed" };

/** How completing sign-in with a link's token went. */
export type SignInOutcome =
  | { status: "signed-in"; email: Email }
  /** The link expired, was used already, or was never sent. */
  | { status: "link-not-valid" }
  /** The API couldn't be reached, or failed. */
  | { status: "failed" };

/** How deleting the Account went. */
export type DeleteAccountOutcome =
  /** Erased on the server, every Device signed out; everything on this Device stays. */
  | { status: "deleted" }
  /** This Device isn't signed in, or its session had ended: nothing was deleted from here. */
  | { status: "signed-out" }
  /** The API couldn't be reached; nothing was deleted, and this Device stays signed in. */
  | { status: "offline" }
  /** The API failed; nothing was deleted, and this Device stays signed in. */
  | { status: "failed" };

/** What this Device keeps about its Account: settings key "account". */
const StoredAccount = z.object({ email: EmailAddress, deviceId: DeviceId });

/** A session is refreshed this long before its access token runs out (ms). */
const REFRESH_MARGIN = 60 * 1000;

/** How long a request to the API may take before it counts as unreachable (ms). */
const REQUEST_TIMEOUT = 15 * 1000;

/** Refreshes from every tab of this origin take turns: they share one refresh cookie. */
const REFRESH_LOCK = "margin-auth-refresh";

/** The Account part of the Library. */
export type Account = Pick<
  Library,
  | "account"
  | "onAccountChange"
  | "requestSignInLink"
  | "signInAddress"
  | "completeSignIn"
  | "checkAccount"
  | "signOut"
  | "deleteAccount"
>;

/** What answered a request made for the signed-in Device. */
export type AuthorizedResponse =
  /** The API answered (with any status but a 401 that refreshing didn't cure). */
  | { status: "answered"; response: Response }
  /** This Device isn't signed in, or its session has ended (it is signed out now). */
  | { status: "signed-out" }
  /** The API couldn't be reached. */
  | { status: "unreachable" };

/** A request to the API, below its base path. */
export type ApiRequest =
  { method: "GET" | "DELETE"; path: string } | { method: "POST"; path: string; body: unknown };

/** The session of the signed-in Device, for the Library's own requests to the API (Sync). */
export interface ApiSession {
  /** This Device's id on its Account, or null when signed out. */
  deviceId(): DeviceId | null;
  /**
   * Send a request with the access token, refreshing the session first when
   * the token has run out (as after being offline), and once more if the API
   * refuses it. A Device whose session has ended is signed out, and so is
   * `as`, the Device asking (the one signed in now unless given), once
   * another sign-in has taken its place.
   */
  request(request: ApiRequest, options?: { as?: DeviceId }): Promise<AuthorizedResponse>;
}

/**
 * This Device's Account: its state, kept in the library's database, and its
 * session with the API. The access token stays in memory; the refresh token
 * is an httpOnly cookie the browser keeps, so a reload restores the session.
 */
export async function openAccount({
  db,
  apiBase,
  device,
  write,
}: {
  db: MarginDatabase;
  /** Where the API is, such as "/api/v1" on this origin. */
  apiBase: string;
  /** How this Device introduces itself when it signs in. */
  device: DeviceDescription;
  /** The library's write queue, so Account writes keep their order with the rest. */
  write: WriteQueue;
}): Promise<{ account: Account; session: ApiSession }> {
  const stored = StoredAccount.safeParse((await db.settings.get("account"))?.value);
  let state: AccountState = stored.success
    ? { status: "signed-in", email: stored.data.email }
    : { status: "signed-out" };
  let deviceId: DeviceId | null = stored.success ? stored.data.deviceId : null;
  let session: { accessToken: string; expiresAt: number } | null = null;
  // Counts sign-ins and sign-outs, so a refresh that answers after one doesn't undo it.
  let epoch = 0;
  let checking: Promise<AccountState> | null = null;
  const listeners = new Set<(state: AccountState) => void>();

  function setState(next: AccountState): void {
    state = next;
    for (const listener of listeners) listener(state);
  }

  /** POST to the API; null when it can't be reached. */
  async function post({ path, body }: { path: string; body?: unknown }): Promise<Response | null> {
    try {
      return await fetch(`${apiBase}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
        credentials: "include",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      });
    } catch {
      return null;
    }
  }

  async function sessionIn(response: Response): Promise<SessionResponse | null> {
    const parsed = SessionResponse.safeParse(await response.json().catch(() => null));
    return parsed.success ? parsed.data : null;
  }

  /** Be signed in as the Device of a session the API started. */
  async function enter(started: SessionResponse): Promise<void> {
    epoch++;
    session = started;
    deviceId = started.deviceId;
    const { email } = started.account;
    await write(() =>
      db.transaction("rw", db.settings, async () => {
        await db.settings.put({ key: "account", value: { email, deviceId: started.deviceId } });
        await db.settings.delete("signInAddress");
      }),
    );
    setState({ status: "signed-in", email });
  }

  /**
   * Forget the session of `as`, the Device that asked: signed out here, or
   * (the API says) elsewhere. An Account joined since, here or in another
   * tab, stays.
   */
  async function forget({
    as,
    where,
  }: {
    as: DeviceId | null;
    where: "here" | "elsewhere";
  }): Promise<void> {
    if (deviceId !== as) return;
    epoch++;
    session = null;
    deviceId = null;
    if (as !== null) {
      await write(() =>
        db.transaction("rw", db.settings, async () => {
          if (await isSignedInAs({ db, deviceId: as })) await db.settings.delete("account");
        }),
      );
    }
    if (where === "here" && state.status !== "signed-out") setState({ status: "signed-out" });
    if (where === "elsewhere" && state.status === "signed-in") {
      setState({ status: "signed-out-elsewhere" });
    }
  }

  async function refresh(): Promise<AccountState> {
    if (state.status !== "signed-in") return state;
    const started = epoch;
    const as = deviceId;
    const response = await inTurn(async () => {
      // Another tab may have refreshed while this one waited its turn; the
      // cookie it got is this one's too, so refreshing again is safe.
      if (session && session.expiresAt - Date.now() > REFRESH_MARGIN) return null;
      return post({ path: AUTH_PATHS.refresh });
    });
    if (started !== epoch || response === null) return state;
    if (response.status === 401) {
      await forget({ as, where: "elsewhere" });
      return state;
    }
    const refreshed = response.ok ? await sessionIn(response) : null;
    if (!refreshed || started !== epoch) return state;
    // The cookie is another Device's: another tab signed in again, or this one did and the
    // answer was lost.
    if (refreshed.deviceId !== deviceId) await enter(refreshed);
    else session = refreshed;
    return state;
  }

  function checkAccount(): Promise<AccountState> {
    if (state.status !== "signed-in") return Promise.resolve(state);
    checking ??= refresh().finally(() => {
      checking = null;
    });
    return checking;
  }

  /** Send a request with an access token; null when the API can't be reached. */
  async function send({
    request,
    accessToken,
  }: {
    request: ApiRequest;
    accessToken: string;
  }): Promise<Response | null> {
    const authorization = `Bearer ${accessToken}`;
    try {
      return await fetch(`${apiBase}${request.path}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
        ...(request.method === "POST"
          ? {
              method: "POST",
              headers: { authorization, "content-type": "application/json" },
              body: JSON.stringify(request.body),
            }
          : { method: request.method, headers: { authorization } }),
      });
    } catch {
      return null;
    }
  }

  const apiSession: ApiSession = {
    deviceId: () => deviceId,

    async request(request, { as = deviceId } = {}) {
      // A second try, with a refreshed session, when the API refuses the token.
      for (let attempt = 1; ; attempt++) {
        if (!session || session.expiresAt - Date.now() <= REFRESH_MARGIN) await checkAccount();
        if (state.status !== "signed-in" || as !== deviceId) return { status: "signed-out" };
        const current = session;
        if (!current) return { status: "unreachable" };
        const response = await send({ request, accessToken: current.accessToken });
        if (!response) return { status: "unreachable" };
        if (response.status !== 401 || attempt === 2) return { status: "answered", response };
        // Expired early, or the Device was signed out: refreshing tells which.
        if (session === current) session = null;
      }
    },
  };

  const account: Account = {
    account: () => state,

    onAccountChange(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },

    async requestSignInLink(email) {
      const address = EmailAddress.safeParse(email);
      if (!address.success) return { status: "not-an-address" };
      const response = await post({ path: AUTH_PATHS.magicLink, body: { email: address.data } });
      if (response?.status === 202) {
        await write(() => db.settings.put({ key: "signInAddress", value: address.data }));
        return { status: "sent", email: address.data };
      }
      return response?.status === 429 ? { status: "rate-limited" } : { status: "failed" };
    },

    async signInAddress() {
      const address = EmailAddress.safeParse((await db.settings.get("signInAddress"))?.value);
      return address.success ? address.data : null;
    },

    async completeSignIn(token) {
      // Signed in already, the refresh cookie goes with this request, and the
      // API signs out the earlier Device once the new sign-in has worked.
      const response = await post({ path: AUTH_PATHS.verify, body: { token, device } });
      if (response?.status === 401) return { status: "link-not-valid" };
      const signedIn = response?.ok ? await sessionIn(response) : null;
      if (!signedIn) return { status: "failed" };
      await enter(signedIn);
      return { status: "signed-in", email: signedIn.account.email };
    },

    checkAccount,

    async signOut() {
      // Signed out here whether or not the API hears of it.
      const as = deviceId;
      await post({ path: AUTH_PATHS.logout });
      await forget({ as, where: "here" });
    },

    async deleteAccount() {
      if (state.status !== "signed-in") return { status: "signed-out" };
      const as = deviceId;
      const answer = await apiSession.request({ method: "DELETE", path: ACCOUNT_PATH });
      if (answer.status !== "answered") return unanswered(answer);
      if (!answer.response.ok) return { status: "failed" };
      // The API has signed out every Device, this one with them.
      await forget({ as, where: "here" });
      return { status: "deleted" };
    },
  };
  return { account, session: apiSession };
}

/** Whether this library, in whichever tab, is still signed in as `deviceId`. */
export async function isSignedInAs({
  db,
  deviceId,
}: {
  db: MarginDatabase;
  deviceId: DeviceId;
}): Promise<boolean> {
  const stored = StoredAccount.safeParse((await db.settings.get("account"))?.value);
  return stored.success && stored.data.deviceId === deviceId;
}

/** Run `task` when no other tab of this origin is refreshing. */
async function inTurn<T>(task: () => Promise<T>): Promise<T> {
  // Without Web Locks (older browsers), tabs refresh as they please.
  if (typeof navigator.locks === "undefined") return task();
  return navigator.locks.request(REFRESH_LOCK, task);
}

/** How a request the API didn't answer ends. */
export function unanswered(
  answer: Exclude<AuthorizedResponse, { status: "answered" }>,
): { status: "signed-out" } | { status: "offline" } {
  switch (answer.status) {
    case "signed-out":
      return { status: "signed-out" };
    case "unreachable":
      return { status: "offline" };
    default: {
      const _exhaustive: never = answer;
      return _exhaustive;
    }
  }
}
