/**
 * Strapi pages by slug: /about, /pricing, /contact, …
 */
import { createFileRoute } from '@tanstack/react-router'

import { loadPage, PageContent, pageHead, PageNotFound } from './-page'

export const Route = createFileRoute('/$slug')({
  loader: ({ context: { queryClient }, params }) => loadPage(queryClient, params.slug),
  head: ({ loaderData }) => pageHead(loaderData),
  component: SlugPage,
  notFoundComponent: PageNotFound,
})

function SlugPage() {
  const { slug } = Route.useParams()
  return <PageContent slug={slug} />
}
