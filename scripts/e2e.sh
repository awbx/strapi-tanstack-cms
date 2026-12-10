#!/usr/bin/env bash
# `pnpm e2e`: builds and starts docker-compose.e2e.yml (Strapi, client,
# Mailpit), waits until they are healthy, runs the Playwright suite (apps/e2e)
# inside the stack, copies its report to apps/e2e/playwright-report and tears
# the stack down (volumes included). Exits with Playwright's status.
#
#   E2E_PROJECT=name   compose project (default cms-e2e; CI makes it unique per run)
#   E2E_KEEP=1         leave the stack running afterwards (debugging)
#   E2E_RMI=1          also remove the images it built (CI; the build cache stays)
#   E2E_COMPOSE_OVERRIDE=file  a compose file over docker-compose.e2e.yml
#                      (the platform CI: docker-compose.e2e.axis.yml)
#   extra arguments    passed to `playwright test`, e.g. `pnpm e2e tests/roles.spec.ts`
set -uo pipefail
cd "$(dirname "$0")/.."

project="${E2E_PROJECT:-cms-e2e}"
export E2E_TAG="$project"
compose=(docker compose -f docker-compose.e2e.yml)
[ -n "${E2E_COMPOSE_OVERRIDE:-}" ] && compose+=(-f "$E2E_COMPOSE_OVERRIDE")
compose+=(-p "$project" --profile test)

teardown() {
  if [ "${E2E_KEEP:-}" = "1" ]; then
    echo "E2E_KEEP=1: stack left running (${compose[*]} down -v to remove it)."
    return
  fi
  local rmi=()
  [ "${E2E_RMI:-}" = "1" ] && rmi=(--rmi all)
  "${compose[@]}" down -v --remove-orphans ${rmi[@]+"${rmi[@]}"} >/dev/null 2>&1 || true
}
trap teardown EXIT

"${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true

echo "Building the E2E images..."
"${compose[@]}" build || exit 1

echo "Starting Strapi, the client and Mailpit..."
if ! "${compose[@]}" up -d --wait --wait-timeout 600 mailpit strapi client; then
  echo "The stack did not become healthy:" >&2
  "${compose[@]}" ps >&2
  "${compose[@]}" logs --no-color --tail 200 strapi client >&2
  exit 1
fi

echo "Running Playwright..."
"${compose[@]}" run -T --name "${project}-runner" e2e pnpm exec playwright test "$@"
status=$?

rm -rf apps/e2e/playwright-report
docker cp "${project}-runner:/app/apps/e2e/playwright-report" apps/e2e/playwright-report >/dev/null 2>&1 &&
  echo "Report: apps/e2e/playwright-report (pnpm --filter @cms/e2e exec playwright show-report)"
docker rm -f "${project}-runner" >/dev/null 2>&1 || true

if [ "$status" -ne 0 ]; then
  echo "E2E failed; last Strapi and client logs:" >&2
  "${compose[@]}" logs --no-color --tail 100 strapi client >&2
fi
exit "$status"
