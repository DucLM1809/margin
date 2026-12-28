import { expect, type Locator, type Page } from "@playwright/test";
import { settled } from "./reader-layout";

/**
 * Text sizes the Stepper offers, smallest first. Mirrors TEXT_SIZES in
 * @margin/core, which can't be imported here (it loads @margin/epub, and so
 * foliate-js, a browser-only module).
 */
export const TEXT_SIZES = [15, 16, 17, 18, 20, 22, 24] as const;

/** Reader theme page colours and text colours, from the design tokens (design canvas). */
export const THEMES = {
  Day: { background: "rgb(255, 253, 248)", text: "rgb(26, 23, 20)" },
  Paper: { background: "rgb(245, 236, 218)", text: "rgb(42, 35, 26)" },
  Night: { background: "rgb(22, 38, 31)", text: "rgb(232, 223, 207)" },
} as const;
export const THEME_NAMES = ["Day", "Paper", "Night"] as const satisfies (keyof typeof THEMES)[];

/** The text-size Stepper in the Text & theme sheet or on Settings. */
export function textSizeStepper(page: Page) {
  const stepper = page.getByRole("group", { name: "Text size" });
  return {
    stepper,
    value: stepper.getByRole("status"),
    smaller: stepper.getByRole("button", { name: "Smaller text" }),
    larger: stepper.getByRole("button", { name: "Larger text" }),
  };
}

/** The size the Stepper shows, in px. */
async function shownSize(value: Locator): Promise<number> {
  return Number.parseInt((await value.textContent()) ?? "", 10);
}

/** Step the text size to `size` px, one size at a time. */
export async function setTextSize(page: Page, size: number) {
  const { value, smaller, larger } = textSizeStepper(page);
  for (let step = 0; step < TEXT_SIZES.length; step++) {
    const now = await shownSize(value);
    if (now === size) break;
    await (now < size ? larger : smaller).click();
    await expect(value).not.toHaveText(`${now} px`);
  }
  await expect(value).toHaveText(`${size} px`);
}

/**
 * Pick a Reading setting in the Text & theme sheet or on Settings: steps the
 * Stepper for a text size ("20 px"), checks the named radio for the rest.
 */
export async function choose(page: Page, { setting, option }: { setting: string; option: string }) {
  if (setting === "Text size") {
    await setTextSize(page, Number.parseInt(option, 10));
    return;
  }
  const radio = page
    .getByRole("group", { name: setting })
    .getByRole("radio", { name: option, exact: true });
  await radio.check();
  await expect(radio).toBeChecked();
}

/** Pick a theme from the reader: opens the Text & theme sheet, then closes it. */
export async function pickTheme(page: Page, theme: (typeof THEME_NAMES)[number]) {
  const sheet = page.getByRole("dialog", { name: "Text and theme" });
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Text and theme", exact: true })
    .click();
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await choose(page, { setting: "Theme", option: theme });
  await sheet.getByRole("button", { name: "Close text and theme" }).click();
  await expect(sheet).toBeHidden();
}
