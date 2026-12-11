import { createFileRoute } from '@tanstack/react-router'

import { readSiteOrigin } from '@/lib/i18n/seo'
import { sitemapUrls, sitemapXml } from '@/lib/seo/sitemap'
import { loadSitemapContent } from '@/lib/seo/sitemap.server'

import { formPath } from '@/features/forms/page'

import { pagePath } from './-page'
import { articlePath } from './articles/-queries'
import { authorPath } from './authors/-queries'
import { eventPath } from './events/-queries'
import { tagPath } from './tags/-queries'

// The XML sitemap (lib/seo/sitemap.ts), from Strapi's published content, cached a few minutes.
export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async () => {
        let content
        try {
          content = await loadSitemapContent()
        } catch {
          return new Response('The sitemap is unavailable, try again later.\n', {
            status: 503,
            headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '60', 'cache-control': 'no-store' },
          })
        }
        const { urls, truncated } = sitemapUrls(content, { page: pagePath, article: articlePath, event: eventPath, tag: tagPath, author: authorPath, form: formPath }, await readSiteOrigin())
        if (truncated) console.warn(`[sitemap] More than ${urls.length} URLs: the rest are left out (split it into a sitemap index).`)
        return new Response(sitemapXml(urls), {
          headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=300' },
        })
      },
    },
  },
})
