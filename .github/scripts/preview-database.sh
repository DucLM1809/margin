#!/usr/bin/env bash
# A pull request's own Neon database, through the Neon API with a key scoped
# to the project (NEON_API_KEY, NEON_PROJECT_ID). neonctl isn't used: it also
# calls account-level endpoints, which a project-scoped key may not.
#
#   preview-database.sh ensure <branch>   make sure the PR's branch and its
#                                         empty `preview` database exist;
#                                         export their URLs to GITHUB_ENV,
#                                         masked
#   preview-database.sh delete <branch>   delete the PR's branch if it exists
#
# Nothing here drops or rewrites data. The branch is a schema-only copy (no
# production rows), and the API's database inside it is created empty, so
# `migrate deploy` builds it from every migration. Every call that writes
# refuses the project's default branch, which production runs on.
set -euo pipefail

command=$1
name=$2
database=preview
base="https://console.neon.tech/api/v2/projects/$NEON_PROJECT_ID"

case "$name" in
  preview/pr-[0-9]*) ;;
  *)
    echo "Not a preview branch name: $name" >&2
    exit 1
    ;;
esac

neon() {
  curl --silent --show-error --fail-with-body \
    -H "Authorization: Bearer $NEON_API_KEY" -H "Accept: application/json" "$@"
}

find_branch() {
  neon "$base/branches" | jq -r --arg name "$name" '.branches[] | select(.name == $name) | .id' | head -n 1
}

# Exit unless branch $1 is a non-default branch named $name.
check_preview_branch() {
  neon "$base/branches/$1" | jq -e --arg name "$name" '.branch | .name == $name and (.default | not)' > /dev/null || {
    echo "Refusing branch $1: not the non-default branch $name" >&2
    exit 1
  }
}

case "$command" in
  ensure)
    id=$(find_branch)
    if [ -z "$id" ]; then
      id=$(neon -X POST "$base/branches" -H "Content-Type: application/json" \
        -d "$(jq -n --arg name "$name" '{branch: {name: $name, init_source: "schema-only"}, endpoints: [{type: "read_write"}]}')" |
        jq -r '.branch.id')
    fi
    check_preview_branch "$id"
    databases=$(neon "$base/branches/$id/databases")
    role=$(jq -r '.databases[0].owner_name' <<< "$databases")
    if ! jq -e --arg db "$database" '.databases[] | select(.name == $db)' <<< "$databases" > /dev/null; then
      neon -X POST "$base/branches/$id/databases" -H "Content-Type: application/json" \
        -d "$(jq -n --arg db "$database" --arg role "$role" '{database: {name: $db, owner_name: $role}}')" > /dev/null
    fi
    uri() {
      neon "$base/connection_uri?branch_id=$id&database_name=$database&role_name=$role&pooled=$1" | jq -r '.uri'
    }
    migrate_url=$(uri false)
    runtime_url=$(uri true)
    echo "::add-mask::$migrate_url"
    echo "::add-mask::$runtime_url"
    echo "MIGRATE_DATABASE_URL=$migrate_url" >> "$GITHUB_ENV"
    echo "PREVIEW_DATABASE_URL=$runtime_url" >> "$GITHUB_ENV"
    ;;
  delete)
    id=$(find_branch)
    if [ -n "$id" ]; then
      check_preview_branch "$id"
      neon -X DELETE "$base/branches/$id" > /dev/null
    fi
    ;;
  *)
    echo "Unknown command: $command" >&2
    exit 1
    ;;
esac
