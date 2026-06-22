FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
RUN corepack prepare pnpm@10.26.2 --activate

# Prune the monorepo down to what `strapi` needs
FROM base AS builder
RUN apk update && apk add --no-cache libc6-compat
WORKDIR /app
RUN pnpm add -g turbo@^2.7.2
COPY . .
RUN turbo prune strapi --docker

# Install deps and build the admin panel
FROM base AS installer
RUN apk update && apk add --no-cache libc6-compat
WORKDIR /app

# Install dependencies (layer cached on lockfile)
COPY --from=builder /app/out/json/ .
RUN pnpm install --frozen-lockfile

# Build needs secrets present; real values are injected at runtime via env_file.
COPY --from=builder /app/out/full/ .
ENV NODE_OPTIONS="--max-old-space-size=4096" \
    APP_KEYS="build1,build2" \
    API_TOKEN_SALT="build" \
    ADMIN_JWT_SECRET="build" \
    TRANSFER_TOKEN_SALT="build" \
    JWT_SECRET="build"
RUN pnpm turbo run build --filter=strapi

# Runtime image
FROM base AS runner
RUN apk add --no-cache curl
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 strapi

COPY --from=installer --chown=strapi:nodejs /app .

RUN chmod +x apps/strapi/entrypoint.sh \
  && mkdir -p apps/strapi/public/uploads \
  && chown -R strapi:nodejs apps/strapi/public/uploads

USER strapi

EXPOSE 1337

ENTRYPOINT ["/app/apps/strapi/entrypoint.sh"]
CMD ["pnpm", "-C", "apps/strapi", "start"]
