// Run with: node --test .claude/skills/aidlc/route-specs.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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

test("the #94 diff picks library-states.spec.ts", () => {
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

test("a route whose view can't be traced fails loudly instead of being skipped", () => {
  const root = repo({
    "apps/web/src/app.tsx": `const Lazy = lazy(() => import("./views/lazy"));\n<Route path="/lazy" element={<Lazy />} />\n`,
    "apps/web/e2e/x.spec.ts": "",
  });
  assert.throws(() => specsFor([], root), /\/lazy/);
});
