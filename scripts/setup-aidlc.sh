#!/usr/bin/env bash
# One-time setup for Claude Code and the AIDLC pipeline in this repo.
# Safe to rerun: each step skips what is already done.
#
#   scripts/setup-aidlc.sh
#
# Installs what AIDLC needs to run (pnpm deps, Playwright's Chromium, the
# project's Claude Code plugins), checks gh is signed in, pulls the knowledge
# graph, runs the sticky-run hook's test and installs /statechart's toolchain
# (mise, then Java and TLC through it). graphify is only reported.
# Details: docs/agents/claude-code.md.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

step() { printf '\n==> %s\n' "$1"; }
fail() { printf 'error: %s\n' "$1" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

step "Required tools"
have git || fail "git not found"
have node || fail "Node 22+ not found: https://nodejs.org"
node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' \
  || fail "Node $(node -v) is too old; need 22+"
have gh || fail "GitHub CLI not found: https://cli.github.com"
have claude || fail "Claude Code not found: https://docs.claude.com/en/docs/claude-code"
if ! have pnpm; then
  pnpm_version=$(node -p 'require("./package.json").packageManager.split("@")[1]')
  echo "pnpm missing; installing pnpm@$pnpm_version"
  corepack enable 2>/dev/null || npm install -g "pnpm@$pnpm_version"
fi
echo "ok: git, node $(node -v), pnpm $(pnpm -v), gh, claude"

step "GitHub sign-in (issues, PRs, knowledge graph)"
gh auth status >/dev/null 2>&1 || gh auth login

step "Dependencies (the lint hook and checks need them)"
pnpm install --frozen-lockfile

step "Playwright Chromium (e2e ACs)"
pnpm --filter @margin/web exec playwright install chromium

step "Claude Code plugins (declared in .claude/settings.json)"
installed=$(claude plugin list --json 2>/dev/null || echo '[]')
for plugin in mattpocock-skills@claude-plugins-official ponytail@ponytail; do
  if grep -q "\"id\": \"$plugin\"" <<<"$installed"; then
    echo "ok: $plugin"
  else
    claude plugin install "$plugin" --scope project \
      || echo "warn: could not install $plugin; open the repo in Claude Code, trust the folder and accept the plugin prompt"
  fi
done

step "Knowledge graph"
.github/scripts/knowledge-graph.sh pull \
  && echo "ok: graphify-out/" \
  || echo "warn: pull failed; the SessionStart hook retries on every session"

step "AIDLC hook test"
node --test .claude/hooks/aidlc-sticky.test.mjs

step "Statechart toolchain (state-machine diagrams in AIDLC ship)"
if ! have mise; then
  if have brew; then
    brew install mise
  else
    echo "warn: mise missing and no Homebrew; install it from https://mise.jdx.dev, then rerun"
  fi
fi
if have mise; then
  # One throwaway model makes statechart's first run install its pinned Java
  # and TLC through mise now, rather than in the middle of an AIDLC ship.
  warmup=$(mktemp -d)
  trap 'rm -rf "$warmup"' EXIT
  printf '%s\n' '---- MODULE Warmup ----' 'VARIABLE on' 'Init == on = FALSE' \
    "Next == on' = ~on" '====' >"$warmup/Warmup.tla"
  printf '%s\n' 'INIT Init' 'NEXT Next' >"$warmup/Warmup.cfg"
  if .claude/skills/statechart/scripts/statechart "$warmup/Warmup.tla" --out "$warmup/out" >/dev/null; then
    echo "ok: mise, Java and TLC"
  else
    # Exit 127 is the runner's own "needs Node 22.18+, Bun or Deno" error above.
    echo "warn: statechart warm-up failed; AIDLC ships without diagrams until it works"
  fi
fi

step "Optional tools"
have graphify && echo "ok: graphify" \
  || echo "missing: graphify (/graphify queries): pipx install $(grep -o 'graphifyy==[0-9.]*' .github/workflows/knowledge-graph.yml) && graphify install"
have rtk && echo "ok: rtk" \
  || echo "missing: rtk (trims Bash output for Claude; the hook skips itself without it): brew install rtk"

cat <<'EOF'

Done. Next:
  1. Open the repo in Claude Code (`claude`) and trust the folder.
  2. Check `/plugin` lists mattpocock-skills and ponytail as enabled.
  3. Run `/aidlc #<issue>` to take an issue to a merged PR.
EOF
