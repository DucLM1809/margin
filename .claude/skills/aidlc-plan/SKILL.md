---
name: aidlc-plan
description: AIDLC plan: reproduce a bug as a red test, trace each AC to the line it changes, pick its seam; one gate, then update or create the issue and write the plan.
argument-hint: <#issue | slug>
disable-model-invocation: true
---

# AIDLC · Plan

Read `.claude/skills/aidlc/conventions.md`. Needs intake's AC list from this run, or the issue's ACs. On the run's branch (a re-plan mid-build): stay on it. Otherwise: not a **clean tree** is a stop; else `git fetch origin && git switch --detach origin/main`.

## Reproduce (Bug)

Write a failing test at the lowest seam that shows the bug, fed the reported steps and data: a vitest unit test, or a Playwright spec when only a real browser shows it. See it **red** for the reported reason. That test is the bug AC's seam and build's first red. It won't go red: a stop, showing what was tried, since a fix without a repro is a guess.

## Trace

For each AC (goal investigate: skip to **Findings**, which traces through how), trace today's behaviour end to end as `path:line` hops: web route → view → component → hook → `packages/core` → API route → controller → service → database, as far as the AC reaches. Start from the graph (conventions **Graph**): `graphify query` on the AC to find its entry, then `graphify explain` on the nearest existing view, module or e2e spec for its callers and helpers; confirm every hop in code. An AC's last hop is the line its seam changes.

## Findings (goal investigate)

Sort each question before tracing it: **how** (runtime flow, where something lives, which layer owns it) follows `.claude/skills/how/SKILL.md`; **why** (rationale, a past choice, a regression) follows `.claude/skills/why/SKILL.md`; one that asks both runs both, how first. Tell how's subagent to run `graphify query` first and to answer as `path:line` hops; why cites the commits, PRs and ADRs it read.

In chat, per question: its kind, the `path:line` hops, the answer, and the evidence each claim rests on (a line, a commit or PR, a test run, a command's output). Nothing is written, and the run ends here.

**Done when** (investigate) every question has its answer with evidence, or names what blocks it.

## Plan

Header lines:

- **Reuses**: the helpers, components and modules the change builds on (the trace's `graphify explain` results, `CONTEXT.md` terms).
- **Touches**: apps and packages (`@margin/web`, `@margin/api`, `@margin/core`), and each contract the change moves (an API type in `packages/core/src/api/`, a Prisma migration, a sync payload) with its consumers.
- **ADRs**: each one the change leans on, and any it contradicts (say so; a contradiction is a gate item).
- **Artboards**: for UI ACs, the artboard(s) and widths they must match.

A Bug adds `## Repro`: steps, expected, actual, and the red test's `path:line`.

Then the AC table, one row per AC:

```markdown
| AC             | Seam                                                                                | State   |
| -------------- | ----------------------------------------------------------------------------------- | ------- |
| 1 <short name> | <unit: path> · <e2e: apps/web/e2e/<spec> @tag> · no-seam: reason · blocked: on what | planned |
```

An AC takes an **e2e** seam when only a real browser shows it (layout at an artboard width, gestures, axe, storage across reload); it lands in `apps/web/e2e/`, tagged per ADR-0009 (`@desktop`, `@phone`, `@narrow`, or untagged for both). Everything else takes a unit seam at the deepest module that owns the behaviour.

## Gate

Show me in one message:

- the AC list with intake's open questions, the plan and the repro (Bug);
- **overlap**: each file this plan's seams change that an open PR (`gh pr list --json number,files`) or another run's plan (`.scratch/*-plan.md` in every `git worktree list` path) also changes, with its number;
- a slug KEY: the **issue draft**: Conventional-style title, the problem with its source, `## Acceptance criteria` as checkboxes, and labels.

On my yes:

1. A slug: `gh issue create` the draft (body via `--body-file .scratch/<KEY>-issue.md`), then rename the run's files to the new number. An issue whose ACs the gate changed: rewrite its `## Acceptance criteria` to match (`gh issue edit <n> --body-file`), leaving the rest of the body as it was.
2. A re-plan: delete every later step's file (conventions **Invalidation**), unless the branch is pushed.
3. Write `.scratch/<KEY>-plan.md`: header, `## Repro` (Bug), AC table, an empty `## Follow-ups`. A re-plan keeps the State of every row whose AC and seam it left unchanged; changed and new rows read `planned`.

**Done when** (goal spec or merge) I've confirmed, the issue holds exactly the confirmed ACs, and the plan file has every State `planned` (a re-plan: every changed or new row).
