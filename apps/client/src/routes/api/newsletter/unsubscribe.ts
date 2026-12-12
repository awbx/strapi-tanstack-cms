import { NEWSLETTER_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'

/* RFC 8058 one-click unsubscribe (List-Unsubscribe header): lib/newsletter/one-click.server.ts. */
async function handle({ request }: { request: Request }) {
  if (!NEWSLETTER_FEATURES.enabled) return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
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
