#!/usr/bin/env bash
# The team's shared graphify knowledge graph. CI builds it after each merge to
# main and uploads graph.json, graph.html and GRAPH_REPORT.md as the
# `knowledge-graph` artifact of .github/workflows/knowledge-graph.yml.
#
#   knowledge-graph.sh pull   copy the newest graph built from main into
#                             graphify-out/, replacing the local one (needs gh)
#   knowledge-graph.sh seed   write the doc, ADR and image nodes of a local
#                             /graphify build to .github/knowledge-graph/seed.json
#   knowledge-graph.sh check  fail unless graphify-out/graph.json has an edge for
#                             every TypeScript import between repo files, and
#                             only ids graph.html can't be injected through
#
# Claude reads the graph, so nobody can write it outside review: the artifact
# comes only from a run whose commit is on main, so from main's reviewed
# workflow, and the LLM-extracted nodes CI can't rebuild live in the committed,
# CODEOWNERS-gated seed.
set -euo pipefail

files=(graph.json graph.html GRAPH_REPORT.md)
seed=.github/knowledge-graph/seed.json
cd "$(git rev-parse --show-toplevel)"

case ${1:-} in
  pull)
    git fetch -q origin main
    # The newest run whose commit is on main. A run dispatched on a tag named
    # main passes the --branch filter, but its commit is not on main.
    run=
    while read -r id sha; do
      if git merge-base --is-ancestor "$sha" origin/main 2>/dev/null; then
        run=$id
        break
      fi
    done < <(gh run list --workflow knowledge-graph.yml --branch main --status success \
      --limit 20 --json databaseId,headSha --jq '.[] | "\(.databaseId) \(.headSha)"')
    if [ -z "$run" ]; then
      echo "no successful knowledge-graph run on main" >&2
      exit 1
    fi
    download=$(mktemp -d)
    trap 'rm -rf "$download"' EXIT
    gh run download "$run" --name knowledge-graph --dir "$download"
    mkdir -p graphify-out
    for file in "${files[@]}"; do
      cp "$download/$file" "graphify-out/$file"
    done
    ;;
  seed)
    # Code nodes, the AST's own concept nodes (package and doc refs, external
    # imports), and edges between two of them, are rebuilt from source by
    # `graphify update`; everything else came from an LLM and is kept.
    node -e '
      const fs = require("fs");
      const graph = JSON.parse(fs.readFileSync("graphify-out/graph.json", "utf8"));
      const rebuilt = (n) => n.file_type === "code" || n._origin === "ast" || n.external;
      const code = new Set(graph.nodes.filter(rebuilt).map((n) => n.id));
      const nodes = graph.nodes.filter((n) => !code.has(n.id)).map(({ community, ...n }) => n);
      const links = graph.links.filter((l) => !(code.has(l.source) && code.has(l.target)));
      const out = { nodes, links, hyperedges: graph.hyperedges ?? [] };
      fs.mkdirSync(require("path").dirname(process.argv[1]), { recursive: true });
      fs.writeFileSync(process.argv[1], JSON.stringify(out, null, 2) + "\n");
    ' "$seed"
    pnpm exec prettier --write --log-level warn "$seed"
    ;;
  check)
    node .github/scripts/knowledge-graph-check.mjs
    ;;
  *)
    echo "usage: $0 pull|seed|check" >&2
    exit 2
    ;;
esac
