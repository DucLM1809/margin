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

const texts = new Map();
function read(root, file) {
  const path = join(root, file);
  if (!texts.has(path)) texts.set(path, readFileSync(path, "utf8"));
  return texts.get(path);
}

function resolveImport(root, from, spec) {
  const base = posix.join(posix.dirname(from), spec);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
    (file) => existsSync(join(root, file)) && statSync(join(root, file)).isFile(),
  );
}

// Relative imports of every form: `from "./x"`, `import "./x"`, `import("./x")`.
function relativeImports(root, file) {
  return [...read(root, file).matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)["'](\.[^"']+)["']/g)]
    .map(([, spec]) => resolveImport(root, file, spec))
    .filter(Boolean);
}

// Each local name a file imports, with the file and exported name it comes
// from; file is null for a package. Covers `import A, { B, C as D, type E }`
// and `const F = lazy(() => import("./f"))`.
function importsOf(root, file) {
  const names = new Map();
  const from = (spec) => (spec.startsWith(".") ? resolveImport(root, file, spec) : null);
  const text = read(root, file);
  for (const [, clause, spec] of text.matchAll(/import\s+([^;]+?)\s+from\s+["']([^"']+)["']/g)) {
    const [defaultName, named = ""] = clause.split("{");
    const local = defaultName.replace(",", "").trim();
    if (local) names.set(local, { file: from(spec), name: "default" });
    for (const entry of named.replace("}", "").split(",")) {
      const [name, alias = name] = entry
        .replace(/^\s*type\s+/, "")
        .split(/\s+as\s+/)
        .map((part) => part.trim());
      if (name) names.set(alias, { file: from(spec), name });
    }
  }
  for (const [, local, spec] of text.matchAll(
    /const\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*["']([^"']+)["']/g,
  )) {
    names.set(local, { file: from(spec), name: "default" });
  }
  return names;
}

// A view file and every views/ file it reaches through imports. Shared
// modules outside views/ (i18n, packages) are left out: they reach every route.
function viewFiles(root, view) {
  const files = new Set([view]);
  for (const file of files) {
    for (const dep of relativeImports(root, file)) if (dep.startsWith(VIEWS)) files.add(dep);
  }
  return files;
}

// Each <Route> in app.tsx with a path to search for (not index, layout or "*"
// routes) and the view files behind it. A route it can't trace throws.
function routes(root) {
  const imports = importsOf(root, APP);
  return read(root, APP)
    .split(/(?=<Route\b)/)
    .filter((tag) => tag.startsWith("<Route"))
    .flatMap((tag) => {
      const path = tag.match(/\bpath="([^"]+)"/)?.[1];
      const view = tag.match(/\belement=\{\s*<(\w+)/)?.[1];
      if (!path || path === "*" || !view || imports.get(view)?.file === null) return [];
      if (!path.startsWith("/"))
        throw new Error(`${APP}: relative child route ${path} is not traced`);
      const file = imports.get(view)?.file;
      if (!file) throw new Error(`${APP}: can't trace the view of route ${path} (<${view}>)`);
      return [{ path, files: viewFiles(root, file) }];
    });
}

const OPENER = "[\"'`/]"; // a quote, or a URL regex's opening slash
// Zero or more: `/\/read\//` and `"/book/" + id` name the route with an empty param.
const SEGMENT = "[^\"'`/?#]*";

function routePattern(route) {
  const splat = route.endsWith("/*");
  const parts = route
    .replace(/\/\*$/, "")
    .split("/")
    .map((part) => (part.startsWith(":") ? SEGMENT : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  // A $ closes the path only as a regex anchor, not as the start of a ${param}.
  const closer = `["'\`?#\\\\${splat ? "/" : ""}]|\\$(?!\\{)`;
  return new RegExp(`${OPENER}${parts.join("/")}(?:${closer})`);
}

// A page module's top-level declarations, each with its own source text.
function declarations(text) {
  const starts = [
    ...text.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class)\s+(\w+)/gm),
  ];
  return starts.map((start, i) => ({
    name: start[1],
    text: text.slice(start.index, starts[i + 1]?.index),
  }));
}

const mentions = (text, name) => new RegExp(`\\b${name}\\b`).test(text);

export function specsFor(changed, root) {
  const files = readdirSync(join(root, E2E))
    .filter((name) => name.endsWith(".ts"))
    .map((name) => E2E + name);
  const text = (file) => read(root, file).replaceAll("\\/", "/");
  const patterns = routes(root)
    .filter((route) => changed.some((file) => route.files.has(file)))
    .map((route) => routePattern(route.path));

  // A spec is picked when it is in the diff, names a changed route, or uses a
  // page-module declaration that does; declarations reach one another inside a
  // module and through imports, so this runs until nothing new is picked.
  // shortcut: a spec reaching the route only by clicking (gate, browse, phone-reader specs via readFromDetail) is missed; add toHaveURL to the helper.
  const picked = new Map(files.map((file) => [file, new Set()]));
  const uses = (file, source) =>
    patterns.some((pattern) => pattern.test(source)) ||
    [...importsOf(root, file)].some(
      ([local, from]) =>
        from.file && picked.get(from.file)?.has(from.name) && mentions(source, local),
    );
  for (let grew = true; grew;) {
    grew = false;
    for (const file of files) {
      const names = picked.get(file);
      const units = file.endsWith(".spec.ts")
        ? [{ name: "spec", text: text(file) }]
        : declarations(text(file));
      for (const unit of units) {
        if (names.has(unit.name)) continue;
        const local = [...names].some((name) => mentions(unit.text, name));
        if (changed.includes(file) || local || uses(file, unit.text)) {
          names.add(unit.name);
          grew = true;
        }
      }
    }
  }
  return files.filter((file) => file.endsWith(".spec.ts") && picked.get(file).size).sort();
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
