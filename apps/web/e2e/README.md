# End-to-end tests

Playwright, in Chromium, against the production build (so the service worker is real) and a real API on its own Postgres, proxied at `/api/v1` as on Vercel. `pnpm preview` also sends the headers in `vercel.json`, so every spec runs under the deployed Content-Security-Policy. Sign-in links go to the API's test mail sink. Run them with `pnpm e2e` from the repo root.

## Which artboards a test runs on

`playwright.config.ts` decides, from tags. Don't skip inside a test body on the window width or project name.

| Tag                                         | `desktop` (1440) | `phone` (Pixel 7, 390) | `phone-width` (360) |
| ------------------------------------------- | :--------------: | :--------------------: | :-----------------: |
| none                                        |        ✓         |           ✓            |                     |
| `@desktop`                                  |        ✓         |                        |                     |
| `@phone`, or a file named `phone-*.spec.ts` |                  |           ✓            |                     |
| `@narrow` (adds to the above)               |                  |                        |          ✓          |

```ts
test(
  "a Contents entry opens the reader at that chapter",
  { tag: "@desktop" },
  async ({ page }) => {},
);
test.describe("below 768 px", { tag: ["@phone", "@narrow"] }, () => {});
```

A test that covers both artboards can still branch on `isDesktop(page)` (`app-layout.ts`) where they differ. See [ADR-0009](../../../docs/adr/0009-e2e-scales-by-shards-and-picks-artboards-by-tag.md) for why `phone-width` runs so little.

## Shared steps

| Module               | For                                                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `library.ts`         | `importBooks`, `openDetail`, `openBook`, `importAndOpen`, `importAndOpenDetail`, `bookCards`, and fixture paths                                                                           |
| `devices.ts`         | `newDevice` (a browser context of its own, optionally a Playwright device), `signIn` (asks the API for the link, then opens it) and `phoneAndDesktop` (both signed in to one new Account) |
| `mail-sink.ts`       | `newAddress`, `lastLink`                                                                                                                                                                  |
| `app-layout.ts`      | `isDesktop` and the links and buttons whose names differ by artboard                                                                                                                      |
| `reader-page.ts`     | `footer`, `footerPage` and `turnPage`                                                                                                                                                     |
| `axe.ts`             | `expectNoSeriousAxeIssues`                                                                                                                                                                |
| `library-storage.ts` | `startReading`, and storage held, broken or missing files (`holdBookReads`, `breakBookReads`, `breakFileStorage`, `deleteBookFiles`, `heal`)                                              |

Use them for setup. A test whose subject is the step itself drives the UI on its own: `import.spec.ts` imports through the screens, and `sign-in.spec.ts` fills the form.

## In CI

The `e2e` job runs in 4 shards with 2 workers each. More workers made the reader's performance tests (NFR-02, NFR-03) flaky; add shards instead (ADR-0009). Pull requests that touch only docs, `.claude/`, `.github/knowledge-graph/` or Markdown skip e2e. A failed shard uploads `playwright-report-<shard>`.
