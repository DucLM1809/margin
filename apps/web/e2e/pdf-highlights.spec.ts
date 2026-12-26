import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { isDesktop, notesLink } from "./app-layout";
import { expectNoSeriousAxeIssues } from "./axe";
import {
  dragAcross,
  highlightBar,
  noteField,
  noteMarker,
  selectionBar,
  swatch,
  token,
} from "./highlighting";
import { importAndOpen } from "./library";
import { distance, fromHex, pixelsIn, type ViewportBox } from "./pixels";
import { footer, turnPage } from "./reader-page";

const PDFS = path.resolve(import.meta.dirname, "../../../fixtures/pdf");
/** 15 Pages; "Letter 2" is the heading of Page 5, alone on its line. */
const TEXT_PDF = path.join(PDFS, "text-with-outline.pdf");
/** 4 Pages; Pages 3 and 4 are only a picture of text. */
const PARTLY_SCANNED_PDF = path.join(PDFS, "partly-scanned.pdf");

const sheet = (page: Page, number: number) =>
  page.getByTestId("page-frame").locator(`[data-page="${number}"]`);
const highlightOn = (page: Page, number: number) =>
  sheet(page, number).locator("[data-highlight] rect");
const selectionOn = (page: Page, number: number) =>
  sheet(page, number).locator("[data-selection] rect");
const toast = (page: Page) => page.getByText("Note saved to Notes");

async function openAtLetter2(page: Page) {
  await importAndOpen(page, TEXT_PDF);
  while (!(await footer(page).textContent())?.includes("Page 5 of 15")) await turnPage(page);
}

async function printedIn(page: Page, area: ViewportBox): Promise<ViewportBox> {
  const box = {
    x: Math.round(area.x),
    y: Math.round(area.y),
    width: Math.round(area.width),
    height: Math.round(area.height),
  };
  const dark = (await pixelsIn(page, box)).flatMap(({ r }, index) =>
    r < 120 ? [{ x: index % box.width, y: Math.floor(index / box.width) }] : [],
  );
  if (dark.length === 0) throw new Error("Nothing printed there");
  const columns = dark.map(({ x }) => x);
  const rows = dark.map(({ y }) => y);
  const [left, top] = [Math.min(...columns), Math.min(...rows)];
  return {
    x: box.x + left,
    y: box.y + top,
    width: Math.max(...columns) - left + 1,
    height: Math.max(...rows) - top + 1,
  };
}

/** Where the heading of Page 5 is printed: the only thing in the top of the Page. */
async function heading(page: Page): Promise<ViewportBox> {
  const canvas = await sheet(page, 5).locator("canvas").boundingBox();
  if (!canvas) throw new Error("Page 5 isn't on the Screen");
  return printedIn(page, {
    x: canvas.x + canvas.width * 0.05,
    y: canvas.y + canvas.height * 0.06,
    width: canvas.width * 0.9,
    height: canvas.height * 0.055,
  });
}

async function expectOnHeading(page: Page) {
  await expect(async () => {
    const mark = await highlightOn(page, 5).boundingBox();
    if (!mark) throw new Error("Not drawn");
    const printed = await printedIn(page, {
      x: mark.x - 10,
      y: mark.y,
      width: mark.width + 20,
      height: mark.height,
    });
    expect(Math.abs(mark.x - printed.x)).toBeLessThan(5);
    expect(Math.abs(mark.x + mark.width - printed.x - printed.width)).toBeLessThan(5);
  }).toPass();
}

async function highlightHeading(page: Page, colour: string) {
  await dragAcross(page, await heading(page));
  await swatch(selectionBar(page), colour).click();
  await expect(swatch(highlightBar(page), colour)).toHaveAttribute("aria-pressed", "true");
}

test("text is selected, highlighted and noted, and shows in Notes with its Page", async ({
  page,
}) => {
  await openAtLetter2(page);

  await dragAcross(page, await heading(page));
  await expect(selectionOn(page, 5)).toHaveCount(1);
  await expect(selectionBar(page)).toBeVisible();
  await expectNoSeriousAxeIssues(page);
  await swatch(selectionBar(page), "Green").click();
  await expect(selectionOn(page, 5)).toHaveCount(0);
  await expectOnHeading(page);
  const box = await highlightOn(page, 5).boundingBox();
  if (!box) throw new Error("Not drawn");
  const green = fromHex(await token(page, "--reader-hl-green"));
  const pixels = await pixelsIn(page, box);
  expect(pixels.some((pixel) => distance(pixel, green) < 8)).toBe(true);
  // The letters keep their ink.
  expect(pixels.some(({ r }) => r < 60)).toBe(true);

  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, "Letter 2").fill("The voyage begins.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toBeVisible();

  await page.goto("/library");
  await notesLink(page).click();
  const item = page.getByRole("article");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Letter 2");
  await expect(item).toContainText("The voyage begins.");
  await expect(item).toContainText("page 5");

  await item.getByRole("link", { name: "Open in book" }).click();
  await expect(footer(page)).toContainText("Page 5 of 15");
  await expectOnHeading(page);
});

