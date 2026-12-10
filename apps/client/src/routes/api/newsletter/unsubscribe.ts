import { createFileRoute } from '@tanstack/react-router'

/* RFC 8058 one-click unsubscribe (List-Unsubscribe header): lib/newsletter/one-click.server.ts. */
async function handle({ request }: { request: Request }) {
  const { oneClickUnsubscribe } = await import('@/lib/newsletter/one-click.server')
  const { strapiInternalUrl } = await import('@/lib/session/session.server')
  return oneClickUnsubscribe(request, { strapiUrl: strapiInternalUrl() })
}

export const Route = createFileRoute('/api/newsletter/unsubscribe')({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
    },
  },
})
