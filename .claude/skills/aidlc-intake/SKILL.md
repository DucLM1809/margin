---
name: aidlc-intake
description: AIDLC intake: read the issue or request and everything it links, draft the numbered AC list and open questions for plan's gate.
argument-hint: [investigate|spec|merge] <#issue | issue URL | request>
disable-model-invocation: true
---

# AIDLC · Intake

Read `.claude/skills/aidlc/conventions.md`. Goal spec or merge, not a **clean tree**: a stop, since plan needs one. Goal investigate writes nothing and runs on any tree.

## Read the source

- **Issue**: `gh issue view <n> --json number,title,body,labels,assignees,comments`, then its parent (`## Parent` line or sub-issue parent) and every issue, PR, ADR and file it links, the same way. An open blocker (`## Blocked by`, or `gh api repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by`): a stop for goal merge, since a dependent starts only once its blockers merged.
- **Request**: the text as given, and every link in it.

A Spec issue: hand over to `batch.md` (conventions **Source**).

Set the **issuetype**: Bug when the source reports behaviour that departs from what's expected (a `bug` label, or its wording), else Feature or Chore.

## AC list

The issue's `## Acceptance criteria` checkboxes, each as one numbered, testable line. A source without them: derive them from what it describes and mark each _derived_. Goal **investigate**: the list is instead the questions the source asks about today's behaviour, one numbered line each.

Beside them, every open question the source leaves, each naming what it blocks: an AC number or a plan decision.

**Done when** every link in the source (and in each issue it reaches) is read or named unreadable, every AC (investigate: every question) is one numbered, testable line, and every open question names what it blocks.
