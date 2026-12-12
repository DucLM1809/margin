import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { signIn } from "./devices";
import { NUMBERED, importBooks } from "./library";
import { newAddress } from "./mail-sink";
import { choose, textSizeStepper } from "./reading-controls";

const THEME_BACKGROUNDS = {
  Day: "rgb(255, 253, 248)",
  Paper: "rgb(245, 236, 218)",
  Night: "rgb(22, 38, 31)",
} as const;

const sampleLine = (page: Page) => page.getByRole("img", { name: "Sample text" });
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function top(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Not laid out");
  return box.y;
}

test(
  "Settings: the 46 px title, Reading defaults, Sync, Account and Your notes in the artboard's order",
  { tag: "@narrow" },
  async ({ page }) => {
    await importBooks(page, NUMBERED);
    await page.goto("/settings");

    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toHaveCSS(
      "font-size",
      "46px",
    );
    const headings = ["Reading defaults", "Sync", "Account", "Your notes"];
    for (const name of headings) {
      await expect(page.getByRole("heading", { level: 2, name, exact: true })).toHaveCSS(
        "font-size",
        "24px",
      );
    }
    const tops = await Promise.all(
      headings.map((name) => top(page.getByRole("heading", { level: 2, name, exact: true }))),
    );
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(page.getByRole("heading", { name: /Reading stats|Focus sounds/ })).toHaveCount(0);

    const typeface = page.getByRole("group", { name: "Typeface" });
    await expect(typeface.getByRole("radio", { name: "Atkinson Hyperlegible" })).toBeVisible();
    await expect(typeface.getByText("Atkinson", { exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Theme" })).not.toContainText("Aa");
    await expect(textSizeStepper(page).value).toHaveText("18 px");
    for (const segment of await page
      .getByRole("group", { name: /Theme|Typeface/ })
      .locator("label")
      .all()) {
      expect((await segment.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }

    await expect(sampleLine(page)).toHaveText("It is a truth universally acknowledged.");
    expect(await top(sampleLine(page))).toBeLessThan(
      await top(page.getByRole("group", { name: "Theme" })),
    );

    await expect(section(page, "Your notes")).toContainText(
      "Books stay on this device. Works with DRM-free EPUB 2 and EPUB 3.",
    );
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }),
    ).toHaveAttribute("aria-current", "page");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  },
);

test("the sample line follows theme, typeface and size as they change", async ({ page }) => {
  await page.goto("/settings");
  const sample = sampleLine(page);
  await expect(sample).toHaveCSS("font-size", "18px");

  await choose(page, { setting: "Theme", option: "Night" });
  await expect(sample).toHaveCSS("background-color", THEME_BACKGROUNDS.Night);
  await choose(page, { setting: "Theme", option: "Day" });
  await expect(sample).toHaveCSS("background-color", THEME_BACKGROUNDS.Day);
  await choose(page, { setting: "Typeface", option: "Atkinson Hyperlegible" });
  await expect(sample).toHaveCSS("font-family", /^"?Atkinson Hyperlegible/);
  await choose(page, { setting: "Text size", option: "22 px" });
  await expect(sample).toHaveCSS("font-size", "22px");
});

test("0 serious axe issues in every theme, signed out and signed in", async ({ page }) => {
  await page.goto("/settings");
  for (const theme of ["Day", "Paper", "Night"] as const) {
    await choose(page, { setting: "Theme", option: theme });
    await expect(sampleLine(page)).toHaveCSS("background-color", THEME_BACKGROUNDS[theme]);
    await expectNoSeriousAxeIssues(page);
  }

  await signIn(page, newAddress());
  await page.goto("/settings");
  const syncSwitch = section(page, "Sync").getByRole("switch");
  await expect(syncSwitch).toBeChecked();
  await expectNoSeriousAxeIssues(page);
  await syncSwitch.click();
  await expect(syncSwitch).not.toBeChecked();
  await expectNoSeriousAxeIssues(page);
  await page.getByRole("button", { name: "Delete Account" }).click();
  await expect(page.getByRole("button", { name: "Keep it" })).toBeFocused();
  await expectNoSeriousAxeIssues(page);
});

test("crossing 768 px keeps what the sections hold, such as an open Delete Account confirm", async ({
  page,
}) => {
  await signIn(page, newAddress());
  await page.goto("/settings");
  await page.getByRole("button", { name: "Delete Account" }).click();
  const keep = page.getByRole("button", { name: "Keep it" });
  await expect(keep).toBeFocused();

  await page.setViewportSize({ width: 1024, height: 844 });
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toHaveCSS(
    "font-size",
    "60px",
  );
  await expect(keep).toBeVisible();
});
