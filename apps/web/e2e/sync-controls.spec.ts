import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { IPHONE_SAFARI, newDevice, signIn } from "./devices";
import { newAddress } from "./mail-sink";

// Settings' Sync section in each of its states, the desktop sidebar's Sync
// block, and a Device signed out from another one.

const syncSection = (page: Page) => page.getByRole("region", { name: "Sync", exact: true });
const syncSwitch = (page: Page) =>
  syncSection(page).getByRole("switch", { name: "Keep devices in step" });
const devicesList = (page: Page) => syncSection(page).getByRole("list", { name: "Your devices" });
const sidebarSync = (page: Page) => page.getByRole("region", { name: "Sync status" });

/** Answer every Sync request with a failure, or as if the network were gone. */
async function breakSync(page: Page, how: "failed" | "offline") {
  await page.route("**/api/v1/sync**", (route) =>
    how === "failed" ? route.fulfill({ status: 503 }) : route.abort("internetdisconnected"),
  );
}

test("signed out, the Sync section offers sign-in, and the sidebar shows no Sync", async ({
  page,
}) => {
  await page.goto("/settings");

  await expect(syncSection(page)).toContainText("Sign in to keep your devices in step");
  await expect(syncSection(page).getByRole("switch")).toHaveCount(0);
  await syncSection(page).getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/sign-in");
  await page.goto("/library");
  await expect(sidebarSync(page)).toHaveCount(0);
  await page.goto("/settings");
  await expectNoSeriousAxeIssues(page);
});

test("signed in, Sync is on: when it last synced, Sync now, and this Device in the list", async ({
  page,
}) => {
  await signIn(page, newAddress());
  await page.goto("/settings");

  await expect(syncSwitch(page)).toBeChecked();
  await expect(syncSection(page).getByRole("status")).toContainText("Synced just now", {
    timeout: 10_000,
  });
  await syncSection(page).getByRole("button", { name: "Sync now" }).click();
  await expect(syncSection(page).getByRole("button", { name: "Sync now" })).toBeEnabled();
  await expect(syncSection(page).getByRole("status")).toContainText("Synced just now");
  const thisDevice = devicesList(page).getByRole("listitem");
  await expect(thisDevice).toHaveCount(1);
  await expect(thisDevice).toContainText(/^Chrome on .+This device · Synced just now$/);
  await expect(thisDevice.getByRole("button")).toHaveCount(0);
  await expectNoSeriousAxeIssues(page);
});

test("the switch turns Sync off on this Device, and stays off after a reload", async ({ page }) => {
  await signIn(page, newAddress());
  await page.goto("/settings");

  await syncSwitch(page).click();

  await expect(syncSwitch(page)).not.toBeChecked();
  // The phone project's browser introduces itself as a phone.
  const kind = test.info().project.use.isMobile ? "phone" : "computer";
  await expect(syncSection(page).getByRole("status")).toHaveText(
    `Your books and notes stay on this ${kind} only.`,
  );
  await expect(syncSection(page).getByRole("button", { name: "Sync now" })).toHaveCount(0);
  await expect(devicesList(page)).toHaveCount(0);
  await expectNoSeriousAxeIssues(page);

  await page.reload();
  await expect(syncSwitch(page)).not.toBeChecked();
  await syncSwitch(page).press("Space");
  await expect(syncSwitch(page)).toBeChecked();
  await expect(syncSection(page).getByRole("status")).toContainText("Synced just now", {
    timeout: 10_000,
  });
});

test("says on a phone that books and notes stay on this phone", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "A phone of its own");
  if (!baseURL) throw new Error("No baseURL");
  const phone = await newDevice({
    browser,
    baseURL,
    userAgent: IPHONE_SAFARI,
    viewport: { width: 390, height: 844 },
  });
  await signIn(phone, newAddress());
  await phone.goto("/settings");

  await syncSwitch(phone).click();

  await expect(syncSection(phone).getByRole("status")).toHaveText(
    "Your books and notes stay on this phone only.",
  );
});

