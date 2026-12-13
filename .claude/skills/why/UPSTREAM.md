# Upstream

Vendored copy of pstack's `why` skill. Do not edit these files by hand; refresh them from upstream instead. AIDLC's plan step uses it for goal **investigate**.

- Source: <https://github.com/michael-denyer/pstack-claude> (`plugins/pstack/skills/why/`), the Claude Code port of [pstack](https://github.com/backnotprop/pstack) by Lauren Tan
- Commit: `57e5f8db6fb5fa727f9f9d32a4dc56a385be22e4`
- License: MIT, see [`LICENSE`](./LICENSE)

Its platform-mapping lines (Codex, Copilot, Muse, Antigravity, OpenCode) point at files not vendored here; Claude Code skips them. The only file added here is this one.

## Refresh

```bash
git clone --depth 1 https://github.com/michael-denyer/pstack-claude /tmp/pstack-claude
cp /tmp/pstack-claude/plugins/pstack/skills/why/SKILL.md .claude/skills/why/SKILL.md
cp /tmp/pstack-claude/LICENSE .claude/skills/why/LICENSE
```
