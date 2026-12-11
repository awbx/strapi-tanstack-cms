/**
 * The site's SEO defaults for a content route's loader (Global: name, logo,
 * default share image), read from the query the root route already loads.
 */
import type { QueryClient } from '@tanstack/react-query'

import type { LangContext } from '@/lib/i18n/routing'
import { seoSiteOf, type SeoSite } from '@/lib/utils/meta'

import { globalQueries } from './-queries'
import type { Translator } from '@/lib/i18n/translate'

export async function loadSeoSite(context: LangContext & { queryClient: QueryClient }): Promise<SeoSite> {
  const lang = { locale: context.locale, defaultLocale: context.localeConfig.defaultLocale }
  const global = await context.queryClient.ensureQueryData(globalQueries.settings(lang)).catch(() => null)
  return seoSiteOf(global?.data ?? null, context)
}

/** The first crumb of every breadcrumb trail, in the page's language. */
export const homeCrumb = (site: SeoSite, t: Translator) => ({ name: t('nav.home'), path: site.homePath })
