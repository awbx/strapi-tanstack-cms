import { createFileRoute } from '@tanstack/react-router'

import { readSiteOrigin } from '@/lib/i18n/seo'
import { indexingEnabled, robotsTxt } from '@/lib/seo/indexing'

// Per environment (lib/seo/indexing.ts): production lists the sitemap, the rest disallows all.
// Also the container's health check: it never calls Strapi.
export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: async () =>
        new Response(robotsTxt({ indexing: indexingEnabled(process.env), origin: await readSiteOrigin() }), {
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
        }),
    },
  },
})
