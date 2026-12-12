#!/usr/bin/env node
// Prints the e2e specs AIDLC's full checks run for a diff (conventions, Checks):
// the specs it touches, and every spec naming a route whose view it changes.
//
//   node .claude/skills/aidlc/route-specs.mjs [file...]
//
// With no files, it reads the diff: this branch against its merge-base with
// origin/main, untracked files included.
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const APP = "apps/web/src/app.tsx";
const VIEWS = "apps/web/src/views/";
const E2E = "apps/web/e2e/";

const read = (root, file) => readFileSync(join(root, file), "utf8");

function resolveImport(root, from, spec) {
  const base = posix.join(posix.dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
    (file) => existsSync(join(root, file)) && statSync(join(root, file)).isFile(),
  );
}

function relativeImports(root, file) {
  return [...read(root, file).matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)]
    .map(([, spec]) => resolveImport(root, file, spec))
    .filter(Boolean);
}

// Every name app.tsx imports, mapped to its file, or to null when it comes
// from a package: `import A, { B, C as D, type E } from "x"`.
function importsOf(root, file) {
  const names = new Map();
  for (const [, clause, spec] of read(root, file).matchAll(
    /import\s+([^;]+?)\s+from\s+["']([^"']+)["']/g,
  )) {
    const target = spec.startsWith(".") ? resolveImport(root, file, spec) : null;
    const [defaultName, named = ""] = clause.split("{");
    const locals = [
      defaultName.replace(",", "").trim(),
      ...named
        .replace("}", "")
        .split(",")
        .map((name) =>
          name
            .replace(/^\s*type\s+/, "")
            .split(/\s+as\s+/)
            .pop()
            .trim(),
        ),
    ];
    for (const local of locals.filter(Boolean)) names.set(local, target);
  }
  return names;
}

// Each <Route> in app.tsx with a path to search for (not index, layout or
// "*" routes), with its view file and the views/ files that view imports.
function routes(root) {
  const imports = importsOf(root, APP);
  return read(root, APP)
    .split(/(?=<Route\b)/)
    .slice(1)
    .flatMap((tag) => {
      const path = tag.match(/\bpath="([^"]+)"/)?.[1];
      const view = tag.match(/\belement=\{\s*<(\w+)/)?.[1];
      if (!path || path === "*" || !view || imports.get(view) === null) return [];
      const file = imports.get(view);
      if (!file) throw new Error(`${APP}: can't trace the view of route ${path} (<${view}>)`);
      const parts = relativeImports(root, file).filter((f) => f.startsWith(VIEWS));
      return [{ path, files: new Set([file, ...parts]) }];
    });
}

// The route as it appears in a string, template literal or URL regex (read
// with its \/ unescaped): each :param matches one segment, and the path ends
// at the quote, ?, #, $ or \, or also at a / for a route ending in /*.
function routePattern(route) {
  const splat = route.endsWith("/*");
  const parts = route
    .replace(/\/\*$/, "")
    .split("/")
    .map((part) =>
      part.startsWith(":") ? "[^\"'`/?#]*" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
  // A $ ends the path only as a regex anchor, not as the start of a ${param}.
  return new RegExp(`["'\`/]${parts.join("/")}(?:["'\`?#\\\\${splat ? "/" : ""}]|\\$(?!{))`);
}

function e2eFiles(root) {
  return readdirSync(join(root, E2E))
    .filter((name) => name.endsWith(".ts"))
    .map((name) => E2E + name);
}

function specsReaching(root, files) {
  const all = e2eFiles(root);
  const reached = new Set(files);
  for (let grew = true; grew;) {
    grew = false;
    for (const file of all) {
      if (reached.has(file)) continue;
      if (relativeImports(root, file).some((dep) => reached.has(dep))) {
        reached.add(file);
        grew = true;
      }
    }
  }
  return [...reached].filter((file) => file.endsWith(".spec.ts") && existsSync(join(root, file)));
}

export function specsFor(changed, root) {
  const hit = changed.filter((file) => file.startsWith(E2E));
  for (const { path, files } of routes(root)) {
    if (!changed.some((file) => files.has(file))) continue;
    // shortcut: a spec reaching the route only by clicking (gate.spec.ts via readFromDetail) is missed; add toHaveURL to the helper.
    const pattern = routePattern(path);
    hit.push(
      ...e2eFiles(root).filter((file) => pattern.test(read(root, file).replaceAll("\\/", "/"))),
    );
  }
  return specsReaching(root, hit).sort();
}

function diff(root) {
  const run = (cmd) => execSync(cmd, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const base = run("git merge-base origin/main HEAD")[0];
  return [
    ...run(`git diff --name-only ${base}`),
    ...run("git ls-files --others --exclude-standard"),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = execSync("git rev-parse --show-toplevel", { encoding: "utf8" }).trim();
  const files = process.argv.slice(2).map((arg) => relative(root, resolve(arg)));
  console.log(specsFor(files.length ? files : diff(root), root).join("\n"));
}
