/**
 * Home: the Strapi page whose slug is HOME_SLUG, in the page's language.
 */
import { createFileRoute } from '@tanstack/react-router'

import { ErrorPage } from '@/components/status/error-page'

import { loadPage, PageContent, pageHead } from '../-page'
import { HOME_SLUG } from '../-queries'

export const Route = createFileRoute('/{-$locale}/')({
  loader: ({ context }) => loadPage(context.queryClient, HOME_SLUG, context),
  head: ({ loaderData }) => pageHead(loaderData),
  component: HomePage,
  notFoundComponent: NoHomePage,
})

function HomePage() {
  return <PageContent slug={HOME_SLUG} />
}

function NoHomePage() {
  return (
    <ErrorPage
      title="Welcome to Acme"
      description="There is no home page yet. In Strapi, create a page with an empty slug and publish it."
    >
      {null}
    </ErrorPage>
  )
}
