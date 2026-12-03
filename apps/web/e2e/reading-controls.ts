import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Text sizes the Stepper offers, smallest first. Mirrors TEXT_SIZES in
 * @margin/core, which can't be imported here (it loads @margin/epub, and so
 * foliate-js, a browser-only module).
 */
export const TEXT_SIZES = [15, 16, 17, 18, 20, 22, 24] as const;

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
