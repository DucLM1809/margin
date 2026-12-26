import { describe, expect, it, vi } from "vitest";
import { describeDevice, type Library, type SyncStatus } from "../../src/index";
import { buildEpub, cfiAt, text } from "../epub-builder";
import { freshLibrary, importOne } from "../library-helper";
import { freshDevice, type TestDevice } from "../support/devices";
import { accountStates, newAddress, signIn } from "../support/sign-in";

const BOOK = {
  title: "Two Chapters",
  chapters: [
    { title: "One", body: `<p>${text(3 * 1024)}</p>` },
    { title: "Two", body: `<p>${text(2 * 1024)}</p>` },
  ],
};

const OTHER_BOOK = {
  title: "Another Book",
  chapters: [{ title: "Only", body: `<p>${text(2 * 1024)}</p>` }],
};

/** Any time (ms since the epoch); unknown, as Vitest types its matchers as any. */
const A_TIME: unknown = expect.any(Number);

/** Two Devices signed in to one Account, each having synced once. */
async function twoDevices(): Promise<[TestDevice, TestDevice]> {
  const email = newAddress();
  const laptop = await freshDevice();
  const phone = await freshDevice();
  await signIn(laptop.library, email);
  await signIn(phone.library, email);
  for (const { library } of [laptop, phone, laptop]) {
    expect(await library.syncNow()).toEqual({ status: "synced" });
  }
  return [laptop, phone];
}

/** Every Sync status a Library tells `listener` from now on, starting with the current one. */
function syncStatuses(library: Library): SyncStatus[] {
  const statuses: SyncStatus[] = [];
  library.onSyncStatusChange((status) => statuses.push(status));
  return statuses;
}

/** The Book titles a Device knows: on it, and On your other Devices. */
async function titlesOn(library: Library) {
  const [here, elsewhere] = await Promise.all([library.books(), library.booksOnOtherDevices()]);
  return {
    here: here.map(({ title }) => title),
    elsewhere: elsewhere.map(({ title }) => title),
  };
}

/** The id of the Device a Library is signed in as, from its own Devices list. */
async function deviceIdOf(library: Library) {
  const listed = await library.devices();
  if (listed.status !== "listed") throw new Error(`Devices not listed: ${listed.status}`);
  const self = listed.devices.find(({ thisDevice }) => thisDevice);
  if (!self) throw new Error("This Device isn't listed");
  return self.id;
}

describe("The Sync switch", () => {
  it("is on, and Sync idle, once a Device signs in", async () => {
    const device = await freshDevice();
    await signIn(device.library);

    expect(["idle", "syncing"]).toContain(device.library.syncStatus().kind);
  });

  it("off stops sending and receiving while changes made here keep being recorded; on catches up", async () => {
    const [laptop, phone] = await twoDevices();

    await laptop.library.setSyncSwitch(false);
    const book = await importOne(laptop.library, buildEpub(BOOK));
    await laptop.library.recordPosition({
      bookId: book.id,
      kind: "epub",
      cfi: cfiAt({ spine: 1, offset: 100 }),
      cause: "page-turn",
    });
    await importOne(phone.library, buildEpub(OTHER_BOOK));
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });

    expect(await laptop.library.syncNow()).toEqual({ status: "off" });
    expect(laptop.library.syncStatus()).toEqual({ kind: "off" });
    expect(await laptop.library.pendingChanges()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entity: "book", id: book.id }),
        expect.objectContaining({ entity: "readingPosition", id: book.id }),
      ]),
    );
    expect(await titlesOn(laptop.library)).toEqual({ here: ["Two Chapters"], elsewhere: [] });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    expect(await titlesOn(phone.library)).toEqual({ here: ["Another Book"], elsewhere: [] });

    await laptop.library.setSyncSwitch(true);

    // Turning it on syncs at once, without being asked to.
    await vi.waitFor(async () => {
      expect(await laptop.library.pendingChanges()).toEqual([]);
      expect(await titlesOn(laptop.library)).toEqual({
        here: ["Two Chapters"],
        elsewhere: ["Another Book"],
      });
    });
    expect(await phone.library.syncNow()).toEqual({ status: "synced" });
    expect(await titlesOn(phone.library)).toEqual({
      here: ["Another Book"],
      elsewhere: ["Two Chapters"],
    });
  });

  it("stays off when the library is reopened, still signed in", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    const email = await signIn(first);
    await first.setSyncSwitch(false);
    first.close();

    const reopened = await freshLibrary(name);

    expect(reopened.syncStatus()).toEqual({ kind: "off" });
    expect(reopened.account()).toEqual({ status: "signed-in", email });
    expect(await reopened.syncNow()).toEqual({ status: "off" });
  });
});

describe("The Sync switch in two tabs", () => {
  it("turned in one tab is followed by the other on its next run", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    await signIn(first);
    const second = await freshLibrary(name);

    await first.setSyncSwitch(false);

    expect(await second.syncNow()).toEqual({ status: "off" });
    expect(second.syncStatus()).toEqual({ kind: "off" });

    await first.setSyncSwitch(true);

    expect(await second.syncNow()).toEqual({ status: "synced" });
  });
});

