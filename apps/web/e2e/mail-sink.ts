import { expect, type Page } from "@playwright/test";

/** A new address, so each test signs in to its own Account. */
export const newAddress = () => `reader-${crypto.randomUUID()}@example.com`;

/** The last sign-in link the test API's mail sink got for `email`. */
export async function lastLink(page: Page, email: string): Promise<string> {
  const response = await page.request.get(
    `/api/v1/test/sign-in-links?${new URLSearchParams({ email }).toString()}`,
  );
  expect(response.ok()).toBe(true);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("link" in body)) throw new Error("No link");
  if (typeof body.link !== "string") throw new Error("No link");
  return body.link;
}
