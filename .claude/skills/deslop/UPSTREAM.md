# Upstream

Adapted, not vendored: these files rewrite pstack's skills for this repo, so edit them here.

- Source: <https://github.com/michael-denyer/pstack-claude>, the Claude Code port of [pstack](https://github.com/backnotprop/pstack) by Lauren Tan.
- Commit: `57e5f8db6fb5fa727f9f9d32a4dc56a385be22e4`
- License: MIT, see [`LICENSE`](./LICENSE)

| File          | Adapted from                                                   |
| ------------- | -------------------------------------------------------------- |
| `SKILL.md`    | `plugins/pstack/skills/deslop` (code) and `skills/no-comments` |
| `comments.md` | `plugins/pstack/agents/comment-sicko.md`                       |
| `prose.md`    | `plugins/pstack/skills/unslop`                                 |

Left out: pstack's model sheets, platform mappings, `/why`, `/architect` and constraint-encoding offers. Added: this repo's keeps (`shortcut:` markers, ADR links, `eslint-disable -- reason`), checks and glossary.
