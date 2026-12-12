#!/usr/bin/env bash
# The team's shared graphify knowledge graph, kept on the `graphify` branch as
# a single commit holding graph.json, graph.html and GRAPH_REPORT.md.
#
#   knowledge-graph.sh pull      copy the shared graph into graphify-out/,
#                                replacing the local one
#   knowledge-graph.sh publish   force-push graphify-out/ to the branch
#
# The branch is force-pushed so it never grows: a 1 MB graph per merge would
# bloat every clone. CI publishes after each merge to main; publish by hand only
# after re-running /graphify to refresh doc, ADR or image nodes.
set -euo pipefail

files=(graph.json graph.html GRAPH_REPORT.md)
cd "$(git rev-parse --show-toplevel)"

case $1 in
  pull)
    git fetch -q origin graphify
    mkdir -p graphify-out
    git archive FETCH_HEAD "${files[@]}" | tar -x -C graphify-out
    ;;
  publish)
    git_dir=$(git rev-parse --absolute-git-dir)
    # A throwaway index, so the branch's tree holds only the graph files.
    index=$(mktemp -d)/index
    export GIT_INDEX_FILE=$index
    git -C graphify-out --git-dir="$git_dir" --work-tree=. add -f "${files[@]}"
    tree=$(git write-tree)
    commit=$(git commit-tree "$tree" -m "Knowledge graph of $(git rev-parse --short HEAD)")
    git push -q -f origin "$commit:refs/heads/graphify"
    ;;
  *)
    echo "usage: $0 pull|publish" >&2
    exit 2
    ;;
esac
