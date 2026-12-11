/**
 * Home: the Strapi page whose slug is HOME_SLUG, in the page's language.
 */
import { createFileRoute } from '@tanstack/react-router'

import { ErrorPage } from '@/components/status/error-page'

import { loadPage, PageContent, pageHead } from '../-page'
import { HOME_SLUG } from '../-queries'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

export const Route = createFileRoute('/{-$locale}/')({
  loader: ({ context }) => loadPage(context.queryClient, HOME_SLUG, context),
  head: ({ loaderData, match }) => pageHead(loaderData, translatorOf(match.context)),
  component: HomePage,
  notFoundComponent: NoHomePage,
})

function HomePage() {
  return <PageContent slug={HOME_SLUG} />
}

function NoHomePage() {
  const t = useT()
  return (
    <ErrorPage title={t('content.welcomeTitle')} description={t('content.welcomeText')}>
      {null}
    </ErrorPage>
  )
}
