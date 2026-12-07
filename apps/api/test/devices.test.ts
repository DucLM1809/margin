import { randomUUID } from "node:crypto";
import {
  ApiError,
  DevicesResponse,
  EmailAddress,
  SessionResponse,
  type AccountDevice,
  type DeviceDescription,
} from "@margin/core/api";
import { describe, expect, it } from "vitest";
import { startTestApi, type TestApi } from "./support/api";

const MINUTE = 60 * 1000;

/** A signed-in Device of an Account. */
interface Device {
  api: TestApi;
  deviceId: string;
  accessToken: string;
  /** Its refresh cookie, `name=value`. */
  cookie: string;
}

function post({
  api,
  path,
  body,
  headers = {},
}: {
  api: TestApi;
  path: string;
  body: unknown;
  headers?: Record<string, string>;
}) {
  return api.fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** Sign a new Device, introducing itself as `device`, in to the Account of `email`. */
async function signIn({
  api,
  email,
  device,
}: {
  api: TestApi;
  email: string;
  device: DeviceDescription;
}): Promise<Device> {
  const address = EmailAddress.parse(email);
  expect((await post({ api, path: "/auth/magic-link", body: { email: address } })).status).toBe(
    202,
  );
  const link = api.sink.lastLink(address);
  const token = link && new URLSearchParams(new URL(link).hash.slice(1)).get("token");
  if (!token) throw new Error(`No link for ${address}`);
  const response = await post({ api, path: "/auth/verify", body: { token, device } });
  expect(response.status).toBe(200);
  const session = SessionResponse.parse(await response.json());
  const cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  return { api, deviceId: session.deviceId, accessToken: session.accessToken, cookie };
}

const newEmail = () => `reader-${randomUUID()}@example.com`;

/** A Mac and an iPhone signed in to one Account (of `email`). */
async function macAndPhone(api: TestApi, email = newEmail()): Promise<[Device, Device]> {
  return [
    await signIn({ api, email, device: { name: "Chrome on Mac", kind: "computer" } }),
    await signIn({ api, email, device: { name: "Safari on iPhone", kind: "phone" } }),
  ];
}

function bearer(device: Device) {
  return { authorization: `Bearer ${device.accessToken}` };
}

function listDevices(device: Device) {
  return device.api.fetch("/devices", { headers: bearer(device) });
}

async function listed(device: Device): Promise<AccountDevice[]> {
  const response = await listDevices(device);
  expect(response.status).toBe(200);
  return DevicesResponse.parse(await response.json()).devices;
}

function signOutDevice({ by, id }: { by: Device; id: string }) {
  return by.api.fetch(`/devices/${id}`, { method: "DELETE", headers: bearer(by) });
}

/** A pull from the start, as Sync does every few seconds. */
function pull(device: Device) {
  return device.api.fetch("/sync?since=0", { headers: bearer(device) });
}

async function errorOf(response: Response): Promise<ApiError> {
  return ApiError.parse(await response.json());
}

describe("GET /devices", () => {
  it("lists the Account's signed-in Devices by name and kind, this one first and marked", async () => {
    const api = await startTestApi();
    const [mac, phone] = await macAndPhone(api);

    expect(await listed(phone)).toEqual([
      {
        id: phone.deviceId,
        name: "Safari on iPhone",
        kind: "phone",
        lastSyncedAt: null,
        thisDevice: true,
      },
      {
        id: mac.deviceId,
        name: "Chrome on Mac",
        kind: "computer",
        lastSyncedAt: null,
        thisDevice: false,
      },
    ]);
  });

  it("says when each Device last synced, the most recent first after this one", async () => {
    const api = await startTestApi();
    const email = newEmail();
    const [mac, phone] = await macAndPhone(api, email);
    const tablet = await signIn({
      api,
      email,
      device: { name: "Safari on iPad", kind: "tablet" },
    });

    expect((await pull(phone)).status).toBe(200);
    const phoneSynced = api.clock.now().getTime();
    api.clock.advance(5 * MINUTE);
    expect((await pull(mac)).status).toBe(200);
    const macSynced = api.clock.now().getTime();

    expect(
      (await listed(tablet)).map(({ name, lastSyncedAt }) => ({ name, lastSyncedAt })),
    ).toEqual([
      { name: "Safari on iPad", lastSyncedAt: null },
      { name: "Chrome on Mac", lastSyncedAt: macSynced },
      { name: "Safari on iPhone", lastSyncedAt: phoneSynced },
    ]);
  });

  it("leaves out a Device that signed out", async () => {
    const api = await startTestApi();
    const [mac, phone] = await macAndPhone(api);

    await post({ api, path: "/auth/logout", body: {}, headers: { cookie: mac.cookie } });

    expect((await listed(phone)).map(({ id }) => id)).toEqual([phone.deviceId]);
  });

  it("lists only the asking Device's own Account", async () => {
    const api = await startTestApi();
    const [mac] = await macAndPhone(api);
    const stranger = await signIn({
      api,
      email: newEmail(),
      device: { name: "Firefox on Linux", kind: "computer" },
    });

    expect((await listed(stranger)).map(({ id }) => id)).toEqual([stranger.deviceId]);
    expect((await listed(mac)).map(({ id }) => id)).not.toContain(stranger.deviceId);
  });

  it("is refused without a valid access token", async () => {
    const api = await startTestApi();

    const response = await api.fetch("/devices");

    expect(response.status).toBe(401);
    expect(await errorOf(response)).toEqual({ error: "unauthorized" });
  });
});

describe("DELETE /devices/:id", () => {
  it("signs another Device out: its next request is refused, and it leaves the list", async () => {
    const api = await startTestApi();
    const [mac, phone] = await macAndPhone(api);

    const response = await signOutDevice({ by: mac, id: phone.deviceId });

    expect(response.status).toBe(204);
    expect((await pull(phone)).status).toBe(401);
    const refreshed = await post({
      api,
      path: "/auth/refresh",
      body: {},
      headers: { cookie: phone.cookie },
    });
    expect(refreshed.status).toBe(401);
    expect((await listed(mac)).map(({ id }) => id)).toEqual([mac.deviceId]);
  });

  it("can't sign out another Account's Device", async () => {
    const api = await startTestApi();
    const [mac] = await macAndPhone(api);
    const stranger = await signIn({
      api,
      email: newEmail(),
      device: { name: "Firefox on Linux", kind: "computer" },
    });

    const response = await signOutDevice({ by: stranger, id: mac.deviceId });

    expect(response.status).toBe(404);
    expect(await errorOf(response)).toEqual({ error: "not-found" });
    expect((await pull(mac)).status).toBe(200);
  });

  it("is not found for a Device already signed out", async () => {
    const api = await startTestApi();
    const [mac, phone] = await macAndPhone(api);
    await signOutDevice({ by: mac, id: phone.deviceId });

    const response = await signOutDevice({ by: mac, id: phone.deviceId });

    expect(response.status).toBe(404);
  });

  it("refuses an id that isn't a Device's", async () => {
    const api = await startTestApi();
    const [mac] = await macAndPhone(api);

    expect((await signOutDevice({ by: mac, id: "not-a-uuid" })).status).toBe(400);
  });

  it("is refused without a valid access token", async () => {
    const api = await startTestApi();
    const [mac] = await macAndPhone(api);

    const response = await api.fetch(`/devices/${mac.deviceId}`, { method: "DELETE" });

    expect(response.status).toBe(401);
    expect((await pull(mac)).status).toBe(200);
  });
});
