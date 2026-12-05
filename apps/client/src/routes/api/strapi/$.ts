import { createFileRoute } from '@tanstack/react-router'

/*
 * The BFF: the browser reaches Strapi only through here, its session cookies
 * turned into a Bearer token (src/lib/session/proxy.server.ts).
 */
async function proxy({ request }: { request: Request }) {
  const { strapiProxy } = await import('@/lib/session/session.server')
  return strapiProxy()(request)
}

export const Route = createFileRoute('/api/strapi/$')({
  server: {
    handlers: {
      ANY: proxy,
    },
  },
})
