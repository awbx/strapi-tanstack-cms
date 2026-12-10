#!/bin/sh
# Creates the two Meilisearch API keys site search uses, from the master key,
# and prints them (README "Search"). Safe to run again: an existing key is
# kept. POSIX sh and curl only: it also runs inside the meilisearch image
# (the `meilisearch-keys` service of docker-compose.yml).
#
#   MEILISEARCH_HOST=http://127.0.0.1:7700 MEILISEARCH_MASTER_KEY=... sh scripts/meilisearch-keys.sh
#
# - MEILISEARCH_ADMIN_KEY (Strapi): documents, settings, indexes, tasks and
#   stats of every index; it cannot manage keys.
# - MEILISEARCH_SEARCH_KEY (the client's server): search only, on
#   MEILISEARCH_INDEX (default `content`).
#
# A key's value is HMAC-SHA256(master key, key uid). The uids below are fixed,
# so one master key always gives the same two keys (docker-compose's .env
# values follow from the dev master key); another master key gives others.
# Without curl at hand:
#   printf %s <uid> | openssl dgst -sha256 -hmac "$MEILISEARCH_MASTER_KEY"
set -eu

HOST=${MEILISEARCH_HOST:-http://127.0.0.1:7700}
HOST=${HOST%/}
INDEX=${MEILISEARCH_INDEX:-content}
: "${MEILISEARCH_MASTER_KEY:?set MEILISEARCH_MASTER_KEY}"

ADMIN_UID=2f6a1c3e-9b7d-4e21-8c55-0d3e7a9b1c01
SEARCH_UID=7c4e2a91-3f5b-4d8e-a6c2-5b1d9e0f2a02

auth="Authorization: Bearer $MEILISEARCH_MASTER_KEY"

i=0
until curl -fsS "$HOST/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "Meilisearch at $HOST is not answering." >&2
    exit 1
  fi
  sleep 1
done

# create <uid> <name> <actions JSON> <indexes JSON>: 201 created, 409 already there.
create() {
  status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$HOST/keys" -H "$auth" -H 'Content-Type: application/json' \
    --data "{\"uid\":\"$1\",\"name\":\"$2\",\"actions\":$3,\"indexes\":$4,\"expiresAt\":null}")
  case $status in
    201 | 409) ;;
    *)
      echo "Creating the key \"$2\" failed (HTTP $status): is MEILISEARCH_MASTER_KEY right?" >&2
      exit 1
      ;;
  esac
}

# The key's value, from GET /keys/<uid>.
value() {
  curl -fsS "$HOST/keys/$1" -H "$auth" | sed -n 's/.*"key":"\([0-9a-f]*\)".*/\1/p'
}

create "$ADMIN_UID" "cms-strapi-indexing" \
  '["search","documents.*","indexes.*","settings.*","tasks.get","tasks.cancel","stats.get","version"]' '["*"]'
create "$SEARCH_UID" "cms-client-search" '["search"]' "[\"$INDEX\"]"

echo "MEILISEARCH_ADMIN_KEY=$(value "$ADMIN_UID")"
echo "MEILISEARCH_SEARCH_KEY=$(value "$SEARCH_UID")"
