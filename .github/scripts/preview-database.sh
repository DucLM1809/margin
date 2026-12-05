#!/usr/bin/env bash
# A pull request's own Neon database branch, through the Neon API with a key
# scoped to the project (NEON_API_KEY, NEON_PROJECT_ID). Calls only
# project-level endpoints: neonctl also calls account-level ones, which a
# project-scoped key may not.
#
#   preview-database.sh ensure <branch>   create the branch if missing, empty
#                                         it when new; export its URLs to
#                                         GITHUB_ENV, masked
#   preview-database.sh delete <branch>   delete the branch if it exists
set -euo pipefail

command=$1
name=$2
base="https://console.neon.tech/api/v2/projects/$NEON_PROJECT_ID"

neon() {
  curl --silent --show-error --fail-with-body \
    -H "Authorization: Bearer $NEON_API_KEY" -H "Accept: application/json" "$@"
}

branch_id() {
  neon "$base/branches" | jq -r --arg name "$name" '.branches[] | select(.name == $name) | .id' | head -n 1
}

case "$command" in
  ensure)
    id=$(branch_id)
    created=false
    if [ -z "$id" ]; then
      # Schema-only: no production rows reach a preview.
      id=$(neon -X POST "$base/branches" -H "Content-Type: application/json" \
        -d "$(jq -n --arg name "$name" '{branch: {name: $name, init_source: "schema-only"}, endpoints: [{type: "read_write"}]}')" |
        jq -r '.branch.id')
      created=true
    fi
    read -r database role < <(neon "$base/branches/$id/databases" | jq -r '.databases[0] | "\(.name) \(.owner_name)"')
    uri() {
      neon "$base/connection_uri?branch_id=$id&database_name=$database&role_name=$role&pooled=$1" | jq -r '.uri'
    }
    migrate_url=$(uri false)
    runtime_url=$(uri true)
    echo "::add-mask::$migrate_url"
    echo "::add-mask::$runtime_url"
    if [ "$created" = true ]; then
      # A schema-only copy has production's tables but an empty
      # _prisma_migrations, so start from an empty schema and let
      # `migrate deploy` build it from every migration. The new compute may
      # take a moment to accept connections.
      for attempt in 1 2 3 4 5 6; do
        if echo "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" |
          DATABASE_URL="$migrate_url" pnpm --filter @margin/api exec prisma db execute --stdin; then
          break
        fi
        if [ "$attempt" = 6 ]; then exit 1; fi
        sleep 5
      done
    fi
    echo "MIGRATE_DATABASE_URL=$migrate_url" >> "$GITHUB_ENV"
    echo "PREVIEW_DATABASE_URL=$runtime_url" >> "$GITHUB_ENV"
    ;;
  delete)
    id=$(branch_id)
    if [ -n "$id" ]; then neon -X DELETE "$base/branches/$id" > /dev/null; fi
    ;;
  *)
    echo "Unknown command: $command" >&2
    exit 1
    ;;
esac
