---
name: aidlc
description: Investigate, spec or merge one change in margin (bug, feature or chore) from a GitHub issue or my request, as a pipeline of steps that stops only for me; several issues or a Spec start a batch, one worktree session each.
argument-hint: [investigate|spec|merge] <#issue | issue URL | request>... | status | off
disable-model-invocation: true
---

# AIDLC

Runs the pipeline from where `.scratch/` says it stands, step after step, to the run's **goal**, pausing only at **stops**. Each step is also its own skill (`/aidlc-<step> <KEY>`) for running or redoing it alone.

1. Read `.claude/skills/aidlc/conventions.md`.
   - Argument `status`, more than one source, or a Spec issue: follow `.claude/skills/aidlc/batch.md` instead.
   - Argument `off`: delete this checkout's `.scratch/*-sticky`, then stop.
   - Otherwise resolve the source, goal and KEY (conventions), and write the goal to `.scratch/<KEY>-sticky` (`mkdir -p .scratch` first).
2. Find the current step: the first row of the steps table whose resume marker isn't met. State it in one line with its evidence, e.g. "#97, goal merge: plan has 2 `planned` rows → build". Every step done, or KEY's files in the main checkout's `.scratch/done/`: say it merged and stop.

   The goal overrides the table: goal **investigate** always starts at intake, since it writes nothing. Goal **spec** with the plan file written: print the issue link, the plan path and `Next: /aidlc <KEY>`, then stop.

3. Read `.claude/skills/aidlc-<step>/SKILL.md` and follow it for KEY. Conventions are loaded: skip its read line. Read each step's file only when you reach it.
4. At its done-when, go on per **Next step** (conventions) up to the goal's end.

**Done when** the goal's end is reached (goal merge: babysit's loop is running), or the run is at a stop with its notification sent. Goal investigate or spec, at its end: delete `.scratch/<KEY>-sticky`.
