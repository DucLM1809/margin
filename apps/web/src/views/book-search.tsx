import {
  isSearchable,
  SEARCH_LIMIT,
  type ReadingBook,
  type SearchHit,
  type SearchResults,
} from "@margin/core";
import { cn, SearchField } from "@margin/ui";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { t, tPlural } from "../i18n/t";

/** How long typing must pause before the Book is searched (ms). */
const TYPING_PAUSE = 150;

/** Where a search for the query in the field has got. */
type SearchState =
  /** The query is too short to search: the empty state shows. */
  { kind: "idle" } | { kind: "searching" } | Settled;

/** How a search ended. */
type Settled = { kind: "found"; results: SearchResults } | { kind: "failed" };

/**
 * DesktopReaderSearch (`/read/:id/search`): a field to search the open Book,
 * and its results, each with its chapter, Page and context. Choosing one, by
 * pointer or by arrow keys and Enter, jumps the reader to it.
 */
export function BookSearch({
  reading,
  phone,
  initialQuery,
  onQueryChange,
  onPick,
  onClose,
}: {
  reading: ReadingBook;
  phone: boolean;
  /** The query search opens with, from the address. */
  initialQuery: string;
  onQueryChange: (query: string) => void;
  onPick: (hit: SearchHit) => void;
  onClose: () => void;
}) {
  // The field keeps what is typed: read back from the address, keys typed
  // faster than a navigation settles would overwrite one another.
  const [query, setQuery] = useState(initialQuery);
  // The last search to end, and the query it was for.
  const [settled, setSettled] = useState<{ query: string; outcome: Settled } | null>(null);
  // The result the arrow keys are on, if any.
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  const titleId = `${id}-title`;
  const listId = `${id}-results`;
  const optionId = (index: number) => `${id}-hit-${index}`;

  useEffect(() => {
    if (!isSearchable(query)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      reading
        .search(query)
        .then((results) => {
          if (!cancelled) setSettled({ query, outcome: { kind: "found", results } });
        })
        .catch(() => {
          if (!cancelled) setSettled({ query, outcome: { kind: "failed" } });
        });
    }, TYPING_PAUSE);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reading, query]);

  const state: SearchState = !isSearchable(query)
    ? { kind: "idle" }
    : settled?.query === query
      ? settled.outcome
      : { kind: "searching" };
  // While the next search runs, the last one's results stay listed.
  const listed = state.kind === "idle" ? null : settled?.outcome;
  const hits = listed?.kind === "found" ? listed.results.hits : [];

  const changeQuery = (next: string) => {
    setActive(null);
    setQuery(next);
    onQueryChange(next);
  };

  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (active === null) return;
    list.current
      ?.querySelector(`[id="${CSS.escape(optionId(active))}"]`)
      ?.scrollIntoView({ block: "nearest" });
  });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
        if (hits.length > 0)
          setActive((current) => (current === null ? 0 : Math.min(current + 1, hits.length - 1)));
        break;
      case "ArrowUp":
        if (hits.length > 0) setActive((current) => Math.max((current ?? 0) - 1, 0));
        break;
      case "Enter": {
        // With no result picked by the arrow keys, Enter jumps to the first.
        const hit = hits[active ?? 0];
        if (hit) onPick(hit);
        break;
      }
      case "Escape":
        // A first Escape empties the field, as a search field's does; the next closes search.
        if (query === "") onClose();
        else changeQuery("");
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const field = (
    <SearchField
      aria-label={t("search.field", { title: reading.book.title })}
      placeholder={t("search.placeholder")}
      role="combobox"
      aria-expanded={hits.length > 0}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={active === null ? undefined : optionId(active)}
      // Search opens to type a query in.
      autoFocus
      value={query}
      onChange={(event) => changeQuery(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={cn(
        "absolute inset-0 z-40 flex flex-col text-ink",
        // On phones the whole view scrolls under a sticky header, so the region
        // that scrolls holds the field and keyboards can reach it.
        phone ? "overflow-y-auto bg-reader-page" : "bg-reader-backdrop",
      )}
    >
      <header
        className={cn(
          "flex shrink-0 items-center gap-2 border-b border-line",
          phone
            ? "sticky top-0 z-[1] gap-1.5 bg-reader-page pt-[max(12px,env(safe-area-inset-top))] pr-4 pb-3 pl-1.5"
            : "h-16 bg-reader-chrome px-[clamp(8px,2vw,16px)]",
        )}
      >
        <button
          type="button"
          aria-label={t("search.back")}
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-hover"
          onClick={onClose}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <h1
          id={titleId}
          className={cn(
            "m-0 min-w-0 truncate font-display text-lg font-extrabold",
            phone && "sr-only",
          )}
        >
          {t("search.title")}
        </h1>
        {phone ? <div className="min-w-0 flex-1">{field}</div> : null}
      </header>
      <div
        className={cn(
          "flex flex-1 flex-col items-center pb-8",
          phone ? "px-5 pt-[18px]" : "min-h-0 overflow-y-auto px-4 pt-5",
        )}
      >
        <div className="flex w-full max-w-[680px] flex-col gap-3">
          {phone ? null : field}
          <p
            role="status"
            className={cn(
              "m-0 tabular-nums",
              phone
                ? state.kind === "idle" || (state.kind === "found" && hits.length === 0)
                  ? // The empty state says it instead.
                    "sr-only"
                  : "font-hand text-[22px] text-orange-ink"
                : "min-h-5 px-1 text-sm text-ink-2",
            )}
          >
            {statusOf({ state, query })}
          </p>
          <Empty state={state} phone={phone} />
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={t("search.results")}
            hidden={hits.length === 0}
            className={cn("m-0 flex list-none flex-col p-0", !phone && "gap-1")}
          >
            {hits.map((hit, index) => (
              <li
                key={hit.kind === "epub" ? hit.cfi : `${hit.page}:${hit.start.offset}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                className={cn(
                  "flex cursor-pointer flex-col gap-1 hover:bg-hover",
                  phone
                    ? "-mx-2 rounded-[10px] border-b border-line px-2 py-3"
                    : "rounded-lg border-[1.5px] border-transparent bg-reader-chrome px-4 py-3",
                  index === active && (phone ? "outline-2 outline-ink" : "border-ink"),
                )}
                onClick={() => onPick(hit)}
              >
                <span className="text-[13px] font-semibold text-ink-2 tabular-nums">
                  {hit.chapter
                    ? t("search.place", { chapter: hit.chapter, page: hit.page })
                    : t("search.page", { page: hit.page })}
                </span>
                <span
                  className={
                    phone ? "font-display text-base leading-normal" : "text-[15px] leading-6"
                  }
                >
                  {hit.before}
                  <mark
                    className={cn(
                      "rounded-[2px] text-ink",
                      phone
                        ? "bg-[var(--reader-selection)] px-px font-semibold"
                        : "bg-[var(--reader-selection)] outline outline-[1.5px] outline-[var(--reader-selection-line)]",
                    )}
                  >
                    {hit.match}
                  </mark>
                  {hit.after}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** What the status line says: how many results, or that the search is under way. */
function statusOf({ state, query }: { state: SearchState; query: string }): string {
  switch (state.kind) {
    case "idle":
      return "";
    case "searching":
      return t("search.searching");
    case "failed":
      return t("search.failed");
    case "found": {
      const { hits, capped } = state.results;
      if (capped) return t("search.capped", { limit: SEARCH_LIMIT });
      if (hits.length === 0) return t("search.noResults", { query: query.trim() });
      return tPlural({ key: "search.count", count: hits.length }, { count: hits.length });
    }
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

/** The empty state before a query, and the hint when nothing matches. */
function Empty({ state, phone }: { state: SearchState; phone: boolean }) {
  if (phone) {
    const copy =
      state.kind === "idle"
        ? { heading: t("search.empty"), line: t("search.emptyLine") }
        : state.kind === "found" && state.results.hits.length === 0
          ? { heading: t("search.nothing"), line: t("search.noMatch") }
          : null;
    if (copy === null) return null;
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-[60px] text-center">
        <p className="m-0 font-hand text-[26px] text-ink">{copy.heading}</p>
        <p className="m-0 text-[15px] leading-[1.45] text-ink-2">{copy.line}</p>
      </div>
    );
  }
  const message =
    state.kind === "idle"
      ? t("search.empty")
      : state.kind === "found" && state.results.hits.length === 0
        ? t("search.noMatch")
        : null;
  if (message === null) return null;
  return <p className="m-0 px-1 py-6 text-center font-hand text-[23px] text-ink-2">{message}</p>;
}
