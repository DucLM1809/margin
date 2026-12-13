import { devices, expect, type Browser, type Page } from "@playwright/test";
import { API_BASE_PATH, AUTH_PATHS } from "@margin/core/api";
import { lastLink, newAddress } from "./mail-sink";

// Devices on one Account: each a browser context of its own, with its own
// storage and refresh cookie, signed in through the mail sink.

/** How Safari on an iPhone introduces itself. */
export const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/**
 * A new Device: a browser context of its own, at a desktop width unless
 * given another. One given a user agent introduces itself by it, as another
 * kind of Device; one given a Playwright device also takes its touch and
 * mobile settings.
 */
export async function newDevice({
  browser,
  baseURL,
  device,
  userAgent,
  viewport = { width: 1280, height: 800 },
}: {
  browser: Browser;
  baseURL: string;
  device?: (typeof devices)[string];
  userAgent?: string;
  viewport?: { width: number; height: number };
}) {
  const context = await browser.newContext({
    ...device,
    baseURL,
    viewport,
    ...(userAgent ? { userAgent } : {}),
  });
  return context.newPage();
}

/**
 * A phone on the phone artboards (390 × 844, with touch) and a desktop,
 * signed in to one new Account.
 */
export async function phoneAndDesktop({ browser, baseURL }: { browser: Browser; baseURL: string }) {
  const email = newAddress();
  const phone = await newDevice({
    browser,
    baseURL,
    device: devices["Pixel 7"],
    viewport: { width: 390, height: 844 },
  });
  const desktop = await newDevice({ browser, baseURL });
  await signIn(phone, email);
  await signIn(desktop, email);
  return { phone, desktop };
}

/**
 * Sign a Device in as `email` through the emailed link. The link is asked for
 * straight from the API: sign-in.spec.ts tests the form.
 */
export async function signIn(page: Page, email: string) {
  const sent = await page.request.post(`${API_BASE_PATH}${AUTH_PATHS.magicLink}`, {
    data: { email },
  });
  expect(sent.status()).toBe(202);
  await page.goto(await lastLink(page, email));
  await expect(page).toHaveURL("/library");
}
