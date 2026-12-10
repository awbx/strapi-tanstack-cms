import { createFileRoute } from '@tanstack/react-router'

/*
 * Strapi's preview pane opens this (the URL its preview handler signs): checks
 * the signature, switches the browser into preview mode, redirects to the
 * page. See lib/preview/entry.server.ts.
 */
async function enter({ request }: { request: Request }) {
  const { previewEntry } = await import('@/lib/preview/entry.server')
  return previewEntry(request, { secret: process.env.PREVIEW_SECRET })
}

export const Route = createFileRoute('/api/preview/')({
  server: {
    handlers: {
      GET: enter,
    },
  },
})
