// Run by `knowledge-graph.sh check` on CI's fresh graphify-out/graph.json.
// Fails unless every TypeScript import between repo files has a graph edge
// (#133: graphify 0.4 silently dropped them all) and no node id carries a
// character that could break out of graph.html's markup.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const graph = JSON.parse(readFileSync("graphify-out/graph.json", "utf8"));
if (!Array.isArray(graph.nodes) || !Array.isArray(graph.links)) {
  throw new Error("graph.json has no nodes/links arrays: graphify changed its format");
}

// graph.html escapes ids since graphify 0.9; this keeps an upgrade that
// stopped escaping from shipping an id that ends an attribute or string.
const unsafe = graph.nodes.map((n) => n.id).filter((id) => /["'`<>&\\]/.test(id));
if (unsafe.length) throw new Error(`unsafe node ids: ${unsafe.slice(0, 10).join(", ")}`);

const entries = new Map();
for (const dir of ["apps", "packages"].flatMap((d) => readdirSync(d).map((p) => path.join(d, p)))) {
  const file = path.join(dir, "package.json");
  if (!existsSync(file)) continue;
  const { name, exports } = JSON.parse(readFileSync(file, "utf8"));
  for (const [sub, target] of Object.entries(exports ?? {})) {
    if (typeof target === "string") entries.set(path.posix.join(name, sub), path.join(dir, target));
  }
}

const isFile = (p) => existsSync(p) && statSync(p).isFile();
const resolve = (from, spec) => {
  if (!spec.startsWith(".")) return entries.get(spec);
  const base = path.join(path.dirname(from), spec);
  const stem = base.replace(/\.js$/, "");
  return [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ].find(isFile);
};

const fileOf = new Map(
  graph.nodes.map((n) => [n.id, n.source_file && path.relative(".", path.resolve(n.source_file))]),
);
const edges = new Set(
  graph.links
    .filter((l) => ["imports_from", "re_exports", "imports"].includes(l.relation))
    .map((l) => `${fileOf.get(l.source)} -> ${fileOf.get(l.target)}`),
);

const missing = [];
const files = execFileSync("git", ["ls-files", "-z", "*.ts", "*.tsx"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
for (const file of files) {
  for (const [, spec] of readFileSync(file, "utf8").matchAll(
    /^\s*(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)"/gms,
  )) {
    const target = resolve(file, spec);
    if (target && !edges.has(`${file} -> ${target}`)) missing.push(`${file} -> ${target}`);
  }
}
if (missing.length) {
  throw new Error(
    `${missing.length} imports have no graph edge:\n${missing.slice(0, 20).join("\n")}`,
  );
}
console.log(`ok: ${files.length} TypeScript files, every import has a graph edge`);
