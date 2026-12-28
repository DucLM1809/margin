// Run with: node --test .claude/skills/aidlc/route-specs.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { specsFor } from "./route-specs.mjs";

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "route-specs-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const app = `
import { BookView } from "./views/book";
import { ReaderView } from "./views/reader";
import { SettingsView } from "./views/settings";
import { SignInView } from "./views/sign-in";
import { SignInLinkView } from "./views/sign-in-link";
export const routes = (
  <Routes>
    <Route path="/settings" element={<SettingsView />} />
    <Route path="/sign-in" element={<SignInView />} />
    <Route path="/sign-in/link" element={<SignInLinkView />} />
    <Route path="/book/:id" element={<BookView />} />
    <Route path="/read/:id/*" element={<ReaderView />} />
  </Routes>
);
`;

const fixture = () =>
  repo({
    "apps/web/src/app.tsx": app,
    "apps/web/src/views/settings.tsx": `import { Controls } from "./controls";\nimport { t } from "../i18n/t";\n`,
    "apps/web/src/views/controls.tsx": "export const Controls = 1;\n",
    "apps/web/src/views/sign-in.tsx": "",
    "apps/web/src/views/sign-in-link.tsx": "",
    "apps/web/src/views/book/index.tsx": "",
    "apps/web/src/views/reader.tsx": "",
    "apps/web/src/i18n/t.ts": "",
    "apps/web/e2e/clicks-to-settings.spec.ts": `await expect(page).toHaveURL("/settings");\n`,
    "apps/web/e2e/sign-in-link.spec.ts": `await page.goto("/sign-in/link?token=x");\n`,
    "apps/web/e2e/sign-in.spec.ts": `await page.goto('/sign-in');\n`,
    "apps/web/e2e/book.spec.ts": "await page.goto(`/book/${id}`);\n",
    "apps/web/e2e/finished.spec.ts": "await page.goto(`/book/${id}/finished`);\n",
    "apps/web/e2e/book-regex.spec.ts": "await expect(page).toHaveURL(/\\/book\\/[\\w-]+$/);\n",
    "apps/web/e2e/reader.spec.ts": "await page.goto(`/read/${id}/page/2`);\n",
    "apps/web/e2e/via-module.spec.ts": `import { openSettings } from "./settings-page";\n`,
    "apps/web/e2e/settings-page.ts": `export const openSettings = (page) => page.goto("/settings#sync");\n`,
    "apps/web/e2e/unrelated.spec.ts": `await page.goto("/library");\n`,
  });

test("a changed view picks every spec naming its route, however it gets there", () => {
  assert.deepEqual(specsFor(["apps/web/src/views/settings.tsx"], fixture()), [
    "apps/web/e2e/clicks-to-settings.spec.ts",
    "apps/web/e2e/via-module.spec.ts",
  ]);
});

test("a route does not match a longer route that starts with it", () => {
  assert.deepEqual(specsFor(["apps/web/src/views/sign-in.tsx"], fixture()), [
    "apps/web/e2e/sign-in.spec.ts",
  ]);
  assert.deepEqual(specsFor(["apps/web/src/views/sign-in-link.tsx"], fixture()), [
    "apps/web/e2e/sign-in-link.spec.ts",
  ]);
});

test("a route parameter matches a template literal or URL regex, and a view can be a folder", () => {
  assert.deepEqual(specsFor(["apps/web/src/views/book/index.tsx"], fixture()), [
    "apps/web/e2e/book-regex.spec.ts",
    "apps/web/e2e/book.spec.ts",
  ]);
});

test("a route ending in /* matches the paths under it", () => {
  assert.deepEqual(specsFor(["apps/web/src/views/reader.tsx"], fixture()), [
    "apps/web/e2e/reader.spec.ts",
  ]);
});

test("a views/ file a route view imports counts; a shared module does not", () => {
  const root = fixture();
  assert.deepEqual(specsFor(["apps/web/src/views/controls.tsx"], root), [
    "apps/web/e2e/clicks-to-settings.spec.ts",
    "apps/web/e2e/via-module.spec.ts",
  ]);
  assert.deepEqual(specsFor(["apps/web/src/i18n/t.ts"], root), []);
});

test("specs and page modules the diff touches are included", () => {
  assert.deepEqual(
    specsFor(["apps/web/e2e/unrelated.spec.ts", "apps/web/e2e/settings-page.ts"], fixture()),
    ["apps/web/e2e/unrelated.spec.ts", "apps/web/e2e/via-module.spec.ts"],
  );
});

test("live repo: the #94 diff picks library-states.spec.ts", () => {
  // Reads this checkout, not a fixture: it is AC3 of #132, and an edit to the real
  // routes or specs can change its outcome.
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const diff = [
    "apps/web/src/i18n/en.ts",
    "apps/web/src/views/reading-settings-controls.tsx",
    "apps/web/src/views/settings.tsx",
    "packages/ui/src/segmented-control.tsx",
    "packages/ui/src/stepper.tsx",
  ];
  assert.ok(specsFor(diff, root).includes("apps/web/e2e/library-states.spec.ts"));
});

test("a route survives wrapped props, aliased, default and single-quoted imports", () => {
  const root = repo({
    "apps/web/src/app.tsx": `
import NotesView from "./views/notes";
import { LibraryView as Library } from './views/library';
<Route
  element={
    <NotesView mode="all" />
  }
  path="/notes"
