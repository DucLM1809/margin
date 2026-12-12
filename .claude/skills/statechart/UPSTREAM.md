# Upstream

Vendored copy of pstack's `statechart` skill. Do not edit these files by hand; refresh them from upstream instead.

- Source: <https://github.com/michael-denyer/pstack-claude> (`plugins/pstack/skills/statechart/`), the Claude Code port of [pstack](https://github.com/backnotprop/pstack) by Lauren Tan
- Commit: `57e5f8db6fb5fa727f9f9d32a4dc56a385be22e4`
- License: MIT, see [`LICENSE`](./LICENSE)

Left out: `scripts/test/` (4 MB of fixtures). The only file added here is this one.

Needs Node 22.18+ or Bun 1.1.5+ to run, and [mise](https://mise.jdx.dev) on `PATH`: the first TLA+ run installs Java and TLC with it.

## Refresh

```bash
git clone --depth 1 https://github.com/michael-denyer/pstack-claude /tmp/pstack-claude
rsync -a --delete --exclude UPSTREAM.md --exclude LICENSE --exclude scripts/test \
  /tmp/pstack-claude/plugins/pstack/skills/statechart/ .claude/skills/statechart/
cp /tmp/pstack-claude/LICENSE .claude/skills/statechart/LICENSE
```
