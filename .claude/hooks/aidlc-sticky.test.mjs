// Run with: node --test .claude/hooks/aidlc-sticky.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { activeRun, contextFor, isSlashCommand } from "./aidlc-sticky.mjs";

test("slash commands pass through, file paths do not", () => {
  assert.equal(isSlashCommand("/aidlc 97"), true);
  assert.equal(isSlashCommand("/loop Run one pass"), true);
  assert.equal(isSlashCommand("/Users/me/file.ts is broken"), false);
  assert.equal(isSlashCommand("yes, go"), false);
});

test("activeRun follows the newest sticky flag and defaults the goal to merge", () => {
  const root = mkdtempSync(join(tmpdir(), "aidlc-"));
  assert.equal(activeRun(root), null);
  mkdirSync(join(root, ".scratch"));
  writeFileSync(join(root, ".scratch", "97-sticky"), "spec\n");
  writeFileSync(join(root, ".scratch", "98-sticky"), "");
  utimesSync(join(root, ".scratch", "97-sticky"), 1, 1);
  assert.deepEqual(activeRun(root), { key: "98", goal: "merge" });
});

test("contextFor hands the run back, and lets slash commands through", () => {
  const run = { key: "97", goal: "merge" };
  assert.equal(contextFor("SessionStart", "", null, false), null);
  assert.match(contextFor("SessionStart", "", run, false), /follow it for `merge 97`/);
  assert.equal(contextFor("UserPromptSubmit", "/aidlc-plan 97", run, false), null);
  assert.doesNotMatch(
    contextFor("UserPromptSubmit", "yes", run, false),
    /plainly about something else/,
  );
  assert.match(contextFor("UserPromptSubmit", "yes", run, true), /plainly about something else/);
});
