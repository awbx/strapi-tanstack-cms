FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
RUN corepack prepare pnpm@10.26.2 --activate

# Prune the monorepo down to what `client` needs
FROM base AS builder
RUN apk update && apk add --no-cache libc6-compat
WORKDIR /app
RUN pnpm add -g turbo@^2.7.2
COPY . .
RUN turbo prune client --docker

# Install deps and build the client
FROM base AS installer
RUN apk update && apk add --no-cache libc6-compat
WORKDIR /app

# Install dependencies (layer cached on lockfile)
COPY --from=builder /app/out/json/ .
RUN pnpm install --frozen-lockfile

# Bake a placeholder for the public Strapi URL so the same image can run in
# any environment; entrypoint.sh swaps it for the real value at runtime.
COPY --from=builder /app/out/full/ .
RUN echo 'VITE_STRAPI_URL="{{VITE_STRAPI_URL}}"' > apps/client/.env
RUN pnpm turbo run build --filter=client

# Minimal runtime image: Nitro's node-server output is self-contained
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 client
USER client

COPY --from=installer --chown=client:nodejs /app/apps/client/.output ./apps/client/.output
COPY --from=installer --chown=client:nodejs /app/apps/client/entrypoint.sh ./apps/client/entrypoint.sh

RUN chmod +x apps/client/entrypoint.sh

EXPOSE 3000

ENTRYPOINT ["/app/apps/client/entrypoint.sh"]
