import { createFileRoute } from '@tanstack/react-router'

/* Strapi's purge on publish (lib/cache/revalidate.ts, README "Caching"). */
async function revalidate({ request }: { request: Request }) {
  const [{ handleRevalidate }, { purgeCaches }] = await Promise.all([
    import('@/lib/cache/revalidate'),
    import('@/lib/cache/caches.server'),
  ])
  return handleRevalidate(request, { secret: process.env.REVALIDATE_SECRET, purge: purgeCaches })
}

export const Route = createFileRoute('/api/revalidate')({
  server: {
    handlers: {
      ANY: revalidate,
    },
  },
})
