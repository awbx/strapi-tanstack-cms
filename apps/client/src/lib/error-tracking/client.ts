/// <reference lib="dom" />
import * as Sentry from '@sentry/react'

import { runtimeConfig, type AppConfig } from '../app-config'
import { type CaptureContext, claimReport, DATA_COLLECTION, scrubEvent, withoutIntegrations } from './common'

export type { CaptureContext } from './common'

/*
 * Global handlers are ours so expected rejections (redirects, not found) can be
 * filtered before they become events; sessions are dropped because GlitchTip
 * doesn't ingest them.
 */
const REPLACED_INTEGRATIONS = ['GlobalHandlers', 'BrowserSession']

interface ClientOptions {
  config?: AppConfig
  shouldReport?: (error: unknown) => boolean
}

export function initErrorTracking({ config = runtimeConfig(), shouldReport = () => true }: ClientOptions = {}) {
  if (Sentry.isInitialized()) return true
  if (!config.PUBLIC_SENTRY_DSN) return false

  Sentry.init({
    dsn: config.PUBLIC_SENTRY_DSN,
    environment: config.PUBLIC_SENTRY_ENVIRONMENT,
    release: config.PUBLIC_SENTRY_RELEASE,
    dataCollection: DATA_COLLECTION,
    integrations: withoutIntegrations(REPLACED_INTEGRATIONS),
    beforeSend: scrubEvent,
    initialScope: { tags: { service: 'client', runtime: 'browser' } },
  })
  window.addEventListener('error', (event) => {
    const error: unknown = event.error ?? event.message
    if (shouldReport(error)) captureError(error, { tags: { mechanism: 'onerror' } })
  })
  window.addEventListener('unhandledrejection', (event) => {
    if (shouldReport(event.reason)) captureError(event.reason, { tags: { mechanism: 'onunhandledrejection' } })
  })
  return true
}

export function captureError(error: unknown, context: CaptureContext = {}) {
  if (!Sentry.isInitialized() || !claimReport(error)) return undefined
  return Sentry.captureException(error, context)
}
