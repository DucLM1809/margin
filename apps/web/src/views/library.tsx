import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { AppShell } from "./app-shell";
import { ChooseFiles } from "./choose-files";
import { Shelf } from "./shelf";
import { Underline } from "./underline";

export function LibraryView() {
  const { books } = useLibrary();
  return (
    <AppShell>
      {books.length === 0 ? (
        <EmptyLibrary />
      ) : (
        <>
          <LibraryHeader />
          <Shelf books={books} />
        </>
      )}
    </AppShell>
  );
}

function LibraryHeader({ subtitle }: { subtitle?: string }) {
  return (
    <header className="flex flex-col">
      <h1 className="m-0 font-display text-[clamp(44px,7vw,60px)] leading-[0.95] font-extrabold tracking-[-0.03em]">
        {t("library.title")}
      </h1>
      {subtitle ? (
        <p className="mt-2.5 mb-0 font-hand text-2xl leading-[1.1] text-orange-ink">{subtitle}</p>
      ) : null}
      <Underline width={130} />
    </header>
  );
}

/** DesktopLibraryEmpty: the empty shelf that will become the drop zone. */
function EmptyLibrary() {
  return (
    <>
      <LibraryHeader subtitle={t("library.empty.subtitle")} />

      <section
        aria-labelledby="drop-heading"
        className="flex flex-col items-center gap-7 rounded-2xl border-2 border-dashed border-line-drop bg-card px-[clamp(20px,4vw,56px)] pt-11 pb-10 text-center"
      >
        <EmptyShelf />
        <div className="flex flex-col items-center gap-2">
          <h2
            id="drop-heading"
            className="m-0 font-display text-[clamp(26px,4vw,34px)] font-extrabold tracking-[-0.02em]"
          >
            {t("library.empty.dropTitle")}
          </h2>
          <p className="m-0 max-w-[460px] text-base leading-normal text-ink-2">
            {t("library.empty.dropBody")}
          </p>
        </div>
        <ChooseFiles />
      </section>
      <p className="m-0 font-hand text-[21px] leading-[1.3] text-orange-ink">
        {t("library.empty.footnote")}
      </p>
    </>
  );
}

const SHELF_SLOTS = [0, 1, 2, 3, 4];
/** The middle slot carries the plus sign. */
const ADD_SLOT = 2;

function EmptyShelf() {
  return (
    <div
      aria-hidden="true"
      className="grid w-[min(100%,560px)] grid-cols-5 gap-[18px] border-b-4 border-ink pb-3.5"
    >
      {SHELF_SLOTS.map((slot) =>
        slot === ADD_SLOT ? (
          <div
            key={slot}
            className="flex aspect-[2/3] items-center justify-center rounded-sm border-2 border-dashed border-orange text-orange-ink"
          >
            <svg
              width="30"
              height="30"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </div>
        ) : (
          <div
            key={slot}
            className="aspect-[2/3] rounded-sm border-2 border-dashed border-line-drop"
          />
        ),
      )}
    </div>
  );
}
