---
name: aidlc-build
description: AIDLC build: claim the issue, branch, land each planned AC test-first with one commit each, recording its state in the plan.
argument-hint: <#issue>
disable-model-invocation: true
---

# AIDLC · Build

Read `.claude/skills/aidlc/conventions.md`. Needs `.scratch/<KEY>-plan.md`. A slug KEY: a stop, since the branch needs the issue number; plan's gate creates it.

## Start

- Already on the run's branch: you are resuming; stay on it.
- Otherwise: `gh issue edit <n> --add-assignee @me`, then `git fetch origin && git switch -c <branch> origin/main` (conventions **KEY**). A Bug's repro test, still untracked, comes along.
- A **pushed** branch (a re-plan after ship): work only the changed rows, as new commits, then run the full checks and push (standing yes) and resume at babysit.

## Land each row

Work the plan's `planned` rows top to bottom with `/mattpocock-skills:tdd` at the planned seams. The gate's confirmation is tdd's seam agreement: go straight to **red**.

- Before editing a file, `graphify explain <path>` on it (conventions **Graph**): its importers are the callers, tests and fixtures the change must reach, and its neighbours hold the helpers to reuse before writing a new one.

- **e2e** row: a Playwright spec in `apps/web/e2e/`, reusing its page modules (`library.ts`, `devices.ts`, `app-layout.ts`, …) and tagged per ADR-0009. Its red: a bug's spec fails before the fix; new coverage fails once with its key assertion inverted, then passes restored.
- As each AC lands green: commit it (conventions **Commits**), then replace its `planned` with **covered** and the test's `path:line`. Rows that can't land read **no-seam** or **blocked** with the reason.
- Each State change deletes the verify and ship files, unless the branch is pushed.
- A row going **blocked**: a stop, left two ways: a re-plan (`/aidlc-plan <KEY>`), or my accept, which rewrites the State to `blocked, accepted: <reason>`. A resumed build finding `blocked` without `accepted` raises that stop again before any `planned` row.
- A seam that proves wrong mid-build: a stop; agree the new seam with me and update its row.

The diff carries only what the ACs need. Anything else worth fixing goes under the plan's `## Follow-ups`, one line each.

**Done when** every row reads `covered`, `no-seam` or `blocked, accepted`, each state matches what the plan gave it or a change I agreed, and every covered row has its commit.
