#!/usr/bin/env bash
# Drift check for the generated Strapi types: regenerate (boots Strapi on a
# throwaway SQLite DB with SKIP_SEED=1, no other service needed) and fail when
# the committed output differs. Fix: run `pnpm cms-types` and commit.
# The values that change the spec (AUTH_DEV_OTP, E2E_ROUTES, CMS_FEATURES_*,
# ...) are fixed by the generator (SPEC_ENV in
# packages/sync-tool/src/cms-types/strapi-openapi.ts), whatever the shell or
# apps/strapi/.env say, so this gives the same result locally and in CI.
set -euo pipefail
cd "$(dirname "$0")/.."

GENERATED=(
  packages/strapi-client/openapi
  packages/strapi-client/src/generated
  packages/strapi-schemas/src/generated
)

if ! (cd packages/sync-tool && node -e "require('better-sqlite3')" 2>/dev/null); then
  echo "better-sqlite3 is not installed (optional dependency of @cms/sync-tool): cannot boot Strapi on SQLite." >&2
  exit 1
fi

pnpm cms-types

if ! git diff --exit-code -- "${GENERATED[@]}" ||
  [ -n "$(git ls-files --others --exclude-standard -- "${GENERATED[@]}")" ]; then
  echo "Generated Strapi types are out of date: run \`pnpm cms-types\` and commit the result." >&2
  git ls-files --others --exclude-standard -- "${GENERATED[@]}" >&2
  exit 1
fi
echo "Generated Strapi types are up to date."