test("says when Sync is waiting for the network, and when it failed, with what to do", async ({
  page,
}) => {
  await signIn(page, newAddress());
  await page.goto("/settings");
  const status = syncSection(page).getByRole("status");
  await expect(status).toContainText("Synced just now", { timeout: 10_000 });

  await breakSync(page, "offline");
  await syncSection(page).getByRole("button", { name: "Sync now" }).click();
  await expect(status).toContainText(
    "Waiting for the networkChanges made here sync once this device is back online.",
  );
  await expectNoSeriousAxeIssues(page);

  await page.unroute("**/api/v1/sync**");
  await breakSync(page, "failed");
  await syncSection(page).getByRole("button", { name: "Sync now" }).click();
  await expect(status).toContainText("Sync didn’t go through");
  await expect(status).toContainText("try now with Sync now");
  await expectNoSeriousAxeIssues(page);

  await page.unroute("**/api/v1/sync**");
  await syncSection(page).getByRole("button", { name: "Sync now" }).click();
  await expect(status).toContainText("Synced just now");
});

test("the desktop sidebar shows when Sync last synced, the Devices by kind, and what stays in step", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "The sidebar block is the desktop's");
  if (!baseURL) throw new Error("No baseURL");
  const email = newAddress();
  const phone = await newDevice({ browser, baseURL, userAgent: IPHONE_SAFARI });
  const desktop = await newDevice({ browser, baseURL });
  await signIn(phone, email);
  await signIn(desktop, email);

  await desktop.goto("/library");

  const block = sidebarSync(desktop);
  await expect(block).toContainText("Synced just now", { timeout: 10_000 });
  await expect(block.getByRole("list", { name: "Your devices" }).getByRole("listitem")).toHaveText([
    /^Chrome on /,
    "Safari on iPhone",
  ]);
  await expect(block).toContainText(
    "Books, reading positions and highlights stay in step across your devices.",
  );
  await expectNoSeriousAxeIssues(desktop);
});

test("signing out another Device: it learns on its next request, and says its books and notes are still there", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Two Devices of their own");
  if (!baseURL) throw new Error("No baseURL");
  const email = newAddress();
  const phone = await newDevice({
    browser,
    baseURL,
    userAgent: IPHONE_SAFARI,
    viewport: { width: 390, height: 844 },
  });
  const desktop = await newDevice({ browser, baseURL });
  await signIn(phone, email);
  await signIn(desktop, email);
  await desktop.goto("/settings");
  const phoneRow = devicesList(desktop).getByRole("listitem").filter({ hasText: "iPhone" });
  await expect(phoneRow).toContainText("Safari on iPhone");
  await expectNoSeriousAxeIssues(desktop);

  await phoneRow.getByRole("button", { name: "Sign out Safari on iPhone" }).click();

  await expect(
    desktop.getByRole("status").filter({ hasText: "Signed out Safari on iPhone" }),
  ).toBeVisible();
  await expect(devicesList(desktop).getByRole("listitem")).toHaveCount(1);

  // The phone hears on its next request to the API: Sync asks every few seconds.
  await phone.goto("/library");
  await expect(
    phone.getByText("This device was signed out. Your books and notes are still here."),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoSeriousAxeIssues(phone);
  await phone.goto("/settings");
  await expect(syncSection(phone)).toContainText("Sign in to keep your devices in step");
  await expect(phone.getByRole("region", { name: "Account" })).toContainText("Sign in");
  await expectNoSeriousAxeIssues(phone);
});

test("says when the Devices can't be listed, and Try again lists them", async ({ page }) => {
  await signIn(page, newAddress());
  await page.route("**/api/v1/devices", (route) => route.fulfill({ status: 503 }));
  await page.goto("/settings");

  await expect(syncSection(page)).toContainText("Margin couldn’t list your devices.");
  await expectNoSeriousAxeIssues(page);
  await page.unroute("**/api/v1/devices");
  await syncSection(page).getByRole("button", { name: "Try again" }).click();

  await expect(devicesList(page).getByRole("listitem")).toHaveCount(1);
});
