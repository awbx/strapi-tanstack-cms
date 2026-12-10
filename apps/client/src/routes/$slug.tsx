/**
 * Strapi pages by slug: /about, /pricing, /contact, …
 */
import { createFileRoute } from '@tanstack/react-router'

import { loadPage, PageContent, pageHead, PageNotFound } from './-page'

export const Route = createFileRoute('/$slug')({
  loader: ({ context: { queryClient, preview }, params }) => loadPage(queryClient, params.slug, preview),
  head: ({ loaderData }) => pageHead(loaderData),
  component: SlugPage,
  notFoundComponent: PageNotFound,
})

function SlugPage() {
  const { slug } = Route.useParams()
  return <PageContent slug={slug} />
}
