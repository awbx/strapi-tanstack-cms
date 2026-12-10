# syntax=docker/dockerfile:1

# The Playwright runner of docker-compose.e2e.yml: the tests and their
# dependencies on Microsoft's Playwright image, whose browsers match
# @playwright/test's exact version (bump the tag, the digest and
# apps/e2e/package.json together). Never deployed.
ARG PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5

FROM ${PLAYWRIGHT_IMAGE} AS base
ARG PNPM_VERSION=12.28.0
# An npm registry to install from (the platform CI: its Verdaccio proxy); empty is
# the public registry.
ARG NPM_CONFIG_REGISTRY=
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm/bin:$PATH" \
    pnpm_config_store_dir="/pnpm/store" \
    TURBO_TELEMETRY_DISABLED=1
RUN npm_config_registry="${NPM_CONFIG_REGISTRY:-https://registry.npmjs.org/}" \
    npm install -g --no-fund --no-audit "pnpm@${PNPM_VERSION}"

# The workspace pruned to @cms/e2e
FROM base AS pruner
WORKDIR /app
COPY . .
RUN pnpm_config_registry="${NPM_CONFIG_REGISTRY:-https://registry.npmjs.org/}" \
    pnpm dlx turbo@2.10.12 prune @cms/e2e --docker

FROM base AS runner
WORKDIR /app
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm_config_registry="${NPM_CONFIG_REGISTRY:-https://registry.npmjs.org/}" \
    pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ .
WORKDIR /app/apps/e2e
ENV CI=true
CMD ["pnpm", "exec", "playwright", "test"]