/** Hold arrow keys down, each until the zoomed Page is at its edge. */
async function panTo(page: Page, ...keys: string[]) {
  for (const key of keys) {
    for (let repeat = 0; repeat < 15; repeat++) await page.keyboard.down(key);
    await page.keyboard.up(key);
  }
}

test("a Highlight stays on its words when zoomed and panned, and opens there", async ({ page }) => {
  await openAtLetter2(page);
  await highlightHeading(page, "Yellow");
  await page.keyboard.press("Escape");
  await expectOnHeading(page);
  const before = await highlightOn(page, 5).boundingBox();
  if (!before) throw new Error("Not drawn");

  await page.keyboard.press("+");
  await page.keyboard.press("+");
  // The heading is at the top left of its Page.
  await panTo(page, "ArrowUp", "ArrowLeft");
  await expect
    .poll(async () => (await highlightOn(page, 5).boundingBox())?.width)
    .toBeCloseTo(before.width * 1.5625, 0);
  await expectOnHeading(page);

  const mark = await highlightOn(page, 5).boundingBox();
  if (!mark) throw new Error("Not drawn");
  await page.mouse.click(mark.x + mark.width / 3, mark.y + mark.height / 2);
  await expect(highlightBar(page)).toBeVisible();
  await page.keyboard.press("-");
  await expect(highlightBar(page)).toBeHidden();
  await expectOnHeading(page);
});

test("a Note's marker follows its passage when zoomed and panned", async ({ page }) => {
  await openAtLetter2(page);
  await highlightHeading(page, "Yellow");
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  await noteField(page, "Letter 2").fill("Here.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toBeVisible();
  await page.keyboard.press("Escape");
  const marker = noteMarker(page, "Letter 2");
  await expect(marker).toBeVisible();

  await page.keyboard.press("+");
  await page.keyboard.press("+");
  // Its passage, at the top left of the Page, is cut off.
  await panTo(page, "ArrowDown", "ArrowRight");
  await expect(marker).toBeHidden();
  await panTo(page, "ArrowUp", "ArrowLeft");

  await expect(async () => {
    const [at, mark] = await Promise.all([
      marker.boundingBox(),
      highlightOn(page, 5).boundingBox(),
    ]);
    if (!at || !mark) throw new Error("Not shown");
    expect(Math.abs(at.x + at.width / 2 - mark.x - mark.width)).toBeLessThan(30);
    expect(Math.abs(at.y + at.height / 2 - mark.y)).toBeLessThan(30);
  }).toPass({ timeout: 5_000 });
});

test("a selection over two lines is quoted as one, and can be deleted once highlighted", async ({
  page,
}) => {
  await openAtLetter2(page);
  const canvas = await sheet(page, 5).locator("canvas").boundingBox();
  if (!canvas) throw new Error("No Page");
  await page.mouse.move(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.33, {
    steps: 5,
  });
  await page.mouse.up();
  await expect.poll(() => selectionOn(page, 5).count()).toBeGreaterThan(1);

  await swatch(selectionBar(page), "Pink").click();
  await expect.poll(() => highlightOn(page, 5).count()).toBeGreaterThan(1);
  await highlightBar(page).getByRole("button", { name: "Note" }).click();
  // A Note's field is named by its passage: one line, however the PDF breaks it.
  const name = await page.getByRole("textbox", { name: /^Note on/ }).getAttribute("aria-label");
  expect(name).not.toMatch(/\n/);
  await page.getByRole("button", { name: "Cancel" }).click();

  const mark = await highlightOn(page, 5).first().boundingBox();
  if (!mark) throw new Error("Not drawn");
  await page.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await highlightBar(page).getByRole("button", { name: "Delete" }).click();
  await expect(highlightOn(page, 5)).toHaveCount(0);
});

test("words are selected from the keyboard, those on the Screen alone", async ({ page }) => {
  await openAtLetter2(page);

  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");

  await expect(selectionBar(page)).toBeVisible();
  await expect(selectionOn(page, 5)).toHaveCount(1);
  await selectionBar(page).getByRole("button", { name: "Note" }).click();
  await expect(noteField(page, "Letter 2")).toBeFocused();
});

test(
  "a selection runs from one Page of a Spread onto the other",
  { tag: "@desktop" },
  async ({ page }) => {
    await openAtLetter2(page);
    const [left, right] = await Promise.all([
      sheet(page, 5).locator("canvas").boundingBox(),
      sheet(page, 6).locator("canvas").boundingBox(),
    ]);
    if (!left || !right) throw new Error("No Spread");

    await page.mouse.move(left.x + left.width / 2, left.y + left.height * 0.8);
    await page.mouse.down();
    await page.mouse.move(right.x + right.width / 2, right.y + right.height * 0.2, { steps: 5 });
    await page.mouse.up();
    await swatch(selectionBar(page), "Yellow").click();

    await expect.poll(() => highlightOn(page, 5).count()).toBeGreaterThan(0);
    await expect.poll(() => highlightOn(page, 6).count()).toBeGreaterThan(0);
  },
);

test("a long press selects the word under it", async ({ page }) => {
  await openAtLetter2(page);
  const words = await heading(page);
  const at = { clientX: words.x + words.width * 0.3, clientY: words.y + words.height / 2 };
  const overlay = page.getByRole("button", { name: "Hide reader controls" });
  const touch = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true, ...at };

  await overlay.dispatchEvent("pointerdown", touch);
  await expect(selectionOn(page, 5)).toHaveCount(1);
  await overlay.dispatchEvent("pointerup", touch);

  await selectionBar(page).getByRole("button", { name: "Note" }).click();
  await expect(noteField(page, "Letter")).toBeFocused();
});

