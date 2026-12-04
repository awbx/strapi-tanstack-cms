import { isNotFound, isRedirect } from '@tanstack/react-router'

import { type CaptureContext, captureError as captureInBrowser } from './client'

/** Redirects and not-found are the router's control flow, not failures. */
export function shouldReport(error: unknown) {
  return !isNotFound(error) && !isRedirect(error)
}

type Capture = (error: unknown, context?: CaptureContext) => string | undefined

/*
 * The router also renders on the server, where the browser SDK never starts:
 * the server entry swaps in the server SDK (instrument.server.ts). Kept out of
 * this module's imports, so @sentry/node never reaches the browser bundle.
 */
let capture: Capture = captureInBrowser

export function captureWith(fn: Capture) {
  capture = fn
}

export function reportError(error: unknown, tags: CaptureContext['tags'] = {}) {
  if (!shouldReport(error)) return undefined
  return capture(error, { tags })
}

/*
 * Query and mutation failures (QueryCache/MutationCache onError). Only the
 * key's leading string segments are tagged (method and path for $api keys):
 * the rest holds params and search input.
 */
export function reportRequestError(error: unknown, source: 'query' | 'mutation', key: readonly unknown[] | undefined) {
  const path = key
    ?.slice(0, 2)
    .filter((part) => typeof part === 'string')
    .join(' ')
  return reportError(error, { mechanism: source, api_path: path || undefined })
}
