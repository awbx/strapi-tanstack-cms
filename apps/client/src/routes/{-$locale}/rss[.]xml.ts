import { createFileRoute } from '@tanstack/react-router'

import { isLocaleCode } from '@/lib/i18n/locales'
import { loadLocaleConfig } from '@/lib/i18n/locales.server'
import { readSiteOrigin } from '@/lib/i18n/seo'
import { mediaUrl } from '@/lib/utils/json-ld'
import { siteNameOf } from '@/lib/utils/meta'
import { FEED_CONTENT_TYPE, FEED_PATH, rssXml } from '@/lib/seo/feed'
import { loadFeedContent } from '@/lib/seo/feed.server'
import { indexingEnabled } from '@/lib/seo/indexing'

import { articlePath } from '../articles/-queries'

const text = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers } })

/*
 * The articles' RSS feed (lib/seo/feed.ts): `/rss.xml` in the default
 * locale, `/fr/rss.xml` in the others. `/en/rss.xml` (the default's prefix)
 * redirects to `/rss.xml`, an unknown prefix is a 404. Served on non-indexed
 * sites too (readers are not crawlers), with `X-Robots-Tag: noindex` there.
 */
export const Route = createFileRoute('/{-$locale}/rss.xml')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const config = await loadLocaleConfig()
        const prefix = params.locale
        if (prefix !== undefined && !isLocaleCode(prefix, config)) return text(404, 'Not Found\n')
        if (prefix === config.defaultLocale) {
          return new Response(null, { status: 301, headers: { location: FEED_PATH, 'cache-control': 'public, max-age=3600' } })
        }
        const locale = prefix ?? config.defaultLocale

        let content
        try {
          content = await loadFeedContent(locale, config.defaultLocale)
        } catch (error) {
          console.warn('[rss] Could not read the content from Strapi:', error instanceof Error ? error.message : error)
          return text(503, 'The feed is unavailable, try again later.\n', { 'retry-after': '60' })
        }
        const origin = await readSiteOrigin()
        const xml = rssXml(
          { title: siteNameOf(content.global?.metaTitleSuffix), description: content.global?.metaDescription, locale, config, origin },
          content.articles,
          { article: articlePath, list: '/articles', media: (url) => mediaUrl(url, origin) },
        )
        return new Response(xml, {
          headers: {
            'content-type': FEED_CONTENT_TYPE,
            'cache-control': 'public, max-age=300',
            ...(indexingEnabled(process.env) ? {} : { 'x-robots-tag': 'noindex' }),
          },
        })
      },
    },
  },
})
