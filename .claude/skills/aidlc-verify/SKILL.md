---
name: aidlc-verify
description: AIDLC verify: deslop, then the full checks and both reviews in one parallel batch; fix must-fix findings, dispute wrong ones, leave judgement calls for me.
argument-hint: <#issue>
disable-model-invocation: true
---

# AIDLC · Verify

Read `.claude/skills/aidlc/conventions.md`. Needs build done (its resume marker) and a **clean tree** (build committed everything).

## Deslop

Run `/deslop` (code mode) on **the diff**, then commit its edits as one `refactor: deslop` commit. A resumed verify whose last commit is already that one skips this.

## Batch

Start every member at once, the background ones first. Each review's prompt tells it to read callers and connected code through the graph first (conventions **Graph**).

- the **full checks** (conventions **Checks**), as background commands;
- `/ponytail:ponytail-review` on **the diff**, in a background sub-agent, findings only;
- `/mattpocock-skills:code-review`, inline: fixed point `$(git merge-base origin/main HEAD)`, the issue number as the originating spec.

## Reconcile

Once every member has returned, per finding:

- **Must-fix**: Spec findings, hard Standards violations (`CLAUDE.md`, `.claude/rules/`), and ponytail findings whose fix keeps validation intact. Fix each, red first where it changes behaviour, one commit per fix. A finding that's wrong: dispute it, naming the line, test or rule that disproves it.
- **Judgement calls**: smells, soft standard findings. Leave them for me.

Fix every check failure this diff caused. Then run the full checks once more.

## Record

Write `.scratch/<KEY>-verify.md`:

- deslop's summary: slop edits, comments deleted, `MUST KILL` and `HOLD` items left open;
- checks result per workspace, with output for any pre-existing failure;
- fixed findings, one line each with its commit;
- disputed findings, each with why;
- judgement calls left for me;
- the diff's `shortcut:` markers (`/ponytail:ponytail-debt` scoped to the diff), for the PR's notes.

**Done when** the full checks are green (or red only where trunk is red too), every must-fix finding is fixed or disputed, and the verify file is written.
