# End-to-end tests scale by shards, not workers, and pick their artboards by tag

By December 2026 the Playwright suite took about 18.5 minutes in CI: 957 runs on 2 workers on one runner. Every test ran on all three projects (`desktop` at 1440 px, `phone-width` at 360 px, `phone` as a Pixel 7 at 390 px), and about 30 runtime `test.skip` checks in test bodies undid that piecemeal, so 178 runs launched a page only to skip. We now split the suite across 4 CI jobs (`--shard`), keep Playwright's default of 2 workers in each, and let `playwright.config.ts` decide which projects run a test from its tags. Each shard now takes about 4 minutes, so e2e stops holding up the other checks for long.

We tried 4 workers per shard (#125). The test step got only 10–20% faster, and the reader's performance tests (NFR-02, a Book opens within a second; NFR-03, Page turns at 60 fps) failed or went flaky. Four browsers on a 4-CPU runner leave those measurements without a CPU of their own. More speed comes from more shards, not more workers.

## Consequences

- An untagged test runs on `desktop` and `phone`. `@desktop` runs on desktop only. `@phone` and every `phone-*.spec.ts` run on phone only. `@narrow` also runs a test on `phone-width`. Test bodies don't ask which project they're on; `isDesktop(page)` stays only for branching inside a test that covers both artboards.
- `phone-width` runs only `@narrow` tests: today, the app frame below 768 px. Behaviour that doesn't depend on width runs once per artboard rather than twice on the phone artboards. `quality.spec.ts` still checks layout and axe at 360 px itself. Tag a test `@narrow` when the narrowest window can break it.
- Playwright splits shards by test count, not duration, so shards finish up to about a minute apart.
- A pull request that touches only `docs/`, `.github/knowledge-graph/`, `.claude/` or Markdown files skips e2e; pushes to `main` always run it. The `check` job allows that one skip and no other.
- Putting Books in the Library and signing in go through `e2e/library.ts` and `e2e/devices.ts`, so a faster way to do either (writing OPFS and IndexedDB directly, a stored session) can arrive in one place. Neither exists yet: seeding storage directly would tie tests to the storage layout (ADR-0001), and we haven't measured that import through the UI is slow enough to pay for it.
