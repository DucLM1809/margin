// Bundles the Vercel Function entry (src/vercel.ts) with the workspace code it
// imports (@margin/core's TypeScript source, the generated Prisma client) into
// dist/vercel.mjs. npm dependencies stay external; Vercel traces them.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

const pkg = JSON.parse(await readFile(join(import.meta.dirname, "package.json"), "utf8"));
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith("@margin/"));

await build({
  entryPoints: ["src/vercel.ts"],
  outfile: "dist/vercel.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  external: external.flatMap((name) => [name, `${name}/*`]),
  logLevel: "warning",
});
