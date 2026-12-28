# AIDLC conventions

Shared by `/aidlc` and every `aidlc-*` step. A **run** carries **one** change, one GitHub issue, from source to merged PR, in its own **checkout**. Read `CONTEXT.md` before naming any domain concept, and `docs/adr/` that touch the area traced.

## Source

What intake reads, taken from the argument:

- an issue: `#97`, `97`, or its URL;
- a **slug** with `.scratch/<slug>-*` files: that run, resumed;
- anything else: my request, as typed or pasted.

No argument: the current branch's issue number (`feat/97-phone-reader` → `97`).

An issue labelled as a Spec (title `Spec: …`, or children under `## Parent`/sub-issues pointing at it) is no source for one run: hand it to `batch.md` beside this file, which batches its **frontier**.

## Goal

How far the run goes, from my wording. Bug, feature and chore all run the same steps; a bug only adds plan's repro.

| Goal            | I get                               | My wording                                                       | Ends at                                 |
| --------------- | ----------------------------------- | ---------------------------------------------------------------- | --------------------------------------- |
| **investigate** | an answer in chat, with `path:line` | "how", "why", "investigate", "look into"                         | plan's **Findings**; writes nothing     |
| **spec**        | a confirmed issue and the plan      | "plan", "spec", "write the ticket"; a request that names no goal | plan's gate; print `Next: /aidlc <KEY>` |
| **merge**       | a merged PR                         | "fix", "build", "add", "change"; a bare issue; a resumed run     | babysit sees it merged                  |

## KEY

Names the run's state files: the issue number (`97`). A ticketless source runs under a **slug**: two to four lower-case kebab words (`swap-pin-error-copy`). Plan's gate creates the issue; its number then replaces the slug in every `.scratch/<slug>-*` file name.

**Branch**: `<type>/<n>-<slug>`, `<type>` `fix` for a bug, `feat` for a feature, `chore`/`docs`/`test`/… otherwise. **Trunk**: `origin/main`; fetch before every rebase or merge-base.

## Spec

The GitHub issue is the spec: its `## Acceptance criteria` checkboxes are the AC list, one numbered, testable line each. Every later step checks against those ACs, and claude-review's Spec axis reads the same issue. There is no spec file.

## Steps and state files

State lives in the checkout's `.scratch/` (gitignored), so it survives `/clear`. Every file a run writes there starts `<KEY>-`. Each step reads the files above it and writes its own.

| #   | Step            | Writes                                          | Resume marker (done on disk)                                     |
| --- | --------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| 1   | `aidlc-intake`  | nothing: drafts ACs and open questions for plan | done with plan                                                   |
| 2   | `aidlc-plan`    | at its gate, `<KEY>-plan.md`                    | plan file exists                                                 |
| 3   | `aidlc-build`   | the plan's State column, `## Follow-ups`        | every plan row reads `covered`, `no-seam` or `blocked, accepted` |
| 4   | `aidlc-verify`  | `<KEY>-verify.md`                               | verify file exists                                               |
| 5   | `aidlc-ship`    | `<KEY>-ship.md` with the PR link                | ship file exists                                                 |
| 6   | `aidlc-babysit` | `<KEY>-babysit.md`, one entry per pass          | last verdict reads `merged`                                      |

**Next step**: at a step's done-when, print one line (file written, what it holds). Under `/aidlc`, short of the goal's end, read the next step's `SKILL.md` and follow it in the same run. A step typed as its own skill runs alone and ends with `Next: /aidlc <KEY>`.

### Invalidation

A step's input file missing: a stop naming the step that writes it.

- A step rewrites its own file (a re-plan, a step redone as its own skill): delete every later step's file.
- A plan row's State changes: delete verify and ship.
- Once the branch is **pushed** (`git ls-remote --heads origin <branch>` prints it), nothing is deleted: changes land as new commits and the run resumes at babysit.

## Commits

One commit per AC as build lands it, then one per fix. Never amend or squash locally: the PR squash-merges. Messages follow Conventional Commits, like the PR title (`pr-title.yml`).

## Checks

- **Full checks**: `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, plus the **route specs**: `specs=$(node .claude/skills/aidlc/route-specs.mjs) && { [ -z "$specs" ] || echo "$specs" | xargs pnpm --filter @margin/web e2e; }` (an empty list runs no e2e; a bare `e2e` would run the whole suite). The full e2e suite is CI's (4 shards, ADR-0009). **Green**: every one passes.
- **Route specs**: every e2e spec **the diff** touches, and every spec that visits a route whose view the diff changes, so a screen change fails here before CI. `route-specs.mjs` reads the routes in `apps/web/src/app.tsx`; a route counts as changed when its view file does, or any file in `apps/web/src/views/` the view reaches through imports (shared modules like `i18n/` and `packages/*` don't). It then lists the specs naming that route in a string, template literal or URL regex, or using a page-module function that does. It misses a spec that reaches the route only by clicking, with no URL in it or its modules: run those by hand.
- **Targeted checks**, inside fix loops: `pnpm --filter <package> exec vitest run <file>...` for the test files covering the diff, or the route specs.
- A fix loop ends on the full checks. Verify owns the run before ship; after that they run once more after ship's rebase, and before every push.
- **Failure not from this diff**: rerun that check on trunk in a throwaway worktree (`git worktree add --detach <tmp dir> origin/main`, `pnpm install --frozen-lockfile`, `git worktree remove --force <tmp dir>` after). Red there too is pre-existing: record its output and carry on.

Every fix loop has one **fix target** (a red test, a check, a review finding, a CI job) and three attempts. Before the third, question the premise: is the target, the seam or the AC wrong? The third failing is a stop: show me each attempt.

## The diff

This branch's change against its merge-base, untracked files included:

```sh
{ git diff $(git merge-base origin/main HEAD); git ls-files -z --others --exclude-standard | xargs -0 -n1 git diff --no-index /dev/null || true; }
```

## Graph

The knowledge graph in `graphify-out/` (project `CLAUDE.md`, **Knowledge graph**) is the first source for where code lives and what reaches it. Before any search over the code, run the graph command its step names; grep and reads then confirm each answer and supply the lines. Prefer `graphify explain <path>` (a path, since a bare filename can match two nodes) on the nearest existing file over a broad `graphify query`: a query finds the starting point, an explain lists that file's imports and importers in full. `graphify-out/` missing: say so once, then grep.

## Clean tree

`git status --porcelain` prints nothing (untracked files count). Not clean where a step needs it: a stop, naming the files.

## Stops

The run stops only for me: at plan's **gate**, and wherever a step says **stop**. At every stop, send a `PushNotification` first: one line starting `#<KEY>:` naming what I must decide. Reply lands in the same session.

**Standing yes** (no stop): ship's push and PR; babysit's pushes of fixes and of a merge of `main`, `gh pr update-branch`, reruns of infra-flaky jobs, and replies to and resolution of bot threads. Merging is never mine to take: claude-review approves and turns on auto-merge, or the code owner approves sensitive paths. Never run `gh pr merge`.

## Sticky run

`.scratch/<KEY>-sticky` holds the run's goal and keeps it going across `/clear`, compaction and a new session: `.claude/hooks/aidlc-sticky.mjs` hands it back on SessionStart and treats each typed prompt as part of the run. `/aidlc` writes it; a goal short of merge deletes it at its end; babysit's archive moves it with the run's other files. `/aidlc off` deletes this checkout's sticky flags.

## Worktree

A batch run lives in a git worktree of the **main checkout** (`$(git rev-parse --path-format=absolute --git-common-dir)/..`), started by `batch.md`. A run started by hand runs in whatever checkout it's in.
