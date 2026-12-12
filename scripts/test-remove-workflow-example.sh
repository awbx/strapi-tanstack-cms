#!/usr/bin/env bash
# Tests scripts/remove-workflow-example.sh (`pnpm workflow-example:test`).
#
# Runs it on a throwaway copy of the repository (a git worktree under
# $TMPDIR of HEAD plus the uncommitted changes and new files), then checks
# that no trace of the switch is left, that the Dockerfiles kept every other
# build ARG, that the client and the
# E2E specs typecheck, that Strapi builds (its TypeScript and its admin) and
# that every package's tests pass. The copy is
# removed afterwards, pass or fail. Slow (an install, `pnpm cms-types`, every
# test suite): run it after changing the example's markers or the script.
set -euo pipefail
cd "$(dirname "$0")/.."
repo=$PWD

# The same result whatever the developer's shell has.
for name in $(env | sed -n 's/^\(CMS_FEATURES_[A-Z_]*\)=.*/\1/p'); do unset "$name"; done
unset AUTH_DEV_OTP E2E_ROUTES

# Uncommitted changes to tracked files as a commit, without touching the stash list.
ref=$(git stash create)
ref=${ref:-HEAD}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/cms-workflow-example-remove.XXXXXX")
copy="$tmp/repo"
cleanup() {
  git -C "$repo" worktree remove --force "$copy" >/dev/null 2>&1 || true
  rm -rf "$tmp"
  git -C "$repo" worktree prune
}
trap cleanup EXIT

git worktree add --quiet --detach "$copy" "$ref"
# New files not committed yet, committed in the copy (the script wants a clean tree).
git ls-files -z --others --exclude-standard | tar --null -T - -cf - | tar -C "$copy" -xf -
cd "$copy"
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git -c user.name=workflow-example-test -c user.email=test@localhost commit --quiet --no-verify -m "uncommitted files"
fi

fail() {
  echo "workflow-example:test: $*" >&2
  exit 1
}

# What the Dockerfiles' ARGs must be once the switch is gone.
for app in client strapi; do
  grep -o '^ARG [A-Z_]*' "apps/$app/Dockerfile" | grep -v '^ARG CMS_FEATURES_WORKFLOW_EXAMPLE$' >"$tmp/args-$app.expected"
  grep -q '^ARG GIT_SHA$' "$tmp/args-$app.expected" || fail "no GIT_SHA ARG in apps/$app/Dockerfile"
done

echo "── install"
pnpm install --frozen-lockfile >"$tmp/install.log" 2>&1 || { cat "$tmp/install.log"; fail "pnpm install"; }

echo "── remove-workflow-example.sh"
bash scripts/remove-workflow-example.sh

echo "── checks"
leftover=$(git grep -n -E 'CMS_FEATURES_WORKFLOW_EXAMPLE|WORKFLOW_EXAMPLE_FEATURES|workflow-example:(begin|end)' -- \
  ':!packages/create-strapi-tanstack-cms' || true)
[ -z "$leftover" ] || fail "left behind:
$leftover"
for app in client strapi; do
  grep -o '^ARG [A-Z_]*' "apps/$app/Dockerfile" | diff -u "$tmp/args-$app.expected" - ||
    fail "apps/$app/Dockerfile ARGs changed beyond the switch"
done

(cd apps/client && pnpm exec tsc --noEmit) || fail "client typecheck"
# Strapi's TypeScript compile (it stops on a type error) and its admin bundle.
# Throwaway values config loading requires, as in apps/strapi/Dockerfile.
APP_KEYS=build1,build2 API_TOKEN_SALT=build ADMIN_JWT_SECRET=build TRANSFER_TOKEN_SALT=build \
  JWT_SECRET=build MEILISEARCH_HOST=http://build MEILISEARCH_ADMIN_KEY=build \
  pnpm -F strapi build || fail "Strapi build"
# Strapi's tests run without a built admin (it would answer unknown
# /admin/* GETs with its page), as in CI.
rm -rf apps/strapi/dist
pnpm -F @cms/e2e typecheck || fail "E2E specs typecheck"
CI=true pnpm turbo run test --force --concurrency=2 --output-logs=errors-only || fail "tests"

echo "workflow-example:test: the example removes cleanly."
