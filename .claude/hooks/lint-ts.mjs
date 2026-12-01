#!/usr/bin/env node
// PostToolUse hook: lint each .ts/.tsx file Claude writes against
// .claude/rules/typescript-best-practices.md. Exit 2 hands the errors back to Claude.
import { spawnSync } from "node:child_process";

let input = "";
for await (const chunk of process.stdin) input += chunk;

const filePath = JSON.parse(input)?.tool_input?.file_path;
if (typeof filePath !== "string" || !/\.tsx?$/.test(filePath)) process.exit(0);

const projectDir = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const result = spawnSync("pnpm", ["exec", "eslint", "--no-warn-ignored", filePath], {
  cwd: projectDir,
  encoding: "utf8",
});

if (result.status === 0) process.exit(0);
process.stderr.write(
  `ESLint found violations of .claude/rules/typescript-best-practices.md. Fix them:\n${result.stdout}${result.stderr}`,
);
process.exit(2);
