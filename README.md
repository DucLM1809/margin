# Margin

A local-first reader for DRM-free, reflowable EPUBs that people already own. Books live on the device; only metadata, reading positions and annotations move between devices.

The domain language (Book, Page, Screen, Import, Remove, …) is defined in [`CONTEXT.md`](./CONTEXT.md). Read it before naming things in code or in issues.

## Repository layout

pnpm workspace driven by Turborepo.

| Path              | Package          | What it is                                      |
| ----------------- | ---------------- | ----------------------------------------------- |
| `apps/web`        | `@margin/web`    | Vite web app; Playwright end-to-end tests       |
| `apps/api`        | `@margin/api`    | Sync API: NestJS, Prisma, Postgres (ADR-0006)   |
| `packages/core`   | `@margin/core`   | Domain logic: Book, library, storage; Vitest    |
| `packages/epub`   | `@margin/epub`   | EPUB inspection and Page positions (foliate-js) |
| `packages/pdf`    | `@margin/pdf`    | PDF inspection for Import (pdf.js)              |
| `packages/ui`     | `@margin/ui`     | Shared UI components                            |
| `packages/tokens` | `@margin/tokens` | CSS design tokens and theme                     |
| `fixtures/epub`   | —                | Sample EPUB files used by tests                 |
| `fixtures/pdf`    | —                | Sample PDF files used by tests                  |
| `docs/adr`        | —                | Architecture decision records                   |
| `docs/agents`     | —                | How coding agents should work in this repo      |
| `.claude`         | —                | Shared Claude Code settings, rules and hooks    |

## Getting started

Requirements: Node 22 (see [`.nvmrc`](./.nvmrc)) and pnpm (version pinned by `packageManager` in `package.json`; `corepack enable` picks it up).

```bash
pnpm install
pnpm --filter @margin/web dev      # start the web app
```

No environment variables are needed to run the web app locally.

The API (`apps/api`) is served on the web app's origin at `/api/v1`: on Vercel as a function beside the web app (`apps/web/api/v1.js`). To run it on its own, give it a Postgres and apply the migrations:

```bash
cd apps/api
DATABASE_URL=postgresql://… pnpm exec prisma migrate deploy
DATABASE_URL=postgresql://… AUTH_SECRET=… APP_URL=http://localhost:5173 PORT=3000 pnpm start
```

`pnpm --filter @margin/web dev` proxies `/api` to it (`MARGIN_API_URL`, default `http://127.0.0.1:3000`). Run locally, it sends no email: sign-in links go to a mail sink, read with `GET /api/v1/test/sign-in-links?email=…`.

| Variable                                        | What                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                  | Postgres                                                                               |
| `AUTH_SECRET`                                   | Signs access tokens; 32 characters or more                                             |
| `APP_URL`                                       | Where sign-in links open the web app; on Vercel, the deployment's URL when it is unset |
| `RESEND_API_KEY`, `MAIL_FROM`                   | On Vercel only: Resend sends the sign-in email from `MAIL_FROM`                        |
| `MAGIC_LINKS_PER_ADDRESS`, `MAGIC_LINKS_PER_IP` | Sign-in links allowed per hour (default 5 and 20)                                      |

It refuses to start without the ones it needs. Schema changes go through `prisma migrate dev`, never `db push`.

The API tests, and the Library tests under `packages/core/test/api/`, start their own Postgres: with Docker running locally (Testcontainers), or on the server named by `TEST_DATABASE_URL` (CI). So do the Playwright tests, which run the API beside the preview server.

## Scripts

Run from the repo root.

| Command             | Does                                      |
| ------------------- | ----------------------------------------- |
| `pnpm build`        | Build every package                       |
| `pnpm lint`         | ESLint across the repo                    |
| `pnpm format`       | Format with Prettier                      |
| `pnpm format:check` | Check formatting                          |
| `pnpm typecheck`    | `tsc` in every package                    |
| `pnpm test`         | Unit and API tests (Vitest; needs Docker) |
| `pnpm e2e`          | End-to-end tests (Playwright, Chromium)   |

Playwright needs its browser once: `pnpm --filter @margin/web exec playwright install chromium`.

## Contributing

