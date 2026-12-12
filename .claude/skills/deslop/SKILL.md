---
name: deslop
description: Remove AI slop. Code mode cleans the branch diff's code and comments; prose mode rewrites a PR body, commit message, issue or doc. Use for /deslop, "deslop this", or before committing or opening a PR.
argument-hint: "[prose <file | text>] | [<files>...]"
---

# Deslop

Two modes. `prose` as the first argument: **Prose**. Otherwise: **Code**.

## Code

**Scope**: the files the caller names, else **the diff**: this branch against its merge-base with `origin/main`, uncommitted and untracked files included. Edit only lines the scope added or changed.

### 1. Code slop

Read each changed hunk beside its file and the surrounding module, then remove what is out of character for them:

- defensive checks, `try`/`catch` and fallbacks on trusted, already-typed paths. Validation at a trust boundary (the `parse*` functions, API input, storage reads) stays: `.claude/rules/type-system-discipline.md`;
- casts (`as`, `as unknown as`, `!`) that only silence the compiler;
- nesting an early return flattens;
- helpers, wrappers, options and exports that one caller uses or no caller needs;
- anything else inconsistent with the file's own patterns: naming, error handling, imports.

Behaviour stays the same unless an edit fixes a clear bug; say so when it does. Prefer small, focused edits.

### 2. Comments

Dispatch one sub-agent (`general-purpose`, a fresh read): "Read `.claude/skills/deslop/comments.md` and act as it says on this scope: <scope, as files or the diff command>." It edits comments only and reports.

When it returns, inspect its edits (`git diff`) against its report:

- revert any edit to code that is not a comment, or outside the scope;
- restore a deleted comment only when it fits a **keep** in `comments.md` exactly, and say which;
- a `MUST KILL` flag: fix it in scope when the fix is small (a rename, an extracted function, a type), else list it as open;
- a `HOLD`: leave the comment and list it as open.

### 3. Check

Run `pnpm lint`, `pnpm typecheck`, and the tests covering the touched files (`pnpm --filter <package> exec vitest run <file>...`; touched e2e specs: `pnpm --filter @margin/web e2e <spec>...`). Revert any edit whose check fails, then rerun.

**Done when** every changed hunk is read, the comment report is inspected, the checks are green, and the summary is printed: 1 to 3 sentences, then counts (slop edits, comments deleted, restored, `MUST KILL` fixed or open, `HOLD`s).

## Prose

**Scope**: the file named, else the text given. Rewrite it in place by the rules in `.claude/skills/deslop/prose.md`.

Keep every fact, number, link, `path:line`, issue reference and command. Keep the document's structure (headings, tables, the PR template's sections) and leave code blocks and inline code untouched. Match the intended tone: a PR body is plain and specific.

**Done when** every rule in `prose.md` has been checked against every sentence, and a reread for "what still reads as generated?" finds nothing.
