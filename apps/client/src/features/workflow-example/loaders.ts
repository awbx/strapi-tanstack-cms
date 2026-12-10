import type { QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'

import { requestQueries } from './queries'

/** A request for a loader: Strapi's 404 (not there, or not yours) becomes the route's not found. */
export async function loadRequest(queryClient: QueryClient, documentId: string) {
  try {
    return (await queryClient.ensureQueryData(requestQueries.detail(documentId))).data
  } catch (error) {
    const status = (error as { error?: { status?: number } } | null)?.error?.status
    if (status === 404 || status === 403) throw notFound()
    throw error
  }
}

/** The stepper's options: sites with their locations, equipment, tags. */
export function loadFormOptions(queryClient: QueryClient) {
  return Promise.all([
    queryClient.ensureQueryData(requestQueries.sites()),
    queryClient.ensureQueryData(requestQueries.equipment()),
    queryClient.ensureQueryData(requestQueries.tags()),
  ])
}
