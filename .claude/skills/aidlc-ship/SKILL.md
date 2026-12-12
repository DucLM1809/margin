---
name: aidlc-ship
description: AIDLC ship: report the run, settle open items with me, rebase, push and open the PR that closes the issue, then start babysit's loop.
argument-hint: <#issue>
disable-model-invocation: true
---

# AIDLC · Ship

Read `.claude/skills/aidlc/conventions.md`. Needs the plan and verify files.

`gh pr list --head <branch> --state open --json number,url` lists a PR: an earlier run pushed it and lost its context before writing the ship file. Write the ship file with it and go to step 4 of **Push**.

## Report

In chat:

1. AC table from the plan: AC, state, test `path:line` or reason.
2. Judgement calls and disputed findings from verify.
3. Follow-ups from the plan, and pre-existing failures from verify.

## Open items

An **open item** is a judgement call or disputed finding with no call of mine written beside it. Any open item: a stop, asking in one message for my call on each: **fix**, **follow-up** or **accept**. Write each answer beside its item in the verify file. Then:

- **fix**: the fix (red first where it changes behaviour) as a new commit, then the full checks;
- **follow-up**: a line under the plan's `## Follow-ups`.

## Push

No open item left: run these in order, without asking (standing yes):

1. `git fetch origin && git rebase origin/main`. A conflict the ACs settle: resolve it and finish the rebase. One they don't: a stop. Then the full checks.
2. `git push -u origin <branch>`.
3. Open the PR with `/mattpocock-skills:pr`: title in Conventional Commits (`pr-title.yml` checks it), body with `Closes #<n>`, its Summary, Evidence and Merge Danger, the verify file's `shortcut:` rows under Notes, and the follow-ups. Add a diagram per **Diagram** below. Write the body to `.scratch/<KEY>-pr.md` and run `/deslop prose .scratch/<KEY>-pr.md` on it, then `gh pr create --assignee @me --body-file .scratch/<KEY>-pr.md`. Leave merging to claude-review: no `gh pr merge`.
4. Write `.scratch/<KEY>-ship.md` with the PR link.
5. Start babysit's loop: invoke `/loop` with the prompt `Run one pass of .claude/skills/aidlc-babysit/SKILL.md for <KEY>`; babysit paces it.

## Diagram

A diagram in the PR body comes only from `/statechart`. The diff adds or changes a state machine (states and the steps between them: Book status, Sync, sign-in, a sheet or popover flow): model it in TLA+ in `.scratch/<KEY>-statechart/`, with each AC that constrains it as an `INVARIANT`, and run it with `--out .scratch/<KEY>-statechart/out`. Put `chart.mmd` in the body as a `mermaid` block under `### State chart`, with one line per state in the reader's words. A rule the chart marks broken: replay its bug path against the code as a test. It fails: a QA fail, so fix it red-first, rerun the full checks, and restart **Push**. It passes: the model is wrong; fix the model and rerun. No state machine in the diff: no diagram. `mise` missing (statechart installs TLC with it): say so in the report and ship without the diagram.

**Done when** the report is in chat, no item is open, the PR is open with `Closes #<n>`, its link is in chat and the ship file, and babysit's loop is running.
