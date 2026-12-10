/**
 * What `/` and `/$slug` share: load a page by slug, its head, its body.
 */
import { useSuspenseQuery, type QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'

import { BlockManager } from '@/components/block-manager'
import { usePreview } from '@/lib/preview/queries'
import type { PreviewState } from '@/lib/preview/preview'
import { strapiMetadataToMeta } from '@/lib/utils/meta'

import { pageQueries } from './-queries'

/** Loader: the page into the cache, 404 when Strapi has none; returns what `head()` needs. */
export async function loadPage(queryClient: QueryClient, slug: string, preview: PreviewState | null) {
  const { data } = await queryClient.ensureQueryData(pageQueries.bySlug(slug, preview))
  const page = data[0]
  if (!page) throw notFound()
  return { metadata: page.metadata, shortName: page.shortName }
}

export function pageHead(loaderData: Awaited<ReturnType<typeof loadPage>> | undefined) {
  if (!loaderData) return { meta: [{ title: 'Page Not Found' }] }
  return {
    meta: strapiMetadataToMeta(loaderData?.metadata, { defaultTitle: loaderData?.shortName ?? 'Page' }),
  }
}

export function PageContent({ slug }: { slug: string }) {
  const page = useSuspenseQuery(pageQueries.bySlug(slug, usePreview())).data.data[0]
  if (!page) return null

  if (page.contentSections.length === 0) {
    return (
      <div className="container mx-auto py-16 text-center">
        <h1 className="text-4xl font-bold mb-4">{page.shortName}</h1>
        <p className="text-gray-500">This page has no content yet.</p>
      </div>
    )
  }

  return <BlockManager sections={page.contentSections} />
}

export function PageNotFound() {
  return (
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Page Not Found</h1>
      <p className="text-gray-600 mb-8">There is no page at this address.</p>
      <a href="/" className="text-blue-600 hover:underline">
        Go back home
      </a>
    </div>
  )
}
