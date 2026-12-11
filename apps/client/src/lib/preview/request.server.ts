import '@tanstack/react-start/server-only'

import { createStrapiApi } from '@cms/strapi-client'
import { getCookie, setResponseHeader } from '@tanstack/react-start/server'

import { documentQueries } from '@/lib/strapi/documents'
import { strapiInternalUrl } from '@/lib/session/session.server'

import { readPreviewCookie } from './entry.server'
import { PREVIEW_COOKIE, type PreviewKind, type PreviewState } from './preview'

/*
 * Preview mode for the current request (server functions, SSR). A page
 * rendered in preview mode is never stored by a cache, nor indexed.
 */
export async function currentPreview(): Promise<PreviewState | null> {
  // Without the preview token drafts cannot be read: the published site is
  // served, even to a browser that still holds a preview cookie.
  if (!process.env.STRAPI_PREVIEW_TOKEN) return null
  const state = await readPreviewCookie(getCookie(PREVIEW_COOKIE), process.env.PREVIEW_SECRET)
  if (state) {
    setResponseHeader('cache-control', 'private, no-store')
    setResponseHeader('x-robots-tag', 'noindex')
  }
  return state
}

let previewApi: ReturnType<typeof createStrapiApi>['fetchClient'] | undefined

/*
 * Strapi with the read-only preview token, on the internal network. Drafts
 * are refused to anything but an API token (apps/strapi src/utils/preview.ts),
 * so the token never leaves this server and the visitor's session is not used.
 */
function previewClient() {
  const token = process.env.STRAPI_PREVIEW_TOKEN
  if (!token) throw new Error('Preview needs STRAPI_PREVIEW_TOKEN (a read-only Strapi API token)')
  previewApi ??= createStrapiApi({
    baseUrl: `${strapiInternalUrl().replace(/\/+$/, '')}/api`,
    headers: { authorization: `Bearer ${token}` },
  }).fetchClient
  return previewApi
}

/** Thrown when preview data is asked for outside preview mode (no or a forged cookie). */
export class NotInPreviewError extends Error {
  constructor() {
    super('Not in preview mode')
  }
}

/* The page's language (its URL), else the one the editor opened the preview in. */
async function previewMode(locale: string | undefined) {
  const state = await currentPreview()
  if (!state) throw new NotInPreviewError()
  const lang = locale ?? state.locale
  return { status: state.status, ...(lang ? { locale: lang } : {}) }
}

function json(result: { data?: unknown; error?: { error: { status: number; message: string } } }) {
  if (result.error) throw new Error(`Preview fetch failed: ${result.error.error.status} ${result.error.error.message}`)
  return JSON.stringify(result.data)
}

/**
 * The document of a detail route as preview mode shows it, as Strapi's JSON
 * text (the route's query parses it into its own type; Strapi's media types
 * are not provably serializable for a server function). Only the route's own
 * query by slug: the token is not exposed as a general Strapi proxy.
 */
export async function previewDocument(kind: PreviewKind, slug: string, locale?: string): Promise<string> {
  const mode = await previewMode(locale)
  const client = previewClient()
  if (kind === 'page') return json(await client.GET('/pages', { params: { query: { ...documentQueries.page(slug), ...mode } } }))
  if (kind === 'article') return json(await client.GET('/articles', { params: { query: { ...documentQueries.article(slug), ...mode } } }))
  return json(await client.GET('/events', { params: { query: { ...documentQueries.event(slug), ...mode } } }))
}
