# Upstream

Vendored copy of Cloudflare's `security-audit` skill. Do not edit these files
by hand; refresh them from upstream instead.

- Source: <https://github.com/cloudflare/security-audit-skill> (`skills/security-audit/`)
- Commit: `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8` (2026-09-14)
- License: MIT, see [`LICENSE`](./LICENSE)

The only file added here is this one.

## Refresh

```bash
git clone --depth 1 https://github.com/cloudflare/security-audit-skill /tmp/security-audit-skill
rsync -a --delete --exclude UPSTREAM.md --exclude LICENSE \
  /tmp/security-audit-skill/skills/security-audit/ .claude/skills/security-audit/
cp /tmp/security-audit-skill/LICENSE .claude/skills/security-audit/LICENSE
```

Then read the diff before committing it, and update the commit above. The
`Claude review` workflow runs this skill on every PR and gates auto-merge on
its `findings.json`, so check that the report schema and `run_status` values
it reads are unchanged.
