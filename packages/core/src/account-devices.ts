import type { ApiSession, AuthorizedResponse } from "./account";
import { DEVICES_PATH, DevicesResponse, type AccountDevice } from "./api/devices";
import type { DeviceId } from "./api/auth";
import type { Library } from "./library";

/** How listing the Account's Devices went. */
export type DevicesOutcome =
  | { status: "listed"; devices: AccountDevice[] }
  /** This Device isn't signed in (or was just signed out elsewhere). */
  | { status: "signed-out" }
  /** The API couldn't be reached. */
  | { status: "offline" }
  /** The API failed, or answered with something it shouldn't have. */
  | { status: "failed" };

/** How signing out another Device went. */
export type DeviceSignOutOutcome =
  /** That Device is signed out now. */
  | { status: "device-signed-out" }
  /** The Account has no such Device signed in: it signed out already, or isn't the Account's. */
  | { status: "not-found" }
  | Exclude<DevicesOutcome, { status: "listed" }>;

/** The Devices part of the Library. */
export type AccountDevices = Pick<Library, "devices" | "signOutDevice">;

/** The signed-in Account's Devices, listed and signed out through the API. */
export function accountDevices(session: ApiSession): AccountDevices {
  return {
    async devices() {
      const answer = await session.request({ method: "GET", path: DEVICES_PATH });
      if (answer.status !== "answered") return unanswered(answer);
      if (!answer.response.ok) return { status: "failed" };
      const parsed = DevicesResponse.safeParse(await answer.response.json().catch(() => null));
      return parsed.success
        ? { status: "listed", devices: parsed.data.devices }
        : { status: "failed" };
    },

    async signOutDevice(deviceId: DeviceId) {
      const answer = await session.request({
        method: "DELETE",
        path: `${DEVICES_PATH}/${encodeURIComponent(deviceId)}`,
      });
      if (answer.status !== "answered") return unanswered(answer);
      if (answer.response.status === 404) return { status: "not-found" };
      return answer.response.ok ? { status: "device-signed-out" } : { status: "failed" };
    },
  };
}

/** How a request the API didn't answer ends. */
function unanswered(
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