describe("The Sync status", () => {
  it("is signed out on a Device that isn't signed in", async () => {
    const device = await freshDevice();

    expect(device.library.syncStatus()).toEqual({ kind: "signed-out" });
  });

  it("moves through syncing to idle with when it synced, waiting for the network, failed, and back", async () => {
    const [laptop] = await twoDevices();
    const statuses = syncStatuses(laptop.library);
    const before = Date.now();

    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    const synced = laptop.library.syncStatus();
    await laptop.goOffline();
    expect(await laptop.library.syncNow()).toEqual({ status: "offline" });
    const offline = laptop.library.syncStatus();
    await laptop.breakApi();
    expect(await laptop.library.syncNow()).toEqual({ status: "failed" });
    const failed = laptop.library.syncStatus();

    expect(synced).toEqual({ kind: "idle", lastSyncedAt: A_TIME });
    const lastSyncedAt = synced.kind === "idle" ? synced.lastSyncedAt : null;
    expect(lastSyncedAt).toBeGreaterThanOrEqual(before);
    expect(offline).toEqual({ kind: "waiting-for-network", lastSyncedAt });
    expect(failed).toEqual({ kind: "failed", lastSyncedAt });
    expect(statuses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "syncing" }),
        synced,
        offline,
        failed,
      ]),
    );

    // The network coming back is a cue to sync again.
    await laptop.goOnline();
    await vi.waitFor(() =>
      expect(laptop.library.syncStatus()).toEqual({
        kind: "idle",
        lastSyncedAt: A_TIME,
      }),
    );
  });

  it("keeps when it last synced when the library is reopened", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await freshLibrary(name);
    await signIn(first);
    await first.syncNow();
    const synced = first.syncStatus();
    first.close();

    const reopened = await freshLibrary(name);

    expect(synced.kind).toBe("idle");
    expect(reopened.syncStatus()).toEqual(synced);
  });

  it("is signed out once the Device signs out", async () => {
    const [laptop] = await twoDevices();
    const statuses = syncStatuses(laptop.library);

    await laptop.library.signOut();

    expect(statuses.at(-1)).toEqual({ kind: "signed-out" });
  });
});

describe("The Account's Devices", () => {
  it("are listed with their names and kinds, this one marked, with when each last synced", async () => {
    const [laptop, phone] = await twoDevices();
    const { name, kind } = describeDevice(navigator);

    const listed = await laptop.library.devices();

    expect(listed).toEqual({
      status: "listed",
      devices: [
        {
          id: await deviceIdOf(laptop.library),
          name,
          kind,
          lastSyncedAt: A_TIME,
          thisDevice: true,
        },
        {
          id: await deviceIdOf(phone.library),
          name,
          kind,
          lastSyncedAt: A_TIME,
          thisDevice: false,
        },
      ],
    });
  });

  it("can't be listed while signed out, or offline", async () => {
    const device = await freshDevice();
    expect(await device.library.devices()).toEqual({ status: "signed-out" });

    await signIn(device.library);
    await device.goOffline();

    expect(await device.library.devices()).toEqual({ status: "offline" });
  });

  it("include none of another Account's", async () => {
    const [laptop] = await twoDevices();
    const stranger = await freshDevice();
    await signIn(stranger.library);

    const listed = await stranger.library.devices();

    expect(listed.status === "listed" ? listed.devices.length : null).toBe(1);
    expect(await stranger.library.signOutDevice(await deviceIdOf(laptop.library))).toEqual({
      status: "not-found",
    });
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
  });
});

describe("Signing out another Device", () => {
  it("signs it out on its next request, keeping everything on it, and says it was signed out elsewhere", async () => {
    const [laptop, phone] = await twoDevices();
    const book = await importOne(laptop.library, buildEpub(BOOK));
    expect(await laptop.library.syncNow()).toEqual({ status: "synced" });
    const states = accountStates(laptop.library);

    expect(await phone.library.signOutDevice(await deviceIdOf(laptop.library))).toEqual({
      status: "device-signed-out",
    });

    expect(await laptop.library.syncNow()).toEqual({ status: "signed-out" });
    expect(laptop.library.account()).toEqual({ status: "signed-out-elsewhere" });
    expect(states.at(-1)).toEqual({ status: "signed-out-elsewhere" });
    expect(laptop.library.syncStatus()).toEqual({ kind: "signed-out" });
    expect((await laptop.library.books()).map(({ id }) => id)).toEqual([book.id]);
    const listed = await phone.library.devices();
    expect(
      listed.status === "listed" ? listed.devices.map(({ thisDevice }) => thisDevice) : null,
    ).toEqual([true]);
  });

  it("leaves a Device signed out here, not elsewhere, when it signs out itself", async () => {
    const [laptop] = await twoDevices();

    await laptop.library.signOut();

    expect(laptop.library.account()).toEqual({ status: "signed-out" });
  });

  it("can sign in again afterwards", async () => {
    const [laptop, phone] = await twoDevices();
    await phone.library.signOutDevice(await deviceIdOf(laptop.library));
    await laptop.library.syncNow();

    const email = await signIn(laptop.library);

    expect(laptop.library.account()).toEqual({ status: "signed-in", email });
  });
});
