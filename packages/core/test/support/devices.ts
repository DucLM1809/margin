import type { Library } from "../../src/index";
import { freshLibrary } from "../library-helper";

/** A Library that is a Device of its own, with a network that a test can take away. */
export interface TestDevice {
  library: Library;
  /** The Library's storage name. */
  name: string;
  /** Where it reaches the API. */
  apiBase: string;
  /** Requests to the API fail from now on, as when the network is lost. */
  goOffline(): Promise<void>;
  /** Requests reach the API again, and the window hears that the network is back. */
  goOnline(): Promise<void>;
  /** Requests reach an API that fails them all (503), until `goOnline`. */
  breakApi(): Promise<void>;
}

/**
 * A Library on its own empty storage that reaches the API at a path of its
 * own (test/support/devices-proxy.ts), so it keeps its own session: two of
 * them in one test page are two Devices.
 */
export async function freshDevice(): Promise<TestDevice> {
  const id = crypto.randomUUID();
  const name = `test-${id}`;
  const apiBase = `/devices/${id}/api/v1`;
  const library = await freshLibrary(name, { apiBase });
  const setNetwork = async (state: "online" | "offline" | "failing") => {
    const response = await fetch(`/__test/devices/${id}/network/${state}`, { method: "POST" });
    if (!response.ok) throw new Error(`Couldn't take ${id} ${state}`);
  };
  return {
    library,
    name,
    apiBase,
    goOffline: () => setNetwork("offline"),
    breakApi: () => setNetwork("failing"),
    async goOnline() {
      await setNetwork("online");
      window.dispatchEvent(new Event("online"));
    },
  };
}
