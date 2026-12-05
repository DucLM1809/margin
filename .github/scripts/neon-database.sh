#!/usr/bin/env bash
# The API's Neon databases, through the Neon API with a key scoped to the
# project (NEON_API_KEY, NEON_PROJECT_ID). neonctl isn't used: it also calls
# account-level endpoints, which a project-scoped key may not.
#
#   neon-database.sh production       export the production database's direct
#                                     URL to GITHUB_ENV as MIGRATE_DATABASE_URL,
#                                     masked
#   neon-database.sh ensure <branch>  make sure a PR's branch and its empty
#                                     `preview` database exist; export their
#                                     URLs to GITHUB_ENV, masked
#   neon-database.sh delete <branch>  delete a PR's branch if it exists
#
# Production's URL comes from here rather than the Vercel project because the
# Marketplace stores DATABASE_URL_UNPOOLED as a sensitive variable, which
# `vercel pull` writes as the placeholder "[SENSITIVE]".
#
# Nothing here drops or rewrites data. A PR's branch is a schema-only copy (no
# production rows), and the API's database inside it is created empty, so
# `migrate deploy` builds it from every migration. Every call that writes
# refuses the project's default branch, which production runs on.
set -euo pipefail
shopt -s inherit_errexit

command=$1
name=${2:-}
base="https://console.neon.tech/api/v2/projects/$NEON_PROJECT_ID"

# Call the Neon API and print the response body. A 423 means an operation on
# the project, such as a branch still being created, is running; wait and
# try again. Any other error status fails with Neon's message.
neon() {
  local attempt response status
  for attempt in 1 2 3 4 5 6 7 8; do
    response=$(curl --silent --show-error --write-out '\n%{http_code}' \
      -H "Authorization: Bearer $NEON_API_KEY" -H "Accept: application/json" "$@") || return 1
    status=${response##*$'\n'}
    response=${response%$'\n'*}
    if [ "$status" = 423 ]; then
      sleep $((attempt * 2))
      continue
    fi
    if [ "$status" -ge 400 ]; then
      echo "Neon API returned $status: $response" >&2
      return 1
    fi
    printf '%s\n' "$response"
    return 0
  done
  echo "Neon API still locked after $attempt attempts" >&2
  return 1
}

# Print the connection URI of database $2 on branch $1, as its owner;
# pooled when $3 is true.
connection_uri() {
  local role
  role=$(neon "$base/branches/$1/databases/$2" | jq -r '.database.owner_name')
  neon "$base/connection_uri?branch_id=$1&database_name=$2&role_name=$role&pooled=$3" | jq -r '.uri'
}

# Append $1=$2 to GITHUB_ENV, masked, once $2 looks like a Postgres URL.
export_masked() {
  case "$2" in
    postgres://* | postgresql://*) ;;
    *)
      echo "Neon returned no Postgres URL for $1" >&2
      exit 1
      ;;
  esac
  echo "::add-mask::$2"
  echo "$1=$2" >> "$GITHUB_ENV"
}

require_preview_name() {
  case "$name" in
    preview/pr-[0-9]*) ;;
    *)
      echo "Not a preview branch name: $name" >&2
      exit 1
      ;;
  esac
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
  production)
    # Production runs on the default branch's one database, the one the
    # Marketplace integration made. More than one would leave it ambiguous.
    id=$(neon "$base/branches" | jq -r '.branches[] | select(.default) | .id')
    if [ -z "$id" ]; then
      echo "The Neon project has no default branch" >&2
      exit 1
    fi
    databases=$(neon "$base/branches/$id/databases" | jq -r '.databases[].name')
    if [ "$(grep -c . <<< "$databases")" != 1 ]; then
      echo "Expected one database on the default branch, found: $(tr '\n' ' ' <<< "$databases")" >&2
      exit 1
    fi
    migrate_url=$(connection_uri "$id" "$databases" false)
    export_masked MIGRATE_DATABASE_URL "$migrate_url"
    ;;
  ensure)
    require_preview_name
    database=preview
    id=$(find_branch)
    if [ -z "$id" ]; then
      id=$(neon -X POST "$base/branches" -H "Content-Type: application/json" \
        -d "$(jq -n --arg name "$name" '{branch: {name: $name, init_source: "schema-only"}, endpoints: [{type: "read_write"}]}')" |
        jq -r '.branch.id')
    fi
    check_preview_branch "$id"
    databases=$(neon "$base/branches/$id/databases")
    if ! jq -e --arg db "$database" '.databases[] | select(.name == $db)' <<< "$databases" > /dev/null; then
      role=$(jq -r '.databases[0].owner_name' <<< "$databases")
      neon -X POST "$base/branches/$id/databases" -H "Content-Type: application/json" \
        -d "$(jq -n --arg db "$database" --arg role "$role" '{database: {name: $db, owner_name: $role}}')" > /dev/null
    fi
    migrate_url=$(connection_uri "$id" "$database" false)
    runtime_url=$(connection_uri "$id" "$database" true)
    export_masked MIGRATE_DATABASE_URL "$migrate_url"
    export_masked PREVIEW_DATABASE_URL "$runtime_url"
    ;;
  delete)
    require_preview_name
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
