import { createFileRoute } from '@tanstack/react-router'

/* Strapi's purge on publish (lib/cache/revalidate.ts, README "Caching"): the caches and the redirect table. */
async function revalidate({ request }: { request: Request }) {
  const [{ handleRevalidate }, { purgeCaches }, { purgeRedirects }] = await Promise.all([
    import('@/lib/cache/revalidate'),
    import('@/lib/cache/caches.server'),
    import('@/lib/redirects/redirects.server'),
  ])
  const purge = () => {
    purgeCaches()
    purgeRedirects()
  }
  return handleRevalidate(request, { secret: process.env.REVALIDATE_SECRET, purge })
}

export const Route = createFileRoute('/api/revalidate')({
  server: {
    handlers: {
      ANY: revalidate,
    },
  },
})
