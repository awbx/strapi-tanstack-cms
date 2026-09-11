# syntax=docker/dockerfile:1

# Pinned by digest for reproducible builds; bump tag and digest together.
ARG NODE_IMAGE=node:22.23.2-alpine3.24@sha256:c610fcdfb1d5b4740dd70c284ed3cb16bb857e0f7166196e36a5501df7a3aa32

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=12.3.4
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

# Install dependencies (layer cached on the lockfile, pnpm store cached across builds)
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# VITE_* values are inlined into content-hashed assets and Nitro records each
# asset's size/etag at build time, so the public Strapi URL must be final here:
# rewriting it at runtime changes the body length and desyncs Content-Length.
ARG VITE_STRAPI_URL=http://localhost/strapi
COPY --from=pruner /app/out/full/ .
RUN printf 'VITE_STRAPI_URL="%s"\n' "$VITE_STRAPI_URL" > apps/client/.env \
  && pnpm turbo run build --filter=client --env-mode=loose

# Minimal runtime: Nitro's node-server output is self-contained (no pnpm, no node_modules)
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs client

COPY --from=builder --chown=client:nodejs /app/apps/client/.output ./.output

USER client

EXPOSE 3000

# Static file: stays healthy even while Strapi is down (SSR pages would 500)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3000/robots.txt || exit 1

CMD ["node", ".output/server/index.mjs"]
