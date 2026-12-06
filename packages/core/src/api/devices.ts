import { z } from "zod";
import { DeviceId, DeviceKind } from "./auth";

/**
 * Where a signed-in Device lists its Account's Devices (GET), and signs
 * another one out (DELETE `/devices/:id`), below the API's base path.
 */
export const DEVICES_PATH = "/devices";

/**
 * One of the Account's signed-in Devices: its name and kind as it introduced
 * itself, such as "Chrome on Mac", when it last synced (ms since the epoch,
 * null before it has), and whether it is the Device asking.
 */
export const AccountDevice = z.object({
  id: DeviceId,
  name: z.string(),
  kind: DeviceKind,
  lastSyncedAt: z.number().int().nonnegative().nullable(),
  thisDevice: z.boolean(),
});
export type AccountDevice = z.infer<typeof AccountDevice>;

/**
 * `GET /devices`: the Account's signed-in Devices, the one asking first, then
 * the one that synced most recently.
 */
export const DevicesResponse = z.object({ devices: z.array(AccountDevice) });
export type DevicesResponse = z.infer<typeof DevicesResponse>;

/** `DELETE /devices/:id`'s path parameter. */
export const DeviceParams = z.object({ id: DeviceId });
export type DeviceParams = z.infer<typeof DeviceParams>;
