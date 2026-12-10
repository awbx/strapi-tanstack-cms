/**
 * Home: the Strapi page whose slug is HOME_SLUG.
 */
import { createFileRoute } from '@tanstack/react-router'

import { loadPage, PageContent, pageHead } from './-page'
import { HOME_SLUG } from './-queries'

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
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Welcome</h1>
      <p className="text-gray-600">
        No home page in Strapi yet. Create a page with an empty slug to get started.
      </p>
    </div>
  )
}
