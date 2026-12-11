/**
 * Strapi pages by slug: /about, /pricing, /contact, … (and /fr/about, …).
 */
import { createFileRoute } from '@tanstack/react-router'

import { isLocaleCode } from '@/lib/i18n/locales'

import { loadPage, PageContent, pageHead, PageNotFound } from '../-page'
import { translatorOf } from '@/lib/i18n/translate'

export const Route = createFileRoute('/{-$locale}/$slug')({
  // `/fr` is the French home page, not a page whose slug is "fr".
  params: {
    parse: ({ slug }) => (isLocaleCode(slug) ? false : { slug }),
    stringify: ({ slug }) => ({ slug }),
  },
  loader: ({ context, params }) => loadPage(context.queryClient, params.slug, context),
  head: ({ loaderData, match }) => pageHead(loaderData, translatorOf(match.context)),
  component: SlugPage,
  notFoundComponent: PageNotFound,
})

function SlugPage() {
  const { slug } = Route.useParams()
  return <PageContent slug={slug} />
}