/**
 * A PDF of one Page in two columns: three lines, a gap and one more in the left
 * one, lines all the way down in the right one. It has no cross-reference
 * table: pdf.js finds the objects itself.
 */
function twoColumnPdf(): string {
  const column = ({ name, x, rows }: { name: string; x: number; rows: number[] }) =>
    rows.map(
      (row) => `1 0 0 1 ${x} ${700 - row * 16} Tm (${name} line ${row} of its own column) Tj`,
    );
  const content = [
    "BT /F1 12 Tf",
    ...column({ name: "Left", x: 72, rows: [1, 2, 3, 9] }),
    ...column({ name: "Right", x: 330, rows: [1, 2, 3, 4, 5, 6, 7, 8, 9] }),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join("");
  return `%PDF-1.7\n${body}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF\n`;
}

test("a selection stays in its column when let go beside another one's lines", async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath("two-columns.pdf");
  await writeFile(file, twoColumnPdf());
  await importAndOpen(page, file);
  const canvas = await sheet(page, 1).locator("canvas").boundingBox();
  if (!canvas) throw new Error("No Page");
  const at = ({ x, row }: { x: number; row: number }) => ({
    x: canvas.x + (canvas.width * x) / 612,
    y: canvas.y + (canvas.height * (792 - 704 + row * 16)) / 792,
  });

  // From the first line down into the gap, level with a line of the right column.
  const [from, to] = [at({ x: 73, row: 1 }), at({ x: 150, row: 5 })];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();

  await expect(selectionOn(page, 1)).toHaveCount(3);
  await selectionBar(page).getByRole("button", { name: "Note" }).click();
  await expect(
    page.getByRole("textbox", {
      name: /^Note on “Left line 1 of its own column Left line/,
    }),
  ).toBeFocused();
});

test("Pages without text can't be selected", async ({ page }) => {
  await importAndOpen(page, PARTLY_SCANNED_PDF);
  const across = async (number: number) => {
    const canvas = await sheet(page, number).locator("canvas").boundingBox();
    if (!canvas) throw new Error(`Page ${number} isn't on the Screen`);
    await dragAcross(page, {
      x: canvas.x + canvas.width * 0.2,
      y: canvas.y + canvas.height * 0.1,
      width: canvas.width * 0.6,
      height: canvas.height * 0.1,
    });
  };
  // A Page with text, for the same drag to select on.
  await across(1);
  await expect(selectionBar(page)).toBeVisible();
  await page.keyboard.press("Escape");

  await turnPage(page);
  if (!isDesktop(page)) await turnPage(page);
  await expect(footer(page)).toContainText("Page 3 of 4");
  await across(3);
  await expect(selectionOn(page, 3)).toHaveCount(0);
  await expect(selectionBar(page)).toBeHidden();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(selectionBar(page)).toBeHidden();
  await expect(footer(page)).toContainText("Page 3 of 4");
});
