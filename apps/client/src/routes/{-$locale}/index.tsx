/**
 * Home: the Strapi page whose slug is HOME_SLUG.
 */
import { createFileRoute } from '@tanstack/react-router'

import { loadPage, PageContent, pageHead } from './-page'
import { HOME_SLUG } from './-queries'
import { ErrorPage } from '@/components/status/error-page'

export const Route = createFileRoute('/')({
  loader: ({ context: { queryClient, preview } }) => loadPage(queryClient, HOME_SLUG, preview),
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
