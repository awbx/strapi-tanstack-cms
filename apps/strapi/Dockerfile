# syntax=docker/dockerfile:1

# Pinned by digest for reproducible builds; bump tag and digest together.
ARG NODE_IMAGE=node:22.24.0-alpine3.24@sha256:c61d3350ca158f233d0089b94230c2225bbad04cf25d7c7b9f7dd1a113ff8a75

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=12.28.0
# pnpm >= 11 only reads `pnpm_config_*` env vars; the store dir matches the cache mount below.
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm/bin:$PATH" \
    pnpm_config_store_dir="/pnpm/store" \
    TURBO_TELEMETRY_DISABLED=1 \
    STRAPI_TELEMETRY_DISABLED=true
RUN apk add --no-cache libc6-compat \
  && npm install -g --no-fund --no-audit "pnpm@${PNPM_VERSION}"

# Prune the monorepo down to what `strapi` needs
FROM base AS pruner
WORKDIR /app
COPY . .
RUN pnpm dlx turbo@2.10.12 prune strapi --docker

# Install deps and build the admin panel
FROM base AS builder
WORKDIR /app
# The pnpm store cache's scope (supply-chain audit 1): a CI building
# production images passes its own (e.g. PNPM_CACHE_SCOPE=production), so
# a pull request's build on a shared BuildKit cannot plant packages in the
# store a production build reads.
ARG PNPM_CACHE_SCOPE=local

# Install dependencies (layer cached on the lockfile, pnpm store cached across builds)
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm-store-${PNPM_CACHE_SCOPE},target=/pnpm/store \
    pnpm install --frozen-lockfile

# The admin bundle bakes the public URL (backend URL and /strapi/admin base path),
# so it must be final here. Must be absolute and include the proxy prefix.
ARG PUBLIC_URL=http://localhost/strapi
# Plugins are only bundled into the admin panel when enabled at build time, so
# the SSO login button needs this at build as well as at runtime.
ARG OIDC_ENABLED=false
# workflow-example:begin
# End-to-end test builds only (docker-compose.e2e.yml): @cms/shared's switch
# overrides, as at runtime (the example workflow's admin page is only bundled
# when it is on at build time). Empty in production: FEATURES decides.
ARG CMS_FEATURES_AUTH=
ARG CMS_FEATURES_WORKFLOW_EXAMPLE=
# workflow-example:end
# Site search: `CMS_FEATURES_SEARCH=0|1` overrides FEATURES.search at build
# too (the Meilisearch plugin's admin page is bundled only when it is on).
ARG CMS_FEATURES_SEARCH=
# The form builder: `CMS_FEATURES_FORMS=0|1` overrides FEATURES.forms (its
# plugin and admin pages are bundled only when it is on).
ARG CMS_FEATURES_FORMS=

# Loading config during the build requires these to be set. They are throwaway
# values scoped to this RUN (not persisted as ENV); real secrets come from
# env_file at runtime.
COPY --from=pruner /app/out/full/ .
RUN PUBLIC_URL="$PUBLIC_URL" \
    OIDC_ENABLED="$OIDC_ENABLED" \
    CMS_FEATURES_AUTH="$CMS_FEATURES_AUTH" \
    CMS_FEATURES_WORKFLOW_EXAMPLE="$CMS_FEATURES_WORKFLOW_EXAMPLE" \
    CMS_FEATURES_SEARCH="$CMS_FEATURES_SEARCH" \
    CMS_FEATURES_FORMS="$CMS_FEATURES_FORMS" \
    NODE_OPTIONS="--max-old-space-size=4096" \
    APP_KEYS="build1,build2" \
    API_TOKEN_SALT="build" \
    ADMIN_JWT_SECRET="build" \
    TRANSFER_TOKEN_SALT="build" \
    JWT_SECRET="build" \
    MEILISEARCH_HOST="http://build" \
    MEILISEARCH_ADMIN_KEY="build" \
    pnpm turbo run build --filter=strapi --env-mode=loose

# Standalone copy with only strapi's own dependencies (no root workspace
# node_modules, turbo or other workspace tooling). Not `--prod`: CLI commands
# (admin:create-user, console, export, ...) recompile the TS project first and
# need strapi's devDependencies (@types/node) plus src/ and types/.
# `pnpm deploy` skips .gitignore'd files, so the build output (dist/) is added.
RUN --mount=type=cache,id=pnpm-store-${PNPM_CACHE_SCOPE},target=/pnpm/store \
    pnpm --filter=strapi deploy /prod/strapi \
  && cp -R apps/strapi/dist /prod/strapi/dist \
  && rm -rf /prod/strapi/.env.example /prod/strapi/README.md

# Runtime image: no pnpm, the strapi bin is run directly so signals reach node
FROM ${NODE_IMAGE} AS runner
# The commit CI built (its first 8 characters, the image tag): the release
# errors are reported under (@strapi/plugin-sentry).
ARG GIT_SHA=dev
ENV NODE_ENV=production \
    STRAPI_TELEMETRY_DISABLED=true \
    APP_VERSION=${GIT_SHA}

# Node only: npm, Corepack and yarn are not used at run time, and bundle a
# vulnerable tar (GHSA-23hp-3jrh-7fpw).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs strapi

# Same path as before so the uploads volume mount stays /app/apps/strapi/public/uploads
WORKDIR /app/apps/strapi
# The code belongs to root, read-only for the runtime user: a compromised
# process cannot rewrite dist/, config/ or node_modules (supply-chain audit
# 4). Only the directories Strapi writes are its own: public/uploads (the
# local provider; a volume in compose), form-files (the form builder's
# private files without a bucket) and .tmp (temporary files). Everything
# else it writes goes to /tmp (a tmpfs / emptyDir under a read-only root).
COPY --from=builder /prod/strapi .

# Pre-create the writable directories so a fresh named volume inherits
# strapi ownership.
RUN mkdir -p public/uploads form-files .tmp \
  && chown strapi:nodejs public/uploads form-files .tmp \
  && chmod 700 form-files

# By number: Kubernetes can only check runAsNonRoot for a numeric user.
USER 1001:1001

EXPOSE 1337

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:1337/_health || exit 1

CMD ["node_modules/.bin/strapi", "start"]
