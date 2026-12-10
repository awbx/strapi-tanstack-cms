/**
 * The example workflow's queries: one factory per read, so loaders
 * (`ensureQueryData`, server-rendered) and components share the cache entry.
 */
import type { WorkflowRequest } from '@cms/strapi-schemas/workflow-example'

import { $api } from '@/lib/api'

/** A request's cache entry (`$api` types the response, not the cache). */
export type RequestResponse = { data: WorkflowRequest }

const OPTIONS_STALE_TIME = 5 * 60 * 1000

export const requestQueries = {
  /** The signed-in user's requests and the ones they watch, newest first. */
  list: () => $api.queryOptions('get', '/workflow-example/requests'),
  /** One request, its relations populated (location → site, items → equipment, comments, tags). */
  detail: (documentId: string) => $api.queryOptions('get', '/workflow-example/requests/{documentId}', { params: { path: { documentId } } }),
  /** Sites with their locations, in one populated query (the Details step's site → location select). */
  sites: () => $api.queryOptions('get', '/workflow-example/sites', {}, { staleTime: OPTIONS_STALE_TIME }),
  equipment: () => $api.queryOptions('get', '/workflow-example/equipment', {}, { staleTime: OPTIONS_STALE_TIME }),
  /** The site's categories, offered as tags. */
  tags: () => $api.queryOptions('get', '/workflow-example/tags', {}, { staleTime: OPTIONS_STALE_TIME }),
}

/** `meta.invalidates` prefix for every request query (list and details). */
export const REQUESTS_KEY = ['get', '/workflow-example/requests'] as const

/** The live updates stream, through the BFF proxy. */
export const requestEventsUrl = (documentId: string) => `/api/strapi/workflow-example/requests/${encodeURIComponent(documentId)}/events`
