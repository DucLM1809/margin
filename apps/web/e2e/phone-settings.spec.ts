import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoSeriousAxeIssues } from "./axe";
import { signIn } from "./devices";
import { NUMBERED, importBooks } from "./library";
import { newAddress } from "./mail-sink";
import { THEMES, choose, textSizeStepper } from "./reading-controls";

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
    // The chosen segment is filled with ink, as on the artboard.
    const chosenTheme = page
      .getByRole("group", { name: "Theme" })
      .locator("label")
      .filter({ has: page.locator("input:checked") });
    await expect(chosenTheme).toHaveCSS("background-color", "rgb(26, 23, 20)");
    await expect(chosenTheme).toHaveCSS("color", "rgb(251, 247, 240)");

    // Text size on one row: the label, then the two A buttons with the size between.
    const { stepper, value, smaller, larger } = textSizeStepper(page);
    await expect(value).toHaveText("18 px");
    const label = await stepper.getByText("Text size", { exact: true }).boundingBox();
    const buttons = await Promise.all([smaller.boundingBox(), larger.boundingBox()]);
    for (const button of buttons) {
      expect(button?.width).toBe(48);
      expect(button?.height).toBe(44);
      expect(
        Math.abs(
          (button?.y ?? 0) +
            (button?.height ?? 0) / 2 -
            ((label?.y ?? 0) + (label?.height ?? 0) / 2),
        ),
      ).toBeLessThanOrEqual(2);
      expect(button?.x).toBeGreaterThan((label?.x ?? 0) + (label?.width ?? 0));
    }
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
      "Books stay on this device. Works with DRM-free EPUB 2, EPUB 3 and PDF files.",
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
  await expect(sample).toHaveCSS("background-color", THEMES.Night.background);
  await choose(page, { setting: "Theme", option: "Day" });
  await expect(sample).toHaveCSS("background-color", THEMES.Day.background);
  await choose(page, { setting: "Typeface", option: "Atkinson Hyperlegible" });
  await expect(sample).toHaveCSS("font-family", /^"?Atkinson Hyperlegible/);
  await choose(page, { setting: "Text size", option: "22 px" });
  await expect(sample).toHaveCSS("font-size", "22px");
});

test("0 serious axe issues in every theme, signed out and signed in", async ({ page }) => {
  await page.goto("/settings");
  for (const theme of ["Day", "Paper", "Night"] as const) {
    await choose(page, { setting: "Theme", option: theme });
    await expect(sampleLine(page)).toHaveCSS("background-color", THEMES[theme].background);
    // The chosen segment's ink fill fades in: axe checks its contrast once it has.
    await expect(
      page.getByRole("group", { name: "Theme" }).locator("label").filter({ hasText: theme }),
    ).toHaveCSS("background-color", "rgb(26, 23, 20)");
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
