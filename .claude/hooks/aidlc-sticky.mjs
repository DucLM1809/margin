#!/usr/bin/env node
// SessionStart / UserPromptSubmit hook: a sticky AIDLC run (.scratch/<KEY>-sticky, holding its goal)
// carries on across /clear, compaction and a new session (.claude/skills/aidlc/conventions.md **Sticky run**).
// It must never block a session, so every failure exits 0 silently.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LEAVE = "`/aidlc off` ends the sticky run.";

/** A command such as /aidlc or /loop, not a prompt that starts with a file path. */
export function isSlashCommand(prompt) {
  const word = prompt.trimStart().split(/\s/, 1)[0];
  return word.startsWith("/") && !word.slice(1).includes("/");
}

/** The newest sticky run in this checkout's .scratch/, or null. */
export function activeRun(root) {
  const dir = join(root, ".scratch");
  let names;
  try {
    names = readdirSync(dir).filter((name) => name.endsWith("-sticky"));
  } catch {
    return null;
  }
  if (names.length === 0) return null;
  // shortcut: several sticky runs in one checkout (only by hand) follow the newest, upgrade if that happens.
  const newest = names
    .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)[0].name;
  const goal = readFileSync(join(dir, newest), "utf8").trim() || "merge";
  return { key: newest.slice(0, -"-sticky".length), goal };
}

/** The context to hand Claude for this event, or null for none. */
export function contextFor(event, prompt, run, inMainCheckout) {
  if (!run) return null;
  const { key, goal } = run;
  if (event === "SessionStart") {
    return (
      `STICKY AIDLC RUN #${key}, goal ${goal}. Continue it: read .claude/skills/aidlc/SKILL.md and follow it ` +
      `for \`${goal} ${key}\`, as if I had typed \`/aidlc ${goal} ${key}\`; the router finds the step from .scratch/. ${LEAVE}`
    );
  }
  if (event !== "UserPromptSubmit" || isSlashCommand(prompt)) return null;
  const scope = inMainCheckout
    ? " A prompt plainly about something else: answer it without touching the run."
    : "";
  return (
    `STICKY AIDLC RUN #${key}, goal ${goal}. This prompt continues the run: my answer at the stop ` +
    `it is at, or a change to fold in per conventions **Invalidation**; then carry on to the goal's end.${scope}`
  );
}

function git(cwd, ...args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
}

async function main() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const payload = JSON.parse(input);
  const root = git(payload.cwd ?? ".", "rev-parse", "--show-toplevel");
  const common = git(root, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const event = payload.hook_event_name;
  const context = contextFor(
    event,
    payload.prompt ?? "",
    activeRun(root),
    resolve(root) === resolve(common, ".."),
  );
  if (context) {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: context } }),
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => process.exit(0));
}
