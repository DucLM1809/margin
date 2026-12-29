import { vi } from "vitest";
import { SYNC_PATH } from "../../src/api";
import type { TestDevice } from "./devices";

/**
 * Hold the answer to the Device's next request to `path` (a push unless told
 * otherwise) until released, `held` once it is on its way: the API's own, or
 * a refusal in its place.
 */
export function holdNextAnswer({
  device,
  method = "POST",
  path = SYNC_PATH,
  answer = "own",
}: {
  device: TestDevice;
  method?: "GET" | "POST" | "DELETE";
  path?: string;
  answer?: "own" | "refusal";
}): { held: Promise<void>; release: () => void } {
  const send = window.fetch.bind(window);
  let hold = () => {};
  let release = () => {};
  const held = new Promise<void>((resolve) => (hold = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  let holding = true;
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    const isHeld = typeof input === "string" && input.startsWith(`${device.apiBase}${path}`);
    if (!holding || !isHeld || init?.method !== method) return send(input, init);
    holding = false;
    const response =
      answer === "refusal" ? new Response(null, { status: 400 }) : await send(input, init);
    hold();
    await released;
    return response;
  });
  return { held, release: () => release() };
}
