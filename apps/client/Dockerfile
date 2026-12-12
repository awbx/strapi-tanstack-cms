# syntax=docker/dockerfile:1

# Pinned by digest for reproducible builds; bump tag and digest together.
ARG NODE_IMAGE=node:22.24.0-alpine3.24@sha256:c61d3350ca158f233d0089b94230c2225bbad04cf25d7c7b9f7dd1a113ff8a75

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=12.28.0
# pnpm >= 11 only reads `pnpm_config_*` env vars; the store dir matches the cache mount below.
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm/bin:$PATH" \
    pnpm_config_store_dir="/pnpm/store" \
    TURBO_TELEMETRY_DISABLED=1
RUN apk add --no-cache libc6-compat \
  && npm install -g --no-fund --no-audit "pnpm@${PNPM_VERSION}"

# Prune the monorepo down to what `client` needs
FROM base AS pruner
WORKDIR /app
COPY . .
RUN pnpm dlx turbo@2.10.12 prune client --docker

# Install deps and build the client
FROM base AS builder
WORKDIR /app
# The pnpm store cache's scope: a CI building
# production images passes its own (e.g. PNPM_CACHE_SCOPE=production), so
# a pull request's build on a shared BuildKit cannot plant packages in the
# store a production build reads.
ARG PNPM_CACHE_SCOPE=local

# Install dependencies (layer cached on the lockfile, pnpm store cached across builds)
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm-store-${PNPM_CACHE_SCOPE},target=/pnpm/store \
    pnpm install --frozen-lockfile

# The bundle inlines the client's runtime dependencies, where image scanners
# cannot see them: pnpm's SBOM of them goes into the image instead, and CI's
# Syft merges it into the image's SBOM. Cached with the install, on the
# lockfile; the store has the packages' licenses.
RUN --mount=type=cache,id=pnpm-store-${PNPM_CACHE_SCOPE},target=/pnpm/store \
    mkdir -p /sbom \
  && pnpm --filter client sbom --sbom-format cyclonedx --sbom-type application \
       --prod --out /sbom/client.cdx.json

# Nothing deployment-specific is built in: Strapi's public URL
# (STRAPI_PUBLIC_URL) and the feature switches (CMS_FEATURES_*) are read when
# the server starts and sent to the browser (/app-config), so one image runs
# anywhere.

# The commit CI built (the image tag), the release the source maps are
# uploaded under; GlitchTip's upload settings come from CI (the token as a
# BuildKit secret, never in a layer). Without them nothing is uploaded.
ARG GIT_SHA=dev
ARG SENTRY_URL
ARG SENTRY_ORG
ARG SENTRY_PROJECT
COPY --from=pruner /app/out/full/ .
# Source maps are uploaded (and deleted) by the build; never served.
RUN --mount=type=secret,id=sentry_auth_token \
    APP_VERSION="$GIT_SHA" \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    pnpm turbo run build --filter=client --env-mode=loose \
  && find apps/client/.output -name '*.map' -delete

# Minimal runtime: Nitro's node-server output is self-contained (no pnpm; its
# node_modules holds only what it traced and could not bundle: sharp, for /api/image)
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ARG GIT_SHA=dev
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    APP_VERSION=${GIT_SHA}

# Node only: npm, Corepack and yarn are not used at run time, and bundle a
# vulnerable tar (GHSA-23hp-3jrh-7fpw).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs client

# Owned by root, read-only for the runtime user: it
# writes only to /tmp (the image variants' cache, IMAGE_CACHE_DIR).
COPY --from=builder /app/apps/client/.output ./.output
# Never loaded: the SBOM of the packages the bundle inlines.
COPY --from=builder /sbom ./.sbom

# By number: Kubernetes can only check runAsNonRoot for a numeric user.
USER 1001:1001

EXPOSE 3000

# Static file: stays healthy even while Strapi is down (SSR pages would 500)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3000/robots.txt || exit 1

CMD ["node", ".output/server/index.mjs"]
