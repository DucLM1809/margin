import { expect, test, type Page } from "@playwright/test";
import { chooseFilesButton } from "./app-layout";
import { mainAction } from "./book-detail-page";
import { bookCards, openDetail } from "./library";

const TITLE = "A Book from a Later Margin";
const UPDATE = "Update Margin to open this Book.";

/**
 * Store a PDF Book as Sync from a later version of Margin leaves it here: Not
 * on this Device, its kind kept. Runs in the page, once the library is open.
 */
function storePdfBook({ id, title }: { id: string; title: string }) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("margin");
    request.onerror = () => reject(new Error("Couldn't open the library"));
    request.onsuccess = () => {
      const db = request.result;
      const now = Date.now();
      const elsewhere = { at: 0, madeOn: { kind: "other-device", deviceId: crypto.randomUUID() } };
      const put = db
        .transaction("books", "readwrite")
        .objectStore("books")
        .put({
          id,
          contentHash: "f".repeat(64),
          kind: "pdf",
          title,
          author: "Ann Author",
          language: null,
          chapterCount: 0,
          pageCount: 40,
          cover: { kind: "generated", background: "forest", foreground: "cream" },
          coverType: null,
          status: "NEW",
          finishedAt: null,
          favorite: false,
          addedAt: now,
          lastOpenedAt: null,
          updatedAt: now,
          fieldChanges: { favorite: elsewhere, status: elsewhere },
          presence: { kind: "elsewhere" },
          onOtherDevices: true,
        });
      put.onerror = () => reject(new Error("Couldn't store the Book"));
      put.onsuccess = () => {
        db.close();
        resolve();
      };
    };
  });
}

async function withPdfBook(page: Page): Promise<string> {
  const id = crypto.randomUUID();
  await page.goto("/library");
  await expect(chooseFilesButton(page)).toBeVisible();
  await page.evaluate(storePdfBook, { id, title: TITLE });
  await page.reload();
  return id;
}

test("a Book of a kind this version can't open is listed, and opening it says to update Margin", async ({
  page,
}) => {
  const id = await withPdfBook(page);

  await expect(bookCards(page).filter({ hasText: TITLE })).toHaveCount(1);
  await openDetail(page, TITLE);
  await expect(page.getByText(UPDATE)).toBeVisible();
  await expect(mainAction(page)).toHaveCount(0);

  await page.goto(`/read/${id}`);
  await expect(page.getByRole("heading", { name: `${TITLE} can’t be opened` })).toBeVisible();
  await expect(page.getByText(UPDATE)).toBeVisible();
});
