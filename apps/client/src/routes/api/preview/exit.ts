import { createFileRoute } from '@tanstack/react-router'

/* Leaves preview mode (the banner's link), back to `?path=`. */
async function exit({ request }: { request: Request }) {
  const { previewExit } = await import('@/lib/preview/entry.server')
  return previewExit(request)
}

export const Route = createFileRoute('/api/preview/exit')({
  server: {
    handlers: {
      GET: exit,
    },
  },
})