- `main` is protected. Work on a branch (`feat/<issue>-<slug>`, `fix/…`, `chore/…`) and open a pull request titled in Conventional Commits form (`feat: …`, `fix(ci): …`; [`pr-title.yml`](./.github/workflows/pr-title.yml) checks it, because the squash merge uses it as the commit subject).
- The `Claude review` workflow ([`claude-review.yml`](./.github/workflows/claude-review.yml)) reviews every pull request and runs a diff-scoped security audit. When both pass and the author is a repo owner, member or collaborator, it approves and enables auto-merge. Pull requests that touch a path in [`CODEOWNERS`](./.github/CODEOWNERS) (CI, dependencies, build config, agent config) also need the code owner's approval.
- Mention `@claude` in an issue or a PR comment to have Claude Code work on it ([`claude.yml`](./.github/workflows/claude.yml)); `@claude review` re-runs the review.
- CI ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) runs lint, format check, typecheck, unit and e2e tests. E2E runs in 4 shards and is skipped for pull requests that touch only docs or Markdown. The `check` job gates merging, so red CI cannot be merged. Writing e2e tests: [`apps/web/e2e/README.md`](./apps/web/e2e/README.md).
- Every pull request from this repo gets a Vercel preview deployment, commented on the PR ([`deploy.yml`](./.github/workflows/deploy.yml)). Pushes to `main` deploy to production at <https://margin-puce.vercel.app>.
- Issues live in GitHub Issues and use the triage labels in [`docs/agents/triage-labels.md`](./docs/agents/triage-labels.md).
- TypeScript follows [`.claude/rules/type-system-discipline.md`](./.claude/rules/type-system-discipline.md) and [`.claude/rules/typescript-best-practices.md`](./.claude/rules/typescript-best-practices.md). `pnpm lint` enforces the lintable rules; fix violations rather than disabling them, and give any `eslint-disable` a `-- reason`.

## AI-assisted development (Claude Code)

The repo ships shared Claude Code configuration, so everyone who opens it in Claude Code gets the same skills, rules and checks.

**First run:** open the repo in Claude Code and accept the folder trust prompt. Claude Code then offers to install the [`mattpocock-skills`](https://github.com/mattpocock/skills) plugin declared in [`.claude/settings.json`](./.claude/settings.json). Accept it. If you missed the prompt, run:

```bash
claude plugin install mattpocock-skills@claude-plugins-official
```

What you get:

- **Skills** such as `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/tdd`, `/diagnosing-bugs`, `/code-review` and `/triage`. The repo is already configured for them (issue tracker, labels, domain docs), so you do not need to run `/setup-matt-pocock-skills`.
- **Rules** in `.claude/rules/`, loaded automatically.
- **A lint hook** that runs ESLint on every `.ts`/`.tsx` file Claude edits and hands violations back to it.

The full guide, with the recommended workflow and a skill cheat sheet, is in [`docs/agents/claude-code.md`](./docs/agents/claude-code.md).

## Documentation

- [Spec](https://claude.ai/artifact/SN4MXvPHopT5FuhRzuhFfm): product spec
- [Design](https://claude.ai/artifact/QSHjCrRQxafi5t7gGCk1ap): visual design
- [`CONTEXT.md`](./CONTEXT.md): domain glossary
- [`docs/adr/`](./docs/adr): architecture decision records
  - [0001 EPUB files stay on the device](./docs/adr/0001-epub-files-stay-on-device.md)
  - [0002 Pages are fixed character positions](./docs/adr/0002-pages-are-fixed-character-positions.md)
  - [0003 Book content runs no script](./docs/adr/0003-book-content-runs-no-script.md)
  - [0004 Select text from the overlay](./docs/adr/0004-select-text-from-the-overlay.md)
  - [0005 Phones use the PWA](./docs/adr/0005-phones-use-the-pwa.md)
  - [0006 Sync backend on Vercel without Redis](./docs/adr/0006-sync-backend-on-vercel-without-redis.md)
  - [0007 Sign-in secrets hashed with SHA-256](./docs/adr/0007-sign-in-secrets-hashed-with-sha-256.md)
  - [0008 Rotated refresh token grace](./docs/adr/0008-rotated-refresh-token-grace.md)
  - [0009 E2E scales by shards and picks artboards by tag](./docs/adr/0009-e2e-scales-by-shards-and-picks-artboards-by-tag.md)
- [`docs/agents/claude-code.md`](./docs/agents/claude-code.md): Claude Code setup, skills and workflow
- [`docs/agents/issue-tracker.md`](./docs/agents/issue-tracker.md): how agents use GitHub Issues
- [`docs/agents/triage-labels.md`](./docs/agents/triage-labels.md): triage label vocabulary
- [`docs/agents/domain.md`](./docs/agents/domain.md): how agents read the domain docs
