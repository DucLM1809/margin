# Claude Code in this repo

Everything Claude Code needs is committed under `.claude/` and `docs/agents/`, so every contributor gets the same setup.

**New here?** Run `scripts/setup-aidlc.sh` once. It installs the dependencies, Playwright's Chromium, the plugins below and `/statechart`'s Java and TLC (through `mise`), checks `gh` is signed in, pulls the knowledge graph and names any optional tool you're missing. Rerunning it is safe.

## What is shared

| File                                         | Purpose                                                                                                                                                                                                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.claude/settings.json`                      | Enables the `mattpocock-skills` and pinned `ponytail` plugins, registers the lint hook and pulls the [knowledge graph](#knowledge-graph)                                                                                          |
| `.claude/rules/type-system-discipline.md`    | Type design rules (illegal states unrepresentable, branded primitives, parse at the boundary, …)                                                                                                                                  |
| `.claude/rules/typescript-best-practices.md` | TypeScript syntax rules; the lintable ones are enforced by `pnpm lint`                                                                                                                                                            |
| `.claude/hooks/rtk.sh`                       | PreToolUse hook: runs Bash commands through [rtk](https://www.rtk-ai.app/), which trims their output to save tokens. Skips `git push`, which rtk 0.37.1 misreported. Does nothing when `rtk` isn't installed (`brew install rtk`) |
| `.claude/hooks/lint-ts.mjs`                  | PostToolUse hook: ESLints every `.ts`/`.tsx` file Claude writes and returns violations to it                                                                                                                                      |
| `.claude/hooks/aidlc-sticky.mjs`             | SessionStart/UserPromptSubmit hook: hands a sticky [AIDLC](#aidlc-one-issue-in-one-merged-pr-out) run back after `/clear`                                                                                                         |
| `.claude/agents/reviewer.md`                 | Read-only review subagent (no Edit/Write): runs a review skill and returns findings only. AIDLC's verify runs ponytail-review in it                                                                                               |
| `.claude/agents/pr-watcher.md`               | Read-only PR status subagent on Haiku: reports merge state, new threads and CI in a fixed shape. AIDLC's babysit starts each pass with it and skips the rest when nothing needs action                                            |
| `.claude/skills/aidlc*/`                     | The [AIDLC](#aidlc-one-issue-in-one-merged-pr-out) pipeline: `/aidlc` router, its conventions and one skill per step                                                                                                              |
| `.claude/skills/deslop/`                     | `/deslop`: strips AI slop from the branch diff's code and comments, or (`/deslop prose <file>`) from a PR body or doc. Adapted from pstack, see its `UPSTREAM.md`                                                                 |
| `.claude/skills/statechart/`                 | pstack's `statechart` skill, vendored (see its `UPSTREAM.md`): checks a TLA+ model and draws it as Mermaid. AIDLC's verify runs it; ship puts the chart in the PR. Needs `mise`                                                   |
| `.claude/skills/how/`                        | pstack's `how` skill, vendored (see its `UPSTREAM.md`): explains how a subsystem works through one read-only subagent. AIDLC's investigate uses it for how-questions                                                              |
| `.claude/skills/why/`                        | pstack's `why` skill, vendored (see its `UPSTREAM.md`): answers why code is the way it is from commits and PRs, citing them. AIDLC's investigate uses it for why-questions                                                        |
| `.claude/skills/security-audit/`             | Cloudflare's `security-audit` skill, vendored (see its `UPSTREAM.md`); also gates PR auto-merge                                                                                                                                   |
| `CLAUDE.md`                                  | Project instructions Claude reads every session                                                                                                                                                                                   |
| `CONTEXT.md`                                 | Domain glossary; skills read and update it                                                                                                                                                                                        |
| `docs/adr/`                                  | Architecture decision records; skills read and add to them                                                                                                                                                                        |
| `docs/agents/*.md`                           | Repo-specific configuration for the skills (issue tracker, triage labels, domain doc layout)                                                                                                                                      |

Personal overrides go in `.claude/settings.local.json`, which is not committed.

## Installing the skills

The [`mattpocock-skills`](https://github.com/mattpocock/skills) plugin comes from Anthropic's official marketplace and is declared in `.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "claude-plugins-official": {
      "source": { "source": "github", "repo": "anthropics/claude-plugins-official" }
    }
  },
  "enabledPlugins": {
    "mattpocock-skills@claude-plugins-official": true
  }
}
```

1. Open the repo in Claude Code and trust the folder.
2. Accept the prompt to install the marketplace and the plugin.
3. Check with `/plugin`: `mattpocock-skills` should be listed as enabled.

If the prompt never appeared, install it by hand:

```bash
claude plugin install mattpocock-skills@claude-plugins-official
```

The plugin updates itself. Do not also install the skills with `npx skills add`, or every skill shows up twice.

## The ponytail plugin (pinned)

[`ponytail`](https://github.com/DietrichGebert/ponytail) is a third-party plugin, also declared in `.claude/settings.json`. Unlike `mattpocock-skills` it ships hooks that run `node` on every session start, prompt and subagent start, so its marketplace is pinned to a reviewed commit with `ref` and does not follow upstream:

```json
"ponytail": {
  "source": {
    "source": "github",
    "repo": "DietrichGebert/ponytail",
    "ref": "ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10"
  }
}
```

`env.PONYTAIL_DEFAULT_MODE` is set to `full`, so every session starts at that level; `/ponytail off|lite` changes it for the current session only. Its task board writes a CSV per project to `~/.config/ponytail/band/`; no webhook is configured, so nothing leaves the machine.

To update it: read the upstream diff from the pinned commit to the new one (`hooks/` and `.claude-plugin/` above all), then change `ref` to the new full commit SHA in a PR. `/.claude/` is owned in CODEOWNERS, so the bump gets owner review.

The repo has already been configured for these skills (the job of `/setup-matt-pocock-skills`), so skip that step:

- Issue tracker: GitHub Issues via `gh` ([`issue-tracker.md`](./issue-tracker.md)). Install the [GitHub CLI](https://cli.github.com/) and run `gh auth login`.
- Triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` ([`triage-labels.md`](./triage-labels.md)).
- Domain docs: single context, `CONTEXT.md` plus `docs/adr/` ([`domain.md`](./domain.md)). Upstream now calls the glossary `GLOSSARY.md`; this repo keeps `CONTEXT.md`, and `domain.md` tells the skills so.

## Recommended workflow

1. **Align.** `/grill-with-docs` before any non-trivial change. It interviews you about the change and sharpens `CONTEXT.md` and the ADRs as terms and decisions get settled.
2. **Specify.** `/to-spec` turns the conversation into a spec issue. `/to-tickets` breaks it into small tickets with blocking links. `/triage` moves issues through the labels.
3. **Build.** `/implement` (one ticket) or `/implement-spec` (a whole spec) drive `/tdd` red-green-refactor at agreed seams.
4. **Review.** `/code-review` checks the diff against this repo's standards and against the originating issue.
5. **Ship.** Open a PR against `main` from a feature branch. CI and a Vercel preview run on it, and the `Claude review` workflow runs `/code-review` and a diff-scoped `security-audit` in parallel. It approves and enables auto-merge only when both pass; see the header of `.github/workflows/claude-review.yml` for the exact gate. PRs touching sensitive paths still need the code owner.

## AIDLC: one issue in, one merged PR out

`/aidlc` runs the workflow above as one pipeline: **intake → plan → build → verify → ship → babysit**, stopping only when it needs a decision from you. Every step writes its result to `.scratch/<KEY>-<step>.md` (gitignored), so a run survives `/clear` and a new session and resumes at the first step whose file is missing. The rules every step shares live in [`.claude/skills/aidlc/conventions.md`](../../.claude/skills/aidlc/conventions.md).

| Type                                      | What happens                                                                                                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/aidlc #97`                              | Goal **merge**: from the issue to a merged PR.                                                                                                                                          |
| `/aidlc investigate <ask>`                | Traces today's code and answers in chat with `path:line` evidence. Writes nothing.                                                                                                      |
| `/aidlc spec <request>`                   | Plans it; a request without an issue gets one drafted and, on your yes, created.                                                                                                        |
| `/aidlc #94 #95` or `/aidlc #86` (a Spec) | A batch: one worktree under `.claude/worktrees/` and one background session per issue (a Spec's frontier, after you confirm), at most 3 at once. Answer each with `claude attach <id>`. |
| `/aidlc status`                           | One row per run (KEY, branch, step, PR); offers cleanup for merged runs.                                                                                                                |
| `/aidlc off`                              | Ends the sticky run in this checkout. Its files stay.                                                                                                                                   |
| `/aidlc-<step> <KEY>`                     | Runs or redoes one step, then prints `Next: /aidlc <KEY>`.                                                                                                                              |

The GitHub issue is the spec: its acceptance-criteria checkboxes are what every step checks against, and plan's gate rewrites them if you change them there. Build lands each AC test-first (`/tdd`, Playwright for artboard ACs) as its own commit; verify runs `/deslop`, then the checks, `/code-review`, `ponytail-review` and (when the diff changes a persisted or synced state machine) `/statechart` in parallel; ship adds the chart, deslops the PR body and opens the PR with `Closes #<n>`; babysit loops over CI and review threads. The run never merges: the `Claude review` workflow approves and turns on auto-merge, which also covers the security audit.

It stops for you at plan's gate and wherever a step says stop, each with a push notification starting `#<KEY>:`; the stops and your standing yes are listed in conventions **Stops**.

The hook test: `node --test .claude/hooks/aidlc-sticky.test.mjs`.

## Security audit

`security-audit` is [Cloudflare's security audit skill](https://github.com/cloudflare/security-audit-skill), vendored in `.claude/skills/security-audit/` so CI and every contributor run the same pinned version. Ask Claude for a security question or focused review to use it in guidance mode; ask to "security audit this codebase" for the full six-phase audit, which writes its report outside the repo (default `~/security-audit-skill/<repo>/run-<N>`).

On every PR, CI runs it as a `quick`, diff-scoped full audit with no code execution. Auto-merge is blocked when the run is incomplete or reports any `needs_validation` record or a `confirmed` finding above `informational`. The report is posted to the PR, and the full output is the run's `security-audit` artifact.

To update the skill, follow `.claude/skills/security-audit/UPSTREAM.md`.

When something breaks, reach for `/diagnosing-bugs`. To ask which skill fits, use `/ask-matt`.

## Knowledge graph

The team shares a [graphify](https://github.com/safishamsi/graphify) knowledge graph of the repo: code, docs, ADRs and images as nodes and edges, clustered into communities.

- **Built in CI.** After every merge to `main`, `.github/workflows/knowledge-graph.yml` re-parses the code (no LLM, no secrets, read-only token), runs `knowledge-graph.sh check` (every TypeScript import between repo files has an edge, and no node id can inject markup into `graph.html`) and uploads `graph.json`, `graph.html` and `GRAPH_REPORT.md` as the `knowledge-graph` artifact, kept 90 days. Run it by hand with `gh workflow run knowledge-graph.yml`.
- **Pulled at session start.** A `SessionStart` hook in `.claude/settings.json` downloads the newest artifact into `graphify-out/` (gitignored), replacing the local copy. It needs `gh` signed in, and skips GitHub Actions, so the review workflows never read it. When the pull fails, the hook tells Claude the graph may be stale; run `.github/scripts/knowledge-graph.sh pull` to see why. `GRAPH_REPORT.md` names the commit it was built from.
- **Viewing it** needs nothing more: open `graphify-out/graph.html` in a browser, or read `GRAPH_REPORT.md`.
- **Import edges** answer "what uses X?": `imports_from` links a file to each repo file it imports (workspace packages resolve to their `src/index.ts`), `re_exports` links a barrel to each file it re-exports, and `imports` links a file to each symbol it imports.
- **Querying it** (`/graphify query "…"`, `graphify path "A" "B"`, `graphify explain "X"`) needs graphify at the version `knowledge-graph.yml` pins: `pipx install graphifyy==<that version> && graphify install`. `scripts/setup-aidlc.sh` prints the exact command.

CI only re-parses code. Doc, ADR and image nodes need an LLM, so they come from the committed `.github/knowledge-graph/seed.json`. After changing docs, ADRs or images, refresh it in a PR:

```bash
/graphify .                                # in Claude Code; ~2 min, two subagents
.github/scripts/knowledge-graph.sh seed    # then commit seed.json
```

CI warns on a pull request that changes Markdown or images (`.claude/` included: graphify reads it) without touching `seed.json`. It's a warning: a typo fix needn't reseed.

Claude reads the graph, so nothing outside review can write it: `pull` takes only artifacts from runs whose commit is on `main`, and the seed changes only through a CODEOWNERS-gated PR. Review a seed diff like docs: its labels end up in every session.

Edges tagged `INFERRED` or `AMBIGUOUS` are guesses (often two functions that share a name), so check them in the code. CI's report names communities `Community N`; only a local `/graphify` run labels them.

## Skill cheat sheet

Type user-invoked skills as slash commands. Model-invoked skills can also be typed, and Claude reaches for them on its own when the task fits.

**User-invoked**

| Skill                            | Use it to                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------ |
| `/aidlc`                         | Take an issue or request from spec to merged PR ([AIDLC](#aidlc-one-issue-in-one-merged-pr-out)) |
| `/ask-matt`                      | Ask which skill or flow fits your situation                                                      |
| `/grill-with-docs`               | Get interviewed about a change while updating `CONTEXT.md` and ADRs                              |
| `/grill-me`                      | Get interviewed about any plan, code or not                                                      |
| `/to-spec`                       | Turn the current conversation into a spec issue                                                  |
| `/to-tickets`                    | Break a plan or spec into tracer-bullet tickets with blocking edges                              |
| `/triage`                        | Move issues through the triage labels                                                            |
| `/wayfinder`                     | Plan work too big for one session as a map of decision tickets                                   |
| `/implement`                     | Build a spec or tickets with TDD, then code review                                               |
| `/implement-spec`                | Implement a whole spec on one branch with parallel subagents                                     |
| `/improve-codebase-architecture` | Survey the codebase for deepening opportunities                                                  |
| `/retro`                         | Suggest improvements to the agent's environment after a session                                  |
| `/handoff`                       | Compact the conversation into a handoff doc for another agent                                    |
| `/wait-what`                     | Have the last message re-explained with missing context                                          |
| `/teach`                         | Learn a skill or concept over several sessions                                                   |
| `/to-questionnaire`              | Turn a decision you can't make alone into a questionnaire for whoever can                        |

**Model-invoked**

| Skill                 | Use it to                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| `/deslop`             | Strip AI slop from the diff's code and comments, or from prose (`/deslop prose <file>`)                  |
| `/statechart`         | Check a state machine as a TLA+ model and draw it as Mermaid, with the shortest path to each broken rule |
| `/tdd`                | Build features or fix bugs test-first, one vertical slice at a time                                      |
| `/diagnosing-bugs`    | Debug hard bugs and performance regressions with a gated loop                                            |
| `/code-review`        | Review a diff on two axes: repo standards and the originating spec                                       |
| `/domain-modeling`    | Challenge terms against `CONTEXT.md` and record ADRs                                                     |
| `/codebase-design`    | Design deep modules and place seams                                                                      |
| `/prototype`          | Build a throwaway prototype to answer a design question                                                  |
| `/research`           | Investigate a question against primary sources and save a cited Markdown file                            |
| `/pr`                 | Shape a pull request body                                                                                |
| `/wizard`             | Generate a bash wizard for steps only a human can do (secrets, dashboards, …)                            |
| `/grilling`           | The interview primitive behind the grilling skills                                                       |
| `/writing-for-agents` | Write skills, `CLAUDE.md` and other docs agents read                                                     |

The skill list follows the upstream plugin and can change as it updates. The source of truth is the [upstream README](https://github.com/mattpocock/skills#reference).

## Troubleshooting

- **Skills missing:** run `/plugin`, confirm `mattpocock-skills` is installed and enabled, then restart Claude Code.
- **Skill appears twice:** you have both the plugin and a copy from `npx skills add`. Remove the copy (usually under `~/.claude/skills/` or `.claude/skills/`).
- **Lint hook errors:** the hook runs `pnpm exec eslint`, so run `pnpm install` first.
- **Auto mode refuses Bash calls a hook changed:** the rtk hook rewrites each command after auto mode checks it, so auto mode asks for the rewritten call to be sent again. Uninstall rtk, or leave auto mode, if that costs more than rtk saves.
- **Bash output looks cut short:** rtk trimmed it. Run `rtk bypass <command>` for the raw output, or uninstall rtk to switch the hook off.
- **`gh` errors from `/triage` or `/to-spec`:** run `gh auth login`.

## Links

- Upstream skills: <https://github.com/mattpocock/skills>
- Claude Code plugins: <https://docs.claude.com/en/docs/claude-code/plugins>
- Claude Code settings (`enabledPlugins`, `extraKnownMarketplaces`): <https://docs.claude.com/en/docs/claude-code/settings>
- Claude Code hooks: <https://docs.claude.com/en/docs/claude-code/hooks>