/>
<Route path="/library" element={<Library />} />
`,
    "apps/web/src/views/notes.tsx": "",
    "apps/web/src/views/library.tsx": "",
    "apps/web/e2e/notes.spec.ts": `await page.goto("/notes");\n`,
    "apps/web/e2e/library.spec.ts": `await page.goto("/library");\n`,
  });
  assert.deepEqual(specsFor(["apps/web/src/views/notes.tsx"], root), [
    "apps/web/e2e/notes.spec.ts",
  ]);
  assert.deepEqual(specsFor(["apps/web/src/views/library.tsx"], root), [
    "apps/web/e2e/library.spec.ts",
  ]);
});

test("a lazy view is traced; a local or relative-child route fails loudly", () => {
  const lazy = repo({
    "apps/web/src/app.tsx": `const Lazy = lazy(() => import("./views/lazy"));\n<Route path="/lazy" element={<Lazy />} />\n`,
    "apps/web/src/views/lazy.tsx": "",
    "apps/web/e2e/lazy.spec.ts": `await page.goto("/lazy");\n`,
  });
  assert.deepEqual(specsFor(["apps/web/src/views/lazy.tsx"], lazy), ["apps/web/e2e/lazy.spec.ts"]);
  const local = repo({
    "apps/web/src/app.tsx": `<Route path="/local" element={<Local />} />\n`,
    "apps/web/e2e/x.spec.ts": "",
  });
  assert.throws(() => specsFor([], local), /\/local/);
  const child = repo({
    "apps/web/src/app.tsx": `import { A } from "./views/a";\n<Route path="finished" element={<A />} />\n`,
    "apps/web/src/views/a.tsx": "",
    "apps/web/e2e/x.spec.ts": "",
  });
  assert.throws(() => specsFor([], child), /relative child route finished/);
});

test("views/ files count at any depth, side-effect imports included", () => {
  const root = fixture();
  writeFileSync(join(root, "apps/web/src/views/controls.tsx"), `import "./deep";\n`);
  writeFileSync(join(root, "apps/web/src/views/deep.tsx"), "");
  assert.deepEqual(specsFor(["apps/web/src/views/deep.tsx"], root), [
    "apps/web/e2e/clicks-to-settings.spec.ts",
    "apps/web/e2e/via-module.spec.ts",
  ]);
});

test("a page module counts only for the specs using a declaration that names the route", () => {
  const root = repo({
    "apps/web/src/app.tsx": `import { S } from "./views/s";\n<Route path="/settings" element={<S />} />\n`,
    "apps/web/src/views/s.tsx": "",
    "apps/web/e2e/pages.ts": [
      `export async function openSettings(page) { await page.goto("/settings"); }`,
      `export async function openAndSync(page) { await openSettings(page); }`,
      `export const LIBRARY = "/library";`,
    ].join("\n"),
    "apps/web/e2e/direct.spec.ts": `import { openSettings } from "./pages";\nawait openSettings(page);\n`,
    "apps/web/e2e/indirect.spec.ts": `import { openAndSync as go } from "./pages";\nawait go(page);\n`,
    "apps/web/e2e/other.spec.ts": `import { LIBRARY } from "./pages";\nawait page.goto(LIBRARY);\n`,
  });
  assert.deepEqual(specsFor(["apps/web/src/views/s.tsx"], root), [
    "apps/web/e2e/direct.spec.ts",
    "apps/web/e2e/indirect.spec.ts",
  ]);
});

test("a URL regex or string prefix names a parameter route with the param left out", () => {
  const root = fixture();
  writeFileSync(
    join(root, "apps/web/e2e/reader.spec.ts"),
    "await expect(page).toHaveURL(/\\/read\\//);\n",
  );
  writeFileSync(join(root, "apps/web/e2e/book.spec.ts"), `await page.goto("/book/" + id);\n`);
  assert.deepEqual(specsFor(["apps/web/src/views/reader.tsx"], root), [
    "apps/web/e2e/reader.spec.ts",
  ]);
  assert.deepEqual(specsFor(["apps/web/src/views/book/index.tsx"], root), [
    "apps/web/e2e/book-regex.spec.ts",
    "apps/web/e2e/book.spec.ts",
  ]);
});

function runCommand(shell, nodeStub) {
  const conventions = readFileSync(new URL("./conventions.md", import.meta.url), "utf8");
  const command = conventions.match(/`(specs=[^`]+)`/)[1];
  const bin = mkdtempSync(join(tmpdir(), "route-specs-bin-"));
  writeFileSync(join(bin, "node"), `#!/bin/sh\n${nodeStub}\n`, { mode: 0o755 });
  // NUL-terminated, so specs joined by newlines into one argument show up as one.
  writeFileSync(join(bin, "pnpm"), `#!/bin/sh\nprintf '%s\\0' "$@"\n`, { mode: 0o755 });
  const { status, stdout, error } = spawnSync(shell, ["-c", command], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ZDOTDIR: bin },
  });
  assert.ifError(error);
  return { status, args: stdout.split("\0").filter(Boolean) };
}

for (const shell of ["zsh", "bash"]) {
  const skip = spawnSync(shell, ["-c", ":"]).error && `${shell} is not installed`;

  test(`the conventions command passes each spec as its own argument in ${shell}`, { skip }, () => {
    assert.deepEqual(runCommand(shell, "printf 'a.spec.ts\\nb.spec.ts\\n'"), {
      status: 0,
      args: ["--filter", "@margin/web", "e2e", "a.spec.ts", "b.spec.ts"],
    });
  });

  test(`the conventions command runs no e2e for an empty list in ${shell}`, { skip }, () => {
    assert.deepEqual(runCommand(shell, "echo"), { status: 0, args: [] });
  });

  test(`the conventions command fails when the script does in ${shell}`, { skip }, () => {
    assert.deepEqual(runCommand(shell, "exit 1"), { status: 1, args: [] });
  });
}
