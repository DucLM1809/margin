# AIDLC · Batch

Several sources, or a Spec issue: one run each, each in its own worktree with its own background Claude session, so the runs go on side by side and each stops for me on its own. Argument `status`: skip to **Status**.

## Launch

Run from the **main checkout**, on a **clean tree**. `git fetch origin` once.

1. **Sources.** A Spec issue expands to its **frontier**: its open child tickets (sub-issues, or issues whose `## Parent` names it) with no open blocker and no assignee, in the Spec's order. Show me that list and wait for my yes or edits. Drop any source with an open blocker, saying which.
2. **Cap**: 3 runs at once, counting unmerged runs already under `.claude/worktrees/aidlc-*`. Past the cap, ask me which go first.
3. Per source, with `<name>` `aidlc-<n>` (a typed request: `aidlc-<slug>`, the slug drafted per conventions **KEY**):
   1. `git worktree add --detach .claude/worktrees/<name> origin/main`.
   2. Symlink into it each of `graphify-out`, `.claude/settings.local.json` and `CLAUDE.local.md` the main checkout has: they never ship, so git doesn't copy them.
   3. In the worktree: `pnpm install --frozen-lockfile`, so the lint hook and checks work from the session's first edit.
   4. In the worktree: `claude --bg "/aidlc <goal> <source>"`. A typed request as source: its text, with each `"` escaped. Keep the session id it prints.

**Done when** every source has its worktree and a background session, printed as one line each: name, worktree path, session id, and `claude attach <id>` to answer its stops.

## Status

One row per checkout in `git worktree list` whose `.scratch/` holds a run (the main checkout's included): KEY, branch, the current step as router step 2 states it, and the PR link from its ship file. `claude agents --json` adds whether each session is still running.

A merged run whose worktree is still there (babysit's clean up was refused or never ran; its files in the main checkout's `.scratch/done/`): offer `git worktree remove <path>` and `git branch -D <branch>`, on my yes.

**Done when** every checkout with a run has its row and every merged run's removal is offered.
