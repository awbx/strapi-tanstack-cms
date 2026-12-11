import { FORMS_FEATURES } from '@cms/shared'
import { createFileRoute } from '@tanstack/react-router'

import { embedScript } from '@/features/forms/embed'

/** The script other sites include to embed a form (features/forms/embed.ts). */
export const Route = createFileRoute('/forms/embed.js')({
  server: {
    handlers: {
      GET: () => {
        if (!FORMS_FEATURES.enabled) return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
        return new Response(embedScript(), {
          headers: {
            'content-type': 'application/javascript; charset=utf-8',
            'cache-control': 'public, max-age=3600',
            // Any site may load it.
            'access-control-allow-origin': '*',
            'x-content-type-options': 'nosniff',
          },
        })
      },
    },
  },
})
