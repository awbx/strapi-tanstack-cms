import { createFileRoute } from '@tanstack/react-router'

import { appConfigScript, publicConfig } from '@/lib/app-config'

// The browser's runtime config (src/lib/app-config.ts), loaded by the document.
export const Route = createFileRoute('/app-config')({
  server: {
    handlers: {
      GET: () =>
        new Response(appConfigScript(publicConfig(process.env)), {
          headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
        }),
    },
  },
})
